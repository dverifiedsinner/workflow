import 'dotenv/config';
import express from 'express';
import http from 'http';
import multer from 'multer';
import path from 'path';
import { WebSocketServer } from 'ws';
import { browserEngine } from './server/browserEngine.ts';
import {
  AgentAbortedError,
  extractDocumentWithGemini,
  runFlowAgent,
  type AgentProgressEvent,
  type EncryptedCredentialInput,
  type StudentContextInput,
  type UploadedDocContext,
} from './server/geminiAgent.ts';
import {
  encryptSecret,
  requireAuth,
  verifyFirebaseIdToken,
  type AuthedRequest,
} from './server/security.ts';
import {
  ensureStorageDirs,
  getExistingFilePath,
  prepareImageForRequirements,
  saveBufferToBucket,
  verifyOwnerFileAccess,
  type StorageBucket,
} from './server/storage.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  ensureStorageDirs();

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 10 },
  });

  // Public health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'FLOW',
      mode: 'live',
      timestamp: new Date().toISOString(),
    });
  });

  // Test connectivity to an external or tunneled Chrome CDP endpoint
  app.post('/api/integrations/test-cdp', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const cdpUrl = String(req.body?.cdpUrl || '').trim();
      const result = await browserEngine.testCdpConnection(cdpUrl);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to connect to Chrome CDP endpoint.',
      });
    }
  });

  // Encrypt portal password server-side using AES-256-GCM before storing ciphertext in Firestore
  app.post('/api/credentials/encrypt', requireAuth, (req: AuthedRequest, res) => {
    const password = String(req.body?.password || '');
    if (!password || password.length > 500) {
      res.status(400).json({ error: 'Password must be between 1 and 500 characters.' });
      return;
    }
    const encrypted = encryptSecret(password);
    res.json(encrypted);
  });

  // Multi-file upload (JPG, JPEG, PNG, WEBP, PDF, DOCX)
  app.post('/api/files/upload', requireAuth, upload.array('files', 10), async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.user!.uid;
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'No files uploaded.' });
        return;
      }

      const savedFiles = [];
      for (const f of files) {
        const saved = await saveBufferToBucket('uploads', ownerId, f.originalname, f.mimetype, f.buffer);
        savedFiles.push({
          fileName: saved.originalName,
          storedName: saved.storedName,
          bucket: saved.bucket,
          mimeType: saved.mimeType,
          sizeBytes: saved.sizeBytes,
          width: saved.width,
          height: saved.height,
          downloadUrl: saved.downloadUrl,
        });
      }
      res.json({ files: savedFiles });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'File upload failed.' });
    }
  });

  // Server-side sharp image resizing, compression, and format conversion (preserves original)
  app.post('/api/files/prepare-image', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.user!.uid;
      const { storedName, originalFileName, targetWidth, targetHeight, maxSizeKb, format, fit } = req.body || {};
      if (!storedName || !verifyOwnerFileAccess(ownerId, String(storedName))) {
        res.status(403).json({ error: 'Access denied to target file.' });
        return;
      }
      const processed = await prepareImageForRequirements(
        'uploads',
        String(storedName),
        ownerId,
        String(originalFileName || storedName),
        {
          targetWidth: targetWidth ? Number(targetWidth) : undefined,
          targetHeight: targetHeight ? Number(targetHeight) : undefined,
          maxSizeKb: maxSizeKb ? Number(maxSizeKb) : undefined,
          format: format === 'png' || format === 'webp' ? format : 'jpeg',
          fit: fit === 'inside' || fit === 'contain' ? fit : 'cover',
        }
      );
      res.json({
        fileName: processed.originalName,
        storedName: processed.storedName,
        bucket: processed.bucket,
        mimeType: processed.mimeType,
        sizeBytes: processed.sizeBytes,
        width: processed.width,
        height: processed.height,
        downloadUrl: processed.downloadUrl,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Image preparation failed.' });
    }
  });

  // Authenticated confined file download / preview
  app.get('/api/files/:bucket/:storedName', requireAuth, (req: AuthedRequest, res) => {
    const ownerId = req.user!.uid;
    const bucket = req.params.bucket as StorageBucket;
    const storedName = String(req.params.storedName || '');
    if (!['uploads', 'processed', 'downloads', 'screenshots'].includes(bucket)) {
      res.status(400).json({ error: 'Invalid storage bucket.' });
      return;
    }
    if (!verifyOwnerFileAccess(ownerId, storedName)) {
      res.status(403).json({ error: 'Access denied to this file.' });
      return;
    }
    const fullPath = getExistingFilePath(bucket, storedName);
    if (!fullPath) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const forceDownload = req.query.download === '1';
    if (forceDownload) {
      res.download(fullPath);
    } else {
      res.sendFile(fullPath);
    }
  });

  // Multimodal Gemini OCR Document Extraction
  app.post('/api/documents/extract', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.user!.uid;
      const { storedName, bucket, mimeType, fileName, existingStudent } = req.body || {};
      const validBucket: StorageBucket = bucket === 'processed' ? 'processed' : 'uploads';
      if (!storedName || !verifyOwnerFileAccess(ownerId, String(storedName))) {
        res.status(403).json({ error: 'Access denied to document.' });
        return;
      }
      const fullPath = getExistingFilePath(validBucket, String(storedName));
      if (!fullPath) {
        res.status(404).json({ error: 'Uploaded document file not found.' });
        return;
      }
      const extracted = await extractDocumentWithGemini(
        fullPath,
        String(mimeType || 'application/octet-stream'),
        String(fileName || storedName),
        existingStudent as StudentContextInput | undefined
      );
      res.json({ extracted });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Document OCR failed.' });
    }
  });

  // Browser Session Management
  app.post('/api/browser/sessions', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.user!.uid;
      const { workflowId, studentId, initialUrl, allowedDomains, cdpUrl } = req.body || {};
      const created = await browserEngine.createSession({
        ownerId,
        workflowId,
        studentId,
        allowedDomains: Array.isArray(allowedDomains) ? allowedDomains : undefined,
        cdpUrl: typeof cdpUrl === 'string' ? cdpUrl : undefined,
      });
      let navInfo = { url: 'about:blank', title: 'New Live Browser Session' };
      if (typeof initialUrl === 'string' && initialUrl.trim()) {
        navInfo = await browserEngine.openWebsite(created.sessionId, ownerId, initialUrl.trim());
      }
      res.json({
        sessionId: created.sessionId,
        status: created.status,
        runtimeMode: created.runtimeMode,
        ...navInfo,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start browser session.' });
    }
  });

  app.get('/api/browser/sessions', requireAuth, (req: AuthedRequest, res) => {
    res.json({ sessions: browserEngine.listSessionsForOwner(req.user!.uid) });
  });

  app.post('/api/browser/sessions/:id/control', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.user!.uid;
      const sessionId = String(req.params.id);
      const { action, url, tabIndex } = req.body || {};

      switch (action) {
        case 'pause':
          browserEngine.setSessionStatus(sessionId, ownerId, 'paused');
          res.json({ ok: true, status: 'paused' });
          return;
        case 'resume':
        case 'continue':
          browserEngine.setSessionStatus(sessionId, ownerId, 'active');
          res.json({ ok: true, status: 'active' });
          return;
        case 'manual':
          browserEngine.setSessionStatus(sessionId, ownerId, 'manual');
          res.json({ ok: true, status: 'manual' });
          return;
        case 'stop':
        case 'close':
          await browserEngine.closeSession(sessionId, ownerId);
          res.json({ ok: true, status: 'closed' });
          return;
        case 'navigate': {
          const nav = await browserEngine.openWebsite(sessionId, ownerId, String(url || ''));
          res.json({ ok: true, ...nav });
          return;
        }
        case 'back': {
          const nav = await browserEngine.navigateBack(sessionId, ownerId);
          res.json({ ok: true, ...nav });
          return;
        }
        case 'forward': {
          const nav = await browserEngine.navigateForward(sessionId, ownerId);
          res.json({ ok: true, ...nav });
          return;
        }
        case 'switch_tab': {
          const nav = await browserEngine.switchBrowserTab(sessionId, ownerId, Number(tabIndex) || 0);
          res.json({ ok: true, ...nav });
          return;
        }
        case 'screenshot': {
          const shot = await browserEngine.captureScreenshot(sessionId, ownerId, 'manual_capture');
          res.json({ ok: true, screenshotUrl: shot.downloadUrl });
          return;
        }
        default:
          res.status(400).json({ error: `Unsupported browser control action: ${String(action)}` });
      }
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Browser control failed.' });
    }
  });

  app.post('/api/browser/sessions/:id/manual-input', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.user!.uid;
      const sessionId = String(req.params.id);
      const { type, x, y, text, key, deltaY } = req.body || {};

      if (type === 'click') {
        await browserEngine.handleManualClick(sessionId, ownerId, Number(x), Number(y));
      } else if (type === 'type') {
        await browserEngine.handleManualType(sessionId, ownerId, String(text || ''));
      } else if (type === 'key') {
        await browserEngine.handleManualKey(sessionId, ownerId, String(key || 'Enter'));
      } else if (type === 'scroll') {
        await browserEngine.handleManualScroll(sessionId, ownerId, Number(deltaY) || 240);
      } else {
        res.status(400).json({ error: 'Invalid manual input type.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Manual browser interaction failed.' });
    }
  });

  // Helper for SSE real-time streaming agent responses
  const initSse = (res: express.Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    return (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };
  };

  // Main Gemini Agent Execution Endpoint (JSON)
  app.post('/api/agent/run', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.user!.uid;
      const {
        instruction,
        targetUrl,
        sessionId,
        workflowId,
        cdpUrl,
        student,
        uploadedDocs,
        extractedInfo,
        credentials,
        allowedDomains,
        autonomyMode,
        conversationHistory,
      } = req.body || {};

      if (!instruction || !String(instruction).trim()) {
        res.status(400).json({ error: 'Instruction is required.' });
        return;
      }

      const result = await runFlowAgent({
        ownerId,
        instruction: String(instruction),
        targetUrl: typeof targetUrl === 'string' ? targetUrl : undefined,
        sessionId: typeof sessionId === 'string' ? sessionId : undefined,
        workflowId: typeof workflowId === 'string' ? workflowId : undefined,
        cdpUrl: typeof cdpUrl === 'string' ? cdpUrl : undefined,
        student: student as StudentContextInput | undefined,
        uploadedDocs: Array.isArray(uploadedDocs) ? (uploadedDocs as UploadedDocContext[]) : [],
        extractedInfo: Array.isArray(extractedInfo) ? extractedInfo : [],
        credentials: Array.isArray(credentials) ? (credentials as EncryptedCredentialInput[]) : [],
        allowedDomains: Array.isArray(allowedDomains) ? allowedDomains : undefined,
        autonomyMode,
        conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'FLOW agent execution failed.',
      });
    }
  });

  // Real-Time Streaming Agent Execution Endpoint (SSE)
  app.post('/api/agent/run-stream', requireAuth, async (req: AuthedRequest, res) => {
    const ownerId = req.user!.uid;
    const {
      instruction,
      targetUrl,
      sessionId,
      workflowId,
      cdpUrl,
      student,
      uploadedDocs,
      extractedInfo,
      credentials,
      allowedDomains,
      autonomyMode,
      conversationHistory,
    } = req.body || {};

    if (!instruction || !String(instruction).trim()) {
      res.status(400).json({ error: 'Instruction is required.' });
      return;
    }

    const sendEvent = initSse(res);
    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });
    const keepAlive = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 10_000);

    try {
      const result = await runFlowAgent({
        ownerId,
        instruction: String(instruction),
        targetUrl: typeof targetUrl === 'string' ? targetUrl : undefined,
        sessionId: typeof sessionId === 'string' ? sessionId : undefined,
        workflowId: typeof workflowId === 'string' ? workflowId : undefined,
        cdpUrl: typeof cdpUrl === 'string' ? cdpUrl : undefined,
        student: student as StudentContextInput | undefined,
        uploadedDocs: Array.isArray(uploadedDocs) ? (uploadedDocs as UploadedDocContext[]) : [],
        extractedInfo: Array.isArray(extractedInfo) ? extractedInfo : [],
        credentials: Array.isArray(credentials) ? (credentials as EncryptedCredentialInput[]) : [],
        allowedDomains: Array.isArray(allowedDomains) ? allowedDomains : undefined,
        autonomyMode,
        conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
        abortSignal: abortController.signal,
        onProgress: (ev: AgentProgressEvent) => sendEvent('progress', ev),
      });
      sendEvent('complete', result);
    } catch (err) {
      if (!(err instanceof AgentAbortedError) && !abortController.signal.aborted) {
        sendEvent('error', {
          error: err instanceof Error ? err.message : 'FLOW live execution failed.',
        });
      }
    } finally {
      clearInterval(keepAlive);
      if (!res.writableEnded) res.end();
    }
  });

  // Resume Paused Workflow After Human Approval Decision (JSON)
  app.post('/api/agent/resume', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.user!.uid;
      const {
        instruction,
        decision,
        note,
        approvalType,
        targetUrl,
        sessionId,
        workflowId,
        cdpUrl,
        student,
        uploadedDocs,
        extractedInfo,
        credentials,
        allowedDomains,
        autonomyMode,
        conversationHistory,
      } = req.body || {};

      if (decision && /^cancel$/i.test(String(decision).trim())) {
        res.json({
          reply: 'Workflow cancelled at your request. No irreversible action was taken.',
          workflowState: 'cancelled',
          currentStage: 'Cancelled',
          planSteps: [],
          workflowTitle: 'Cancelled Workflow',
          targetUrl: targetUrl || '',
          sessionId,
          extractedStudent: student || {},
          toolTrace: [],
          processedImages: [],
          downloadedFiles: [],
          missingFields: [],
        });
        return;
      }

      if (sessionId) {
        try {
          browserEngine.setSessionStatus(String(sessionId), ownerId, 'active');
        } catch {
          // session may be recreated if expired
        }
      }

      const result = await runFlowAgent({
        ownerId,
        instruction: String(instruction || `Resume workflow after decision: ${decision}`),
        targetUrl: typeof targetUrl === 'string' ? targetUrl : undefined,
        sessionId: typeof sessionId === 'string' ? sessionId : undefined,
        workflowId: typeof workflowId === 'string' ? workflowId : undefined,
        cdpUrl: typeof cdpUrl === 'string' ? cdpUrl : undefined,
        student: student as StudentContextInput | undefined,
        uploadedDocs: Array.isArray(uploadedDocs) ? (uploadedDocs as UploadedDocContext[]) : [],
        extractedInfo: Array.isArray(extractedInfo) ? extractedInfo : [],
        credentials: Array.isArray(credentials) ? (credentials as EncryptedCredentialInput[]) : [],
        allowedDomains: Array.isArray(allowedDomains) ? allowedDomains : undefined,
        autonomyMode,
        conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
        resumeDecision: {
          decision: String(decision || 'Approve'),
          note: typeof note === 'string' ? note : undefined,
          approvalType: typeof approvalType === 'string' ? approvalType : undefined,
        },
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to resume workflow.',
      });
    }
  });

  // Real-Time Streaming Resume Endpoint (SSE)
  app.post('/api/agent/resume-stream', requireAuth, async (req: AuthedRequest, res) => {
    const ownerId = req.user!.uid;
    const {
      instruction,
      decision,
      note,
      approvalType,
      targetUrl,
      sessionId,
      workflowId,
      cdpUrl,
      student,
      uploadedDocs,
      extractedInfo,
      credentials,
      allowedDomains,
      autonomyMode,
      conversationHistory,
    } = req.body || {};

    const sendEvent = initSse(res);
    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });
    const keepAlive = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 10_000);

    try {
      if (decision && /^cancel$/i.test(String(decision).trim())) {
        sendEvent('complete', {
          reply: 'Workflow cancelled at your request. No irreversible action was taken.',
          workflowState: 'cancelled',
          currentStage: 'Cancelled',
          planSteps: [],
          workflowTitle: 'Cancelled Workflow',
          targetUrl: targetUrl || '',
          sessionId,
          extractedStudent: student || {},
          toolTrace: [],
          processedImages: [],
          downloadedFiles: [],
          missingFields: [],
        });
        return;
      }

      if (sessionId) {
        try {
          browserEngine.setSessionStatus(String(sessionId), ownerId, 'active');
        } catch {
          // session may be recreated if expired
        }
      }

      const result = await runFlowAgent({
        ownerId,
        instruction: String(instruction || `Resume workflow after decision: ${decision}`),
        targetUrl: typeof targetUrl === 'string' ? targetUrl : undefined,
        sessionId: typeof sessionId === 'string' ? sessionId : undefined,
        workflowId: typeof workflowId === 'string' ? workflowId : undefined,
        cdpUrl: typeof cdpUrl === 'string' ? cdpUrl : undefined,
        student: student as StudentContextInput | undefined,
        uploadedDocs: Array.isArray(uploadedDocs) ? (uploadedDocs as UploadedDocContext[]) : [],
        extractedInfo: Array.isArray(extractedInfo) ? extractedInfo : [],
        credentials: Array.isArray(credentials) ? (credentials as EncryptedCredentialInput[]) : [],
        allowedDomains: Array.isArray(allowedDomains) ? allowedDomains : undefined,
        autonomyMode,
        conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
        resumeDecision: {
          decision: String(decision || 'Approve'),
          note: typeof note === 'string' ? note : undefined,
          approvalType: typeof approvalType === 'string' ? approvalType : undefined,
        },
        abortSignal: abortController.signal,
        onProgress: (ev: AgentProgressEvent) => sendEvent('progress', ev),
      });
      sendEvent('complete', result);
    } catch (err) {
      if (!(err instanceof AgentAbortedError) && !abortController.signal.aborted) {
        sendEvent('error', {
          error: err instanceof Error ? err.message : 'Failed to resume live workflow.',
        });
      }
    } finally {
      clearInterval(keepAlive);
      if (!res.writableEnded) res.end();
    }
  });

  const server = http.createServer(app);

  // Frontend serving (Vite middleware in dev attached to Express HTTP server for proxy reliability, dist/ in production)
  if (!isProduction) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: {
          server,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Real-time WebSocket endpoint for Live Browser Viewport streaming (/ws/browser)
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', async (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/ws/browser') {
        // Leave non-FLOW upgrade requests (such as Vite's /vite-hmr) for other upgrade listeners
        return;
      }
      const token = reqUrl.searchParams.get('token') || '';
      const sessionId = reqUrl.searchParams.get('sessionId') || '';
      const user = await verifyFirebaseIdToken(token);
      if (!user || !sessionId) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        try {
          browserEngine.subscribe(sessionId, user.uid, ws);
        } catch (err) {
          ws.send(JSON.stringify({ type: 'error', sessionId, error: err instanceof Error ? err.message : 'Session error' }));
          ws.close();
        }
      });
    } catch {
      socket.destroy();
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`FLOW server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FLOW server:', err);
  process.exit(1);
});
