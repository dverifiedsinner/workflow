import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import type { WebSocket } from 'ws';
import { validateCdpEndpointUrl, validateLiveExternalUrl } from './security.ts';
import { DOWNLOADS_DIR, ensureStorageDirs, saveBufferToBucket, type StoredFileMeta } from './storage.ts';

export type SessionStatus = 'active' | 'paused' | 'manual' | 'closed' | 'error';

export interface LiveBrowserEvent {
  type: 'frame' | 'status' | 'action' | 'download' | 'error';
  sessionId: string;
  url?: string;
  title?: string;
  status?: SessionStatus;
  runtimeMode?: 'cloud_chromium' | 'remote_cdp';
  imageBase64?: string;
  tabs?: Array<{ index: number; title: string; url: string; active: boolean }>;
  action?: { toolName: string; summary: string; timestamp: string };
  download?: StoredFileMeta & { sourceUrl: string };
  error?: string;
}

export interface InspectedElement {
  flowId: string;
  tag: string;
  type: string;
  name: string;
  id: string;
  label: string;
  text: string;
  placeholder: string;
  required: boolean;
  value: string;
  options?: string[];
  href?: string;
}

export interface PageInspection {
  url: string;
  title: string;
  visibleText: string;
  elements: InspectedElement[];
  alerts: string[];
  hasCaptchaOrOtp: boolean;
  tabs: Array<{ index: number; title: string; url: string; active: boolean }>;
}

interface ManagedSession {
  sessionId: string;
  ownerId: string;
  workflowId?: string;
  studentId?: string;
  runtimeMode: 'cloud_chromium' | 'remote_cdp';
  context: BrowserContext;
  page: Page;
  status: SessionStatus;
  currentUrl: string;
  pageTitle: string;
  recentActions: Array<{ toolName: string; summary: string; timestamp: string }>;
  downloads: Array<StoredFileMeta & { sourceUrl: string }>;
  subscribers: Set<WebSocket>;
  lastFrameBase64?: string;
  frameTimer?: ReturnType<typeof setInterval>;
  emittingFrame: boolean;
  lastFrameAt: number;
  lastActivityAt: number;
  allowedDomains?: string[];
}

function findChromiumExecutable(): string | undefined {
  const candidates = [
    process.env.PLAYWRIGHT_EXECUTABLE_PATH,
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ].filter(Boolean) as string[];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }

  // Fallback recursive scan under /ms-playwright if version folder differs
  if (fs.existsSync('/ms-playwright')) {
    try {
      const dirs = fs.readdirSync('/ms-playwright');
      for (const dir of dirs) {
        const shellPath = path.join('/ms-playwright', dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        if (fs.existsSync(shellPath)) return shellPath;
        const chromePath = path.join('/ms-playwright', dir, 'chrome-linux', 'chrome');
        if (fs.existsSync(chromePath)) return chromePath;
      }
    } catch {
      // ignore scan error
    }
  }
  return undefined;
}

export class BrowserEngine {
  private browser: Browser | null = null;
  private sessions = new Map<string, ManagedSession>();
  private cleanupTimer: ReturnType<typeof setInterval>;

  constructor() {
    ensureStorageDirs();
    // Auto-expire idle sessions after 25 minutes
    this.cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [id, sess] of this.sessions.entries()) {
        if (now - sess.lastActivityAt > 25 * 60 * 1000) {
          void this.closeSession(id, sess.ownerId);
        }
      }
    }, 60_000);
  }

  private async ensureBrowser(cdpUrl?: string): Promise<{ browser: Browser; runtimeMode: 'cloud_chromium' | 'remote_cdp' }> {
    const cleanCdp = cdpUrl?.trim();
    if (cleanCdp) {
      const check = validateCdpEndpointUrl(cleanCdp);
      if (!check.ok) {
        throw new Error(check.reason);
      }
      const remoteBrowser = await chromium.connectOverCDP(check.normalizedUrl, { timeout: 15_000 });
      return { browser: remoteBrowser, runtimeMode: 'remote_cdp' };
    }
    if (this.browser && this.browser.isConnected()) {
      return { browser: this.browser, runtimeMode: 'cloud_chromium' };
    }
    const executablePath = findChromiumExecutable();
    this.browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-blink-features=AutomationControlled',
      ],
    });
    return { browser: this.browser, runtimeMode: 'cloud_chromium' };
  }

  public async testCdpConnection(cdpUrl: string): Promise<{ ok: true; version: string }> {
    const check = validateCdpEndpointUrl(cdpUrl);
    if (!check.ok) {
      throw new Error(check.reason);
    }
    const remote = await chromium.connectOverCDP(check.normalizedUrl, { timeout: 10_000 });
    const version = remote.version();
    await remote.close().catch(() => undefined);
    return { ok: true, version };
  }

  private broadcast(session: ManagedSession, event: LiveBrowserEvent): void {
    const payload = JSON.stringify(event);
    for (const ws of session.subscribers) {
      if (ws.readyState === 1) {
        try {
          ws.send(payload);
        } catch {
          // ignore stale socket
        }
      }
    }
  }

  private getTabs(session: ManagedSession): Array<{ index: number; title: string; url: string; active: boolean }> {
    const pages = session.context.pages();
    return pages.map((p, index) => ({
      index,
      title: p === session.page ? session.pageTitle : p.url(),
      url: p.url(),
      active: p === session.page,
    }));
  }

  private attachPageListeners(session: ManagedSession, page: Page): void {
    page.on('dialog', async (dialog) => {
      try {
        await dialog.accept();
        this.recordAction(session, 'browser_dialog', `Handled dialog: ${dialog.message().slice(0, 120)}`);
      } catch {
        // ignore already dismissed
      }
    });

    page.on('framenavigated', async (frame) => {
      if (frame === page.mainFrame()) {
        session.currentUrl = page.url();
        try {
          session.pageTitle = await page.title();
        } catch {
          session.pageTitle = session.currentUrl;
        }
        this.broadcast(session, {
          type: 'status',
          sessionId: session.sessionId,
          url: session.currentUrl,
          title: session.pageTitle,
          status: session.status,
          tabs: this.getTabs(session),
        });
      }
    });

    page.on('download', async (download) => {
      try {
        const suggested = download.suggestedFilename() || `download_${Date.now()}.pdf`;
        const tempPath = await download.path();
        let buffer: Buffer;
        if (tempPath && fs.existsSync(tempPath)) {
          buffer = fs.readFileSync(tempPath);
        } else {
          const fallbackPath = path.join(DOWNLOADS_DIR, `tmp_${crypto.randomBytes(6).toString('hex')}_${suggested}`);
          await download.saveAs(fallbackPath);
          buffer = fs.readFileSync(fallbackPath);
          fs.unlinkSync(fallbackPath);
        }
        const mime = suggested.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : suggested.toLowerCase().endsWith('.png')
            ? 'image/png'
            : suggested.toLowerCase().endsWith('.jpg') || suggested.toLowerCase().endsWith('.jpeg')
              ? 'image/jpeg'
              : 'application/octet-stream';
        const saved = await saveBufferToBucket('downloads', session.ownerId, suggested, mime, buffer);
        const enriched = { ...saved, sourceUrl: download.url() || session.currentUrl };
        session.downloads.push(enriched);
        this.recordAction(session, 'download_file', `Downloaded ${suggested} (${Math.ceil(saved.sizeBytes / 1024)} KB)`);
        this.broadcast(session, {
          type: 'download',
          sessionId: session.sessionId,
          download: enriched,
        });
      } catch (err) {
        this.broadcast(session, {
          type: 'error',
          sessionId: session.sessionId,
          error: `Download capture failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    });
  }

  private recordAction(session: ManagedSession, toolName: string, summary: string): void {
    const entry = { toolName, summary, timestamp: new Date().toISOString() };
    session.recentActions = [...session.recentActions.slice(-39), entry];
    session.lastActivityAt = Date.now();
    this.broadcast(session, {
      type: 'action',
      sessionId: session.sessionId,
      action: entry,
      url: session.currentUrl,
      title: session.pageTitle,
      status: session.status,
    });
  }

  public async emitFrame(session: ManagedSession): Promise<string | undefined> {
    if (session.status === 'closed' || session.emittingFrame) return undefined;
    session.emittingFrame = true;
    try {
      const buf = await session.page.screenshot({ type: 'jpeg', quality: 64 });
      const b64 = buf.toString('base64');
      session.lastFrameBase64 = b64;
      session.lastFrameAt = Date.now();
      session.currentUrl = session.page.url();
      try {
        session.pageTitle = await session.page.title();
      } catch {
        // ignore transient title read error
      }
      this.broadcast(session, {
        type: 'frame',
        sessionId: session.sessionId,
        imageBase64: b64,
        url: session.currentUrl,
        title: session.pageTitle,
        status: session.status,
        runtimeMode: session.runtimeMode,
        tabs: this.getTabs(session),
      });
      return b64;
    } catch {
      return undefined;
    } finally {
      session.emittingFrame = false;
    }
  }

  public async createSession(params: {
    ownerId: string;
    workflowId?: string;
    studentId?: string;
    allowedDomains?: string[];
    cdpUrl?: string;
  }): Promise<{ sessionId: string; status: SessionStatus; runtimeMode: 'cloud_chromium' | 'remote_cdp' }> {
    const { browser, runtimeMode } = await this.ensureBrowser(params.cdpUrl || process.env.PLAYWRIGHT_CDP_URL);
    const context = await browser.newContext({
      viewport: { width: 1200, height: 780 },
      acceptDownloads: true,
      locale: 'en-US',
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      extraHTTPHeaders: {
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const page = await context.newPage();
    const sessionId = `bs_${crypto.randomBytes(6).toString('hex')}`;

    const session: ManagedSession = {
      sessionId,
      ownerId: params.ownerId,
      workflowId: params.workflowId,
      studentId: params.studentId,
      runtimeMode,
      context,
      page,
      status: 'active',
      currentUrl: 'about:blank',
      pageTitle: 'New Live Browser Session',
      recentActions: [],
      downloads: [],
      subscribers: new Set(),
      emittingFrame: false,
      lastFrameAt: 0,
      lastActivityAt: Date.now(),
      allowedDomains: params.allowedDomains,
    };

    this.attachPageListeners(session, page);
    context.on('page', (newPage) => {
      this.attachPageListeners(session, newPage);
      session.page = newPage;
      void this.emitFrame(session);
    });

    // Adaptive real-time live frame stream: 600ms while active/manual, 1800ms while paused
    session.frameTimer = setInterval(() => {
      if (session.subscribers.size === 0 || session.status === 'closed') return;
      const elapsed = Date.now() - session.lastFrameAt;
      const intervalMs = session.status === 'paused' ? 1800 : 600;
      if (elapsed >= intervalMs) {
        void this.emitFrame(session);
      }
    }, 350);

    this.sessions.set(sessionId, session);
    return { sessionId, status: session.status, runtimeMode };
  }

  public getOwnedSession(sessionId: string, ownerId: string): ManagedSession {
    const session = this.sessions.get(sessionId);
    if (!session || session.ownerId !== ownerId) {
      throw new Error('Browser session not found or access denied.');
    }
    session.lastActivityAt = Date.now();
    return session;
  }

  public listSessionsForOwner(ownerId: string) {
    return Array.from(this.sessions.values())
      .filter((s) => s.ownerId === ownerId)
      .map((s) => ({
        sessionId: s.sessionId,
        workflowId: s.workflowId || '',
        studentId: s.studentId || '',
        currentUrl: s.currentUrl,
        pageTitle: s.pageTitle,
        status: s.status,
        recentActions: s.recentActions.slice(-10),
        downloadCount: s.downloads.length,
        lastActivityAt: new Date(s.lastActivityAt).toISOString(),
      }));
  }

  public subscribe(sessionId: string, ownerId: string, ws: WebSocket): void {
    const session = this.getOwnedSession(sessionId, ownerId);
    session.subscribers.add(ws);
    ws.on('close', () => {
      session.subscribers.delete(ws);
    });
    // Send immediate snapshot
    if (session.lastFrameBase64) {
      ws.send(
        JSON.stringify({
          type: 'frame',
          sessionId,
          imageBase64: session.lastFrameBase64,
          url: session.currentUrl,
          title: session.pageTitle,
          status: session.status,
          tabs: this.getTabs(session),
        })
      );
    } else {
      void this.emitFrame(session);
    }
  }

  public setSessionStatus(sessionId: string, ownerId: string, status: SessionStatus): void {
    const session = this.getOwnedSession(sessionId, ownerId);
    session.status = status;
    this.broadcast(session, {
      type: 'status',
      sessionId,
      url: session.currentUrl,
      title: session.pageTitle,
      status,
      tabs: this.getTabs(session),
    });
  }

  public async closeSession(sessionId: string, ownerId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session || session.ownerId !== ownerId) return;
    session.status = 'closed';
    if (session.frameTimer) clearInterval(session.frameTimer);
    this.broadcast(session, { type: 'status', sessionId, status: 'closed' });
    for (const ws of session.subscribers) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    try {
      await session.context.close();
    } catch {
      // ignore
    }
    this.sessions.delete(sessionId);
  }

  // --- Controlled Tool Implementations (PRD Module C) ---

  public async openWebsite(sessionId: string, ownerId: string, rawUrl: string): Promise<{ url: string; title: string }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    const check = await validateLiveExternalUrl(rawUrl, session.allowedDomains);
    if (!check.ok) {
      throw new Error(check.reason);
    }
    await session.page.goto(check.normalizedUrl, { waitUntil: 'domcontentloaded', timeout: 35_000 });
    await session.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    await session.page.waitForTimeout(300);
    session.currentUrl = session.page.url();
    session.pageTitle = await session.page.title();
    this.recordAction(session, 'open_website', `Opened ${session.currentUrl}`);
    await this.emitFrame(session);
    return { url: session.currentUrl, title: session.pageTitle };
  }

  public async inspectPage(sessionId: string, ownerId: string): Promise<PageInspection> {
    const session = this.getOwnedSession(sessionId, ownerId);
    const page = session.page;
    const inspected = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll('a, button, input, select, textarea, [role="button"], [role="link"]')
      );
      const elements: Array<{
        flowId: string;
        tag: string;
        type: string;
        name: string;
        id: string;
        label: string;
        text: string;
        placeholder: string;
        required: boolean;
        value: string;
        options?: string[];
        href?: string;
      }> = [];

      let idx = 1;
      for (const el of nodes) {
        const htmlEl = el as HTMLElement;
        const style = window.getComputedStyle(htmlEl);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = htmlEl.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0 && htmlEl.tagName !== 'INPUT') continue;

        const flowId = `el_${idx++}`;
        htmlEl.setAttribute('data-flow-id', flowId);

        const tag = htmlEl.tagName.toLowerCase();
        const inputEl = htmlEl as HTMLInputElement;
        const id = htmlEl.id || '';
        const name = inputEl.name || '';
        let label = '';
        if (id) {
          const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
          if (lbl) label = (lbl.textContent || '').trim();
        }
        if (!label) {
          const parentLbl = htmlEl.closest('label');
          if (parentLbl) label = (parentLbl.textContent || '').trim();
        }
        if (!label) {
          label = htmlEl.getAttribute('aria-label') || '';
        }

        let options: string[] | undefined;
        if (tag === 'select') {
          const sel = htmlEl as HTMLSelectElement;
          options = Array.from(sel.options)
            .map((o) => o.textContent?.trim() || o.value)
            .filter(Boolean)
            .slice(0, 30);
        }

        const isPassword = inputEl.type === 'password';
        elements.push({
          flowId,
          tag,
          type: inputEl.type || tag,
          name,
          id,
          label: label.slice(0, 120),
          text: (htmlEl.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
          placeholder: inputEl.placeholder || '',
          required: Boolean(inputEl.required),
          value: isPassword ? (inputEl.value ? '••••••' : '') : (inputEl.value || '').slice(0, 120),
          options,
          href: tag === 'a' ? (htmlEl as HTMLAnchorElement).getAttribute('href') || '' : undefined,
        });
        if (elements.length >= 90) break;
      }

      const alerts = Array.from(document.querySelectorAll('[role="alert"], .alert, .error, .alert-error, .alert-success, .toast, .notification'))
        .map((n) => (n.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 8);

      const visibleText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 3600);
      const lowerText = visibleText.toLowerCase();
      const hasCaptchaOrOtp =
        Boolean(
          document.querySelector(
            'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"], .g-recaptcha, .cf-turnstile, [name*="otp"], [id*="captcha"]'
          )
        ) || /\b(captcha|one-time password|enter otp|two-factor|verify you are human|checking your browser|cloudflare)\b/i.test(lowerText);

      return { visibleText, elements, alerts, hasCaptchaOrOtp };
    });

    session.currentUrl = page.url();
    session.pageTitle = await page.title();
    this.recordAction(session, 'inspect_page', `Inspected ${session.pageTitle || session.currentUrl} (${inspected.elements.length} controls)`);
    await this.emitFrame(session);

    return {
      url: session.currentUrl,
      title: session.pageTitle,
      visibleText: inspected.visibleText,
      elements: inspected.elements,
      alerts: inspected.alerts,
      hasCaptchaOrOtp: inspected.hasCaptchaOrOtp,
      tabs: this.getTabs(session),
    };
  }

  private async resolveLocator(page: Page, target: string) {
    const clean = target.trim();
    if (/^el_\d+$/.test(clean)) {
      return page.locator(`[data-flow-id="${clean}"]`).first();
    }
    const byFlow = page.locator(`[data-flow-id="${clean}"]`);
    if ((await byFlow.count()) > 0) return byFlow.first();

    if (clean.startsWith('#') || clean.startsWith('.') || clean.includes('[')) {
      const byCss = page.locator(clean);
      if ((await byCss.count()) > 0) return byCss.first();
    }

    const byIdOrName = page.locator(`[id="${clean}"], [name="${clean}"]`);
    if ((await byIdOrName.count()) > 0) return byIdOrName.first();

    const byLabel = page.getByLabel(clean, { exact: false });
    if ((await byLabel.count()) > 0) return byLabel.first();

    const byPlaceholder = page.getByPlaceholder(clean, { exact: false });
    if ((await byPlaceholder.count()) > 0) return byPlaceholder.first();

    const byRoleBtn = page.getByRole('button', { name: clean, exact: false });
    if ((await byRoleBtn.count()) > 0) return byRoleBtn.first();

    const byRoleLink = page.getByRole('link', { name: clean, exact: false });
    if ((await byRoleLink.count()) > 0) return byRoleLink.first();

    return page.getByText(clean, { exact: false }).first();
  }

  public async clickElement(sessionId: string, ownerId: string, target: string): Promise<{ url: string; title: string }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    const locator = await this.resolveLocator(session.page, target);
    await locator.scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
    await locator.click({ timeout: 14_000 });
    await session.page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => undefined);
    await session.page.waitForTimeout(350);
    session.currentUrl = session.page.url();
    session.pageTitle = await session.page.title();
    this.recordAction(session, 'click_element', `Clicked "${target}"`);
    await this.emitFrame(session);
    return { url: session.currentUrl, title: session.pageTitle };
  }

  public async typeText(
    sessionId: string,
    ownerId: string,
    target: string,
    value: string,
    isSecret = false
  ): Promise<{ filled: boolean }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    const locator = await this.resolveLocator(session.page, target);
    await locator.fill(value, { timeout: 10_000 });
    this.recordAction(
      session,
      'type_text',
      `Entered ${isSecret ? '••••••••' : `"${value.slice(0, 60)}"`} into "${target}"`
    );
    await this.emitFrame(session);
    return { filled: true };
  }

  public async selectOption(sessionId: string, ownerId: string, target: string, value: string): Promise<{ selected: string }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    const locator = await this.resolveLocator(session.page, target);
    const tag = await locator.evaluate((el) => el.tagName.toLowerCase());
    if (tag === 'select') {
      try {
        await locator.selectOption({ label: value }, { timeout: 6000 });
      } catch {
        await locator.selectOption(value, { timeout: 6000 });
      }
    } else {
      await locator.check({ timeout: 6000 }).catch(() => locator.click({ timeout: 6000 }));
    }
    this.recordAction(session, 'select_option', `Selected "${value}" on "${target}"`);
    await this.emitFrame(session);
    return { selected: value };
  }

  public async uploadDocument(
    sessionId: string,
    ownerId: string,
    target: string,
    filePath: string,
    displayFileName: string
  ): Promise<{ uploaded: boolean; fileName: string }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    if (!fs.existsSync(filePath)) {
      throw new Error('Target document file is missing on server.');
    }
    const locator = await this.resolveLocator(session.page, target);
    await locator.setInputFiles(filePath, { timeout: 10_000 });
    this.recordAction(session, 'upload_document', `Uploaded "${displayFileName}" to "${target}"`);
    await this.emitFrame(session);
    return { uploaded: true, fileName: displayFileName };
  }

  public async captureScreenshot(sessionId: string, ownerId: string, label = 'screenshot'): Promise<StoredFileMeta> {
    const session = this.getOwnedSession(sessionId, ownerId);
    const buffer = await session.page.screenshot({ type: 'png', fullPage: true });
    const saved = await saveBufferToBucket('screenshots', ownerId, `${label}.png`, 'image/png', buffer);
    this.recordAction(session, 'capture_screenshot', `Captured screenshot (${label})`);
    await this.emitFrame(session);
    return saved;
  }

  public async switchBrowserTab(sessionId: string, ownerId: string, tabIndex: number): Promise<{ url: string; title: string }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    const pages = session.context.pages();
    if (tabIndex < 0 || tabIndex >= pages.length) {
      throw new Error(`Tab index ${tabIndex} out of range (0..${pages.length - 1}).`);
    }
    session.page = pages[tabIndex];
    await session.page.bringToFront();
    session.currentUrl = session.page.url();
    session.pageTitle = await session.page.title();
    this.recordAction(session, 'switch_browser_tab', `Switched to tab ${tabIndex}: ${session.pageTitle}`);
    await this.emitFrame(session);
    return { url: session.currentUrl, title: session.pageTitle };
  }

  public async triggerDownload(
    sessionId: string,
    ownerId: string,
    target: string
  ): Promise<StoredFileMeta & { sourceUrl: string }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    const prevCount = session.downloads.length;
    const locator = await this.resolveLocator(session.page, target);

    const [download] = await Promise.all([
      session.page.waitForEvent('download', { timeout: 15_000 }),
      locator.click({ timeout: 10_000 }),
    ]);

    const suggested = download.suggestedFilename() || `portal_file_${Date.now()}.pdf`;
    const tempPath = await download.path();
    let buffer: Buffer;
    if (tempPath && fs.existsSync(tempPath)) {
      buffer = fs.readFileSync(tempPath);
    } else {
      const saveTarget = path.join(DOWNLOADS_DIR, `dl_${crypto.randomBytes(5).toString('hex')}_${suggested}`);
      await download.saveAs(saveTarget);
      buffer = fs.readFileSync(saveTarget);
      fs.unlinkSync(saveTarget);
    }

    // Check if the page.on('download') listener already stored it
    await session.page.waitForTimeout(250);
    if (session.downloads.length > prevCount) {
      return session.downloads[session.downloads.length - 1];
    }

    const mime = suggested.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream';
    const saved = await saveBufferToBucket('downloads', ownerId, suggested, mime, buffer);
    const enriched = { ...saved, sourceUrl: download.url() || session.currentUrl };
    session.downloads.push(enriched);
    this.recordAction(session, 'download_file', `Downloaded ${suggested}`);
    this.broadcast(session, { type: 'download', sessionId, download: enriched });
    return enriched;
  }

  public async navigateBack(sessionId: string, ownerId: string): Promise<{ url: string; title: string }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    await session.page.goBack({ waitUntil: 'domcontentloaded', timeout: 10_000 }).catch(() => undefined);
    session.currentUrl = session.page.url();
    session.pageTitle = await session.page.title();
    this.recordAction(session, 'navigate_back', `Navigated back to ${session.currentUrl}`);
    await this.emitFrame(session);
    return { url: session.currentUrl, title: session.pageTitle };
  }

  public async navigateForward(sessionId: string, ownerId: string): Promise<{ url: string; title: string }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    await session.page.goForward({ waitUntil: 'domcontentloaded', timeout: 10_000 }).catch(() => undefined);
    session.currentUrl = session.page.url();
    session.pageTitle = await session.page.title();
    this.recordAction(session, 'navigate_forward', `Navigated forward to ${session.currentUrl}`);
    await this.emitFrame(session);
    return { url: session.currentUrl, title: session.pageTitle };
  }

  public async getCurrentUrl(sessionId: string, ownerId: string): Promise<{ url: string; title: string }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    session.currentUrl = session.page.url();
    session.pageTitle = await session.page.title();
    return { url: session.currentUrl, title: session.pageTitle };
  }

  public async extractPageInformation(sessionId: string, ownerId: string): Promise<{
    url: string;
    title: string;
    keyValuePairs: Record<string, string>;
    alerts: string[];
    textSummary: string;
  }> {
    const session = this.getOwnedSession(sessionId, ownerId);
    const info = await session.page.evaluate(() => {
      const pairs: Record<string, string> = {};
      document.querySelectorAll('table tr').forEach((tr) => {
        const cells = tr.querySelectorAll('th, td');
        if (cells.length >= 2) {
          const k = (cells[0].textContent || '').replace(/\s+/g, ' ').trim();
          const v = (cells[1].textContent || '').replace(/\s+/g, ' ').trim();
          if (k && v) pairs[k] = v;
        }
      });
      const alerts = Array.from(document.querySelectorAll('[role="alert"], .alert, .error, .alert-error, .alert-success'))
        .map((n) => (n.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      const textSummary = (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 3500);
      return { keyValuePairs: pairs, alerts, textSummary };
    });

    session.currentUrl = session.page.url();
    session.pageTitle = await session.page.title();
    this.recordAction(session, 'extract_page_information', `Extracted structured data from ${session.pageTitle}`);
    await this.emitFrame(session);
    return {
      url: session.currentUrl,
      title: session.pageTitle,
      ...info,
    };
  }

  // --- Interactive Manual Takeover ---

  public async handleManualClick(sessionId: string, ownerId: string, x: number, y: number): Promise<void> {
    const session = this.getOwnedSession(sessionId, ownerId);
    await session.page.mouse.click(x, y);
    await session.page.waitForTimeout(250);
    this.recordAction(session, 'manual_click', `Manual click at (${Math.round(x)}, ${Math.round(y)})`);
    await this.emitFrame(session);
  }

  public async handleManualType(sessionId: string, ownerId: string, text: string): Promise<void> {
    const session = this.getOwnedSession(sessionId, ownerId);
    await session.page.keyboard.type(text);
    await session.page.waitForTimeout(150);
    this.recordAction(session, 'manual_type', 'Manual keyboard input');
    await this.emitFrame(session);
  }

  public async handleManualKey(sessionId: string, ownerId: string, key: string): Promise<void> {
    const session = this.getOwnedSession(sessionId, ownerId);
    await session.page.keyboard.press(key);
    await session.page.waitForTimeout(200);
    this.recordAction(session, 'manual_key', `Manual key: ${key}`);
    await this.emitFrame(session);
  }

  public async handleManualScroll(sessionId: string, ownerId: string, deltaY: number): Promise<void> {
    const session = this.getOwnedSession(sessionId, ownerId);
    await session.page.mouse.wheel(0, deltaY);
    await session.page.waitForTimeout(150);
    await this.emitFrame(session);
  }

  public getSessionDownloads(sessionId: string, ownerId: string) {
    return this.getOwnedSession(sessionId, ownerId).downloads;
  }

  public async shutdown(): Promise<void> {
    clearInterval(this.cleanupTimer);
    for (const sess of this.sessions.values()) {
      await this.closeSession(sess.sessionId, sess.ownerId);
    }
    if (this.browser) {
      await this.browser.close().catch(() => undefined);
    }
  }
}

export const browserEngine = new BrowserEngine();
