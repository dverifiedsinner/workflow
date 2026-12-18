import React, { useEffect, useState } from 'react';
import { Download, FileText, Loader2, X } from 'lucide-react';
import { fetchAuthenticatedBlobUrl } from '../lib/flowDb';

interface FilePreviewModalProps {
  file: {
    fileName: string;
    mimeType: string;
    downloadUrl: string;
    sizeBytes?: number;
  } | null;
  onClose: () => void;
}

export function FilePreviewModal({ file, onClose }: FilePreviewModalProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setBlobUrl(null);
      return;
    }
    let activeUrl: string | null = null;
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchAuthenticatedBlobUrl(file.downloadUrl, false)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        activeUrl = url;
        setBlobUrl(url);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to preview file.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [file]);

  if (!file) return null;

  const isPdf = file.mimeType === 'application/pdf' || file.fileName.toLowerCase().endsWith('.pdf');
  const isImage = file.mimeType.startsWith('image/');

  const handleDownload = async () => {
    try {
      const url = await fetchAuthenticatedBlobUrl(file.downloadUrl, true);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError('Failed to download file.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-white dark:bg-[#0E1729] border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{file.fileName}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              {file.mimeType}
              {file.sizeBytes ? ` · ${Math.ceil(file.sizeBytes / 1024)} KB` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-100/90 dark:bg-[#070D19] p-4 flex items-center justify-center min-h-[420px]">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              Loading file preview...
            </div>
          ) : error ? (
            <div className="text-sm text-red-600 dark:text-red-400">{error}</div>
          ) : blobUrl && isPdf ? (
            <iframe
              src={blobUrl}
              title={file.fileName}
              className="w-full h-[68vh] rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white shadow-xs"
            />
          ) : blobUrl && isImage ? (
            <img
              src={blobUrl}
              alt={file.fileName}
              className="max-w-full max-h-[68vh] object-contain rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white shadow-xs"
            />
          ) : (
            <div className="text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center mx-auto">
                <FileText className="w-6 h-6 text-slate-400" />
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Inline preview is unavailable for this file type. Use Download above to save the file.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
