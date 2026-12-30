import { useState } from 'react';
import { Bookmark, Check, FileText, Pencil, Trash2, X } from 'lucide-react';
import type { BookmarkItem } from '../types.ts';
import { formatDate } from '../lib/format.tsx';

interface BookmarksViewProps {
  bookmarks: BookmarkItem[];
  onOpenDocumentAtPage: (docId: string, pageNumber: number) => void;
  onUpdateBookmark: (id: string, note: string) => Promise<void>;
  onDeleteBookmark: (id: string) => Promise<void>;
}

export function BookmarksView({
  bookmarks,
  onOpenDocumentAtPage,
  onUpdateBookmark,
  onDeleteBookmark,
}: BookmarksViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [filterQuery, setFilterQuery] = useState('');

  const filtered = bookmarks.filter((bm) => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      bm.docTitle.toLowerCase().includes(q) ||
      bm.note.toLowerCase().includes(q) ||
      bm.snippet.toLowerCase().includes(q)
    );
  });

  const startEdit = (bm: BookmarkItem) => {
    setEditingId(bm.id);
    setDraftNote(bm.note);
  };

  const saveEdit = async (id: string) => {
    await onUpdateBookmark(id, draftNote);
    setEditingId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">Bookmarks</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            {bookmarks.length} saved {bookmarks.length === 1 ? 'page' : 'pages'} across your
            PDF library
          </p>
        </div>

        {bookmarks.length > 0 && (
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter bookmarks or notes..."
            className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none sm:w-64"
          />
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="surface-card rounded-xl p-10 text-center">
          <Bookmark className="w-8 h-8 text-[var(--text-muted)] opacity-60 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
            {bookmarks.length === 0 ? 'No bookmarks yet' : 'No matching bookmarks'}
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            Open any PDF in the reader and click the bookmark button to save important pages,
            formulas, or exam questions with personal notes.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((bm) => (
            <article key={bm.id} className="surface-card rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-[var(--accent-text)] font-medium mb-1">
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{bm.docTitle}</span>
                  </div>
                  <div className="text-xs text-[var(--text-muted)] tabular-nums">
                    Page {bm.pageNumber} · Saved {formatDate(bm.createdAt)}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(bm)}
                    aria-label="Edit bookmark note"
                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteBookmark(bm.id)}
                    aria-label="Remove bookmark"
                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {bm.snippet && (
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-3">
                  &ldquo;{bm.snippet}&rdquo;
                </p>
              )}

              {editingId === bm.id ? (
                <div className="space-y-2">
                  <textarea
                    rows={2}
                    value={draftNote}
                    onChange={(e) => setDraftNote(e.target.value)}
                    placeholder="Add a revision note for this page..."
                    className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void saveEdit(bm.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-semibold"
                    >
                      <Check className="w-3 h-3" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[var(--bg-sidebar)] text-[var(--text-body)] text-xs"
                    >
                      <X className="w-3 h-3" />
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                bm.note && (
                  <p className="text-xs text-[var(--text-primary)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 leading-relaxed">
                    {bm.note}
                  </p>
                )
              )}

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onOpenDocumentAtPage(bm.docId, bm.pageNumber)}
                  className="text-xs font-semibold text-[var(--accent-text)] hover:underline"
                >
                  Open Page {bm.pageNumber}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
