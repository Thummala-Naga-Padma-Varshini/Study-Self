import { Clock, FileText, Trash2 } from 'lucide-react';
import type { FolderItem, PdfDocumentMeta } from '../types.ts';
import { formatBytes, formatRelativeTime } from '../lib/format.tsx';

interface RecentViewProps {
  documents: PdfDocumentMeta[];
  folders: FolderItem[];
  onOpenDocument: (doc: PdfDocumentMeta, page?: number) => void;
  onClearRecent: () => Promise<void>;
}

export function RecentView({
  documents,
  folders,
  onOpenDocument,
  onClearRecent,
}: RecentViewProps) {
  const recentDocs = [...documents]
    .filter((d) => d.lastViewedAt)
    .sort(
      (a, b) =>
        new Date(b.lastViewedAt || 0).getTime() -
        new Date(a.lastViewedAt || 0).getTime()
    );

  const folderName = (id: string | null) =>
    folders.find((f) => f.id === id)?.name || 'Uncategorized';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">Recently Viewed</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            Pick up where you left off across {recentDocs.length} recently opened{' '}
            {recentDocs.length === 1 ? 'document' : 'documents'}
          </p>
        </div>

        {recentDocs.length > 0 && (
          <button
            type="button"
            onClick={() => void onClearRecent()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--danger)] bg-[var(--bg-sidebar)] hover:bg-[var(--danger-bg)] transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear History
          </button>
        )}
      </div>

      {recentDocs.length === 0 ? (
        <div className="surface-card rounded-xl p-10 text-center">
          <Clock className="w-8 h-8 text-[var(--text-muted)] opacity-60 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
            No recently viewed PDFs
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            Documents you read in the PDF viewer will automatically appear here for quick access.
          </p>
        </div>
      ) : (
        <div className="surface-card rounded-xl divide-y divide-[var(--border-divider)] overflow-hidden">
          {recentDocs.map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => onOpenDocument(doc, 1)}
              className="w-full px-5 py-4 flex items-center gap-4 text-left hover:bg-[var(--bg-hover)] transition-colors"
            >
              <div className="w-10 h-10 rounded-lg bg-[var(--accent-soft)] flex items-center justify-center shrink-0">
                <FileText className="w-4.5 h-4.5 text-[var(--accent-text)]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  {doc.displayTitle}
                </div>
                <div className="text-xs text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
                  {doc.subject} · {folderName(doc.folderId)} · {doc.pageCount} pages ·{' '}
                  {formatBytes(doc.sizeBytes)}
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <div className="text-xs font-medium text-[var(--text-body)]">
                  {formatRelativeTime(doc.lastViewedAt)}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Opened {doc.viewCount || 1}{' '}
                  {(doc.viewCount || 1) === 1 ? 'time' : 'times'}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
