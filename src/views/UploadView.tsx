import { useRef, useState } from 'react';
import {
  AlertCircle,
  Copy,
  FileText,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { FolderItem, PdfDocumentMeta } from '../types.ts';
import { formatBytes, formatDate } from '../lib/format.tsx';
import { DocStatusText } from '../components/StatusText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';

interface DuplicateNotice {
  file: File;
  existingDoc: PdfDocumentMeta;
}

interface UploadViewProps {
  documents: PdfDocumentMeta[];
  folders: FolderItem[];
  onUploadFiles: (
    files: File[],
    options: { folderId: string | null; allowDuplicate: boolean },
    onProgress: (pct: number) => void
  ) => Promise<{
    uploaded: PdfDocumentMeta[];
    duplicates: Array<{
      filename: string;
      sizeBytes: number;
      existingDoc: PdfDocumentMeta;
    }>;
    rejected: Array<{ filename: string; reason: string }>;
  }>;
  onOpenDocument: (doc: PdfDocumentMeta, page?: number) => void;
  onEditDocument: (doc: PdfDocumentMeta) => void;
  onReindexDocument: (docId: string) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
}

export function UploadView({
  documents,
  folders,
  onUploadFiles,
  onOpenDocument,
  onEditDocument,
  onReindexDocument,
  onDeleteDocument,
}: UploadViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [targetFolderId, setTargetFolderId] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [successNote, setSuccessNote] = useState('');
  const [rejected, setRejected] = useState<Array<{ filename: string; reason: string }>>([]);
  const [duplicates, setDuplicates] = useState<DuplicateNotice[]>([]);
  const [confirmDoc, setConfirmDoc] = useState<PdfDocumentMeta | null>(null);
  const [deleting, setDeleting] = useState(false);

  const processSelection = async (fileList: File[], allowDuplicate = false) => {
    const pdfs = fileList.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    const nonPdfs = fileList
      .filter(
        (f) => !(f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))
      )
      .map((f) => ({ filename: f.name, reason: 'Only PDF files are accepted.' }));

    if (nonPdfs.length > 0) {
      setRejected((prev) => [...nonPdfs, ...prev]);
    }
    if (pdfs.length === 0) {
      setError('Select one or more .pdf files to upload.');
      return;
    }

    setError('');
    setSuccessNote('');
    setUploading(true);
    setProgress(0);
    try {
      const result = await onUploadFiles(
        pdfs,
        { folderId: targetFolderId || null, allowDuplicate },
        (pct) => setProgress(pct)
      );
      if (result.uploaded.length > 0) {
        setSuccessNote(
          `Uploaded ${result.uploaded.length} ${
            result.uploaded.length === 1 ? 'document' : 'documents'
          }. Processing and indexing started automatically.`
        );
      }
      if (result.rejected.length > 0) {
        setRejected((prev) => [...result.rejected, ...prev]);
      }
      if (result.duplicates.length > 0 && !allowDuplicate) {
        const dupList: DuplicateNotice[] = [];
        for (const dup of result.duplicates) {
          const matchFile = pdfs.find((f) => f.name === dup.filename);
          if (matchFile) {
            dupList.push({ file: matchFile, existingDoc: dup.existingDoc });
          }
        }
        setDuplicates(dupList);
      } else if (allowDuplicate) {
        setDuplicates([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      setProgress(0);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      void processSelection(files);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">Upload Documents</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Upload multiple PDFs simultaneously (up to 50 MB per file). Text extraction, chapter
            detection, and duplicate checks run automatically.
          </p>
        </div>

        <div className="shrink-0">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            Assign to Folder
          </label>
          <select
            value={targetFolderId}
            onChange={(e) => setTargetFolderId(e.target.value)}
            className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none min-w-[180px]"
          >
            <option value="">Uncategorized</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Drag and Drop Area */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 sm:p-14 text-center transition-colors ${
          dragActive
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
            : 'border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--accent)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            if (files.length > 0) void processSelection(files);
          }}
        />
        <div className="w-12 h-12 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center mx-auto mb-4">
          <Upload className="w-5 h-5 text-[var(--accent-text)]" />
        </div>
        <h3 className="text-base font-semibold text-[var(--text-primary)] mb-1.5">
          {uploading ? 'Uploading PDF documents...' : 'Drop PDF files here or browse'}
        </h3>
        <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
          Supports textbooks, lecture notes, question banks, and scanned notes up to 50 MB each.
          Up to 20 files per batch.
        </p>

        {uploading && (
          <div className="mt-6 max-w-sm mx-auto">
            <div className="flex items-center justify-between text-xs text-[var(--text-body)] mb-1.5 tabular-nums">
              <span>Uploading...</span>
              <span className="font-mono">{progress}%</span>
            </div>
            <div className="h-2 rounded-full bg-[var(--bar-track)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
                style={{ width: `${Math.max(4, progress)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Feedback banners */}
      {error && (
        <div className="rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] px-4 py-3 text-xs text-[var(--danger)] flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successNote && (
        <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-4 py-3 text-xs text-[var(--accent-text)] font-medium">
          {successNote}
        </div>
      )}

      {/* Duplicate Detection Banner */}
      {duplicates.length > 0 && (
        <div className="rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-border)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--warn)]">
              <Copy className="w-4 h-4" />
              <span>Duplicate PDF detected</span>
            </div>
            <button
              type="button"
              onClick={() => setDuplicates([])}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Dismiss
            </button>
          </div>
          <div className="space-y-2.5">
            {duplicates.map((dup) => (
              <div
                key={`${dup.file.name}-${dup.existingDoc.id}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <span className="text-[var(--text-primary)] font-medium">{dup.file.name}</span>
                  <span className="text-[var(--text-secondary)]">
                    {' '}
                    matches existing &ldquo;{dup.existingDoc.displayTitle}&rdquo; (
                    {formatBytes(dup.existingDoc.sizeBytes)})
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenDocument(dup.existingDoc, 1)}
                    className="px-2.5 py-1.5 rounded-md bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium"
                  >
                    Open Existing
                  </button>
                  <button
                    type="button"
                    onClick={() => void processSelection([dup.file], true)}
                    className="px-2.5 py-1.5 rounded-md bg-[#925713] hover:bg-[#7A480F] text-[#FCFBF8] font-semibold"
                  >
                    Upload Copy
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {rejected.length > 0 && (
        <div className="rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--danger)]">Skipped files</span>
            <button
              type="button"
              onClick={() => setRejected([])}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Clear
            </button>
          </div>
          {rejected.map((r, idx) => (
            <p key={`${r.filename}-${idx}`} className="text-xs text-[var(--danger)]">
              {r.filename} — {r.reason}
            </p>
          ))}
        </div>
      )}

      {/* Uploaded Documents Status Table */}
      <section className="surface-card rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Processing Queue & Library Files
          </h3>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            {documents.length} total
          </span>
        </div>

        {documents.length === 0 ? (
          <div className="p-10 text-center text-xs text-[var(--text-muted)]">
            Uploaded PDFs and their live indexing status will appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[11.5px] font-medium text-[var(--text-secondary)]">
                  <th className="px-5 py-3">File Name</th>
                  <th className="px-4 py-3 text-right">Size</th>
                  <th className="px-4 py-3">Upload Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Pages</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-divider)] text-xs">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-[var(--bg-hover)] transition-colors">
                    <td className="px-5 py-3.5 max-w-[320px]">
                      <button
                        type="button"
                        onClick={() => onOpenDocument(doc, 1)}
                        className="flex items-center gap-2.5 text-left min-w-0 group"
                      >
                        <FileText className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-text)] truncate">
                            {doc.displayTitle}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {doc.filename}
                          </div>
                        </div>
                      </button>
                      {doc.status === 'failed' && doc.statusError && (
                        <p className="mt-1.5 text-[11px] text-[var(--danger)]">
                          {doc.statusError}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[var(--text-body)] whitespace-nowrap">
                      {formatBytes(doc.sizeBytes)}
                    </td>
                    <td className="px-4 py-3.5 text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                      {formatDate(doc.uploadedAt)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <DocStatusText status={doc.status} />
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[var(--text-body)]">
                      {doc.pageCount || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditDocument(doc)}
                          aria-label={`Rename ${doc.displayTitle}`}
                          title="Rename & organize"
                          className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onReindexDocument(doc.id)}
                          aria-label={`Retry indexing ${doc.displayTitle}`}
                          title="Re-index PDF"
                          className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-sidebar)]"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDoc(doc)}
                          aria-label={`Delete ${doc.displayTitle}`}
                          title="Delete PDF"
                          className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(confirmDoc)}
        title="Delete uploaded PDF?"
        description={
          confirmDoc
            ? `Remove "${confirmDoc.displayTitle}" from your library along with its indexed text, bookmarks, and extracted questions?`
            : ''
        }
        confirmLabel="Delete PDF"
        loading={deleting}
        onCancel={() => setConfirmDoc(null)}
        onConfirm={async () => {
          if (!confirmDoc) return;
          setDeleting(true);
          try {
            await onDeleteDocument(confirmDoc.id);
          } finally {
            setDeleting(false);
            setConfirmDoc(null);
          }
        }}
      />
    </div>
  );
}
