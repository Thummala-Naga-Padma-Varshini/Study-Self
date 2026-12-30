import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type {
  AppSettings,
  AuthState,
  BookmarkItem,
  ChatThread,
  DashboardStats,
  ExplanationDepth,
  ExtractedQuestion,
  Flashcard,
  FolderItem,
  NavSection,
  PdfAnnotation,
  PdfDocumentMeta,
  QuizAttempt,
  SearchHistoryItem,
} from './types.ts';
import { api, setOnAuthFailure } from './lib/api.ts';
import { toggleThemeWithTransition } from './lib/themeTransition.ts';
import { Sidebar } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { AmbientBackdrop } from './components/AmbientBackdrop.tsx';
import { AdminAuthModal } from './components/AdminAuthModal.tsx';
import { AssistantDrawer } from './components/AssistantDrawer.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { DocumentEditModal } from './components/DocumentEditModal.tsx';
import { PdfReaderModal } from './components/PdfReaderModal.tsx';
import { ScratchpadDrawer } from './components/ScratchpadDrawer.tsx';
import { ShortcutsModal } from './components/ShortcutsModal.tsx';
import { DashboardView } from './views/DashboardView.tsx';
import { LibraryView } from './views/LibraryView.tsx';
import { UploadView } from './views/UploadView.tsx';
import { SearchView } from './views/SearchView.tsx';
import { QuestionsView } from './views/QuestionsView.tsx';
import { FlashcardsView } from './views/FlashcardsView.tsx';
import { QuizView } from './views/QuizView.tsx';
import { ExplorerView } from './views/ExplorerView.tsx';
import { BookmarksView } from './views/BookmarksView.tsx';
import { RecentView } from './views/RecentView.tsx';
import { SettingsView } from './views/SettingsView.tsx';

const EMPTY_STATS: DashboardStats = {
  totalDocuments: 0,
  indexedDocuments: 0,
  processingDocuments: 0,
  failedDocuments: 0,
  totalPages: 0,
  totalWords: 0,
  storageUsedBytes: 0,
  storageLimitBytes: 500 * 1024 * 1024,
  totalBookmarks: 0,
  totalQuestions: 0,
  totalFolders: 0,
  mostSearchedTopics: [],
  dueFlashcardsCount: 0,
  totalFlashcards: 0,
  quizAccuracy: null,
  totalQuizAttempts: 0,
  studyStreakDays: 0,
  todayStudyMinutes: 0,
  weakTopics: [],
};

const DEFAULT_SETTINGS: AppSettings = {
  studentName: '',
  targetExam: '',
  storageLimitMb: 500,
  autoIndexOnUpload: true,
  defaultReaderMode: 'smart',
  defaultZoom: 1.15,
};

const DEFAULT_AUTH: AuthState = {
  authenticated: false,
  role: 'student',
  needsSetup: false,
  envConfigured: false,
};

export default function App() {
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState('');
  const [auth, setAuth] = useState<AuthState>(DEFAULT_AUTH);
  const [adminAuthOpen, setAdminAuthOpen] = useState(false);
  const isAdmin = auth.authenticated && auth.role === 'admin';

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('folioiq_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [ambientEnabled, setAmbientEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('folioiq_ambient') !== 'off';
    } catch {
      return true;
    }
  });

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('folioiq_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('folioiq_ambient', ambientEnabled ? 'on' : 'off');
    } catch {
      // ignore storage errors
    }
  }, [ambientEnabled]);

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('folioiq_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [documents, setDocuments] = useState<PdfDocumentMeta[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [questions, setQuestions] = useState<ExtractedQuestion[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);
  const [chatThreads, setChatThreads] = useState<ChatThread[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);

  const [libraryFolderPreset, setLibraryFolderPreset] = useState<string>('all');
  const [searchQueryPreset, setSearchQueryPreset] = useState<string>('');
  const [questionPreset, setQuestionPreset] = useState<{
    docId?: string;
    topic?: string;
    chapter?: string;
  } | null>(null);
  const [flashcardPreset, setFlashcardPreset] = useState<{
    docId?: string;
    subject?: string;
    dueOnly?: boolean;
    topic?: string;
  } | null>(null);
  const [quizPreset, setQuizPreset] = useState<{
    docId?: string;
    topic?: string;
    chapter?: string;
    subject?: string;
  } | null>(null);
  const [assistantPrefill, setAssistantPrefill] = useState<{
    prompt: string;
    depth?: ExplanationDepth;
    autoSend?: boolean;
    docIds?: string[];
  } | null>(null);

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<PdfDocumentMeta | null>(null);
  const [readerState, setReaderState] = useState<{
    docId: string;
    page: number;
    highlight?: string;
  } | null>(null);

  // Global keyboard shortcuts (Ctrl/Cmd+K, Alt+T, Alt+N, ?)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }

      if (e.altKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        toggleThemeWithTransition(null, () =>
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
        );
        return;
      }

      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setScratchpadOpen((open) => !open);
        return;
      }

      if (!isEditable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [data, authData] = await Promise.all([
        api.bootstrap(),
        api.authMe().catch(() => DEFAULT_AUTH),
      ]);
      setDocuments(data.documents);
      setFolders(data.folders);
      setBookmarks(data.bookmarks);
      setQuestions(data.questions);
      setFlashcards(data.flashcards || []);
      setQuizAttempts(data.quizAttempts || []);
      setAnnotations(data.annotations || []);
      setSearchHistory(data.searchHistory);
      setChatThreads(data.chatThreads);
      setSettings(data.settings);
      setStats(data.stats);
      setAuth(authData);
      setBootError('');
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Unable to load library.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Reset UI back to read-only student state if an admin session expires
  useEffect(() => {
    setOnAuthFailure(() => {
      setAuth((prev) => ({
        ...prev,
        authenticated: false,
        role: 'student',
        email: undefined,
      }));
      setEditingDoc(null);
      setActiveSection((sec) => (sec === 'upload' ? 'dashboard' : sec));
      setAdminAuthOpen(true);
    });
    return () => setOnAuthFailure(null);
  }, []);

  // Guard upload route client-side for students
  useEffect(() => {
    if (!isAdmin && activeSection === 'upload') {
      setActiveSection('dashboard');
    }
  }, [isAdmin, activeSection]);

  // Poll automatically only while documents are actively processing
  const hasProcessing = documents.some(
    (d) => d.status === 'processing' || d.status === 'uploaded'
  );
  useEffect(() => {
    if (!hasProcessing) return;
    const timer = setInterval(() => {
      void loadAll();
    }, 2500);
    return () => clearInterval(timer);
  }, [hasProcessing, loadAll]);

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('folioiq_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const openDocument = useCallback(
    async (docOrId: PdfDocumentMeta | string, page = 1, highlight?: string) => {
      const id = typeof docOrId === 'string' ? docOrId : docOrId.id;
      setReaderState({ docId: id, page, highlight });
      try {
        const res = await api.updateDocument(id, { markViewed: true });
        setDocuments((prev) =>
          prev.map((d) => (d.id === id ? res.document : d))
        );
      } catch {
        // viewer still opens cleanly even if view counter update fails
      }
    },
    []
  );

  const handleNavigate = (section: NavSection, folderId?: string) => {
    if (section === 'upload' && !isAdmin) {
      setActiveSection('dashboard');
      return;
    }
    if (section === 'library') {
      setLibraryFolderPreset(folderId || 'all');
    }
    setActiveSection(section);
  };

  const handleSignOut = useCallback(async () => {
    try {
      const next = await api.authLogout();
      setAuth(next);
    } catch {
      setAuth((prev) => ({
        ...prev,
        authenticated: false,
        role: 'student',
        email: undefined,
      }));
    }
    setEditingDoc(null);
    setActiveSection((sec) => (sec === 'upload' ? 'dashboard' : sec));
  }, []);

  const handleSearchSubmit = (q: string) => {
    setSearchQueryPreset(q);
    setActiveSection('search');
  };

  const activeReaderDoc = readerState
    ? documents.find((d) => d.id === readerState.docId) || null
    : null;

  if (loading) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)] gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)]" />
        <span className="text-xs font-medium">Loading FolioIQ library...</span>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-full flex overflow-hidden bg-transparent text-[var(--text-primary)]">
      {/* Unified calm ambient backdrop fixed at z-0 behind translucent app glass */}
      <AmbientBackdrop theme={theme} enabled={ambientEnabled} />

      <Sidebar
        activeSection={activeSection}
        onSelect={(s) => handleNavigate(s)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapse}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onOpenAssistant={() => setAssistantOpen(true)}
        stats={stats}
        isAdmin={isAdmin}
        authEmail={auth.email}
        needsSetup={auth.needsSetup}
        onOpenAdminAuth={() => setAdminAuthOpen(true)}
        onSignOut={() => void handleSignOut()}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative z-[1] bg-transparent">
        <TopBar
          activeSection={activeSection}
          theme={theme}
          ambientEnabled={ambientEnabled}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onToggleAmbient={() => setAmbientEnabled((prev) => !prev)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onGoUpload={() => handleNavigate('upload')}
          onOpenAssistant={() => setAssistantOpen(true)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onOpenScratchpad={() => setScratchpadOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onStudySessionLogged={() => void loadAll()}
          isAdmin={isAdmin}
        />

        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 bg-transparent">
          <div key={activeSection} className="max-w-[1320px] mx-auto motion-view-enter">
            {bootError && (
              <div className="mb-6 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] px-4 py-3 text-xs text-[var(--danger)] flex items-center justify-between gap-4">
                <span>{bootError}</span>
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  className="font-semibold underline whitespace-nowrap"
                >
                  Retry
                </button>
              </div>
            )}

            {activeSection === 'dashboard' && (
              <DashboardView
                documents={documents}
                folders={folders}
                searchHistory={searchHistory}
                annotationsCount={annotations.length}
                stats={stats}
                studentName={settings.studentName}
                onSearchSubmit={handleSearchSubmit}
                onOpenDocument={(doc, p) => void openDocument(doc, p)}
                onNavigate={handleNavigate}
                onPracticeWeakTopic={(topic, docId) => {
                  setQuizPreset({ topic, docId });
                  setActiveSection('quiz');
                }}
                isAdmin={isAdmin}
              />
            )}

            {activeSection === 'library' && (
              <LibraryView
                key={libraryFolderPreset}
                documents={documents}
                folders={folders}
                initialFolderId={libraryFolderPreset}
                onOpenDocument={(doc, p) => void openDocument(doc, p)}
                onEditDocument={(doc) => {
                  if (isAdmin) setEditingDoc(doc);
                }}
                onDeleteDocument={async (docId) => {
                  const res = await api.deleteDocument(docId);
                  setDocuments((prev) => prev.filter((d) => d.id !== docId));
                  setBookmarks((prev) => prev.filter((b) => b.docId !== docId));
                  setQuestions((prev) => prev.filter((q) => q.sourceDocId !== docId));
                  setFlashcards((prev) => prev.filter((fc) => fc.sourceDocId !== docId));
                  setAnnotations((prev) => prev.filter((a) => a.docId !== docId));
                  setStats(res.stats);
                }}
                onReindexDocument={async (docId) => {
                  const res = await api.reindexDocument(docId);
                  setDocuments((prev) =>
                    prev.map((d) => (d.id === docId ? res.document : d))
                  );
                  setStats(res.stats);
                }}
                onCreateFolder={async (name, color, description) => {
                  const res = await api.createFolder({ name, color, description });
                  setFolders((prev) => [...prev, res.folder]);
                  setStats(res.stats);
                }}
                onDeleteFolder={async (folderId) => {
                  const res = await api.deleteFolder(folderId);
                  setFolders((prev) => prev.filter((f) => f.id !== folderId));
                  setDocuments((prev) =>
                    prev.map((d) =>
                      d.folderId === folderId ? { ...d, folderId: null } : d
                    )
                  );
                  setStats(res.stats);
                }}
                onGoUpload={() => handleNavigate('upload')}
                isAdmin={isAdmin}
              />
            )}

            {activeSection === 'upload' && isAdmin && (
              <UploadView
                documents={documents}
                folders={folders}
                onUploadFiles={async (files, options, onProgress) => {
                  const res = await api.uploadPdfs(files, options, onProgress);
                  if (res.uploaded.length > 0) {
                    setDocuments((prev) => [...res.uploaded, ...prev]);
                  }
                  setStats(res.stats);
                  return res;
                }}
                onOpenDocument={(doc, p) => void openDocument(doc, p)}
                onEditDocument={(doc) => setEditingDoc(doc)}
                onReindexDocument={async (docId) => {
                  const res = await api.reindexDocument(docId);
                  setDocuments((prev) =>
                    prev.map((d) => (d.id === docId ? res.document : d))
                  );
                  setStats(res.stats);
                }}
                onDeleteDocument={async (docId) => {
                  const res = await api.deleteDocument(docId);
                  setDocuments((prev) => prev.filter((d) => d.id !== docId));
                  setBookmarks((prev) => prev.filter((b) => b.docId !== docId));
                  setQuestions((prev) => prev.filter((q) => q.sourceDocId !== docId));
                  setFlashcards((prev) => prev.filter((fc) => fc.sourceDocId !== docId));
                  setAnnotations((prev) => prev.filter((a) => a.docId !== docId));
                  setStats(res.stats);
                }}
              />
            )}

            {activeSection === 'search' && (
              <SearchView
                documents={documents}
                folders={folders}
                searchHistory={searchHistory}
                initialQuery={searchQueryPreset}
                onClearInitialQuery={() => setSearchQueryPreset('')}
                onOpenDocumentAtPage={(docId, page, highlight) =>
                  void openDocument(docId, page, highlight)
                }
                onHistoryUpdated={loadAll}
                onClearHistory={async () => {
                  const res = await api.clearSearchHistory();
                  setSearchHistory([]);
                  setStats(res.stats);
                }}
              />
            )}

            {activeSection === 'questions' && (
              <QuestionsView
                documents={documents}
                questions={questions}
                presetFilter={questionPreset}
                onClearPreset={() => setQuestionPreset(null)}
                onQuestionsUpdated={(next) => {
                  setQuestions(next);
                  setStats((s) => ({ ...s, totalQuestions: next.length }));
                }}
                onFlashcardsUpdated={(next) => {
                  setFlashcards(next);
                  void loadAll();
                }}
                onOpenDocumentAtPage={(docId, page) => void openDocument(docId, page)}
              />
            )}

            {activeSection === 'flashcards' && (
              <FlashcardsView
                documents={documents}
                flashcards={flashcards}
                presetFilter={flashcardPreset}
                onClearPreset={() => setFlashcardPreset(null)}
                onFlashcardsUpdated={(next) => {
                  setFlashcards(next);
                }}
                onStatsRefresh={() => void loadAll()}
                onOpenDocumentAtPage={(docId, page) => void openDocument(docId, page)}
              />
            )}

            {activeSection === 'quiz' && (
              <QuizView
                documents={documents}
                attempts={quizAttempts}
                preset={quizPreset}
                onClearPreset={() => setQuizPreset(null)}
                onAttemptsUpdated={(next) => {
                  setQuizAttempts(next);
                }}
                onFlashcardsUpdated={(next) => {
                  setFlashcards(next);
                }}
                onStatsRefresh={() => void loadAll()}
                onOpenDocumentAtPage={(docId, page) => void openDocument(docId, page)}
              />
            )}

            {activeSection === 'explorer' && (
              <ExplorerView
                documents={documents}
                flashcards={flashcards}
                quizAttempts={quizAttempts}
                onOpenDocumentAtPage={(docId, page) => void openDocument(docId, page)}
                onExtractForTopic={(docId, topic) => {
                  setQuestionPreset({ docId, topic });
                  setActiveSection('questions');
                }}
                onSearchTopic={handleSearchSubmit}
                onQuizTopic={(docId, topic) => {
                  setQuizPreset({ docId, topic });
                  setActiveSection('quiz');
                }}
                onFlashcardsTopic={(docId, topic) => {
                  setFlashcardPreset({ docId, topic, dueOnly: false });
                  setActiveSection('flashcards');
                }}
                onAskAiTopic={(docId, topic) => {
                  setAssistantPrefill({
                    prompt: `Explain the key concepts of "${topic}" from my uploaded PDFs.`,
                    depth: 'exam',
                    autoSend: false,
                    docIds: docId ? [docId] : undefined,
                  });
                  setAssistantOpen(true);
                }}
              />
            )}

            {activeSection === 'bookmarks' && (
              <BookmarksView
                bookmarks={bookmarks}
                onOpenDocumentAtPage={(docId, page) => void openDocument(docId, page)}
                onUpdateBookmark={async (id, note) => {
                  const res = await api.updateBookmark(id, note);
                  setBookmarks((prev) =>
                    prev.map((b) => (b.id === id ? res.bookmark : b))
                  );
                }}
                onDeleteBookmark={async (id) => {
                  const res = await api.deleteBookmark(id);
                  setBookmarks((prev) => prev.filter((b) => b.id !== id));
                  setStats(res.stats);
                }}
              />
            )}

            {activeSection === 'recent' && (
              <RecentView
                documents={documents}
                folders={folders}
                onOpenDocument={(doc, p) => void openDocument(doc, p)}
                onClearRecent={async () => {
                  await api.clearRecent();
                  setDocuments((prev) =>
                    prev.map((d) => ({ ...d, lastViewedAt: null }))
                  );
                }}
              />
            )}

            {activeSection === 'settings' && (
              <SettingsView
                settings={settings}
                stats={stats}
                theme={theme}
                ambientEnabled={ambientEnabled}
                auth={auth}
                onChangeTheme={setTheme}
                onChangeAmbient={setAmbientEnabled}
                onSaveSettings={async (patch) => {
                  const res = await api.updateSettings(patch);
                  setSettings(res.settings);
                  setStats(res.stats);
                }}
                onResetLibrary={async () => {
                  const next = await api.resetLibrary();
                  setDocuments(next.documents);
                  setFolders(next.folders);
                  setBookmarks(next.bookmarks);
                  setQuestions(next.questions);
                  setFlashcards(next.flashcards || []);
                  setQuizAttempts(next.quizAttempts || []);
                  setAnnotations(next.annotations || []);
                  setSearchHistory(next.searchHistory);
                  setChatThreads(next.chatThreads);
                  setSettings(next.settings);
                  setStats(next.stats);
                }}
                onOpenAdminAuth={() => setAdminAuthOpen(true)}
                onSignOut={() => void handleSignOut()}
              />
            )}
          </div>
        </main>
      </div>

      {/* Rename & Organize Modal */}
      <DocumentEditModal
        doc={editingDoc}
        folders={folders}
        onClose={() => setEditingDoc(null)}
        onSave={async (docId, patch) => {
          const res = await api.updateDocument(docId, patch);
          setDocuments((prev) =>
            prev.map((d) => (d.id === docId ? res.document : d))
          );
          setBookmarks((prev) =>
            prev.map((b) =>
              b.docId === docId ? { ...b, docTitle: res.document.displayTitle } : b
            )
          );
          setQuestions((prev) =>
            prev.map((q) =>
              q.sourceDocId === docId
                ? { ...q, sourceDocTitle: res.document.displayTitle }
                : q
            )
          );
          setFlashcards((prev) =>
            prev.map((fc) =>
              fc.sourceDocId === docId
                ? { ...fc, sourceDocTitle: res.document.displayTitle }
                : fc
            )
          );
          setAnnotations((prev) =>
            prev.map((ann) =>
              ann.docId === docId
                ? { ...ann, docTitle: res.document.displayTitle }
                : ann
            )
          );
        }}
      />

      {/* Slide-over Global AI Assistant */}
      <AssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        documents={documents}
        threads={chatThreads}
        onThreadsChange={setChatThreads}
        scopedDocIds={assistantPrefill?.docIds}
        prefillPrompt={assistantPrefill?.prompt || null}
        prefillDepth={assistantPrefill?.depth || null}
        prefillAutoSend={Boolean(assistantPrefill?.autoSend)}
        onClearPrefill={() => setAssistantPrefill(null)}
        onFlashcardsUpdated={(next) => {
          setFlashcards(next);
          void loadAll();
        }}
        onQuizFromAssistant={(preset) => {
          setAssistantOpen(false);
          setQuizPreset(preset);
          setActiveSection('quiz');
        }}
        onOpenDocumentAtPage={(docId, page) => {
          setAssistantOpen(false);
          void openDocument(docId, page);
        }}
      />

      {/* Integrated Fullscreen PDF Reader */}
      <PdfReaderModal
        doc={activeReaderDoc}
        initialPage={readerState?.page || 1}
        initialSearch={readerState?.highlight || ''}
        defaultReaderMode={settings.defaultReaderMode}
        defaultZoom={settings.defaultZoom}
        bookmarks={bookmarks}
        annotations={annotations}
        allDocuments={documents}
        chatThreads={chatThreads}
        onThreadsChange={setChatThreads}
        onSaveBookmark={async (docId, pageNumber, note) => {
          const res = await api.saveBookmark({ docId, pageNumber, note });
          setBookmarks((prev) => {
            const exists = prev.some((b) => b.id === res.bookmark.id);
            return exists
              ? prev.map((b) => (b.id === res.bookmark.id ? res.bookmark : b))
              : [res.bookmark, ...prev];
          });
          setStats(res.stats);
        }}
        onDeleteBookmark={async (bookmarkId) => {
          const res = await api.deleteBookmark(bookmarkId);
          setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
          setStats(res.stats);
        }}
        onAnnotationsChange={setAnnotations}
        onFlashcardsUpdated={(next) => {
          setFlashcards(next);
          void loadAll();
        }}
        onDocumentUpdated={(updatedDoc) => {
          setDocuments((prev) =>
            prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d))
          );
        }}
        onQuizFromAssistant={(preset) => {
          setQuizPreset(preset);
          setActiveSection('quiz');
        }}
        onOpenDocumentAtPage={(docId, page) => void openDocument(docId, page)}
        onClose={() => setReaderState(null)}
      />

      {/* Global Command Palette (Ctrl+K / Cmd+K) */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        documents={documents}
        folders={folders}
        bookmarks={bookmarks}
        theme={theme}
        onNavigate={handleNavigate}
        onOpenDocument={(docId, page) => void openDocument(docId, page)}
        onSearchSubmit={handleSearchSubmit}
        onToggleTheme={() =>
          toggleThemeWithTransition(null, () =>
            setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
          )
        }
        onOpenAssistant={() => setAssistantOpen(true)}
        onOpenScratchpad={() => setScratchpadOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        isAdmin={isAdmin}
      />

      {/* Floating Study Scratchpad Drawer */}
      <ScratchpadDrawer
        open={scratchpadOpen}
        onClose={() => setScratchpadOpen(false)}
      />

      {/* Keyboard Shortcuts Cheat Sheet (?) */}
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      {/* Admin Sign-In / First-Run Setup Modal */}
      <AdminAuthModal
        open={adminAuthOpen}
        auth={auth}
        onClose={() => setAdminAuthOpen(false)}
        onSuccess={(next) => {
          setAuth(next);
          void loadAll();
        }}
      />
    </div>
  );
}
