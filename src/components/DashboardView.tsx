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
    { label: 'Students Processed', value: students.length, detail: 'Isolated student records' },
    { label: 'Active Tasks', value: activeTasksCount, detail: 'In-progress & paused' },
    { label: 'Completed Workflows', value: completedCount, detail: 'Verified completions' },
    { label: 'Pending Applications', value: pendingAppsCount, detail: `${pendingApprovals.length} awaiting approval` },
    { label: 'Invoices Generated', value: invoices.length, detail: 'Verified PDFs retrieved' },
    { label: 'Failed Tasks', value: failedCount, detail: 'Requires review' },
  ];

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-8">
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
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          New AI Task
        </button>
      </div>

      {/* 6-Metric Hairline Stat Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
        {kpis.map((item) => (
          <div key={item.label} className="p-4 space-y-1">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{item.label}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">{item.value}</div>
            <div className="text-[11px] text-slate-400 dark:text-slate-500">{item.detail}</div>
          </div>
        ))}
      </div>

      {/* Pending Approvals & Active Workflows */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Awaiting Human Decision</h2>
            <button
              type="button"
              onClick={() => onNavigate('active_workflows')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
            >
              View Workflows
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {pendingApprovals.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">No pending approvals</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Irreversible submissions, missing fields, and conflicts will surface here for sign-off.
                </p>
              </div>
            ) : (
              pendingApprovals.slice(0, 5).map((apr) => {
                const wf = workflows.find((w) => w.id === apr.workflowId);
                return (
                  <div key={apr.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{apr.title}</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{apr.description}</p>
                    </div>
                    {wf && (
                      <button
                        type="button"
                        onClick={() => onResumeWorkflow(wf)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
                      >
                        Review
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Recent Activity Audit Feed */}
        <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent Operational Activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('activity_logs')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
            >
              Audit Logs
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {activityLogs.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <Clock className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">No recorded operations yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Launch a workflow in the AI Workspace to see audited actions and portal downloads here.
                </p>
              </div>
            ) : (
              activityLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="px-5 py-3 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{log.action}</div>
                    <div className="text-slate-500 dark:text-slate-400 truncate mt-0.5">{log.result}</div>
                    {log.downloadedFile && (
                      <div className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 mt-0.5">
                        <FileCheck className="w-3 h-3" />
                        <span>{log.downloadedFile}</span>
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatTimestamp(log.createdAt)}
                    </div>
                    <div className="text-[11px] text-slate-400 capitalize mt-0.5">{log.workflowStatus.replace(/_/g, ' ')}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
