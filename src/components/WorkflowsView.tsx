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
    <div className="p-6 max-w-6xl mx-auto space-y-6">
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
        <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
          <WorkflowIcon className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {mode === 'active' ? 'No active workflows right now' : 'No historical workflows yet'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Start a new administrative task from the AI Workspace and FLOW will track every state transition here.
          </p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {visibleWorkflows.map((wf) => {
              const isSelected = selected?.id === wf.id;
              return (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => setSelectedId(wf.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    isSelected ? 'bg-blue-50/70 dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{wf.title}</span>
                    <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 shrink-0">
                      {wf.state.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                    <span>{studentName(wf.studentId)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatTimestamp(wf.updatedAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="lg:col-span-7 bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">{selected.title}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono truncate">
                    {selected.targetUrl || 'No URL specified'}
                  </p>
                  {selected.applicationRef && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-1">
                      Verified Reference: <span className="font-mono">{selected.applicationRef}</span>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onResumeWorkflow(selected)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  {mode === 'active' ? 'Resume in Workspace' : 'Continue / Re-open'}
                </button>
              </div>

              {/* Modular University Workflow Orchestration Stages */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Customizable Institutional Stages
                  </h3>
                  <span className="text-[11px] text-slate-400">Toggle, reorder, or skip stages</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {(selected.stages && selected.stages.length > 0 ? selected.stages : DEFAULT_UNIVERSITY_STAGES).map(
                    (stage, idx, arr) => {
                      const done = (selected.completedStages || []).includes(stage);
                      return (
                        <div key={stage} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => void handleToggleStageComplete(selected, stage)}
                            className="flex items-center gap-2 text-left min-w-0 flex-1"
                          >
                            {done ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <Circle className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0" />
                            )}
                            <span
                              className={`truncate ${
                                done ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-200'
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
                              className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === arr.length - 1}
                              onClick={() => void handleMoveStage(selected, idx, 1)}
                              title="Move down"
                              className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSkipStage(selected, stage)}
                              title="Skip stage"
                              className="p-1 text-slate-400 hover:text-amber-600"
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
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Audited Execution Steps ({selectedSteps.length})
                </h3>
                {selectedSteps.length === 0 ? (
                  <p className="text-xs text-slate-400">No browser tool steps recorded yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {selectedSteps.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-start justify-between gap-3 py-1.5 border-b border-slate-100 dark:border-slate-800 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 mr-1.5">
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
