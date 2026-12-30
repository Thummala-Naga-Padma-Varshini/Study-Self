import { useMemo, useState } from 'react';
import {
  Download,
  FileText,
  Folder,
  FolderPlus,
  LayoutGrid,
  List,
  Lock,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { FolderItem, PdfDocumentMeta } from '../types.ts';
import { formatBytes, formatDate, triggerDownload } from '../lib/format.tsx';
import { DocStatusText } from '../components/StatusText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';

type SortOption = 'uploaded' | 'opened' | 'alpha' | 'size' | 'subject';

interface LibraryViewProps {
  documents: PdfDocumentMeta[];
  folders: FolderItem[];
  initialFolderId?: string;
  onOpenDocument: (doc: PdfDocumentMeta, page?: number) => void;
  onEditDocument: (doc: PdfDocumentMeta) => void;
  onDeleteDocument: (docId: string) => Promise<void>;
  onReindexDocument: (docId: string) => Promise<void>;
  onCreateFolder: (name: string, color: string, description: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onGoUpload: () => void;
  isAdmin: boolean;
}

const FOLDER_COLORS = [
  '#2F7D63',
  '#4178A6',
  '#3A8E98',
  '#C4842E',
  '#7D64AB',
  '#BA5C7B',
  '#4C9083',
];

export function LibraryView({
  documents,
  folders,
  initialFolderId = 'all',
  onOpenDocument,
  onEditDocument,
  onDeleteDocument,
  onReindexDocument,
  onCreateFolder,
  onDeleteFolder,
  onGoUpload,
  isAdmin,
}: LibraryViewProps) {
  const [selectedFolder, setSelectedFolder] = useState<string>(initialFolderId);
  const [filterQuery, setFilterQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('uploaded');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState(FOLDER_COLORS[0]);
  const [folderError, setFolderError] = useState('');

  const [confirmDoc, setConfirmDoc] = useState<PdfDocumentMeta | null>(null);
  const [confirmFolder, setConfirmFolder] = useState<FolderItem | null>(null);
  const [busy, setBusy] = useState(false);

  const filteredDocs = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    let list = documents.filter((doc) => {
      if (selectedFolder === 'uncategorized' && doc.folderId !== null) return false;
      if (
        selectedFolder !== 'all' &&
        selectedFolder !== 'uncategorized' &&
        doc.folderId !== selectedFolder
      ) {
        return false;
      }
      if (!q) return true;
      return (
        doc.displayTitle.toLowerCase().includes(q) ||
        doc.filename.toLowerCase().includes(q) ||
        doc.subject.toLowerCase().includes(q) ||
        doc.topics.some((t) => t.toLowerCase().includes(q))
      );
    });

    list = [...list].sort((a, b) => {
      switch (sortBy) {
        case 'opened':
          return (
            new Date(b.lastViewedAt || 0).getTime() -
            new Date(a.lastViewedAt || 0).getTime()
          );
        case 'alpha':
          return a.displayTitle.localeCompare(b.displayTitle);
        case 'size':
          return b.sizeBytes - a.sizeBytes;
        case 'subject':
          return a.subject.localeCompare(b.subject);
        case 'uploaded':
        default:
          return new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime();
      }
    });
    return list;
  }, [documents, selectedFolder, filterQuery, sortBy]);

  const folderName = (id: string | null) =>
    folders.find((f) => f.id === id)?.name || 'Uncategorized';

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) {
      setFolderError('Enter a folder name.');
      return;
    }
    setFolderError('');
    try {
      await onCreateFolder(newFolderName.trim(), newFolderColor, '');
      setNewFolderName('');
      setAddingFolder(false);
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Could not create folder.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">My PDF Library</h2>
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <p className="inline-flex items-center px-3 py-0.5 rounded-full bubble-chip text-xs font-medium text-[var(--text-primary)] tabular-nums">
              {filteredDocs.length} of {documents.length} documents shown
            </p>
            {!isAdmin && (
              <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bubble-chip text-xs font-medium text-[var(--text-secondary)]">
                <Lock className="w-3 h-3 shrink-0" />
                Read-Only Library
              </span>
            )}
          </div>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setAddingFolder((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] transition-colors whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              New Folder
            </button>
            <button
              type="button"
              onClick={onGoUpload}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[var(--accent-ink)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload PDFs
            </button>
          </div>
        )}
      </div>

      {/* Inline New Folder Form */}
      {isAdmin && addingFolder && (
        <form
          onSubmit={handleAddFolder}
          className="surface-card rounded-xl p-4 flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <div className="flex-1 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Folder / Category Name
            </label>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g. Lab Manuals, Revision Notes, Previous Papers"
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-sm text-[var(--text-primary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Accent
            </label>
            <div className="flex items-center gap-1.5 py-1.5">
              {FOLDER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setNewFolderColor(color)}
                  aria-label={`Select color ${color}`}
                  className={`w-6 h-6 rounded-full transition-transform ${
                    newFolderColor === color ? 'ring-2 ring-[var(--text-primary)] scale-110' : ''
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)]"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingFolder(false);
                setFolderError('');
              }}
              className="px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-secondary)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)]"
            >
              Cancel
            </button>
          </div>
          {folderError && (
            <p className="text-xs text-[var(--danger)] sm:ml-2">{folderError}</p>
          )}
        </form>
      )}

      {/* Folder Tabs — crisp high-opacity outlined bubbles */}
      <div className="flex items-center gap-2.5 overflow-x-auto pb-2 pt-1 px-0.5">
        <button
          type="button"
          onClick={() => setSelectedFolder('all')}
          className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${
            selectedFolder === 'all'
              ? 'bubble-chip-active'
              : 'bubble-chip text-[var(--text-primary)]'
          }`}
        >
          <span>All</span>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              selectedFolder === 'all' ? 'opacity-95' : 'text-[var(--text-primary)]/75'
            }`}
          >
            ({documents.length})
          </span>
        </button>
        {folders.map((folder) => {
          const count = documents.filter((d) => d.folderId === folder.id).length;
          const active = selectedFolder === folder.id;
          return (
            <div key={folder.id} className="inline-flex items-center gap-1.5 shrink-0 group">
              <button
                type="button"
                onClick={() => setSelectedFolder(folder.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${
                  active
                    ? 'bubble-chip-active'
                    : 'bubble-chip text-[var(--text-primary)]'
                }`}
              >
                <Folder
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: active ? 'currentColor' : folder.color || '#2F7D63' }}
                />
                <span>{folder.name}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'opacity-95' : 'text-[var(--text-primary)]/75'
                  }`}
                >
                  {count}
                </span>
              </button>
              {isAdmin && active && (
                <button
                  type="button"
                  title="Delete folder"
                  aria-label={`Delete folder ${folder.name}`}
                  onClick={() => setConfirmFolder(folder)}
                  className="p-1.5 rounded-full bubble-chip text-[var(--text-primary)] hover:text-[var(--danger)] hover:border-[var(--danger)]"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => setSelectedFolder('uncategorized')}
          className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${
            selectedFolder === 'uncategorized'
              ? 'bubble-chip-active'
              : 'bubble-chip text-[var(--text-primary)]'
          }`}
        >
          <span>Uncategorized</span>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              selectedFolder === 'uncategorized' ? 'opacity-95' : 'text-[var(--text-primary)]/75'
            }`}
          >
            ({documents.filter((d) => d.folderId === null).length})
          </span>
        </button>
      </div>

      {/* Filter / Sort / View Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter by title, subject, or topic..."
            className="w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2.5 sm:ml-auto">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            aria-label="Sort documents"
            className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-body)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="uploaded">Sort: Recently uploaded</option>
            <option value="opened">Sort: Recently opened</option>
            <option value="alpha">Sort: Alphabetical</option>
            <option value="size">Sort: File size</option>
            <option value="subject">Sort: Subject</option>
          </select>

          <div className="flex items-center p-0.5 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'table'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filteredDocs.length === 0 ? (
        <div className="surface-card rounded-xl p-10 text-center">
          <FileText className="w-8 h-8 text-[var(--text-muted)] opacity-60 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
            {documents.length === 0
              ? 'No PDFs uploaded yet'
              : 'No matching documents in this view'}
          </h3>
          <p className="text-xs text-[var(--text-muted)] mb-5">
            {documents.length === 0
              ? isAdmin
                ? 'Upload your study PDFs to build a searchable personal library.'
                : 'No PDFs have been added to this library yet.'
              : 'Try clearing the filter or switching folders.'}
          </p>
          {isAdmin && documents.length === 0 && (
            <button
              type="button"
              onClick={onGoUpload}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload PDFs
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredDocs.map((doc) => (
            <article
              key={doc.id}
              className="surface-card-hover rounded-xl p-5 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="inline-flex items-center max-w-full px-2.5 py-0.5 rounded-full bubble-chip text-[11px] font-semibold text-[var(--accent-text)] truncate mb-1.5">
                    <span className="truncate">
                      {doc.subject} · {folderName(doc.folderId)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDocument(doc, 1)}
                    className="block text-left text-[15px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)] transition-colors line-clamp-2"
                  >
                    {doc.displayTitle}
                  </button>
                </div>
                <DocStatusText status={doc.status} />
              </div>

              {doc.summary && (
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2">
                  {doc.summary}
                </p>
              )}

              {doc.status === 'failed' && doc.statusError && (
                <p className="text-xs text-[var(--danger)] bg-[var(--danger-bg)] border border-[var(--danger-border)] rounded-lg px-2.5 py-2 leading-relaxed">
                  {doc.statusError}
                </p>
              )}

              <div className="text-[11.5px] text-[var(--text-muted)] tabular-nums mt-auto pt-1">
                {doc.pageCount || 0} pages · {formatBytes(doc.sizeBytes)} ·{' '}
                {formatDate(doc.uploadedAt)}
              </div>

              {doc.pageCount > 0 && (doc.readPages?.length || 0) > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)] tabular-nums">
                    <span>Reading progress</span>
                    <span>
                      {Math.min(
                        100,
                        Math.round(((doc.readPages?.length || 0) / doc.pageCount) * 100)
                      )}
                      % · p. {doc.lastReadPage || 1}
                    </span>
                  </div>
                  <div className="h-1 rounded-full bg-[var(--bar-track)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(((doc.readPages?.length || 0) / doc.pageCount) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-divider)]">
                <button
                  type="button"
                  onClick={() => onOpenDocument(doc, doc.lastReadPage || 1)}
                  className="text-xs font-semibold text-[var(--accent-text)] hover:underline transition-colors"
                >
                  {doc.lastReadPage && doc.lastReadPage > 1 ? `Resume p. ${doc.lastReadPage}` : 'Open PDF'}
                </button>
                <div className="flex items-center gap-1">
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        title="Rename & organize"
                        aria-label={`Edit ${doc.displayTitle}`}
                        onClick={() => onEditDocument(doc)}
                        className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Re-index document"
                        aria-label={`Re-index ${doc.displayTitle}`}
                        onClick={() => void onReindexDocument(doc.id)}
                        className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-sidebar)]"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    title="Download original PDF"
                    aria-label={`Download ${doc.displayTitle}`}
                    onClick={() =>
                      triggerDownload(
                        `/api/documents/${encodeURIComponent(doc.id)}/file?download=1`,
                        `${doc.displayTitle}.pdf`
                      )
                    }
                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      title="Delete document"
                      aria-label={`Delete ${doc.displayTitle}`}
                      onClick={() => setConfirmDoc(doc)}
                      className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="surface-card rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)]/80 text-[11.5px] font-semibold text-[var(--text-primary)]">
                <th className="px-4 py-3">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bubble-chip">Document</span>
                </th>
                <th className="px-4 py-3">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bubble-chip">Subject</span>
                </th>
                <th className="px-4 py-3">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bubble-chip">Folder</span>
                </th>
                <th className="px-4 py-3 text-right">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bubble-chip">Pages</span>
                </th>
                <th className="px-4 py-3 text-right">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bubble-chip">Size</span>
                </th>
                <th className="px-4 py-3">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bubble-chip">Status</span>
                </th>
                <th className="px-4 py-3 text-right">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bubble-chip">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-divider)] text-xs">
              {filteredDocs.map((doc) => (
                <tr key={doc.id} className="hover:bg-[var(--bg-hover)] transition-colors">
                  <td className="px-4 py-3 max-w-[280px]">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc, 1)}
                      className="text-sm font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] truncate block text-left"
                    >
                      {doc.displayTitle}
                    </button>
                    <span className="text-[11px] text-[var(--text-muted)] truncate block">
                      {formatDate(doc.uploadedAt)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[var(--text-body)] whitespace-nowrap">
                    {doc.subject}
                  </td>
                  <td className="px-4 py-3 text-[var(--text-secondary)] whitespace-nowrap">
                    {folderName(doc.folderId)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text-body)]">
                    {doc.pageCount || 0}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                    {formatBytes(doc.sizeBytes)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <DocStatusText status={doc.status} />
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => onEditDocument(doc)}
                            aria-label={`Edit ${doc.displayTitle}`}
                            className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onReindexDocument(doc.id)}
                            aria-label={`Re-index ${doc.displayTitle}`}
                            className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-sidebar)]"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            `/api/documents/${encodeURIComponent(doc.id)}/file?download=1`,
                            `${doc.displayTitle}.pdf`
                          )
                        }
                        aria-label={`Download ${doc.displayTitle}`}
                        className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setConfirmDoc(doc)}
                          aria-label={`Delete ${doc.displayTitle}`}
                          className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDoc)}
        title="Delete PDF document?"
        description={
          confirmDoc
            ? `This removes "${confirmDoc.displayTitle}", its indexed page text, and its associated bookmarks and extracted questions.`
            : ''
        }
        confirmLabel="Delete PDF"
        loading={busy}
        onCancel={() => setConfirmDoc(null)}
        onConfirm={async () => {
          if (!confirmDoc) return;
          setBusy(true);
          try {
            await onDeleteDocument(confirmDoc.id);
          } finally {
            setBusy(false);
            setConfirmDoc(null);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmFolder)}
        title="Delete folder?"
        description={
          confirmFolder
            ? `The folder "${confirmFolder.name}" will be removed. PDFs inside it will move to Uncategorized and will not be deleted.`
            : ''
        }
        confirmLabel="Delete Folder"
        loading={busy}
        onCancel={() => setConfirmFolder(null)}
        onConfirm={async () => {
          if (!confirmFolder) return;
          setBusy(true);
          try {
            await onDeleteFolder(confirmFolder.id);
            setSelectedFolder('all');
          } finally {
            setBusy(false);
            setConfirmFolder(null);
          }
        }}
      />
    </div>
  );
}
