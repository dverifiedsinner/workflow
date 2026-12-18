import React, { useEffect, useMemo, useState } from 'react';
import { Globe, MonitorPlay, Play, RefreshCw, Search, Square } from 'lucide-react';
import {
  apiFetch,
  controlBrowserServer,
  formatTimestamp,
  startBrowserSessionServer,
  upsertBrowserSessionRecord,
} from '../lib/flowDb';
import type { ActivityLogRecord, BrowserSessionRecord, StudentRecord } from '../types/flow';

interface LiveServerSession {
  sessionId: string;
  workflowId: string;
  studentId: string;
  currentUrl: string;
  pageTitle: string;
  status: string;
  runtimeMode?: 'cloud_chromium' | 'remote_cdp';
  downloadCount: number;
  lastActivityAt: string;
}

interface BrowserSessionsViewProps {
  uid: string;
  storedSessions: BrowserSessionRecord[];
  onAttachSession: (sessionId: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function BrowserSessionsView({
  uid,
  storedSessions,
  onAttachSession,
  onRefresh,
  onNotify,
}: BrowserSessionsViewProps) {
  const [liveSessions, setLiveSessions] = useState<LiveServerSession[]>([]);
  const [launchUrl, setLaunchUrl] = useState('');
  const [loading, setLoading] = useState(false);

  const loadLive = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ sessions: LiveServerSession[] }>('/api/browser/sessions');
      setLiveSessions(res.sessions || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to fetch active browser sessions.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLive();
  }, []);

  const handleLaunchNew = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUrl = launchUrl.trim();
    if (!targetUrl) {
      onNotify('Enter a public https:// portal URL to open a live browser session.', 'error');
      return;
    }
    setLoading(true);
    try {
      const created = await startBrowserSessionServer({ initialUrl: targetUrl });
      await upsertBrowserSessionRecord(
        uid,
        created.sessionId,
        { currentUrl: created.url, pageTitle: created.title, status: 'active' },
        true
      );
      setLaunchUrl('');
      await loadLive();
      await onRefresh();
      onAttachSession(created.sessionId);
      onNotify('Started live Chromium browser session.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to launch live session.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleStop = async (sessionId: string) => {
    try {
      await controlBrowserServer(sessionId, 'stop');
      await upsertBrowserSessionRecord(uid, sessionId, { status: 'closed' });
      await loadLive();
      await onRefresh();
      onNotify('Stopped browser session.', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to stop session.', 'error');
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Browser Sessions</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Live Playwright Chromium and Chrome CDP sessions running in real time, plus session audit history.
          </p>
        </div>
        <form onSubmit={handleLaunchNew} className="flex flex-wrap items-center gap-2">
          <input
            type="url"
            value={launchUrl}
            onChange={(e) => setLaunchUrl(e.target.value)}
            placeholder="https://admissions.university.edu"
            className="w-64 sm:w-72 px-3.5 py-2.5 text-xs font-mono bg-white dark:bg-[#0E1729] border border-slate-200/90 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl shadow-xs whitespace-nowrap transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            Launch Live Session
          </button>
          <button
            type="button"
            onClick={() => void loadLive()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0E1729] border border-slate-200/90 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-xl shadow-xs whitespace-nowrap transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </form>
      </div>

      {/* Live Backend Sessions */}
      <div className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 text-xs font-semibold text-slate-900 dark:text-white bg-slate-50/70 dark:bg-slate-900/40 tabular-nums">
          Live Playwright Sessions ({liveSessions.length})
        </div>
        {liveSessions.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-center mx-auto">
              <MonitorPlay className="w-5 h-5 text-slate-400" />
            </div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">No running browser contexts</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Enter a public https:// portal URL above or run a live task in the AI Workspace to launch an isolated session.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {liveSessions.map((s) => (
              <div
                key={s.sessionId}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <MonitorPlay className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-white">{s.pageTitle || 'Active Page'}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="text-blue-600 dark:text-blue-400 font-medium">
                      {s.runtimeMode === 'remote_cdp' ? 'Chrome CDP' : 'Cloud Chromium'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-mono text-slate-500">{s.sessionId}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                    {s.currentUrl}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAttachSession(s.sessionId)}
                    className="px-3.5 py-1.5 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs whitespace-nowrap transition-colors"
                  >
                    Inspect Live
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStop(s.sessionId)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/45 border border-red-200/70 dark:border-red-900/60 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-xl whitespace-nowrap transition-colors"
                  >
                    <Square className="w-3 h-3" />
                    Terminate
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Historical Sessions Table */}
      <div className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 text-xs font-semibold text-slate-900 dark:text-white bg-slate-50/70 dark:bg-slate-900/40 tabular-nums">
          Session Audit Records ({storedSessions.length})
        </div>
        {storedSessions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No session history recorded yet.</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200/80 dark:border-slate-800/80 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-5 py-3 font-semibold">Session ID</th>
                <th className="px-4 py-3 font-semibold">Last URL</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {storedSessions.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                  <td className="px-5 py-3 font-mono text-slate-800 dark:text-slate-200">{s.id}</td>
                  <td className="px-4 py-3 font-mono text-slate-500 truncate max-w-[320px]">{s.currentUrl || '—'}</td>
                  <td className="px-4 py-3 capitalize text-slate-700 dark:text-slate-300">{s.status}</td>
                  <td className="px-5 py-3 font-mono tabular-nums text-slate-500">{formatTimestamp(s.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

interface ActivityLogsViewProps {
  logs: ActivityLogRecord[];
  students: StudentRecord[];
}

export function ActivityLogsView({ logs, students }: ActivityLogsViewProps) {
  const [search, setSearch] = useState('');

  const studentName = (sid?: string) => students.find((s) => s.id === sid)?.fullName || '—';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.result.toLowerCase().includes(q) ||
        (l.website || '').toLowerCase().includes(q) ||
        (l.workflowStatus || '').toLowerCase().includes(q) ||
        studentName(l.studentId).toLowerCase().includes(q)
    );
  }, [logs, search, students]);

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Activity &amp; Audit Logs</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Immutable operational trail of every browser action, approval decision, and file download. Passwords and tokens are never logged.
        </p>
      </div>

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter audit logs by action, website, or student..."
          className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white dark:bg-[#0E1729] border border-slate-200/90 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
        />
      </div>

      <div className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-center mx-auto">
              <Globe className="w-5 h-5 text-slate-400" />
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">No matching audit log entries</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Recorded portal navigation, approvals, and downloads will appear here automatically.
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200/80 dark:border-slate-800/80 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Timestamp</th>
                <th className="px-4 py-3.5 font-semibold">Action &amp; Result</th>
                <th className="px-4 py-3.5 font-semibold">Student</th>
                <th className="px-4 py-3.5 font-semibold">Website</th>
                <th className="px-5 py-3.5 font-semibold">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                  <td className="px-5 py-3.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {formatTimestamp(log.createdAt)}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-semibold text-slate-900 dark:text-white">{log.action}</div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5 max-w-md break-words">{log.result}</div>
                    {log.downloadedFile && (
                      <div className="text-emerald-700 dark:text-emerald-400 font-mono text-[11px] mt-0.5">
                        File: {log.downloadedFile}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {studentName(log.studentId)}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-slate-500 max-w-[200px] truncate">{log.website || '—'}</td>
                  <td className="px-5 py-3.5 font-mono text-[11px] font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                    {log.workflowStatus.replace(/_/g, ' ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
