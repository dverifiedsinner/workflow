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
  universityUrl: '/sandbox-portal',
  applicationRef: '',
  notes: '',
  status: 'draft' as StudentRecord['status'],
};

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
      universityUrl: s.universityUrl || '/sandbox-portal',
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
    <div className="p-6 max-w-6xl mx-auto space-y-6">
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
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Add Student
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, programme, or reference..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
          {['all', 'draft', 'in_progress', 'submitted', 'invoiced', 'verified'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-white dark:bg-[#0F1B33] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <User className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">No student records found</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Student profiles are created automatically when you supply student biodata in the AI Workspace, or you can create one manually here.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            Create First Student Profile
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Student List */}
          <div className="lg:col-span-5 bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {filtered.map((s) => {
              const active = selected?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    active
                      ? 'bg-blue-50/70 dark:bg-blue-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{s.fullName}</span>
                    <span className="text-xs font-medium capitalize text-blue-700 dark:text-blue-400 shrink-0">
                      {s.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                    <span>{s.programme || 'Programme not set'}</span>
                    {s.applicationRef && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{s.applicationRef}</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Isolated Student Dossier */}
          {selected && (
            <div className="lg:col-span-7 bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">{selected.fullName}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {selected.programme || 'No programme'} · {selected.stateOfOrigin || 'State N/A'}
                    {selected.lga ? ` (${selected.lga})` : ''} · Updated {formatTimestamp(selected.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenStudentInWorkspace(selected)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Open in AI Workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(selected)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(selected)}
                    title="Delete student record"
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Biodata Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-3 gap-x-4 text-xs">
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
                    <div className="text-slate-400 dark:text-slate-500">{label}</div>
                    <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5 break-words font-mono text-[12px]">
                      {val || '—'}
                    </div>
                  </div>
                ))}
              </div>

              {/* Isolated Workflows & Invoices */}
              <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Linked Workflows ({studentWorkflows.length})
                  </div>
                  {studentWorkflows.length === 0 ? (
                    <p className="text-xs text-slate-400">No workflows recorded for this student.</p>
                  ) : (
                    studentWorkflows.map((wf) => (
                      <div key={wf.id} className="text-xs py-1.5 border-b border-slate-100 dark:border-slate-800">
                        <div className="font-medium text-slate-800 dark:text-slate-100 truncate">{wf.title}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{wf.state.replace(/_/g, ' ')}</div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Documents &amp; Invoices ({studentUploads.length + studentFiles.length + studentInvoices.length})
                  </div>
                  {studentUploads.length === 0 && studentFiles.length === 0 && studentInvoices.length === 0 ? (
                    <p className="text-xs text-slate-400">No documents attached to this student.</p>
                  ) : (
                    <div className="space-y-1.5">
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
                          className="w-full flex items-center justify-between text-xs py-1.5 text-left hover:text-blue-700 dark:hover:text-blue-400"
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <FileText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            {inv.feeType} ({inv.invoiceNumber})
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">{inv.amount}</span>
                        </button>
                      ))}
                      {studentUploads.map((docItem) => (
                        <button
                          key={docItem.id}
                          type="button"
                          onClick={() => onPreviewFile(docItem)}
                          className="w-full flex items-center justify-between text-xs py-1 text-left hover:text-blue-700 dark:hover:text-blue-400"
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <FolderOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {docItem.fileName}
                          </span>
                          <span className="text-[11px] text-slate-400 capitalize">{docItem.variant}</span>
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
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-700 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingId ? 'Edit Student Profile' : 'New Student Record'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3.5 text-xs">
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
                <label key={key} className="space-y-1">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
                  <input
                    type={type}
                    value={(form as Record<string, string>)[key] || ''}
                    onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </label>
              ))}

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Gender</span>
                <select
                  value={form.gender}
                  onChange={(e) => setForm((prev) => ({ ...prev, gender: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Status</span>
                <select
                  value={form.status}
                  onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value as StudentRecord['status'] }))}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1529] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  <option value="draft">Draft</option>
                  <option value="in_progress">In Progress</option>
                  <option value="submitted">Submitted</option>
                  <option value="invoiced">Invoiced</option>
                  <option value="verified">Verified</option>
                </select>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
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
