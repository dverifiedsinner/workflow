import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Circle,
  Play,
  SkipForward,
  Workflow as WorkflowIcon,
} from 'lucide-react';
import { formatTimestamp, updateWorkflow } from '../lib/flowDb';
import {
  DEFAULT_UNIVERSITY_STAGES,
  type StudentRecord,
  type WorkflowRecord,
  type WorkflowStepRecord,
} from '../types/flow';

interface WorkflowsViewProps {
  mode: 'active' | 'history';
  workflows: WorkflowRecord[];
  workflowSteps: WorkflowStepRecord[];
  students: StudentRecord[];
  onResumeWorkflow: (wf: WorkflowRecord) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const TERMINAL_STATES = new Set(['completed', 'failed', 'cancelled']);

function workflowStateTone(state: string): string {
  if (state === 'completed') return 'text-emerald-600 dark:text-emerald-400';
  if (state === 'failed' || state === 'cancelled') return 'text-red-600 dark:text-red-400';
  if (state === 'awaiting_approval' || state === 'awaiting_user_input' || state === 'paused') {
    return 'text-amber-600 dark:text-amber-400';
  }
  return 'text-blue-600 dark:text-blue-400';
}

export function WorkflowsView({
  mode,
  workflows,
  workflowSteps,
  students,
  onResumeWorkflow,
  onRefresh,
  onNotify,
}: WorkflowsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const visibleWorkflows = useMemo(() => {
    return workflows.filter((w) => (mode === 'active' ? !TERMINAL_STATES.has(w.state) : TERMINAL_STATES.has(w.state)));
  }, [workflows, mode]);

  const selected = useMemo(
    () => visibleWorkflows.find((w) => w.id === selectedId) || visibleWorkflows[0] || null,
    [visibleWorkflows, selectedId]
  );

  const selectedSteps = useMemo(
    () => (selected ? workflowSteps.filter((st) => st.workflowId === selected.id) : []),
    [selected, workflowSteps]
  );

  const studentName = (studentId?: string) =>
    students.find((s) => s.id === studentId)?.fullName || 'Unassigned Student';

  const handleToggleStageComplete = async (wf: WorkflowRecord, stage: string) => {
    const current = new Set(wf.completedStages || []);
    if (current.has(stage)) current.delete(stage);
    else current.add(stage);
    try {
      await updateWorkflow(wf.id, { completedStages: Array.from(current) });
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update stage.', 'error');
    }
  };

  const handleMoveStage = async (wf: WorkflowRecord, idx: number, dir: -1 | 1) => {
    const stages = [...(wf.stages && wf.stages.length > 0 ? wf.stages : DEFAULT_UNIVERSITY_STAGES)];
    const target = idx + dir;
    if (target < 0 || target >= stages.length) return;
    [stages[idx], stages[target]] = [stages[target], stages[idx]];
    try {
      await updateWorkflow(wf.id, { stages });
      await onRefresh();
      onNotify('Workflow stage order updated.', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to reorder stages.', 'error');
    }
  };

  const handleSkipStage = async (wf: WorkflowRecord, stage: string) => {
    const stages = (wf.stages && wf.stages.length > 0 ? wf.stages : DEFAULT_UNIVERSITY_STAGES).filter((s) => s !== stage);
    try {
      await updateWorkflow(wf.id, { stages });
      await onRefresh();
      onNotify(`Skipped stage "${stage}".`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to skip stage.', 'error');
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {mode === 'active' ? 'Active Workflows' : 'Workflow History'}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          {mode === 'active'
            ? 'Resume interrupted workflows from their exact persisted checkpoint, or reorder and skip university stages.'
            : 'Completed, failed, and cancelled administrative workflows with verified references and step traces.'}
        </p>
      </div>

      {visibleWorkflows.length === 0 ? (
        <div className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs p-12 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-center mx-auto">
            <WorkflowIcon className="w-5 h-5 text-slate-400" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {mode === 'active' ? 'No active workflows right now' : 'No historical workflows yet'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Start a new administrative task from the AI Workspace and FLOW will track every state transition here.
          </p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Workflow List */}
          <div className="lg:col-span-5 bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs divide-y divide-slate-100 dark:divide-slate-800/70 overflow-hidden">
            {visibleWorkflows.map((wf) => {
              const isSelected = selected?.id === wf.id;
              return (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => setSelectedId(wf.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    isSelected ? 'bg-blue-50/75 dark:bg-blue-950/45' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{wf.title}</span>
                    <span className={`font-mono text-[11px] font-medium shrink-0 ${workflowStateTone(wf.state)}`}>
                      {wf.state.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                    <span className="truncate">{studentName(wf.studentId)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums shrink-0">{formatTimestamp(wf.updatedAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Workflow Detail & Orchestration Inspector */}
          {selected && (
            <div className="lg:col-span-7 bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-5 border-b border-slate-200/80 dark:border-slate-800/80">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">{selected.title}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono truncate">
                    {selected.targetUrl || 'No URL specified'}
                  </p>
                  {selected.applicationRef && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-1.5">
                      Verified Reference: <span className="font-mono tabular-nums">{selected.applicationRef}</span>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onResumeWorkflow(selected)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs whitespace-nowrap shrink-0 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  {mode === 'active' ? 'Resume in Workspace' : 'Continue / Re-open'}
                </button>
              </div>

              {/* Modular University Workflow Orchestration Stages */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Customizable Institutional Stages
                  </h3>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">Toggle, reorder, or skip stages</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/70 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden bg-slate-50/40 dark:bg-[#091122]/60">
                  {(selected.stages && selected.stages.length > 0 ? selected.stages : DEFAULT_UNIVERSITY_STAGES).map(
                    (stage, idx, arr) => {
                      const done = (selected.completedStages || []).includes(stage);
                      return (
                        <div
                          key={stage}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-white/80 dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => void handleToggleStageComplete(selected, stage)}
                            className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                          >
                            {done ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <Circle className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0" />
                            )}
                            <span
                              className={`truncate tabular-nums ${
                                done ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-800 dark:text-slate-200 font-medium'
                              }`}
                            >
                              {idx + 1}. {stage}
                            </span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void handleMoveStage(selected, idx, -1)}
                              title="Move up"
                              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg disabled:opacity-30 transition-colors"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === arr.length - 1}
                              onClick={() => void handleMoveStage(selected, idx, 1)}
                              title="Move down"
                              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg disabled:opacity-30 transition-colors"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSkipStage(selected, stage)}
                              title="Skip stage"
                              className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors"
                            >
                              <SkipForward className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    }
                  )}
                </div>
              </div>

              {/* Recorded Tool Execution Steps */}
              <div className="space-y-2.5 pt-1">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                  Audited Execution Steps ({selectedSteps.length})
                </h3>
                {selectedSteps.length === 0 ? (
                  <p className="text-xs text-slate-400 dark:text-slate-500">No browser tool steps recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-60 overflow-y-auto border border-slate-200/80 dark:border-slate-800 rounded-xl px-3.5 bg-slate-50/40 dark:bg-[#091122]/60">
                    {selectedSteps.map((st) => (
                      <div key={st.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] font-medium text-blue-600 dark:text-blue-400 mr-2">
                            {st.toolName}
                          </span>
                          <span className="text-slate-700 dark:text-slate-300">{st.summary}</span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400 capitalize shrink-0">{st.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
