import React, { useMemo, useState } from 'react';
import {
  FileText,
  FolderOpen,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { formatTimestamp, removeStudent, saveStudent } from '../lib/flowDb';
import type {
  GeneratedFileRecord,
  InvoiceRecord,
  StudentRecord,
  UploadedDocumentRecord,
  WorkflowRecord,
} from '../types/flow';

interface StudentsViewProps {
  uid: string;
  students: StudentRecord[];
  workflows: WorkflowRecord[];
  uploadedDocs: UploadedDocumentRecord[];
  generatedFiles: GeneratedFileRecord[];
  invoices: InvoiceRecord[];
  onRefresh: () => Promise<void>;
  onOpenStudentInWorkspace: (student: StudentRecord) => void;
  onPreviewFile: (file: { fileName: string; mimeType: string; downloadUrl: string; sizeBytes?: number }) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const EMPTY_FORM = {
  fullName: '',
  surname: '',
  firstName: '',
  middleName: '',
  dob: '',
  gender: 'Male',
  email: '',
  phone: '',
  stateOfOrigin: '',
  lga: '',
  programme: '',
  jambRegNo: '',
  examNumber: '',
  examYear: '',
  universityUrl: '',
  applicationRef: '',
  notes: '',
  status: 'draft' as StudentRecord['status'],
};

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 text-xs bg-slate-50 dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors';

function statusTone(status: StudentRecord['status']): string {
  switch (status) {
    case 'verified':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'invoiced':
    case 'submitted':
      return 'text-blue-600 dark:text-blue-400';
    case 'in_progress':
      return 'text-amber-600 dark:text-amber-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

export function StudentsView({
  uid,
  students,
  workflows,
  uploadedDocs,
  generatedFiles,
  invoices,
  onRefresh,
  onOpenStudentInWorkspace,
  onPreviewFile,
  onNotify,
}: StudentsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(students[0]?.id || null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        (s.programme || '').toLowerCase().includes(q) ||
        (s.applicationRef || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q)
      );
    });
  }, [students, search, statusFilter]);

  const selected = useMemo(
    () => students.find((s) => s.id === selectedId) || filtered[0] || null,
    [students, selectedId, filtered]
  );

  const studentWorkflows = useMemo(
    () => (selected ? workflows.filter((w) => w.studentId === selected.id) : []),
    [selected, workflows]
  );

  const studentUploads = useMemo(
    () => (selected ? uploadedDocs.filter((d) => d.studentId === selected.id) : []),
    [selected, uploadedDocs]
  );

  const studentFiles = useMemo(
    () => (selected ? generatedFiles.filter((f) => f.studentId === selected.id) : []),
    [selected, generatedFiles]
  );

  const studentInvoices = useMemo(
    () => (selected ? invoices.filter((i) => i.studentId === selected.id) : []),
    [selected, invoices]
  );

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (s: StudentRecord) => {
    setEditingId(s.id);
    setForm({
      fullName: s.fullName || '',
      surname: s.surname || '',
      firstName: s.firstName || '',
      middleName: s.middleName || '',
      dob: s.dob || '',
      gender: s.gender || 'Male',
      email: s.email || '',
      phone: s.phone || '',
      stateOfOrigin: s.stateOfOrigin || '',
      lga: s.lga || '',
      programme: s.programme || '',
      jambRegNo: s.jambRegNo || '',
      examNumber: s.examNumber || '',
      examYear: s.examYear || '',
      universityUrl: s.universityUrl || '',
      applicationRef: s.applicationRef || '',
      notes: s.notes || '',
      status: s.status || 'draft',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const computedName =
      form.fullName.trim() || [form.firstName, form.middleName, form.surname].filter(Boolean).join(' ').trim();
    if (!computedName) {
      onNotify('Please enter the student name.', 'error');
      return;
    }
    setSaving(true);
    try {
      const saved = await saveStudent(uid, { ...form, fullName: computedName }, editingId || undefined);
      setSelectedId(saved.id);
      setModalOpen(false);
      await onRefresh();
      onNotify(editingId ? 'Student profile updated.' : 'Student profile created.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save student.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (s: StudentRecord) => {
    try {
      await removeStudent(s.id);
      if (selectedId === s.id) setSelectedId(null);
      await onRefresh();
      onNotify(`Removed student record for ${s.fullName}.`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete student.', 'error');
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Students</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Isolated student dossiers, documents, verified application references, and fee invoices.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Student
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, programme, or reference..."
            className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white dark:bg-[#0E1729] border border-slate-200/90 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-800 rounded-xl overflow-x-auto max-w-full">
          {['all', 'draft', 'in_progress', 'submitted', 'invoiced', 'verified'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize transition-all whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-white dark:bg-[#17233B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs p-12 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-center mx-auto">
            <User className="w-5 h-5 text-slate-400" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">No student records found</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Student profiles are created automatically when you supply student biodata in the AI Workspace, or you can create one manually here.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Create First Student Profile
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Student Directory List */}
          <div className="lg:col-span-5 bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs divide-y divide-slate-100 dark:divide-slate-800/70 overflow-hidden">
            {filtered.map((s) => {
              const active = selected?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    active
                      ? 'bg-blue-50/75 dark:bg-blue-950/45'
                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{s.fullName}</span>
                    <span className={`text-xs font-medium capitalize shrink-0 ${statusTone(s.status)}`}>
                      {s.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                    <span className="truncate">{s.programme || 'Programme not set'}</span>
                    {s.applicationRef && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{s.applicationRef}</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Isolated Student Dossier */}
          {selected && (
            <div className="lg:col-span-7 bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-5 border-b border-slate-200/80 dark:border-slate-800/80">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">{selected.fullName}</h2>
                    <span className={`text-xs font-semibold capitalize ${statusTone(selected.status)}`}>
                      {selected.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    {selected.programme || 'No programme'} · {selected.stateOfOrigin || 'State N/A'}
                    {selected.lga ? ` (${selected.lga})` : ''} · Updated {formatTimestamp(selected.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenStudentInWorkspace(selected)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs whitespace-nowrap transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Open in Workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(selected)}
                    className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl whitespace-nowrap transition-colors"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(selected)}
                    title="Delete student record"
                    className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Biodata Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-4 gap-x-5 text-xs">
                {[
                  ['Date of Birth', selected.dob],
                  ['Gender', selected.gender],
                  ['Email', selected.email],
                  ['Phone', selected.phone],
                  ['State / LGA', [selected.stateOfOrigin, selected.lga].filter(Boolean).join(' / ')],
                  ['JAMB Reg No', selected.jambRegNo],
                  ['O’Level Exam No', selected.examNumber],
                  ['Application Ref', selected.applicationRef],
                  ['Portal URL', selected.universityUrl],
                ].map(([label, val]) => (
                  <div key={String(label)}>
                    <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500">{label}</div>
                    <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5 break-words font-mono text-[12px] tabular-nums">
                      {val || '—'}
                    </div>
                  </div>
                ))}
              </div>

              {/* Isolated Workflows & Documents */}
              <div className="grid sm:grid-cols-2 gap-6 pt-5 border-t border-slate-200/80 dark:border-slate-800/80">
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                    Linked Workflows ({studentWorkflows.length})
                  </div>
                  {studentWorkflows.length === 0 ? (
                    <p className="text-xs text-slate-400 dark:text-slate-500">No workflows recorded for this student.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {studentWorkflows.map((wf) => (
                        <div key={wf.id} className="text-xs py-2">
                          <div className="font-medium text-slate-800 dark:text-slate-100 truncate">{wf.title}</div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">{wf.state.replace(/_/g, ' ')}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                    Documents &amp; Invoices ({studentUploads.length + studentFiles.length + studentInvoices.length})
                  </div>
                  {studentUploads.length === 0 && studentFiles.length === 0 && studentInvoices.length === 0 ? (
                    <p className="text-xs text-slate-400 dark:text-slate-500">No documents attached to this student.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {studentInvoices.map((inv) => (
                        <button
                          key={inv.id}
                          type="button"
                          onClick={() =>
                            onPreviewFile({
                              fileName: `${inv.feeType}_${inv.invoiceNumber}.pdf`,
                              mimeType: 'application/pdf',
                              downloadUrl: inv.downloadUrl,
                            })
                          }
                          className="w-full flex items-center justify-between gap-2 text-xs py-2 text-left text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <FileText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="truncate">
                              {inv.feeType} ({inv.invoiceNumber})
                            </span>
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">{inv.amount}</span>
                        </button>
                      ))}
                      {studentUploads.map((docItem) => (
                        <button
                          key={docItem.id}
                          type="button"
                          onClick={() => onPreviewFile(docItem)}
                          className="w-full flex items-center justify-between gap-2 text-xs py-2 text-left text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <FolderOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{docItem.fileName}</span>
                          </span>
                          <span className="text-[11px] text-slate-400 capitalize shrink-0">{docItem.variant}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Student Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-2xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800/80">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {editingId ? 'Edit Student Profile' : 'New Student Record'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Stored securely in an isolated student dossier for portal form filling.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-4 text-xs">
              {[
                ['fullName', 'Full Name *', 'text'],
                ['surname', 'Surname', 'text'],
                ['firstName', 'First Name', 'text'],
                ['middleName', 'Middle Name', 'text'],
                ['dob', 'Date of Birth', 'date'],
                ['email', 'Email Address', 'email'],
                ['phone', 'Phone Number', 'tel'],
                ['stateOfOrigin', 'State of Origin', 'text'],
                ['lga', 'Local Government Area (LGA)', 'text'],
                ['programme', 'Programme of Study', 'text'],
                ['jambRegNo', 'JAMB Registration Number', 'text'],
                ['examNumber', 'O’Level Exam Number', 'text'],
                ['examYear', 'Exam Year', 'text'],
                ['universityUrl', 'Target University URL', 'text'],
              ].map(([key, label, type]) => (
                <label key={key} className="space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
                  <input
                    type={type}
                    value={(form as Record<string, string>)[key] || ''}
                    onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </label>
              ))}

              <label className="space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Gender</span>
                <select
                  value={form.gender}
                  onChange={(e) => setForm((prev) => ({ ...prev, gender: e.target.value }))}
                  className={INPUT_CLASS}
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Status</span>
                <select
                  value={form.status}
                  onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value as StudentRecord['status'] }))}
                  className={INPUT_CLASS}
                >
                  <option value="draft">Draft</option>
                  <option value="in_progress">In Progress</option>
                  <option value="submitted">Submitted</option>
                  <option value="invoiced">Invoiced</option>
                  <option value="verified">Verified</option>
                </select>
              </label>
            </div>

            <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs disabled:opacity-50 transition-colors"
              >
                {saving ? 'Saving...' : 'Save Student'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
