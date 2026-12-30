import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  ClipboardCheck,
  Clock,
  CornerDownLeft,
  FileText,
  Folder,
  HelpCircle,
  Keyboard,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Moon,
  NotebookPen,
  Search,
  Settings,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  FolderItem,
  NavSection,
  PdfDocumentMeta,
} from '../types.ts';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  documents: PdfDocumentMeta[];
  folders: FolderItem[];
  bookmarks: BookmarkItem[];
  theme: 'light' | 'dark';
  onNavigate: (section: NavSection, folderId?: string) => void;
  onOpenDocument: (docId: string, page?: number) => void;
  onSearchSubmit: (query: string) => void;
  onToggleTheme: () => void;
  onOpenAssistant: () => void;
  onOpenScratchpad: () => void;
  onOpenShortcuts: () => void;
  isAdmin: boolean;
}

type PaletteItem = {
  id: string;
  group: 'Quick Actions' | 'Views' | 'PDFs' | 'Chapters' | 'Folders' | 'Bookmarks';
  title: string;
  subtitle?: string;
  keywords?: string;
  icon: typeof FileText;
  action: () => void;
};

const VIEW_ITEMS: Array<{ id: NavSection; label: string; icon: typeof FileText }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'library', label: 'My PDF Library', icon: FileText },
  { id: 'upload', label: 'Upload Documents', icon: Upload },
  { id: 'search', label: 'AI Document Search', icon: Search },
  { id: 'questions', label: 'Important Questions', icon: HelpCircle },
  { id: 'flashcards', label: 'Flashcards', icon: Layers },
  { id: 'quiz', label: 'Quizzes & Exams', icon: ClipboardCheck },
  { id: 'explorer', label: 'Subject & Topic Explorer', icon: BookOpen },
  { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { id: 'recent', label: 'Recently Viewed', icon: Clock },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function CommandPalette({
  open,
  onClose,
  documents,
  folders,
  bookmarks,
  theme,
  onNavigate,
  onOpenDocument,
  onSearchSubmit,
  onToggleTheme,
  onOpenAssistant,
  onOpenScratchpad,
  onOpenShortcuts,
  isAdmin,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];

    items.push(
      {
        id: 'act-theme',
        group: 'Quick Actions',
        title: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Toggle calm paper / midnight glass theme',
        keywords: 'theme dark light mode appearance',
        icon: theme === 'dark' ? Sun : Moon,
        action: () => onToggleTheme(),
      },
      {
        id: 'act-ai',
        group: 'Quick Actions',
        title: 'Open AI Study Assistant',
        subtitle: 'Ask questions grounded in your PDFs',
        keywords: 'ai chat assistant tutor ask',
        icon: MessageSquare,
        action: () => onOpenAssistant(),
      },
      {
        id: 'act-scratchpad',
        group: 'Quick Actions',
        title: 'Open Study Scratchpad',
        subtitle: 'Quick notes, formulas, and reminders',
        keywords: 'notes scratchpad jot markdown',
        icon: NotebookPen,
        action: () => onOpenScratchpad(),
      },
      {
        id: 'act-shortcuts',
        group: 'Quick Actions',
        title: 'Keyboard Shortcuts',
        subtitle: 'View reader, search, and navigation hotkeys',
        keywords: 'keys hotkeys help cheat sheet',
        icon: Keyboard,
        action: () => onOpenShortcuts(),
      }
    );

    for (const v of VIEW_ITEMS) {
      if (v.id === 'upload' && !isAdmin) continue;
      items.push({
        id: `view-${v.id}`,
        group: 'Views',
        title: v.label,
        subtitle: 'Go to view',
        keywords: `view page navigate ${v.id}`,
        icon: v.icon,
        action: () => onNavigate(v.id),
      });
    }

    for (const f of folders) {
      const count = documents.filter((d) => d.folderId === f.id).length;
      items.push({
        id: `folder-${f.id}`,
        group: 'Folders',
        title: f.name,
        subtitle: `${count} ${count === 1 ? 'PDF' : 'PDFs'}`,
        keywords: `folder subject category ${f.description}`,
        icon: Folder,
        action: () => onNavigate('library', f.id),
      });
    }

    for (const doc of documents) {
      items.push({
        id: `doc-${doc.id}`,
        group: 'PDFs',
        title: doc.displayTitle,
        subtitle: `${doc.subject || 'General'} · p. ${doc.lastReadPage || 1} of ${doc.pageCount || 1}`,
        keywords: `${doc.filename} ${doc.subject} ${doc.topics.join(' ')} ${doc.keywords.join(' ')}`,
        icon: FileText,
        action: () => onOpenDocument(doc.id, doc.lastReadPage || 1),
      });

      for (const ch of doc.chapters || []) {
        items.push({
          id: `ch-${doc.id}-${ch.startPage}-${ch.title}`,
          group: 'Chapters',
          title: ch.title,
          subtitle: `${doc.displayTitle} · p. ${ch.startPage}`,
          keywords: `${doc.subject} chapter section ${doc.displayTitle}`,
          icon: BookOpen,
          action: () => onOpenDocument(doc.id, ch.startPage),
        });
      }
    }

    for (const b of bookmarks) {
      items.push({
        id: `bm-${b.id}`,
        group: 'Bookmarks',
        title: b.note || `Bookmark on p. ${b.pageNumber}`,
        subtitle: `${b.docTitle} · p. ${b.pageNumber}`,
        keywords: `bookmark ${b.snippet} ${b.docTitle}`,
        icon: Bookmark,
        action: () => onOpenDocument(b.docId, b.pageNumber),
      });
    }

    return items;
  }, [
    theme,
    folders,
    documents,
    bookmarks,
    onToggleTheme,
    onOpenAssistant,
    onOpenScratchpad,
    onOpenShortcuts,
    onNavigate,
    onOpenDocument,
    isAdmin,
  ]);

  const filtered = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      const quick = allItems.filter((i) => i.group === 'Quick Actions');
      const views = allItems.filter((i) => i.group === 'Views').slice(0, 6);
      const pdfs = allItems.filter((i) => i.group === 'PDFs').slice(0, 5);
      const folderItems = allItems.filter((i) => i.group === 'Folders').slice(0, 5);
      return [...quick, ...pdfs, ...folderItems, ...views];
    }

    const tokens = q.split(/\s+/).filter(Boolean);
    const matches = allItems.filter((item) => {
      const hay = `${item.title} ${item.subtitle || ''} ${item.keywords || ''}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });

    const aiSearchItem: PaletteItem = {
      id: 'act-ai-search-now',
      group: 'Quick Actions',
      title: `AI Search for "${query.trim()}"`,
      subtitle: 'Search inside all uploaded PDFs',
      icon: Search,
      action: () => onSearchSubmit(query.trim()),
    };

    return [aiSearchItem, ...matches.slice(0, 24)];
  }, [allItems, query, onSearchSubmit]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-palette-idx="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  if (!open) return null;

  const runItem = (item: PaletteItem) => {
    onClose();
    item.action();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) =>
        filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[activeIndex]) {
        runItem(filtered[activeIndex]);
      } else if (query.trim()) {
        onClose();
        onSearchSubmit(query.trim());
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  // Group filtered items preserving order
  const groups: Array<{ label: string; entries: Array<{ item: PaletteItem; index: number }> }> = [];
  filtered.forEach((item, index) => {
    const existing = groups.find((g) => g.label === item.group);
    if (existing) {
      existing.entries.push({ item, index });
    } else {
      groups.push({ label: item.group, entries: [{ item, index }] });
    }
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
    >
      <div
        className="fixed inset-0 bg-[#0B0F14]/45 dark:bg-black/60 backdrop-blur-xs motion-overlay-dim"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        onKeyDown={handleKeyDown}
        className="relative w-full max-w-xl rounded-2xl surface-card border border-[var(--border-strong)] shadow-2xl overflow-hidden z-10 motion-pop"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-divider)]">
          <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a PDF, folder, chapter, bookmark, view, or search..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div ref={listRef} className="max-h-[55vh] overflow-y-auto p-2 space-y-3">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
              No matches found. Press Enter to run an AI search.
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.label}>
                <div className="px-3 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                  {group.label}
                </div>
                <div className="space-y-0.5">
                  {group.entries.map(({ item, index }) => {
                    const Icon = item.icon;
                    const active = index === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-palette-idx={index}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => runItem(item)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
                          active
                            ? 'bg-[var(--accent-active)] text-[var(--accent-text)]'
                            : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium truncate">{item.title}</div>
                          {item.subtitle && (
                            <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                              {item.subtitle}
                            </div>
                          )}
                        </div>
                        {active && (
                          <CornerDownLeft className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--border-divider)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>Use ↑ ↓ to navigate · Enter to open · Esc to close</span>
          <span className="font-mono">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
