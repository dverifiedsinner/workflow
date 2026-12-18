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
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-white dark:bg-[#0F1B33] border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{file.fileName}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              {file.mimeType}
              {file.sizeBytes ? ` · ${Math.ceil(file.sizeBytes / 1024)} KB` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-100 dark:bg-[#091122] p-4 flex items-center justify-center min-h-[420px]">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading file preview...
            </div>
          ) : error ? (
            <div className="text-sm text-red-600 dark:text-red-400">{error}</div>
          ) : blobUrl && isPdf ? (
            <iframe
              src={blobUrl}
              title={file.fileName}
              className="w-full h-[68vh] rounded-lg border border-slate-200 dark:border-slate-700 bg-white"
            />
          ) : blobUrl && isImage ? (
            <img
              src={blobUrl}
              alt={file.fileName}
              className="max-w-full max-h-[68vh] object-contain rounded-lg border border-slate-200 dark:border-slate-700 bg-white"
            />
          ) : (
            <div className="text-center space-y-3">
              <FileText className="w-10 h-10 text-slate-400 mx-auto" />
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
