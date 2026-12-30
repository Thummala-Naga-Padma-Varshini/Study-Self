import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { FolderItem, PdfDocumentMeta } from '../types.ts';

interface DocumentEditModalProps {
  doc: PdfDocumentMeta | null;
  folders: FolderItem[];
  onClose: () => void;
  onSave: (
    docId: string,
    patch: {
      displayTitle: string;
      folderId: string | null;
      subject: string;
      topics: string[];
    }
  ) => Promise<void>;
}

export function DocumentEditModal({
  doc,
  folders,
  onClose,
  onSave,
}: DocumentEditModalProps) {
  const [title, setTitle] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [subject, setSubject] = useState('');
  const [topicsText, setTopicsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (doc) {
      setTitle(doc.displayTitle);
      setFolderId(doc.folderId || '');
      setSubject(doc.subject);
      setTopicsText((doc.topics || []).join(', '));
      setError('');
    }
  }, [doc]);

  if (!doc) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Document title cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const topics = topicsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 20);
      await onSave(doc.id, {
        displayTitle: title.trim(),
        folderId: folderId || null,
        subject: subject.trim() || 'General Studies',
        topics,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update document.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-doc-title"
    >
      <div
        className="fixed inset-0 bg-[#0B0F14]/40 dark:bg-black/65 backdrop-blur-xs motion-overlay-dim"
        onClick={onClose}
        aria-hidden="true"
      />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-lg rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 shadow-xl space-y-4 motion-pop"
      >
        <div className="flex items-center justify-between gap-4">
          <h2 id="edit-doc-title" className="text-base font-semibold text-[var(--text-primary)]">
            Rename & Organize PDF
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-muted)] truncate">Original file: {doc.filename}</p>

        {error && (
          <div className="text-xs text-[var(--danger)] bg-[var(--danger-bg)] border border-[var(--danger-border)] rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        <div className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Document Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              placeholder="e.g. DBMS — Normalization & SQL"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Folder / Category
              </label>
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="">Uncategorized</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
                placeholder="e.g. DBMS"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Topics (comma-separated)
            </label>
            <input
              type="text"
              value={topicsText}
              onChange={(e) => setTopicsText(e.target.value)}
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              placeholder="Normalization, Transactions, Indexing, SQL Joins"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-[var(--text-body)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)] transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-[var(--accent-ink)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
