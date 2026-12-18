import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileImage,
  FileText,
  Loader2,
  ScanText,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import {
  extractDocumentServer,
  fetchAuthenticatedBlobUrl,
  formatTimestamp,
  prepareImageServer,
  saveExtractedInfo,
  saveUploadedDocument,
  updateExtractedInfo,
  uploadFilesToServer,
} from '../lib/flowDb';
import type {
  ExtractedInfoRecord,
  GeneratedFileRecord,
  InvoiceRecord,
  StudentRecord,
  UploadedDocumentRecord,
} from '../types/flow';

interface DocumentsViewProps {
  uid: string;
  students: StudentRecord[];
  uploadedDocs: UploadedDocumentRecord[];
  extractedInfos: ExtractedInfoRecord[];
  generatedFiles: GeneratedFileRecord[];
  invoices: InvoiceRecord[];
  onRefresh: () => Promise<void>;
  onPreviewFile: (file: { fileName: string; mimeType: string; downloadUrl: string; sizeBytes?: number }) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 text-xs bg-slate-50 dark:bg-[#091122] border border-slate-200 dark:border-slate-700/90 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors';

export function DocumentsView({
  uid,
  students,
  uploadedDocs,
  extractedInfos,
  generatedFiles,
  invoices,
  onRefresh,
  onPreviewFile,
  onNotify,
}: DocumentsViewProps) {
  const [tab, setTab] = useState<'uploads' | 'downloads' | 'ocr'>('uploads');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [resizeTarget, setResizeTarget] = useState<UploadedDocumentRecord | null>(null);
  const [resizeWidth, setResizeWidth] = useState(300);
  const [resizeHeight, setResizeHeight] = useState(300);
  const [resizeKb, setResizeKb] = useState(50);
  const [resizeFormat, setResizeFormat] = useState<'jpeg' | 'png' | 'webp'>('jpeg');
  const [editingOcrId, setEditingOcrId] = useState<string | null>(null);
  const [ocrDraftJson, setOcrDraftJson] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const studentLabel = (sid?: string) => students.find((s) => s.id === sid)?.fullName || 'General';

  const filteredUploads = useMemo(
    () => (selectedStudentId ? uploadedDocs.filter((d) => d.studentId === selectedStudentId) : uploadedDocs),
    [uploadedDocs, selectedStudentId]
  );

  const filteredDownloads = useMemo(
    () => (selectedStudentId ? generatedFiles.filter((f) => f.studentId === selectedStudentId) : generatedFiles),
    [generatedFiles, selectedStudentId]
  );

  const filteredOcr = useMemo(
    () => (selectedStudentId ? extractedInfos.filter((e) => e.studentId === selectedStudentId) : extractedInfos),
    [extractedInfos, selectedStudentId]
  );

  const handleUpload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const res = await uploadFilesToServer(Array.from(files));
      for (const f of res.files) {
        const saved = await saveUploadedDocument(uid, {
          studentId: selectedStudentId || undefined,
          fileName: f.fileName,
          storedName: f.storedName,
          mimeType: f.mimeType,
          sizeBytes: f.sizeBytes,
          documentType: f.mimeType.startsWith('image/') ? 'Passport / Image' : 'Document',
          variant: 'original',
          width: f.width,
          height: f.height,
          downloadUrl: f.downloadUrl,
        });
        if (f.mimeType.startsWith('image/') || f.mimeType === 'application/pdf') {
          try {
            const ocr = await extractDocumentServer({
              storedName: f.storedName,
              bucket: 'uploads',
              mimeType: f.mimeType,
              fileName: f.fileName,
            });
            await saveExtractedInfo(uid, {
              studentId: selectedStudentId || undefined,
              documentId: saved.id,
              documentType: ocr.extracted.document_type,
              confidence: ocr.extracted.confidence,
              extractedData: ocr.extracted as unknown as Record<string, unknown>,
              unclearFields: ocr.extracted.unclear_fields,
              conflicts: ocr.extracted.conflicts,
              verified: false,
            });
          } catch {
            // keep upload
          }
        }
      }
      await onRefresh();
      onNotify(`Uploaded ${files.length} document(s) and extracted metadata.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRunResize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resizeTarget) return;
    setBusy(true);
    try {
      const proc = await prepareImageServer({
        storedName: resizeTarget.storedName,
        originalFileName: resizeTarget.fileName,
        targetWidth: resizeWidth,
        targetHeight: resizeHeight,
        maxSizeKb: resizeKb,
        format: resizeFormat,
      });
      await saveUploadedDocument(uid, {
        studentId: resizeTarget.studentId || selectedStudentId || undefined,
        fileName: proc.fileName,
        storedName: proc.storedName,
        mimeType: proc.mimeType,
        sizeBytes: proc.sizeBytes,
        documentType: `Prepared (${proc.width}x${proc.height}px)`,
        variant: 'processed',
        originalDocumentId: resizeTarget.id,
        width: proc.width,
        height: proc.height,
        downloadUrl: proc.downloadUrl,
      });
      setResizeTarget(null);
      await onRefresh();
      onNotify(
        `Saved resized copy ${proc.fileName} (${proc.width}x${proc.height}px, ${Math.ceil(proc.sizeBytes / 1024)} KB). Original untouched.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Resize failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOcrCorrection = async (id: string) => {
    try {
      const parsed = JSON.parse(ocrDraftJson) as Record<string, unknown>;
      await updateExtractedInfo(id, { extractedData: parsed, verified: true });
      setEditingOcrId(null);
      await onRefresh();
      onNotify('Extracted document data verified and saved.', 'success');
    } catch {
      onNotify('Please enter valid JSON before saving manual corrections.', 'error');
    }
  };

  const handleDownload = async (downloadUrl: string, fileName: string) => {
    try {
      const url = await fetchAuthenticatedBlobUrl(downloadUrl, true);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      onNotify('Download failed.', 'error');
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Documents &amp; OCR</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Original uploads, resized passport copies, downloaded portal PDFs, and verifiable OCR extractions.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.webp,.pdf,.docx"
            className="hidden"
            onChange={(e) => {
              void handleUpload(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs whitespace-nowrap disabled:opacity-50 transition-colors"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            Upload &amp; Extract
          </button>
        </div>
      </div>

      {/* Tabs + Student Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-800 rounded-xl overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setTab('uploads')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 tabular-nums ${
              tab === 'uploads'
                ? 'bg-white dark:bg-[#17233B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Uploads &amp; Prepared Images ({filteredUploads.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('downloads')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 tabular-nums ${
              tab === 'downloads'
                ? 'bg-white dark:bg-[#17233B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Invoices &amp; Downloads ({filteredDownloads.length + invoices.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('ocr')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 tabular-nums ${
              tab === 'ocr'
                ? 'bg-white dark:bg-[#17233B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            OCR Extractions ({filteredOcr.length})
          </button>
        </div>

        <select
          aria-label="Filter by student"
          value={selectedStudentId}
          onChange={(e) => setSelectedStudentId(e.target.value)}
          className="text-xs bg-white dark:bg-[#0E1729] border border-slate-200/90 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-slate-800 dark:text-slate-100 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
        >
          <option value="">All Students</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.fullName}
            </option>
          ))}
        </select>
      </div>

      {/* Uploads & Processed Images Table */}
      {tab === 'uploads' && (
        <div className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-x-auto">
          {filteredUploads.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-center mx-auto">
                <FileImage className="w-5 h-5 text-slate-400" />
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">No uploaded documents yet</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Upload passport photographs, O’Level results, birth certificates, or PDFs using the button above.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 dark:border-slate-800/80 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">File</th>
                  <th className="px-4 py-3.5 font-semibold">Student</th>
                  <th className="px-4 py-3.5 font-semibold">Variant</th>
                  <th className="px-4 py-3.5 font-semibold">Specs</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredUploads.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white">
                      <div className="flex items-center gap-2.5">
                        {d.mimeType.startsWith('image/') ? (
                          <FileImage className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate max-w-[240px]">{d.fileName}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">{studentLabel(d.studentId)}</td>
                    <td className="px-4 py-3.5 capitalize text-slate-600 dark:text-slate-300">{d.variant}</td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {d.width && d.height ? `${d.width}x${d.height}px · ` : ''}
                      {Math.ceil(d.sizeBytes / 1024)} KB
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {d.mimeType.startsWith('image/') && d.variant === 'original' && (
                          <button
                            type="button"
                            onClick={() => setResizeTarget(d)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-900/70 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/50 whitespace-nowrap transition-colors"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            Resize
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onPreviewFile(d)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap transition-colors"
                        >
                          <Eye className="w-3 h-3" />
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownload(d.downloadUrl, d.fileName)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap transition-colors"
                        >
                          <Download className="w-3 h-3" />
                          Download
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Downloaded Files & Verified Invoices */}
      {tab === 'downloads' && (
        <div className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-x-auto">
          {filteredDownloads.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-center mx-auto">
                <FileText className="w-5 h-5 text-slate-400" />
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">No portal files downloaded yet</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Instruct FLOW to generate and download a student portal invoice PDF in the AI Workspace.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 dark:border-slate-800/80 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Downloaded File</th>
                  <th className="px-4 py-3.5 font-semibold">Student</th>
                  <th className="px-4 py-3.5 font-semibold">Category</th>
                  <th className="px-4 py-3.5 font-semibold">Size</th>
                  <th className="px-4 py-3.5 font-semibold">Captured</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredDownloads.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white">{f.fileName}</td>
                    <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">{studentLabel(f.studentId)}</td>
                    <td className="px-4 py-3.5 capitalize text-slate-600 dark:text-slate-300">{f.category.replace('_', ' ')}</td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-slate-500">{Math.ceil(f.sizeBytes / 1024)} KB</td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-slate-500">{formatTimestamp(f.createdAt)}</td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onPreviewFile(f)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap transition-colors"
                        >
                          <Eye className="w-3 h-3" />
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownload(f.downloadUrl, f.fileName)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap transition-colors"
                        >
                          <Download className="w-3 h-3" />
                          Download
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* OCR Extractions & Manual Verification */}
      {tab === 'ocr' && (
        <div className="space-y-4">
          {filteredOcr.length === 0 ? (
            <div className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs p-12 text-center space-y-2">
              <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-center mx-auto">
                <ScanText className="w-5 h-5 text-slate-400" />
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">No OCR extractions yet</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Upload an O’Level result, birth certificate, or JAMB slip to inspect and verify extracted structured fields.
              </p>
            </div>
          ) : (
            filteredOcr.map((ext) => (
              <div
                key={ext.id}
                className="bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <ScanText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-white">{ext.documentType}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">Confidence: {ext.confidence}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                    <span className={ext.verified ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600 dark:text-amber-400 font-medium'}>
                      {ext.verified ? 'Verified' : 'Needs Review'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {editingOcrId === ext.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleSaveOcrCorrection(ext.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition-colors whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Save &amp; Verify
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingOcrId(null)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOcrId(ext.id);
                          setOcrDraftJson(JSON.stringify(ext.extractedData || {}, null, 2));
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
                      >
                        Edit / Verify Fields
                      </button>
                    )}
                  </div>
                </div>

                {ext.conflicts && ext.conflicts.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/70 text-xs text-amber-800 dark:text-amber-300">
                    Conflicts detected: {ext.conflicts.join(' | ')}
                  </div>
                )}

                {editingOcrId === ext.id ? (
                  <textarea
                    rows={10}
                    value={ocrDraftJson}
                    onChange={(e) => setOcrDraftJson(e.target.value)}
                    className="w-full font-mono text-xs p-3.5 bg-slate-50 dark:bg-[#091122] border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                  />
                ) : (
                  <pre className="text-xs font-mono bg-slate-50 dark:bg-[#091122] border border-slate-200/80 dark:border-slate-800 rounded-xl p-3.5 overflow-x-auto text-slate-700 dark:text-slate-300 max-h-60">
                    {JSON.stringify(ext.extractedData || {}, null, 2)}
                  </pre>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Custom Portal Image Preparation Modal */}
      {resizeTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setResizeTarget(null)}
        >
          <form
            onSubmit={handleRunResize}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-2xl p-6 space-y-5"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Prepare Image for Portal</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Creates a resized &amp; compressed copy of <strong className="text-slate-700 dark:text-slate-200">{resizeTarget.fileName}</strong> matching portal specifications while keeping the original untouched.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3.5 text-xs">
              <label className="space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Width (px)</span>
                <input
                  type="number"
                  min={50}
                  max={2400}
                  value={resizeWidth}
                  onChange={(e) => setResizeWidth(Number(e.target.value))}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </label>
              <label className="space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Height (px)</span>
                <input
                  type="number"
                  min={50}
                  max={2400}
                  value={resizeHeight}
                  onChange={(e) => setResizeHeight(Number(e.target.value))}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </label>
              <label className="space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Max Size (KB)</span>
                <input
                  type="number"
                  min={10}
                  max={5000}
                  value={resizeKb}
                  onChange={(e) => setResizeKb(Number(e.target.value))}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </label>
              <label className="space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Format</span>
                <select
                  value={resizeFormat}
                  onChange={(e) => setResizeFormat(e.target.value as 'jpeg' | 'png' | 'webp')}
                  className={INPUT_CLASS}
                >
                  <option value="jpeg">JPEG</option>
                  <option value="png">PNG</option>
                  <option value="webp">WEBP</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setResizeTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs disabled:opacity-50 transition-colors"
              >
                {busy ? 'Processing...' : 'Generate Prepared Copy'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
