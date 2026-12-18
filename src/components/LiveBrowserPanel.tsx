import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ChevronDown,
  ChevronUp,
  Globe,
  Hand,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Send,
  Square,
} from 'lucide-react';
import { getAuthToken } from '../lib/firebase';
import { controlBrowserServer, sendManualInputServer, startBrowserSessionServer } from '../lib/flowDb';
import type { IntegrationRecord, WorkflowRecord } from '../types/flow';

interface LiveBrowserPanelProps {
  sessionId: string | null;
  activeWorkflow: WorkflowRecord | null;
  onSessionStarted: (sessionId: string, url: string, title: string) => void;
  onSessionStopped: () => void;
  onUrlChange?: (url: string) => void;
  onDownloadDetected?: (dl: {
    fileName: string;
    storedName: string;
    mimeType: string;
    sizeBytes: number;
    sourceUrl: string;
    downloadUrl: string;
  }) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  allowedDomains?: string[];
  cdpIntegrations?: IntegrationRecord[];
  selectedCdpUrl?: string;
  onSelectCdpUrl?: (url: string) => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
}

interface ActionEntry {
  toolName: string;
  summary: string;
  timestamp: string;
}

interface TabEntry {
  index: number;
  title: string;
  url: string;
  active: boolean;
}

export function LiveBrowserPanel({
  sessionId,
  activeWorkflow,
  onSessionStarted,
  onSessionStopped,
  onUrlChange,
  onDownloadDetected,
  onNotify,
  allowedDomains,
  cdpIntegrations = [],
  selectedCdpUrl = '',
  onSelectCdpUrl,
  expanded,
  onToggleExpand,
}: LiveBrowserPanelProps) {
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState<string>('');
  const [urlInput, setUrlInput] = useState<string>('');
  const [pageTitle, setPageTitle] = useState<string>('Ready for live website URL');
  const [status, setStatus] = useState<string>('idle');
  const [runtimeMode, setRuntimeMode] = useState<'cloud_chromium' | 'remote_cdp'>(
    selectedCdpUrl ? 'remote_cdp' : 'cloud_chromium'
  );
  const [tabs, setTabs] = useState<TabEntry[]>([]);
  const [actions, setActions] = useState<ActionEntry[]>([]);
  const [manualText, setManualText] = useState('');
  const [busy, setBusy] = useState(false);
  const [wsState, setWsState] = useState<'disconnected' | 'connected' | 'reconnecting'>('disconnected');
  const [showActions, setShowActions] = useState(true);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const onUrlChangeRef = useRef(onUrlChange);
  onUrlChangeRef.current = onUrlChange;

  useEffect(() => {
    if (!sessionId) {
      setFrameSrc(null);
      setStatus('idle');
      setWsState('disconnected');
      setTabs([]);
      return;
    }

    let ws: WebSocket | null = null;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const connect = async () => {
      try {
        const token = await getAuthToken();
        if (cancelled) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${proto}//${window.location.host}/ws/browser?sessionId=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(token)}`;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          attempts = 0;
          if (!cancelled) setWsState('connected');
        };

        ws.onmessage = (ev) => {
          if (cancelled) return;
          try {
            const msg = JSON.parse(ev.data) as {
              type: string;
              imageBase64?: string;
              url?: string;
              title?: string;
              status?: string;
              runtimeMode?: 'cloud_chromium' | 'remote_cdp';
              tabs?: TabEntry[];
              action?: ActionEntry;
              download?: {
                originalName: string;
                storedName: string;
                mimeType: string;
                sizeBytes: number;
                sourceUrl: string;
                downloadUrl: string;
              };
              error?: string;
            };
            if (msg.imageBase64) {
              setFrameSrc(`data:image/jpeg;base64,${msg.imageBase64}`);
            }
            if (msg.url) {
              setCurrentUrl(msg.url);
              setUrlInput(msg.url);
              onUrlChangeRef.current?.(msg.url);
            }
            if (msg.title) setPageTitle(msg.title);
            if (msg.status) setStatus(msg.status);
            if (msg.runtimeMode) setRuntimeMode(msg.runtimeMode);
            if (msg.tabs) setTabs(msg.tabs);
            if (msg.action) {
              setActions((prev) => [msg.action!, ...prev].slice(0, 30));
            }
            if (msg.type === 'download' && msg.download && onDownloadDetected) {
              onDownloadDetected({
                fileName: msg.download.originalName,
                storedName: msg.download.storedName,
                mimeType: msg.download.mimeType,
                sizeBytes: msg.download.sizeBytes,
                sourceUrl: msg.download.sourceUrl,
                downloadUrl: msg.download.downloadUrl,
              });
            }
          } catch {
            // ignore malformed socket message
          }
        };

        ws.onclose = () => {
          if (cancelled) return;
          if (attempts < 5) {
            attempts += 1;
            setWsState('reconnecting');
            retryTimer = setTimeout(() => {
              if (!cancelled) void connect();
            }, Math.min(1000 * attempts, 4000));
          } else {
            setWsState('disconnected');
          }
        };
      } catch {
        if (!cancelled) setWsState('disconnected');
      }
    };

    void connect();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (ws) ws.close();
    };
  }, [sessionId]);

  const handleLaunchSession = async (targetUrl?: string) => {
    const urlToOpen = (targetUrl ?? urlInput).trim();
    if (!urlToOpen) {
      onNotify('Enter a live public website URL (e.g. https://portal.university.edu) first.', 'error');
      return;
    }
    setBusy(true);
    try {
      const created = await startBrowserSessionServer({
        workflowId: activeWorkflow?.id,
        studentId: activeWorkflow?.studentId,
        initialUrl: urlToOpen,
        allowedDomains,
        cdpUrl: selectedCdpUrl || undefined,
      });
      setStatus(created.status);
      if (created.runtimeMode) setRuntimeMode(created.runtimeMode);
      setCurrentUrl(created.url);
      setUrlInput(created.url);
      setPageTitle(created.title);
      onUrlChangeRef.current?.(created.url);
      onSessionStarted(created.sessionId, created.url, created.title);
      onNotify(`Live browser connected to ${created.title || created.url}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to open live website', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleControl = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!sessionId) return;
    setBusy(true);
    try {
      const res = await controlBrowserServer(sessionId, action, extra);
      if (res.status) setStatus(res.status);
      if (res.url) {
        setCurrentUrl(res.url);
        setUrlInput(res.url);
        onUrlChangeRef.current?.(res.url);
      }
      if (res.title) setPageTitle(res.title);
      if (action === 'stop' || action === 'close') {
        onUrlChangeRef.current?.('');
        onSessionStopped();
        setFrameSrc(null);
        setStatus('closed');
        onNotify('Browser session stopped.', 'info');
      } else if (action === 'manual') {
        onNotify('Manual Takeover enabled. Click directly on the browser viewport to interact.', 'info');
      } else if (action === 'continue' || action === 'resume') {
        onNotify('Automation control resumed.', 'success');
      } else if (action === 'screenshot') {
        onNotify('Screenshot captured.', 'success');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Browser command failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleViewportClick = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!sessionId || status !== 'manual' || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const targetX = relX * 1200;
    const targetY = relY * 780;
    try {
      await sendManualInputServer(sessionId, { type: 'click', x: targetX, y: targetY });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Manual click failed', 'error');
    }
  };

  const handleManualTypeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId || !manualText.trim()) return;
    try {
      await sendManualInputServer(sessionId, { type: 'type', text: manualText });
      setManualText('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Manual typing failed', 'error');
    }
  };

  const handleManualKey = async (key: string) => {
    if (!sessionId) return;
    try {
      await sendManualInputServer(sessionId, { type: 'key', key });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Key press failed', 'error');
    }
  };

  const statusLabel =
    status === 'active'
      ? 'Running'
      : status === 'manual'
        ? 'Manual Takeover'
        : status === 'paused'
          ? 'Paused'
          : status === 'closed'
            ? 'Closed'
            : 'Idle';

  const statusColor =
    status === 'active'
      ? 'text-blue-600 dark:text-blue-400'
      : status === 'manual'
        ? 'text-amber-600 dark:text-amber-400'
        : status === 'paused'
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#0E1729] border-l border-slate-200/80 dark:border-slate-800/80">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 glass-header">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-900 dark:text-white">Live Browser</span>
            <span aria-hidden="true">·</span>
            <span className={`font-medium ${statusColor}`}>{statusLabel}</span>
            {wsState === 'connected' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {runtimeMode === 'remote_cdp' ? 'Chrome CDP' : 'Cloud Chromium'}
                </span>
              </>
            )}
            {wsState === 'reconnecting' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-600 dark:text-amber-400">Reconnecting...</span>
              </>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{pageTitle}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              title={expanded ? 'Restore Split View' : 'Expand Browser Panel'}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {/* URL Navigation & Controls */}
      <div className="px-3.5 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 space-y-2.5 bg-slate-50/70 dark:bg-[#0A1222]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (sessionId) {
              void handleControl('navigate', { url: urlInput });
            } else {
              void handleLaunchSession(urlInput);
            }
          }}
          className="flex items-center gap-1.5"
        >
          <button
            type="button"
            disabled={!sessionId || busy}
            onClick={() => void handleControl('back')}
            title="Back"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!sessionId || busy}
            onClick={() => void handleControl('forward')}
            title="Forward"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <div className="relative flex-1 min-w-0">
            <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://admissions.university.edu"
              className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0E1729] border border-slate-200 dark:border-slate-700/90 rounded-lg text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
            />
          </div>
          <button
            type="submit"
            disabled={busy || !urlInput.trim()}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {sessionId ? 'Go' : 'Open Live'}
          </button>
        </form>

        {/* Browser Runtime Selector & Session Control Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {!sessionId ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Runtime:</span>
                <select
                  aria-label="Live Browser Runtime"
                  value={selectedCdpUrl}
                  onChange={(e) => onSelectCdpUrl?.(e.target.value)}
                  className="text-xs bg-white dark:bg-[#0E1729] border border-slate-200 dark:border-slate-700/90 rounded-lg px-2.5 py-1 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                >
                  <option value="">Built-in Cloud Chromium</option>
                  {cdpIntegrations.map((c) => (
                    <option key={c.id} value={c.endpointUrl}>
                      Chrome CDP: {c.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                {status === 'paused' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleControl('resume')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" />
                    Resume
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleControl('pause')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                  >
                    <Pause className="w-3 h-3" />
                    Pause
                  </button>
                )}

                {status === 'manual' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleControl('continue')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" />
                    Continue Automation
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleControl('manual')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap"
                  >
                    <Hand className="w-3 h-3" />
                    Manual Takeover
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleControl('screenshot')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  <Camera className="w-3 h-3" />
                  Capture
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleControl('stop')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap"
                >
                  <Square className="w-3 h-3" />
                  Stop
                </button>
              </>
            )}
          </div>
        </div>

        {/* Browser Tabs Strip */}
        {tabs.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pt-0.5">
            {tabs.map((tab) => (
              <button
                key={tab.index}
                type="button"
                onClick={() => void handleControl('switch_tab', { tabIndex: tab.index })}
                className={`px-2.5 py-1 text-xs rounded-lg truncate max-w-[160px] transition-colors ${
                  tab.active
                    ? 'bg-blue-600 text-white font-medium'
                    : 'bg-white dark:bg-[#0E1729] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {tab.title || `Tab ${tab.index + 1}`}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Active Task Progress Bar */}
      {activeWorkflow && (
        <div className="px-4 py-2 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/50 dark:bg-[#0B1426] flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0 truncate">
            <span className="text-slate-500 dark:text-slate-400">Active Task: </span>
            <span className="font-medium text-slate-900 dark:text-slate-100">{activeWorkflow.title}</span>
          </div>
          <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0">
            {activeWorkflow.state.replace(/_/g, ' ')}
          </span>
        </div>
      )}

      {/* Real Playwright Viewport Canvas */}
      <div className="flex-1 min-h-[260px] bg-slate-100/80 dark:bg-[#060C17] relative overflow-auto flex items-center justify-center p-4">
        {frameSrc ? (
          <div className="w-full max-w-full">
            {status === 'manual' && (
              <div className="mb-2.5 px-3.5 py-2 text-xs bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-xl">
                Manual Takeover active — click anywhere on the webpage below to focus or interact, or type using the bar below.
              </div>
            )}
            <img
              ref={imgRef}
              src={frameSrc}
              alt="Live Playwright browser session viewport"
              onClick={handleViewportClick}
              className={`w-full h-auto rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white shadow-md ${
                status === 'manual' ? 'cursor-crosshair ring-2 ring-amber-500/70' : ''
              }`}
            />
          </div>
        ) : (
          <div className="text-center max-w-sm space-y-4 p-6">
            <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#0E1729] border border-slate-200/90 dark:border-slate-800 shadow-xs flex items-center justify-center mx-auto text-blue-600 dark:text-blue-400">
              <Globe className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Real-Time Browser Viewport</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Enter any public <span className="font-mono text-slate-700 dark:text-slate-300">https://</span> university portal URL above and click <strong>Open Live</strong>, or launch a task from the command centre.
              </p>
            </div>
            {currentUrl && (
              <p className="text-[11px] font-mono text-slate-400 truncate">Last URL: {currentUrl}</p>
            )}
          </div>
        )}
      </div>

      {/* Manual Takeover Keyboard Input Bar */}
      {sessionId && status === 'manual' && (
        <form
          onSubmit={handleManualTypeSubmit}
          className="px-3.5 py-2.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-amber-50/70 dark:bg-amber-950/30 flex items-center gap-1.5"
        >
          <input
            type="text"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder="Type into focused browser input..."
            className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-[#0E1729] border border-amber-300 dark:border-amber-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none"
          />
          <button
            type="submit"
            className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg whitespace-nowrap inline-flex items-center gap-1"
          >
            <Send className="w-3 h-3" />
            Type
          </button>
          <button
            type="button"
            onClick={() => void handleManualKey('Enter')}
            className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            Enter
          </button>
          <button
            type="button"
            onClick={() => void handleManualKey('Tab')}
            className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            Tab
          </button>
          <button
            type="button"
            onClick={() => void sendManualInputServer(sessionId, { type: 'scroll', deltaY: 360 })}
            className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            Scroll
          </button>
        </form>
      )}

      {/* Recent Live Browser Actions Collapsible Drawer */}
      <div className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0E1729]">
        <button
          type="button"
          onClick={() => setShowActions((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
        >
          <span>Recent Browser Actions ({actions.length})</span>
          {showActions ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
        {showActions && (
          <div className="max-h-36 overflow-y-auto px-4 pb-3 space-y-1.5">
            {actions.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">No browser tool actions executed yet.</p>
            ) : (
              actions.map((act, idx) => (
                <div
                  key={`${act.timestamp}_${idx}`}
                  className="flex items-start justify-between gap-2 text-xs py-1.5 border-b border-slate-100 dark:border-slate-800/70 last:border-b-0"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 mr-1.5">
                      {act.toolName}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300 break-words">{act.summary}</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                    {new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
