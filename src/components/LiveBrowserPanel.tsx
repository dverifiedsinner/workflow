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
import type { WorkflowRecord } from '../types/flow';

interface LiveBrowserPanelProps {
  sessionId: string | null;
  activeWorkflow: WorkflowRecord | null;
  onSessionStarted: (sessionId: string, url: string, title: string) => void;
  onSessionStopped: () => void;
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
  cdpUrl?: string;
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
  onDownloadDetected,
  onNotify,
  allowedDomains,
  cdpUrl,
  expanded,
  onToggleExpand,
}: LiveBrowserPanelProps) {
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState<string>('');
  const [urlInput, setUrlInput] = useState<string>('/sandbox-portal');
  const [pageTitle, setPageTitle] = useState<string>('No active browser session');
  const [status, setStatus] = useState<string>('idle');
  const [tabs, setTabs] = useState<TabEntry[]>([]);
  const [actions, setActions] = useState<ActionEntry[]>([]);
  const [manualText, setManualText] = useState('');
  const [busy, setBusy] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [showActions, setShowActions] = useState(true);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!sessionId) {
      setFrameSrc(null);
      setStatus('idle');
      setWsConnected(false);
      setTabs([]);
      return;
    }

    let ws: WebSocket | null = null;
    let cancelled = false;

    const connect = async () => {
      try {
        const token = await getAuthToken();
        if (cancelled) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${proto}//${window.location.host}/ws/browser?sessionId=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(token)}`;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (!cancelled) setWsConnected(true);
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
            }
            if (msg.title) setPageTitle(msg.title);
            if (msg.status) setStatus(msg.status);
            if (msg.tabs) setTabs(msg.tabs);
            if (msg.action) {
              setActions((prev) => [msg.action!, ...prev].slice(0, 25));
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
          if (!cancelled) setWsConnected(false);
        };
      } catch {
        if (!cancelled) setWsConnected(false);
      }
    };

    void connect();
    return () => {
      cancelled = true;
      if (ws) ws.close();
    };
  }, [sessionId]);

  const handleLaunchSession = async (targetUrl?: string) => {
    setBusy(true);
    try {
      const urlToOpen = (targetUrl ?? urlInput).trim() || '/sandbox-portal';
      const created = await startBrowserSessionServer({
        workflowId: activeWorkflow?.id,
        studentId: activeWorkflow?.studentId,
        initialUrl: urlToOpen,
        allowedDomains,
        cdpUrl,
      });
      setStatus(created.status);
      setCurrentUrl(created.url);
      setUrlInput(created.url);
      setPageTitle(created.title);
      onSessionStarted(created.sessionId, created.url, created.title);
      onNotify(`Live browser connected to ${created.title || created.url}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to start browser session', 'error');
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
      }
      if (res.title) setPageTitle(res.title);
      if (action === 'stop' || action === 'close') {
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
    <div className="flex flex-col h-full bg-white dark:bg-[#0F1B33] border-l border-slate-200 dark:border-slate-800">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-900 dark:text-slate-100">Live Browser Workspace</span>
            <span aria-hidden="true">·</span>
            <span className={`font-medium ${statusColor}`}>{statusLabel}</span>
            {wsConnected && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-600 dark:text-emerald-400">Live Stream</span>
              </>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{pageTitle}</p>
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
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 bg-slate-50/70 dark:bg-[#0B1529]">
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
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!sessionId || busy}
            onClick={() => void handleControl('forward')}
            title="Forward"
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <div className="relative flex-1 min-w-0">
            <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Enter university portal URL or /sandbox-portal"
              className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0F1B33] border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {sessionId ? 'Go' : 'Open'}
          </button>
        </form>

        {/* Session Control Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {!sessionId ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLaunchSession('/sandbox-portal')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              Launch University Sandbox Portal
            </button>
          ) : (
            <>
              {status === 'paused' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleControl('resume')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-md hover:bg-emerald-100 transition-colors whitespace-nowrap"
                >
                  <Play className="w-3 h-3" />
                  Resume
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleControl('pause')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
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
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
                >
                  <Play className="w-3 h-3" />
                  Continue Automation
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleControl('manual')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md hover:bg-amber-100 transition-colors whitespace-nowrap"
                >
                  <Hand className="w-3 h-3" />
                  Manual Takeover
                </button>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleControl('screenshot')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                <Camera className="w-3 h-3" />
                Capture
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleControl('stop')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md hover:bg-red-100 transition-colors whitespace-nowrap"
              >
                <Square className="w-3 h-3" />
                Stop
              </button>
            </>
          )}
        </div>

        {/* Browser Tabs Strip */}
        {tabs.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto pt-1">
            {tabs.map((tab) => (
              <button
                key={tab.index}
                type="button"
                onClick={() => void handleControl('switch_tab', { tabIndex: tab.index })}
                className={`px-2.5 py-1 text-xs rounded-md truncate max-w-[160px] transition-colors ${
                  tab.active
                    ? 'bg-blue-700 text-white font-medium'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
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
        <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-[#0D172B] flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0 truncate">
            <span className="text-slate-500 dark:text-slate-400">Active Task: </span>
            <span className="font-medium text-slate-900 dark:text-slate-100">{activeWorkflow.title}</span>
          </div>
          <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 whitespace-nowrap shrink-0">
            {activeWorkflow.state.replace(/_/g, ' ')}
          </span>
        </div>
      )}

      {/* Real Playwright Viewport Canvas */}
      <div className="flex-1 min-h-[260px] bg-slate-100 dark:bg-[#070E1B] relative overflow-auto flex items-center justify-center p-3">
        {frameSrc ? (
          <div className="w-full max-w-full">
            {status === 'manual' && (
              <div className="mb-2 px-3 py-1.5 text-xs bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-md">
                Manual Takeover active — click anywhere on the webpage below to focus/click, or use the keyboard bar below.
              </div>
            )}
            <img
              ref={imgRef}
              src={frameSrc}
              alt="Live Playwright browser session viewport"
              onClick={handleViewportClick}
              className={`w-full h-auto rounded-lg border border-slate-300 dark:border-slate-700 bg-white shadow-sm ${
                status === 'manual' ? 'cursor-crosshair ring-2 ring-amber-500/70' : ''
              }`}
            />
          </div>
        ) : (
          <div className="text-center max-w-xs space-y-3 p-6">
            <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-600 dark:text-slate-300">
              <Globe className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Real Browser Engine Ready</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Send a task with a university URL in the chat, or open the built-in University Sandbox Portal to observe Playwright live.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLaunchSession('/sandbox-portal')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
            >
              {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Open Sandbox University Portal
            </button>
          </div>
        )}
      </div>

      {/* Manual Takeover Keyboard Input Bar */}
      {sessionId && status === 'manual' && (
        <form
          onSubmit={handleManualTypeSubmit}
          className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-amber-50/60 dark:bg-amber-950/30 flex items-center gap-1.5"
        >
          <input
            type="text"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder="Type into focused browser input..."
            className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0F1B33] border border-amber-300 dark:border-amber-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none"
          />
          <button
            type="submit"
            className="px-2.5 py-1.5 text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-md whitespace-nowrap inline-flex items-center gap-1"
          >
            <Send className="w-3 h-3" />
            Type
          </button>
          <button
            type="button"
            onClick={() => void handleManualKey('Enter')}
            className="px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md"
          >
            Enter
          </button>
          <button
            type="button"
            onClick={() => void handleManualKey('Tab')}
            className="px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md"
          >
            Tab
          </button>
          <button
            type="button"
            onClick={() => void sendManualInputServer(sessionId, { type: 'scroll', deltaY: 360 })}
            className="px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md"
          >
            Scroll
          </button>
        </form>
      )}

      {/* Recent Live Browser Actions Collapsible Drawer */}
      <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1B33]">
        <button
          type="button"
          onClick={() => setShowActions((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60"
        >
          <span>Recent Browser Actions ({actions.length})</span>
          {showActions ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
        {showActions && (
          <div className="max-h-36 overflow-y-auto px-4 pb-2.5 space-y-1.5">
            {actions.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">No browser tool actions executed yet.</p>
            ) : (
              actions.map((act, idx) => (
                <div
                  key={`${act.timestamp}_${idx}`}
                  className="flex items-start justify-between gap-2 text-xs py-1 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 mr-1.5">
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
