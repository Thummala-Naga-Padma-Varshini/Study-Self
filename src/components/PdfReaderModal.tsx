import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Highlighter,
  Layers,
  Loader2,
  MessageSquare,
  Search,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AnnotationColor,
  BookmarkItem,
  ChatThread,
  ExplanationDepth,
  Flashcard,
  PageChunk,
  PdfAnnotation,
  PdfDocumentMeta,
} from '../types.ts';
import { api } from '../lib/api.ts';
import { highlightText, triggerDownload } from '../lib/format.tsx';
import { AssistantDrawer } from './AssistantDrawer.tsx';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface HighlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TextLayerItem {
  str: string;
  left: number;
  top: number;
  fontSize: number;
  scaleX: number;
  angleDeg: number;
}

const ANNOTATION_COLORS: Array<{ id: AnnotationColor; label: string; swatch: string; bg: string }> = [
  { id: 'sage', label: 'Sage', swatch: '#2F7D63', bg: 'bg-[#2F7D63]/14 border-[#2F7D63]/35' },
  { id: 'amber', label: 'Amber', swatch: '#C4842E', bg: 'bg-[#C4842E]/14 border-[#C4842E]/35' },
  { id: 'sky', label: 'Sky', swatch: '#4178A6', bg: 'bg-[#4178A6]/14 border-[#4178A6]/35' },
  { id: 'lavender', label: 'Lavender', swatch: '#7D64AB', bg: 'bg-[#7D64AB]/14 border-[#7D64AB]/35' },
];

interface PdfReaderModalProps {
  doc: PdfDocumentMeta | null;
  initialPage: number;
  initialSearch?: string;
  defaultReaderMode: 'smart' | 'native';
  defaultZoom: number;
  bookmarks: BookmarkItem[];
  annotations: PdfAnnotation[];
  allDocuments: PdfDocumentMeta[];
  chatThreads: ChatThread[];
  onThreadsChange: (threads: ChatThread[]) => void;
  onSaveBookmark: (docId: string, pageNumber: number, note: string) => Promise<void>;
  onDeleteBookmark: (bookmarkId: string) => Promise<void>;
  onAnnotationsChange: (next: PdfAnnotation[]) => void;
  onFlashcardsUpdated?: (next: Flashcard[]) => void;
  onDocumentUpdated?: (doc: PdfDocumentMeta) => void;
  onQuizFromAssistant?: (preset: { docId?: string; topic?: string }) => void;
  onOpenDocumentAtPage: (docId: string, pageNumber: number) => void;
  onClose: () => void;
}

export function PdfReaderModal({
  doc,
  initialPage,
  initialSearch = '',
  defaultReaderMode,
  defaultZoom,
  bookmarks,
  annotations,
  allDocuments,
  chatThreads,
  onThreadsChange,
  onSaveBookmark,
  onDeleteBookmark,
  onAnnotationsChange,
  onFlashcardsUpdated,
  onDocumentUpdated,
  onQuizFromAssistant,
  onOpenDocumentAtPage,
  onClose,
}: PdfReaderModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageWrapRef = useRef<HTMLDivElement>(null);
  const prevPageRef = useRef<number>(initialPage || 1);
  const pdfInstanceRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [readerMode, setReaderMode] = useState<'smart' | 'native'>(defaultReaderMode);
  const [pageNumber, setPageNumber] = useState<number>(initialPage || 1);
  const [pageInput, setPageInput] = useState<string>(String(initialPage || 1));
  const [totalPages, setTotalPages] = useState<number>(doc?.pageCount || 1);
  const [zoom, setZoom] = useState<number>(defaultZoom || 1.15);

  const [loadingPdf, setLoadingPdf] = useState<boolean>(false);
  const [renderingPage, setRenderingPage] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string>('');
  const [highlights, setHighlights] = useState<HighlightRect[]>([]);
  const [textItems, setTextItems] = useState<TextLayerItem[]>([]);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const [leftPanel, setLeftPanel] = useState<'chapters' | 'search' | 'notes' | null>(
    initialSearch ? 'search' : 'chapters'
  );
  const [showAi, setShowAi] = useState<boolean>(false);
  const [aiPrefill, setAiPrefill] = useState<{
    prompt: string;
    depth?: ExplanationDepth;
    autoSend?: boolean;
  } | null>(null);

  const [pagesText, setPagesText] = useState<PageChunk[]>([]);
  const [searchTerm, setSearchTerm] = useState<string>(initialSearch);

  const [bookmarkModalOpen, setBookmarkModalOpen] = useState(false);
  const [bookmarkNote, setBookmarkNote] = useState('');

  // Text selection popover & quick modals
  const [selectionInfo, setSelectionInfo] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);
  const [highlightDraftOpen, setHighlightDraftOpen] = useState(false);
  const [highlightColor, setHighlightColor] = useState<AnnotationColor>('sage');
  const [highlightNote, setHighlightNote] = useState('');
  const [flashcardDraft, setFlashcardDraft] = useState<{
    front: string;
    back: string;
  } | null>(null);
  const [readerNotice, setReaderNotice] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  const docId = doc?.id || '';
  const fileUrl = docId ? `/api/documents/${encodeURIComponent(docId)}/file` : '';

  const currentBookmark = useMemo(
    () => bookmarks.find((b) => b.docId === docId && b.pageNumber === pageNumber),
    [bookmarks, docId, pageNumber]
  );

  const docAnnotations = useMemo(
    () =>
      annotations
        .filter((a) => a.docId === docId)
        .sort((a, b) => a.pageNumber - b.pageNumber),
    [annotations, docId]
  );

  const readPct = useMemo(() => {
    if (!doc || totalPages <= 0) return 0;
    const count = Math.max(doc.readPages?.length || 0, 1);
    return Math.min(100, Math.round((count / totalPages) * 100));
  }, [doc, totalPages]);

  // Sync initial page / search when opening a new doc or jumping from citation
  useEffect(() => {
    if (!doc) return;
    setPageNumber(Math.max(1, initialPage || 1));
    setPageInput(String(Math.max(1, initialPage || 1)));
    setReaderMode(defaultReaderMode);
    if (initialSearch) {
      setSearchTerm(initialSearch);
      setLeftPanel('search');
    }
  }, [doc?.id, initialPage, initialSearch, defaultReaderMode, doc]);

  // Load extracted page texts for fast in-document search
  useEffect(() => {
    if (!docId) return;
    let active = true;
    api
      .getDocumentPages(docId)
      .then((res) => {
        if (active) setPagesText(res.pages || []);
      })
      .catch(() => {
        if (active) setPagesText([]);
      });
    return () => {
      active = false;
    };
  }, [docId]);

  // Load PDF document in pdf.js
  useEffect(() => {
    if (!docId || !fileUrl) return;
    let cancelled = false;
    setLoadingPdf(true);
    setPdfError('');

    const task = pdfjsLib.getDocument({
      url: fileUrl,
    });

    task.promise
      .then((pdf) => {
        if (cancelled) {
          void task.destroy();
          return;
        }
        pdfInstanceRef.current = pdf;
        setTotalPages(pdf.numPages);
        setPageNumber((prev) => Math.max(1, Math.min(pdf.numPages, prev)));
        setLoadingPdf(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setPdfError(
          err instanceof Error
            ? `Smart Reader could not render this PDF (${err.message}). Try switching to Original view.`
            : 'Smart Reader could not render this PDF.'
        );
        setLoadingPdf(false);
      });

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
      pdfInstanceRef.current = null;
      void task.destroy();
    };
  }, [docId, fileUrl]);

  // Render active page + search highlight boxes
  const renderActivePage = useCallback(async () => {
    const pdf = pdfInstanceRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas || readerMode !== 'smart') return;

    if (renderTaskRef.current) {
      renderTaskRef.current.cancel();
      renderTaskRef.current = null;
    }

    setRenderingPage(true);
    try {
      const safePageNum = Math.max(1, Math.min(pdf.numPages, pageNumber));
      const page = await pdf.getPage(safePageNum);
      const viewport = page.getViewport({ scale: zoom });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      setCanvasSize({ w: viewport.width, h: viewport.height });

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const renderTask = page.render({ canvas, canvasContext: ctx, viewport });
      renderTaskRef.current = renderTask;
      await renderTask.promise;

      // Extract selectable text layer & compute highlight rectangles for current searchTerm
      const tc = await page.getTextContent();
      const needle = searchTerm.trim().toLowerCase();
      const rects: HighlightRect[] = [];
      const layerItems: TextLayerItem[] = [];

      for (const item of tc.items) {
        if (!('str' in item) || !item.str) continue;
        const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.max(8, Math.hypot(tx[2], tx[3]));
        const angle = Math.atan2(tx[1], tx[0]) * (180 / Math.PI);
        const targetWidth = Math.max(0, (item.width || 0) * zoom);
        const estWidth = Math.max(1, item.str.length * fontHeight * 0.52);
        const scaleX = targetWidth > 2 ? Math.max(0.5, Math.min(2.2, targetWidth / estWidth)) : 1;

        layerItems.push({
          str: item.str,
          left: tx[4],
          top: tx[5] - fontHeight * 0.85,
          fontSize: fontHeight,
          scaleX,
          angleDeg: Math.abs(angle) > 0.5 ? angle : 0,
        });

        if (needle.length >= 2 && item.str.toLowerCase().includes(needle)) {
          rects.push({
            x: tx[4],
            y: tx[5] - fontHeight * 0.85,
            w: Math.max(12, targetWidth),
            h: fontHeight * 1.1,
          });
        }
      }
      setTextItems(layerItems);
      setHighlights(rects);
    } catch (err) {
      if (err instanceof Error && err.name === 'RenderingCancelledException') {
        return;
      }
    } finally {
      setRenderingPage(false);
    }
  }, [pageNumber, zoom, searchTerm, readerMode]);

  useEffect(() => {
    void renderActivePage();
  }, [renderActivePage, loadingPdf]);

  // Keep pageInput synced & play subtle directional page-turn nudge without remounting canvas
  useEffect(() => {
    setPageInput(String(pageNumber));
    setSelectionInfo(null);
    const prev = prevPageRef.current;
    if (prev !== pageNumber && pageWrapRef.current) {
      const cls = pageNumber > prev ? 'motion-page-next' : 'motion-page-prev';
      const el = pageWrapRef.current;
      el.classList.remove('motion-page-next', 'motion-page-prev');
      // Force reflow so the same directional animation restarts cleanly on consecutive turns
      void el.offsetWidth;
      el.classList.add(cls);
    }
    prevPageRef.current = pageNumber;
  }, [pageNumber]);

  // Debounced reading progress persistence
  useEffect(() => {
    if (!docId || !doc || pageNumber < 1) return;
    const timer = window.setTimeout(() => {
      const prevRead = new Set(doc.readPages || []);
      prevRead.add(pageNumber);
      const chapterProgress: Record<string, number> = { ...(doc.chapterProgress || {}) };
      for (const ch of doc.chapters || []) {
        const span = Math.max(1, ch.endPage - ch.startPage + 1);
        let readInCh = 0;
        for (let p = ch.startPage; p <= ch.endPage; p++) {
          if (prevRead.has(p)) readInCh++;
        }
        chapterProgress[ch.title] = Math.round((readInCh / span) * 100);
      }
      api
        .updateDocument(docId, {
          lastReadPage: pageNumber,
          markReadPage: pageNumber,
          chapterProgress,
        })
        .then((res) => {
          onDocumentUpdated?.(res.document);
        })
        .catch(() => {
          // non-blocking progress save
        });
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, pageNumber]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (e.key === 'Escape') {
        if (bookmarkModalOpen) {
          setBookmarkModalOpen(false);
        } else {
          onClose();
        }
        return;
      }
      if (isInput) return;
      if (e.key === 'ArrowLeft') {
        setPageNumber((p) => Math.max(1, p - 1));
      } else if (e.key === 'ArrowRight') {
        setPageNumber((p) => Math.min(totalPages, p + 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, totalPages, onClose, bookmarkModalOpen]);

  // In-document search results
  const searchMatches = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (q.length < 2) return [];
    const hits: Array<{ pageNumber: number; count: number; snippet: string }> = [];
    for (const p of pagesText) {
      const lower = p.text.toLowerCase();
      let idx = 0;
      let count = 0;
      let firstIdx = -1;
      while ((idx = lower.indexOf(q, idx)) !== -1) {
        if (firstIdx === -1) firstIdx = idx;
        count++;
        idx += q.length;
        if (count >= 25) break;
      }
      if (count > 0) {
        const start = Math.max(0, firstIdx - 45);
        const end = Math.min(p.text.length, firstIdx + 120);
        const snippet =
          (start > 0 ? '...' : '') +
          p.text.slice(start, end).replace(/\s+/g, ' ').trim() +
          (end < p.text.length ? '...' : '');
        hits.push({ pageNumber: p.pageNumber, count, snippet });
      }
    }
    return hits;
  }, [pagesText, searchTerm]);

  if (!doc) return null;

  const goToPage = (p: number) => {
    const safe = Math.max(1, Math.min(totalPages || 1, p));
    setPageNumber(safe);
  };

  const handleBookmarkClick = () => {
    setBookmarkNote(currentBookmark?.note || '');
    setBookmarkModalOpen(true);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[var(--bg-desk)]"
      role="dialog"
      aria-modal="true"
      aria-label={`Reading ${doc.displayTitle}`}
    >
      {/* Top Toolbar */}
      <header className="h-14 px-3 sm:px-4 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-between gap-2 shrink-0">
        {/* Left: title + panel toggles */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reader"
            className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="min-w-0 hidden sm:block">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate max-w-[260px]">
              {doc.displayTitle}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] truncate">{doc.subject}</p>
          </div>
          <div className="flex items-center gap-1 ml-1">
            <button
              type="button"
              onClick={() =>
                setLeftPanel((p) => (p === 'chapters' ? null : 'chapters'))
              }
              title="Chapters & Pages"
              className={`p-2 rounded-lg text-xs transition-colors ${
                leftPanel === 'chapters'
                  ? 'bg-[var(--accent-active)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]'
              }`}
            >
              <BookOpen className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setLeftPanel((p) => (p === 'search' ? null : 'search'))}
              title="Search inside PDF"
              className={`p-2 rounded-lg text-xs transition-colors ${
                leftPanel === 'search'
                  ? 'bg-[var(--accent-active)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setLeftPanel((p) => (p === 'notes' ? null : 'notes'))}
              title="Notes & Highlights"
              className={`p-2 rounded-lg text-xs transition-colors ${
                leftPanel === 'notes'
                  ? 'bg-[var(--accent-active)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]'
              }`}
            >
              <Highlighter className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Center: page nav & zoom */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-lg px-1.5 py-1">
            <button
              type="button"
              onClick={() => goToPage(pageNumber - 1)}
              disabled={pageNumber <= 1}
              aria-label="Previous page"
              className="p-1 rounded text-[var(--text-body)] hover:bg-[var(--bg-sidebar)] disabled:opacity-35"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = parseInt(pageInput, 10);
                if (!Number.isNaN(parsed)) goToPage(parsed);
              }}
              className="flex items-center gap-1 text-xs font-mono tabular-nums"
            >
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => {
                  const parsed = parseInt(pageInput, 10);
                  if (!Number.isNaN(parsed)) goToPage(parsed);
                  else setPageInput(String(pageNumber));
                }}
                aria-label="Current page number"
                className="w-10 text-center bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded px-1 py-0.5 text-[var(--text-primary)] text-xs focus:outline-none focus:border-[var(--accent)]"
              />
              <span className="text-[var(--text-muted)]">/ {totalPages}</span>
            </form>
            <button
              type="button"
              onClick={() => goToPage(pageNumber + 1)}
              disabled={pageNumber >= totalPages}
              aria-label="Next page"
              className="p-1 rounded text-[var(--text-body)] hover:bg-[var(--bg-sidebar)] disabled:opacity-35"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {readerMode === 'smart' && (
            <div className="hidden md:flex items-center gap-1 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-lg px-1.5 py-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                aria-label="Zoom out"
                className="p-1 rounded text-[var(--text-body)] hover:bg-[var(--bg-sidebar)]"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-body)] w-10 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
                aria-label="Zoom in"
                className="p-1 rounded text-[var(--text-body)] hover:bg-[var(--bg-sidebar)]"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Mode, Bookmark, Download, Ask AI */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              setReaderMode((m) => (m === 'smart' ? 'native' : 'smart'))
            }
            className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)] text-[var(--text-body)] whitespace-nowrap"
          >
            {readerMode === 'smart' ? 'Original View' : 'Smart Reader'}
          </button>

          <button
            type="button"
            onClick={handleBookmarkClick}
            title={currentBookmark ? 'Edit page bookmark' : 'Bookmark this page'}
            aria-label="Bookmark page"
            className={`p-2 rounded-lg transition-colors ${
              currentBookmark
                ? 'bg-[var(--accent-active)] text-[var(--accent-text)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-sidebar)]'
            }`}
          >
            <Bookmark
              className="w-4 h-4"
              fill={currentBookmark ? 'currentColor' : 'none'}
            />
          </button>

          <button
            type="button"
            onClick={() =>
              triggerDownload(`${fileUrl}?download=1`, `${doc.displayTitle}.pdf`)
            }
            title="Download original PDF"
            aria-label="Download original PDF"
            className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-sidebar)]"
          >
            <Download className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowAi((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              showAi
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                : 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)] hover:opacity-90'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Ask AI</span>
          </button>
        </div>
      </header>

      {/* Subtle reading progress indicator */}
      <div
        className="h-[3px] w-full bg-[var(--bar-track)] shrink-0 overflow-hidden"
        title={`Reading progress: ${readPct}%`}
      >
        <div
          className="h-full w-full bg-[var(--accent)] motion-progress-fill"
          style={{ transform: `scaleX(${Math.max(readPct > 0 ? 0.02 : 0, readPct / 100)})` }}
        />
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Drawer: Chapters, Search, or Notes/Highlights */}
        {leftPanel && (
          <aside className="hidden md:flex flex-col w-72 shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
            <div className="px-2.5 py-2.5 border-b border-[var(--border-hairline)]">
              <div className="relative grid grid-cols-3 p-0.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md bg-[var(--bg-surface)] shadow-xs"
                  style={{
                    transform:
                      leftPanel === 'chapters'
                        ? 'translateX(0%)'
                        : leftPanel === 'search'
                          ? 'translateX(100%)'
                          : 'translateX(200%)',
                    transition: 'transform var(--dur-base) var(--ease-calm)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setLeftPanel('chapters')}
                  className={`relative z-10 py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                    leftPanel === 'chapters'
                      ? 'text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Chapters
                </button>
                <button
                  type="button"
                  onClick={() => setLeftPanel('search')}
                  className={`relative z-10 py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                    leftPanel === 'search'
                      ? 'text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Find
                </button>
                <button
                  type="button"
                  onClick={() => setLeftPanel('notes')}
                  className={`relative z-10 py-1.5 rounded-md text-[11px] font-medium transition-colors tabular-nums ${
                    leftPanel === 'notes'
                      ? 'text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Notes ({docAnnotations.length})
                </button>
              </div>
            </div>

            {leftPanel === 'chapters' ? (
              <div className="flex-1 overflow-y-auto p-3 space-y-1">
                {doc.chapters.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] p-2">
                    No chapters detected for this PDF yet.
                  </p>
                ) : (
                  doc.chapters.map((ch, idx) => {
                    const isCurrent =
                      pageNumber >= ch.startPage && pageNumber <= ch.endPage;
                    return (
                      <button
                        key={`${ch.title}-${idx}`}
                        type="button"
                        onClick={() => goToPage(ch.startPage)}
                        className={`w-full text-left px-3 py-2 rounded-lg transition-colors ${
                          isCurrent
                            ? 'bg-[var(--accent-active)] text-[var(--accent-text)]'
                            : 'text-[var(--text-body)] hover:bg-[var(--bg-sidebar)]'
                        }`}
                      >
                        <div className="text-xs font-medium leading-snug">
                          {ch.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums mt-0.5">
                          pp. {ch.startPage}–{ch.endPage}
                        </div>
                      </button>
                    );
                  })
                )}

                {/* Document bookmarks list */}
                {bookmarks.some((b) => b.docId === doc.id) && (
                  <div className="mt-4 pt-3 border-t border-[var(--border-hairline)]">
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)] px-2 mb-1.5">
                      Bookmarks in this PDF
                    </div>
                    {bookmarks
                      .filter((b) => b.docId === doc.id)
                      .sort((a, b) => a.pageNumber - b.pageNumber)
                      .map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => goToPage(b.pageNumber)}
                          className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--bg-sidebar)] text-xs text-[var(--text-body)] flex items-center justify-between gap-2"
                        >
                          <span className="truncate">{b.note || `Page ${b.pageNumber}`}</span>
                          <span className="font-mono text-[11px] text-[var(--accent-text)] tabular-nums shrink-0">
                            p.{b.pageNumber}
                          </span>
                        </button>
                      ))}
                  </div>
                )}
              </div>
            ) : leftPanel === 'search' ? (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="p-3 border-b border-[var(--border-hairline)]">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Find word or phrase..."
                      className="w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] pl-8 pr-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-1.5 tabular-nums">
                    {searchTerm.trim().length < 2
                      ? 'Type at least 2 characters'
                      : `${searchMatches.length} matching ${
                          searchMatches.length === 1 ? 'page' : 'pages'
                        }`}
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-divider)]">
                  {searchMatches.map((m) => (
                    <button
                      key={m.pageNumber}
                      type="button"
                      onClick={() => goToPage(m.pageNumber)}
                      className={`w-full text-left px-3 py-2.5 hover:bg-[var(--bg-sidebar)] transition-colors ${
                        m.pageNumber === pageNumber ? 'bg-[var(--accent-soft)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] mb-1 tabular-nums">
                        <span className="font-mono font-semibold text-[var(--accent-text)]">
                          Page {m.pageNumber}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {m.count} {m.count === 1 ? 'hit' : 'hits'}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-[var(--text-body)] leading-relaxed line-clamp-3">
                        {highlightText(m.snippet, [searchTerm])}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                {docAnnotations.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] p-2 leading-relaxed">
                    Select any text inside the PDF page to highlight it, add a note, ask the AI tutor, or create a flashcard.
                  </p>
                ) : (
                  docAnnotations.map((ann) => {
                    const colorDef =
                      ANNOTATION_COLORS.find((c) => c.id === ann.color) || ANNOTATION_COLORS[0];
                    const isEditing = editingNoteId === ann.id;
                    return (
                      <div
                        key={ann.id}
                        className={`rounded-lg border p-2.5 space-y-1.5 ${colorDef.bg}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => goToPage(ann.pageNumber)}
                            className="font-mono text-[10.5px] font-semibold text-[var(--accent-text)] hover:underline tabular-nums"
                          >
                            Page {ann.pageNumber}
                          </button>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(isEditing ? null : ann.id);
                                setEditingNoteText(ann.note || '');
                              }}
                              className="text-[10.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                              {isEditing ? 'Cancel' : 'Note'}
                            </button>
                            <button
                              type="button"
                              aria-label="Delete highlight"
                              onClick={async () => {
                                await api.deleteAnnotation(ann.id);
                                onAnnotationsChange(
                                  annotations.filter((item) => item.id !== ann.id)
                                );
                              }}
                              className="p-0.5 text-[var(--text-muted)] hover:text-[var(--danger)]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <p className="text-[11.5px] text-[var(--text-primary)] leading-relaxed line-clamp-4">
                          “{ann.quote}”
                        </p>
                        {isEditing ? (
                          <div className="space-y-1.5 pt-1">
                            <textarea
                              rows={2}
                              value={editingNoteText}
                              onChange={(e) => setEditingNoteText(e.target.value)}
                              className="w-full rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await api.updateAnnotation(ann.id, {
                                  note: editingNoteText,
                                });
                                onAnnotationsChange(
                                  annotations.map((item) =>
                                    item.id === ann.id ? res.annotation : item
                                  )
                                );
                                setEditingNoteId(null);
                              }}
                              className="px-2.5 py-1 rounded bg-[var(--accent)] text-[var(--accent-ink)] text-[10.5px] font-semibold"
                            >
                              Save Note
                            </button>
                          </div>
                        ) : (
                          ann.note && (
                            <p className="text-[11px] text-[var(--text-secondary)] italic">
                              {ann.note}
                            </p>
                          )
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </aside>
        )}

        {/* Center PDF Canvas or Native Embed */}
        <main className="flex-1 overflow-auto bg-[var(--bg-desk)] flex flex-col items-center p-4 sm:p-6">
          {readerMode === 'native' ? (
            <iframe
              key={`${doc.id}-${pageNumber}`}
              src={`${fileUrl}#page=${pageNumber}`}
              title={doc.displayTitle}
              className="w-full h-full min-h-[75vh] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            />
          ) : loadingPdf ? (
            <div className="flex flex-col items-center justify-center my-auto text-[var(--text-secondary)] gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)]" />
              <span className="text-xs">Loading PDF document...</span>
            </div>
          ) : pdfError ? (
            <div className="max-w-md my-auto rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 text-center space-y-3 shadow-sm">
              <p className="text-xs text-[var(--danger)]">{pdfError}</p>
              <button
                type="button"
                onClick={() => setReaderMode('native')}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-semibold"
              >
                Switch to Original View
              </button>
            </div>
          ) : (
            <div
              ref={pageWrapRef}
              onMouseUp={() => {
                const sel = window.getSelection();
                const text = sel ? sel.toString().replace(/\s+/g, ' ').trim() : '';
                if (!sel || text.length < 3 || !pageWrapRef.current) {
                  setSelectionInfo(null);
                  return;
                }
                const range = sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
                if (!range) return;
                const rect = range.getBoundingClientRect();
                const wrapRect = pageWrapRef.current.getBoundingClientRect();
                setSelectionInfo({
                  text: text.slice(0, 1500),
                  x: Math.max(12, Math.min(wrapRect.width - 280, rect.left - wrapRect.left + rect.width / 2 - 140)),
                  y: Math.max(8, rect.top - wrapRect.top - 48),
                });
              }}
              className="relative shadow-lg rounded-sm overflow-visible bg-white border border-[var(--border-hairline)]"
            >
              <canvas ref={canvasRef} className="block" />

              {/* Search highlight boxes */}
              {highlights.length > 0 && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ width: canvasSize.w, height: canvasSize.h }}
                >
                  {highlights.map((r, idx) => (
                    <div
                      key={`${pageNumber}-${searchTerm}-${idx}`}
                      className="absolute bg-[#FDE047]/42 border border-[#CA8A04]/70 rounded-[2px] motion-highlight-pulse"
                      style={{
                        left: r.x,
                        top: r.y,
                        width: r.w,
                        height: r.h,
                      }}
                    />
                  ))}
                </div>
              )}

              {/* Aligned selectable text layer */}
              {textItems.length > 0 && canvasSize.w > 0 && (
                <div
                  className="absolute inset-0 overflow-hidden select-text"
                  style={{ width: canvasSize.w, height: canvasSize.h }}
                >
                  {textItems.map((it, idx) => (
                    <span
                      key={idx}
                      style={{
                        position: 'absolute',
                        left: `${it.left}px`,
                        top: `${it.top}px`,
                        fontSize: `${it.fontSize}px`,
                        lineHeight: 1,
                        whiteSpace: 'pre',
                        color: 'transparent',
                        transformOrigin: '0 0',
                        transform: `scaleX(${it.scaleX})${
                          it.angleDeg ? ` rotate(${it.angleDeg}deg)` : ''
                        }`,
                        cursor: 'text',
                      }}
                    >
                      {it.str}
                    </span>
                  ))}
                </div>
              )}

              {/* Floating selection action popover */}
              {selectionInfo && (
                <div
                  className="absolute z-30 flex items-center gap-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl px-2 py-1.5 motion-pop"
                  style={{ left: selectionInfo.x, top: selectionInfo.y }}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setHighlightDraftOpen(true);
                      setHighlightNote('');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
                  >
                    <Highlighter className="w-3 h-3 text-[var(--accent-text)]" />
                    Highlight
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const snippet = selectionInfo.text;
                      setAiPrefill({
                        prompt: `About this passage on page ${pageNumber}: "${snippet}"\n\nExplain this clearly and connect it to the surrounding PDF context.`,
                        depth: 'exam',
                        autoSend: false,
                      });
                      setShowAi(true);
                      setSelectionInfo(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
                  >
                    <MessageSquare className="w-3 h-3 text-[var(--accent-text)]" />
                    Ask AI
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const snippet = selectionInfo.text;
                      setAiPrefill({
                        prompt: `Explain this passage from page ${pageNumber} in very simple ELI5 terms: "${snippet}"`,
                        depth: 'eli5',
                        autoSend: true,
                      });
                      setShowAi(true);
                      setSelectionInfo(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3 text-[var(--accent-text)]" />
                    Explain Simply
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFlashcardDraft({
                        front: `What does "${selectionInfo.text.slice(0, 120)}${
                          selectionInfo.text.length > 120 ? '...' : ''
                        }" mean in ${doc.displayTitle}?`,
                        back: selectionInfo.text,
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] whitespace-nowrap"
                  >
                    <Layers className="w-3 h-3" />
                    Flashcard
                  </button>
                </div>
              )}

              {renderingPage && (
                <div className="absolute top-2 right-2 px-2 py-1 rounded bg-[#1F2421]/80 text-[11px] text-[#FCFBF8] flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Rendering...
                </div>
              )}
            </div>
          )}

          {readerNotice && (
            <div className="mt-3 px-3.5 py-2 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] text-xs text-[var(--accent-text)] font-medium">
              {readerNotice}
            </div>
          )}
        </main>

        {/* Right Drawer: Embedded AI Assistant scoped to current PDF */}
        {showAi && (
          <aside className="w-full max-w-[380px] border-l border-[var(--border-hairline)] shrink-0 hidden lg:block motion-drawer-right">
            <AssistantDrawer
              open={true}
              embedded={true}
              onClose={() => setShowAi(false)}
              documents={allDocuments}
              threads={chatThreads}
              onThreadsChange={onThreadsChange}
              scopedDocIds={[doc.id]}
              prefillPrompt={aiPrefill?.prompt || null}
              prefillDepth={aiPrefill?.depth || null}
              prefillAutoSend={Boolean(aiPrefill?.autoSend)}
              onClearPrefill={() => setAiPrefill(null)}
              onFlashcardsUpdated={onFlashcardsUpdated}
              onQuizFromAssistant={(preset) => {
                onClose();
                onQuizFromAssistant?.(preset);
              }}
              onOpenDocumentAtPage={(targetId, targetPage) => {
                if (targetId === doc.id) {
                  goToPage(targetPage);
                } else {
                  onOpenDocumentAtPage(targetId, targetPage);
                }
              }}
            />
          </aside>
        )}
      </div>

      {/* Inline Highlight Save Modal */}
      {highlightDraftOpen && selectionInfo && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0 bg-[#0B0F14]/40 dark:bg-black/65 backdrop-blur-xs motion-overlay-dim"
            onClick={() => setHighlightDraftOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4 shadow-xl motion-pop">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Save Highlight (Page {pageNumber})
              </h3>
              <button
                type="button"
                onClick={() => setHighlightDraftOpen(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-lg p-3 line-clamp-4">
              “{selectionInfo.text}”
            </p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[var(--text-muted)]">Color:</span>
              {ANNOTATION_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-label={c.label}
                  onClick={() => setHighlightColor(c.id)}
                  className={`w-6 h-6 rounded-full transition-transform ${
                    highlightColor === c.id ? 'ring-2 ring-[var(--text-primary)] scale-110' : ''
                  }`}
                  style={{ backgroundColor: c.swatch }}
                />
              ))}
            </div>
            <textarea
              rows={2}
              value={highlightNote}
              onChange={(e) => setHighlightNote(e.target.value)}
              placeholder="Optional study note..."
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHighlightDraftOpen(false)}
                className="px-3.5 py-2 rounded-lg bg-[var(--bg-sidebar)] text-xs text-[var(--text-body)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await api.createAnnotation({
                    docId: doc.id,
                    pageNumber,
                    quote: selectionInfo.text,
                    note: highlightNote,
                    color: highlightColor,
                  });
                  onAnnotationsChange([res.annotation, ...annotations]);
                  setHighlightDraftOpen(false);
                  setSelectionInfo(null);
                  setLeftPanel('notes');
                  setReaderNotice('Saved highlight to Notes & Highlights.');
                  window.setTimeout(() => setReaderNotice(''), 2500);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
              >
                Save Highlight
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Flashcard Draft Modal */}
      {flashcardDraft && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0 bg-[#0B0F14]/40 dark:bg-black/65 backdrop-blur-xs motion-overlay-dim"
            onClick={() => setFlashcardDraft(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4 shadow-xl motion-pop">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Make Flashcard ({doc.displayTitle}, p. {pageNumber})
              </h3>
              <button
                type="button"
                onClick={() => setFlashcardDraft(null)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-body)] mb-1">
                Front (Prompt)
              </label>
              <textarea
                rows={2}
                value={flashcardDraft.front}
                onChange={(e) =>
                  setFlashcardDraft({ ...flashcardDraft, front: e.target.value })
                }
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-body)] mb-1">
                Back (Source Excerpt / Answer)
              </label>
              <textarea
                rows={3}
                value={flashcardDraft.back}
                onChange={(e) =>
                  setFlashcardDraft({ ...flashcardDraft, back: e.target.value })
                }
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFlashcardDraft(null)}
                className="px-3.5 py-2 rounded-lg bg-[var(--bg-sidebar)] text-xs text-[var(--text-body)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await api.createFlashcards([
                    {
                      front: flashcardDraft.front,
                      back: flashcardDraft.back,
                      sourceDocId: doc.id,
                      sourceDocTitle: doc.displayTitle,
                      pageNumber,
                      subject: doc.subject,
                      topic: doc.topics[0] || doc.subject,
                      sourceAnswer: flashcardDraft.back,
                      isAiGenerated: false,
                    },
                  ]);
                  onFlashcardsUpdated?.(res.flashcards);
                  setFlashcardDraft(null);
                  setSelectionInfo(null);
                  setReaderNotice('Flashcard added to your deck.');
                  window.setTimeout(() => setReaderNotice(''), 2500);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
              >
                Save Flashcard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Bookmark Note Modal */}
      {bookmarkModalOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0 bg-[#0B0F14]/40 dark:bg-black/65 backdrop-blur-xs motion-overlay-dim"
            onClick={() => setBookmarkModalOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4 shadow-xl motion-pop">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {currentBookmark
                  ? `Edit Bookmark (Page ${pageNumber})`
                  : `Bookmark Page ${pageNumber}`}
              </h3>
              <button
                type="button"
                onClick={() => setBookmarkModalOpen(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              value={bookmarkNote}
              onChange={(e) => setBookmarkNote(e.target.value)}
              placeholder="Add an optional note (e.g. Bayes theorem formula, CPU scheduling comparison)..."
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              {currentBookmark ? (
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteBookmark(currentBookmark.id);
                    setBookmarkModalOpen(false);
                  }}
                  className="text-xs font-medium text-[var(--danger)] hover:underline"
                >
                  Remove Bookmark
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBookmarkModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg bg-[var(--bg-sidebar)] text-xs text-[var(--text-body)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onSaveBookmark(doc.id, pageNumber, bookmarkNote);
                    setBookmarkModalOpen(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
                >
                  Save Bookmark
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
