import React from 'react';
import { ArrowUpRight, CheckCircle2, Clock, FileCheck, Plus, ShieldAlert } from 'lucide-react';
import { formatTimestamp } from '../lib/flowDb';
import type {
  ActivityLogRecord,
  ApprovalRecord,
  InvoiceRecord,
  NavSection,
  StudentRecord,
  WorkflowRecord,
} from '../types/flow';

interface DashboardViewProps {
  students: StudentRecord[];
  workflows: WorkflowRecord[];
  invoices: InvoiceRecord[];
  approvals: ApprovalRecord[];
  activityLogs: ActivityLogRecord[];
  onNavigate: (section: NavSection) => void;
  onResumeWorkflow: (wf: WorkflowRecord) => void;
  onStartNewTask: () => void;
}

export function DashboardView({
  students,
  workflows,
  invoices,
  approvals,
  activityLogs,
  onNavigate,
  onResumeWorkflow,
  onStartNewTask,
}: DashboardViewProps) {
  const activeStates = new Set([
    'understanding_request',
    'planning',
    'collecting_information',
    'extracting_documents',
    'opening_website',
    'navigating',
    'authentication_required',
    'filling_form',
    'validating_information',
    'awaiting_user_input',
    'awaiting_approval',
    'submitting',
    'verifying_submission',
    'generating_invoice',
    'downloading_file',
    'paused',
  ]);

  const activeTasksCount = workflows.filter((w) => activeStates.has(w.state)).length;
  const completedCount = workflows.filter((w) => w.state === 'completed').length;
  const failedCount = workflows.filter((w) => w.state === 'failed').length;
  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const pendingAppsCount =
    workflows.filter((w) => w.state === 'awaiting_approval' || w.state === 'awaiting_user_input').length;

  const kpis = [
    { label: 'Students Processed', value: students.length, detail: 'Isolated dossiers', tone: 'text-slate-900 dark:text-white' },
    { label: 'Active Tasks', value: activeTasksCount, detail: 'In-progress & paused', tone: 'text-blue-600 dark:text-blue-400' },
    { label: 'Completed Workflows', value: completedCount, detail: 'Verified completions', tone: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Pending Decisions', value: pendingAppsCount, detail: `${pendingApprovals.length} awaiting approval`, tone: pendingApprovals.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white' },
    { label: 'Invoices Retrieved', value: invoices.length, detail: 'Verified portal PDFs', tone: 'text-slate-900 dark:text-white' },
    { label: 'Failed Tasks', value: failedCount, detail: 'Requires review', tone: failedCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white' },
  ];

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Operations Overview</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Real-time administrative workload, student processing metrics, and verified portal outputs.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNewTask}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New AI Task
        </button>
      </div>

      {/* 6-Metric Hairline Stat Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs divide-y md:divide-y-0 md:divide-x divide-slate-200/80 dark:divide-slate-800/80 overflow-hidden">
        {kpis.map((item) => (
          <div key={item.label} className="p-4 lg:p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">{item.label}</div>
            <div className={`text-2xl font-bold font-mono tabular-nums tracking-tight ${item.tone}`}>
              {item.value}
            </div>
            <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">{item.detail}</div>
          </div>
        ))}
      </div>

      {/* Pending Approvals & Active Activity Feed */}
      <div className="grid lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Awaiting Human Decision</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {pendingApprovals.length} {pendingApprovals.length === 1 ? 'item' : 'items'} requiring sign-off
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('active_workflows')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              View Workflows
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 flex-1">
            {pendingApprovals.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-900/60 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">All clear — no pending approvals</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                  Irreversible submissions, missing portal fields, and data conflicts will pause and surface here for review.
                </p>
              </div>
            ) : (
              pendingApprovals.slice(0, 5).map((apr) => {
                const wf = workflows.find((w) => w.id === apr.workflowId);
                return (
                  <div
                    key={apr.id}
                    className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{apr.title}</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                        {apr.description}
                      </p>
                    </div>
                    {wf && (
                      <button
                        type="button"
                        onClick={() => onResumeWorkflow(wf)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs whitespace-nowrap shrink-0 transition-colors"
                      >
                        Review
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Recent Activity Audit Feed */}
        <section className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent Operational Activity</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Latest audited actions and downloads
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('activity_logs')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              Audit Logs
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 flex-1">
            {activityLogs.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-center mx-auto">
                  <Clock className="w-5 h-5 text-slate-400" />
                </div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">No recorded operations yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                  Launch a workflow in the AI Workspace to see audited portal actions and verified downloads here.
                </p>
              </div>
            ) : (
              activityLogs.slice(0, 6).map((log) => (
                <div
                  key={log.id}
                  className="px-5 py-3.5 flex items-start justify-between gap-3 text-xs hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{log.action}</div>
                    <div className="text-slate-500 dark:text-slate-400 truncate mt-0.5">{log.result}</div>
                    {log.downloadedFile && (
                      <div className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-mono text-[11px] mt-1">
                        <FileCheck className="w-3 h-3 shrink-0" />
                        <span className="truncate">{log.downloadedFile}</span>
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatTimestamp(log.createdAt)}
                    </div>
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 capitalize mt-0.5">
                      {log.workflowStatus.replace(/_/g, ' ')}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
