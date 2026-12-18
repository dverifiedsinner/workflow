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
    <div className="p-6 max-w-6xl mx-auto space-y-6">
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
            className="w-64 px-3 py-2 text-xs font-mono bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            Launch Live Session
          </button>
          <button
            type="button"
            onClick={() => void loadLive()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </form>
      </div>

      {/* Live Backend Sessions */}
      <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white">
          Live Playwright Sessions ({liveSessions.length})
        </div>
        {liveSessions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No running browser contexts right now. Enter a public https:// portal URL above or run a live task in the AI Workspace.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {liveSessions.map((s) => (
              <div key={s.sessionId} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <MonitorPlay className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-white">{s.pageTitle || 'Active Page'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-blue-700 dark:text-blue-400 font-medium">
                      {s.runtimeMode === 'remote_cdp' ? 'Chrome CDP' : 'Cloud Chromium'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-500">{s.sessionId}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {s.currentUrl}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAttachSession(s.sessionId)}
                    className="px-3 py-1.5 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                  >
                    Inspect Live
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStop(s.sessionId)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 rounded-lg whitespace-nowrap"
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
      <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white">
          Session Audit Records ({storedSessions.length})
        </div>
        {storedSessions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No session history recorded yet.</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Session ID</th>
                <th className="px-4 py-2.5 font-medium">Last URL</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {storedSessions.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-2.5 font-mono text-slate-800 dark:text-slate-200">{s.id}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-500 truncate max-w-[320px]">{s.currentUrl || '—'}</td>
                  <td className="px-4 py-2.5 capitalize text-slate-700 dark:text-slate-300">{s.status}</td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">{formatTimestamp(s.updatedAt)}</td>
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
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Activity &amp; Audit Logs</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Immutable operational trail of every browser action, approval decision, and file download. Passwords and tokens are never logged.
        </p>
      </div>

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter audit logs by action, website, or student..."
          className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
        />
      </div>

      <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            <Globe className="w-7 h-7 text-slate-400 mx-auto mb-2" />
            No matching audit log entries.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Timestamp</th>
                <th className="px-4 py-3 font-medium">Action &amp; Result</th>
                <th className="px-4 py-3 font-medium">Student</th>
                <th className="px-4 py-3 font-medium">Website</th>
                <th className="px-4 py-3 font-medium">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {formatTimestamp(log.createdAt)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-white">{log.action}</div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5 max-w-md break-words">{log.result}</div>
                    {log.downloadedFile && (
                      <div className="text-emerald-700 dark:text-emerald-400 font-mono text-[11px] mt-0.5">
                        File: {log.downloadedFile}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {studentName(log.studentId)}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-500 max-w-[200px] truncate">{log.website || '—'}</td>
                  <td className="px-4 py-3 font-mono text-[11px] text-blue-700 dark:text-blue-400 whitespace-nowrap">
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
