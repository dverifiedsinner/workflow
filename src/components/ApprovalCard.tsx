import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, ShieldAlert } from 'lucide-react';
import type { ApprovalRecord } from '../types/flow';

interface ApprovalCardProps {
  approval: ApprovalRecord;
  busy: boolean;
  onDecide: (approval: ApprovalRecord, decision: string, note?: string) => void;
  onPreviewScreenshot?: (url: string, title: string) => void;
}

export function ApprovalCard({ approval, busy, onDecide, onPreviewScreenshot }: ApprovalCardProps) {
  const [note, setNote] = useState('');
  const [showPreview, setShowPreview] = useState(approval.approvalType === 'application_ready');

  const isPending = approval.status === 'pending';
  const options =
    approval.options && approval.options.length > 0
      ? approval.options
      : ['Approve and Submit', 'Edit Information', 'Cancel'];

  const needsTextInput =
    isPending &&
    (approval.approvalType === 'missing_info' ||
      approval.approvalType === 'conflict' ||
      approval.approvalType === 'application_ready');

  const summaryEntries = approval.previewSummary ? Object.entries(approval.previewSummary) : [];

  return (
    <div className="mt-3.5 rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/25 p-4 space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {isPending ? (
            <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 mt-0.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
              <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm">{approval.title}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{approval.status}</span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">{approval.description}</p>
          </div>
        </div>

        {approval.screenshotUrl && onPreviewScreenshot && (
          <button
            type="button"
            onClick={() => onPreviewScreenshot(approval.screenshotUrl!, `${approval.title}.png`)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0E1729] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 whitespace-nowrap transition-colors"
          >
            <Eye className="w-3.5 h-3.5" />
            Page Capture
          </button>
        )}
      </div>

      {/* Live Application / Page Data Preview Table */}
      {summaryEntries.length > 0 && (
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-[#0E1729] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between"
          >
            <span>Verified Portal Preview ({summaryEntries.length} fields)</span>
            <span className="text-blue-600 dark:text-blue-400 font-semibold">{showPreview ? 'Hide' : 'Show'}</span>
          </button>
          {showPreview && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-56 overflow-y-auto">
              {summaryEntries.map(([k, v]) => (
                <div key={k} className="grid grid-cols-3 gap-2 px-3.5 py-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium truncate">{k}</span>
                  <span className="col-span-2 text-slate-900 dark:text-slate-100 break-words font-mono text-[11px]">{v}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isPending ? (
        <div className="space-y-3 pt-0.5">
          {needsTextInput && (
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                approval.approvalType === 'missing_info'
                  ? 'Enter the missing information here before clicking Provide Information...'
                  : 'Optional correction or instruction for FLOW...'
              }
              className="w-full px-3 py-2 text-xs bg-white dark:bg-[#091122] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          )}

          <div className="flex flex-wrap items-center gap-2">
            {options.map((opt, idx) => {
              const isCancel = /cancel|stop|no/i.test(opt);
              const isPrimary = idx === 0 || /approve|submit|yes|continue|provide/i.test(opt);
              const cls = isCancel
                ? 'text-red-700 dark:text-red-300 bg-white dark:bg-[#0E1729] border border-red-200 dark:border-red-900/80 hover:bg-red-50 dark:hover:bg-red-950/40'
                : isPrimary
                  ? 'text-white bg-blue-600 hover:bg-blue-700 border border-blue-600 shadow-xs'
                  : 'text-slate-800 dark:text-slate-200 bg-white dark:bg-[#0E1729] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800';

              return (
                <button
                  key={opt}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (/review application/i.test(opt)) {
                      setShowPreview(true);
                      if (approval.screenshotUrl && onPreviewScreenshot) {
                        onPreviewScreenshot(approval.screenshotUrl, `${approval.title}.png`);
                      }
                      return;
                    }
                    onDecide(approval, opt, note.trim() || undefined);
                  }}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 ${cls}`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 pt-1">
          <AlertCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>
            Decision recorded: <strong className="text-slate-900 dark:text-slate-100">{approval.decision}</strong>
            {approval.decisionNote ? ` — "${approval.decisionNote}"` : ''}
          </span>
        </div>
      )}
    </div>
  );
}
