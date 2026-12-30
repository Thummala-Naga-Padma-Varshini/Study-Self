import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ClipboardCheck,
  Clock,
  FileText,
  Folder,
  Layers,
  Search,
  Upload,
} from 'lucide-react';
import type {
  DashboardStats,
  FolderItem,
  NavSection,
  PdfDocumentMeta,
  SearchHistoryItem,
} from '../types.ts';
import { formatBytes, formatRelativeTime } from '../lib/format.tsx';
import { DocStatusText } from '../components/StatusText.tsx';
import { DailyChecklistCard } from '../components/DailyChecklistCard.tsx';
import animeStudyLibraryImg from '../assets/images/anime_study_library_1798645191481.jpg';

interface DashboardViewProps {
  documents: PdfDocumentMeta[];
  folders: FolderItem[];
  searchHistory: SearchHistoryItem[];
  annotationsCount: number;
  stats: DashboardStats;
  studentName: string;
  onSearchSubmit: (query: string) => void;
  onOpenDocument: (doc: PdfDocumentMeta, page?: number) => void;
  onNavigate: (section: NavSection, folderId?: string) => void;
  onPracticeWeakTopic?: (topic: string, docId?: string) => void;
  isAdmin: boolean;
}

export function DashboardView({
  documents,
  folders,
  searchHistory,
  annotationsCount,
  stats,
  studentName,
  onSearchSubmit,
  onOpenDocument,
  onNavigate,
  onPracticeWeakTopic,
  isAdmin,
}: DashboardViewProps) {
  const [query, setQuery] = useState('');
  const [activityTab, setActivityTab] = useState<'accessed' | 'uploaded'>('accessed');

  const recentUploads = useMemo(
    () =>
      [...documents]
        .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())
        .slice(0, 6),
    [documents]
  );

  const recentViewed = useMemo(
    () =>
      [...documents]
        .filter((d) => d.lastViewedAt)
        .sort(
          (a, b) =>
            new Date(b.lastViewedAt || 0).getTime() -
            new Date(a.lastViewedAt || 0).getTime()
        )
        .slice(0, 6),
    [documents]
  );

  const continueDoc = recentViewed[0] || recentUploads[0] || null;
  const continueLastPage = continueDoc?.lastReadPage || 1;
  const continueReadPct =
    continueDoc && continueDoc.pageCount > 0
      ? Math.min(
          100,
          Math.round(((continueDoc.readPages?.length || 0) / continueDoc.pageCount) * 100)
        )
      : 0;

  const continueChapter = useMemo(() => {
    if (!continueDoc || !continueDoc.chapters?.length) return null;
    return (
      continueDoc.chapters.find(
        (ch) => continueLastPage >= ch.startPage && continueLastPage <= ch.endPage
      ) || continueDoc.chapters[0]
    );
  }, [continueDoc, continueLastPage]);

  const totalPagesRead = useMemo(
    () => documents.reduce((sum, d) => sum + (d.readPages?.length || 0), 0),
    [documents]
  );

  const uniqueTopicsCount = useMemo(() => {
    const set = new Set<string>();
    for (const d of documents) {
      for (const t of d.topics || []) {
        if (t.trim()) set.add(t.trim().toLowerCase());
      }
    }
    return set.size;
  }, [documents]);

  // High-yield clickable topic row: prefer mostSearchedTopics, fall back to indexed doc topics
  const topicChips = useMemo(() => {
    if (stats.mostSearchedTopics.length > 0) {
      return stats.mostSearchedTopics.slice(0, 8).map((t) => ({
        label: t.topic,
        count: t.count,
      }));
    }
    const freq = new Map<string, number>();
    for (const d of documents) {
      for (const t of d.topics || []) {
        const clean = t.trim();
        if (!clean) continue;
        freq.set(clean, (freq.get(clean) || 0) + 1);
      }
    }
    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([label, count]) => ({ label, count }));
  }, [stats.mostSearchedTopics, documents]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) {
      onNavigate('search');
      return;
    }
    onSearchSubmit(clean);
  };

  const folderName = (folderId: string | null) =>
    folders.find((f) => f.id === folderId)?.name || 'Uncategorized';

  const greeting = studentName ? `Welcome back, ${studentName}` : 'Your Study Workspace';

  const activeActivityDocs = activityTab === 'accessed' ? recentViewed : recentUploads;

  return (
    <div className="space-y-5">
      {/* 1. Compact Top Hero Strip (12-col split: 8 / 4) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left (8 cols): Greeting, concise AI Search bar & 3 quick-action buttons */}
        <div
          className="motion-enter lg:col-span-8 relative overflow-hidden rounded-2xl surface-card flex flex-col justify-center"
          style={{ animationDelay: '0ms' }}
        >
          <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
            <img
              src="/src/assets/images/empty_library_visual_1798621965652.jpg"
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-right"
              style={{ opacity: 'var(--hero-img-opacity)' }}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <div className="absolute inset-0 hero-banner-overlay" />
          </div>

          <div className="relative z-10 p-5 sm:p-6 space-y-4">
            <div className="max-w-2xl">
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] leading-snug">
                {greeting}
              </h2>
              <p className="text-xs sm:text-[13.5px] text-[var(--text-secondary)] mt-1">
                Search across your uploaded PDFs by subject, chapter, or natural language and jump straight to the page.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find Normalization in DBMS, or search any topic..."
                  className="w-full rounded-xl bg-[var(--surface-glass-hover)] border border-[var(--border-strong)] pl-10 pr-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <span>Search PDFs</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('upload')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--accent-active)] border border-[var(--accent-border)] text-xs font-semibold text-[var(--accent-text)] transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload PDF
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('quiz')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                Start Quiz
              </button>
              <button
                type="button"
                onClick={() => onNavigate('flashcards')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                Review Flashcards
                {stats.dueFlashcardsCount > 0 && (
                  <span className="font-mono tabular-nums text-[var(--accent-text)] font-semibold">
                    ({stats.dueFlashcardsCount})
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Right (4 cols): Continue Studying Resume Card */}
        <div
          className="motion-enter lg:col-span-4 rounded-2xl surface-card p-5 flex flex-col justify-between gap-4"
          style={{ animationDelay: '40ms' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Continue Studying
            </span>
            {continueDoc && (
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                {continueReadPct}% read
              </span>
            )}
          </div>

          {continueDoc ? (
            <>
              <div className="space-y-1.5 min-w-0">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)] leading-snug line-clamp-2">
                  {continueDoc.displayTitle}
                </h3>
                <p className="text-xs text-[var(--text-muted)] truncate tabular-nums">
                  {continueDoc.subject || folderName(continueDoc.folderId)}
                  {continueChapter ? ` · ${continueChapter.title}` : ''}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] font-mono tabular-nums">
                  Page {continueLastPage} of {continueDoc.pageCount || 1}
                </p>
              </div>

              <div className="space-y-3">
                <div className="h-1.5 rounded-full bg-[var(--bar-track)] overflow-hidden">
                  <div
                    className="h-full w-full rounded-full bg-[var(--accent)] motion-progress-fill"
                    style={{
                      transform: `scaleX(${Math.max(continueReadPct > 0 ? 0.05 : 0.02, continueReadPct / 100)})`,
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onOpenDocument(continueDoc, continueLastPage)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <span>Resume p. {continueLastPage}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col justify-between gap-4">
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {isAdmin
                  ? 'Upload your first textbook, lecture slide deck, or question bank to track reading progress here.'
                  : 'No PDFs have been added to the shared library yet. Check back once an admin uploads study materials.'}
              </p>
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => onNavigate('upload')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload PDF</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('library')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-[var(--text-primary)] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <span>Open Library</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 2. Focus KPI Row (4 equal compact cards — storage moved to Sidebar & Settings) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate('library')}
          className="motion-enter surface-card-hover rounded-xl p-4 text-left"
          style={{ animationDelay: '80ms' }}
        >
          <div className="text-xs font-medium text-[var(--text-secondary)]">Indexed PDFs</div>
          <div className="font-mono text-2xl font-semibold text-[var(--text-primary)] tabular-nums mt-1.5">
            {stats.indexedDocuments}
            <span className="text-sm font-normal text-[var(--text-muted)]">
              /{stats.totalDocuments}
            </span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-1">
            {totalPagesRead} pages read · {stats.totalPages} total
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('flashcards')}
          className="motion-enter surface-card-hover rounded-xl p-4 text-left"
          style={{ animationDelay: '120ms' }}
        >
          <div className="text-xs font-medium text-[var(--text-secondary)]">Due Flashcards</div>
          <div className="font-mono text-2xl font-semibold text-[var(--accent-text)] tabular-nums mt-1.5">
            {stats.dueFlashcardsCount}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-1">
            {stats.totalFlashcards} cards · {stats.totalQuestions} questions
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('quiz')}
          className="motion-enter surface-card-hover rounded-xl p-4 text-left"
          style={{ animationDelay: '160ms' }}
        >
          <div className="text-xs font-medium text-[var(--text-secondary)]">Quiz Accuracy</div>
          <div className="font-mono text-2xl font-semibold text-[var(--text-primary)] tabular-nums mt-1.5">
            {stats.quizAccuracy !== null ? `${stats.quizAccuracy}%` : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-1">
            {stats.totalBookmarks} bookmarks · {annotationsCount} notes
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('explorer')}
          className="motion-enter surface-card-hover rounded-xl p-4 text-left"
          style={{ animationDelay: '200ms' }}
        >
          <div className="text-xs font-medium text-[var(--text-secondary)]">Study Streak</div>
          <div className="font-mono text-2xl font-semibold text-[var(--text-primary)] tabular-nums mt-1.5">
            {stats.studyStreakDays}d
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-1">
            {stats.todayStudyMinutes}m today · {uniqueTopicsCount} topics
          </div>
        </button>
      </section>

      {/* 3. Empty Library centered onboarding OR Middle Main Split (7 / 5) */}
      {documents.length === 0 ? (
        <section className="surface-card rounded-2xl p-8 sm:p-10 text-center max-w-2xl mx-auto">
          <div className="anime-library-frame w-36 h-36 sm:w-44 sm:h-44 rounded-2xl overflow-hidden mx-auto mb-5 bg-[var(--bg-elevated)]">
            <img
              src={animeStudyLibraryImg}
              alt="Cozy anime-style sunlit study desk with books, notes, lamp, and tea"
              referrerPolicy="no-referrer"
              className="anime-library-img w-full h-full object-cover"
            />
          </div>
          <h3 className="font-display text-lg font-semibold text-[var(--text-primary)] mb-2">
            Your study library is ready
          </h3>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed mb-6 max-w-lg mx-auto">
            Upload textbooks, lecture notes, or previous year papers. FolioIQ indexes every page so you can search in natural language, generate flashcards, and run grounded practice quizzes.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {isAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold transition-colors"
              >
                <Upload className="w-4 h-4" />
                Upload Your First PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('library')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-[var(--text-primary)] text-xs font-medium transition-colors"
            >
              {isAdmin ? 'Manage Subject Folders' : 'Browse Subject Folders'}
            </button>
          </div>
        </section>
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left (7 cols): Folders & Subjects Grid + High-Yield Topics + Daily Study Checklist */}
          <div className="lg:col-span-7 space-y-5">
            {/* Folders & Subjects Grid */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Folders &amp; Subjects
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('library')}
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap"
                >
                  {isAdmin ? 'Organize library' : 'Browse library'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {folders.map((folder) => {
                  const count = documents.filter((d) => d.folderId === folder.id).length;
                  const barColor = folder.color || '#255E4B';
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => onNavigate('library', folder.id)}
                      className="surface-card-hover rounded-xl p-4 text-left flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Folder className="w-4 h-4 shrink-0" style={{ color: barColor }} />
                        <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                          {count} {count === 1 ? 'PDF' : 'PDFs'}
                        </span>
                      </div>
                      <div className="space-y-2 min-w-0">
                        <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                          {folder.name}
                        </div>
                        <div className="h-1 rounded-full bg-[var(--bar-track)] overflow-hidden">
                          <div
                            className="h-full w-full rounded-full motion-progress-fill"
                            style={{
                              transform: `scaleX(${count > 0 ? 1 : 0.22})`,
                              backgroundColor: barColor,
                              opacity: count > 0 ? 0.8 : 0.35,
                            }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Most Searched / High-Yield Topics */}
            <div className="surface-card rounded-xl p-4 sm:p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Most Searched &amp; High-Yield Topics
                </h3>
                {searchHistory.length > 0 && (
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {searchHistory.length} searches
                  </span>
                )}
              </div>
              {topicChips.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Search or index a few PDFs to surface your highest-yield topics here.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {topicChips.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => onSearchSubmit(chip.label)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--accent-soft)] border border-[var(--border-hairline)] hover:border-[var(--accent-border)] text-xs text-[var(--text-body)] hover:text-[var(--accent-text)] transition-colors whitespace-nowrap"
                    >
                      <span>{chip.label}</span>
                      <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                        {chip.count}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Weak Topics (compact, only shown when present) */}
            {stats.weakTopics.length > 0 && (
              <div className="surface-card rounded-xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Topics to Revise
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Based on recent quiz misses and flashcard lapses
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('quiz')}
                    className="text-xs font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap"
                  >
                    Open Quizzes
                  </button>
                </div>
                <div className="divide-y divide-[var(--border-divider)]">
                  {stats.weakTopics.slice(0, 4).map((item) => (
                    <div
                      key={`${item.subject}-${item.topic}`}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {item.topic}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate tabular-nums">
                          {item.subject} · {item.reason}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (onPracticeWeakTopic) {
                            onPracticeWeakTopic(item.topic, item.docId);
                          } else {
                            onNavigate('quiz');
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--accent-active)] text-[11px] font-semibold text-[var(--accent-text)] whitespace-nowrap shrink-0"
                      >
                        Practice
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Daily Study Checklist Widget */}
            <DailyChecklistCard />
          </div>

          {/* Right (5 cols): Single Tabbed Activity Card with sliding indicator */}
          <div
            className="motion-enter lg:col-span-5 surface-card rounded-xl overflow-hidden"
            style={{ animationDelay: '240ms' }}
          >
            <div className="p-3 border-b border-[var(--border-divider)] flex items-center justify-between gap-2">
              <div
                className="relative grid grid-cols-2 p-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)]"
                role="tablist"
                aria-label="Recent library activity"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-md bg-[var(--bg-surface)] shadow-xs transition-transform duration-[220ms]"
                  style={{
                    transform:
                      activityTab === 'accessed' ? 'translateX(0%)' : 'translateX(100%)',
                    transitionTimingFunction: 'var(--ease-calm)',
                  }}
                />
                <button
                  type="button"
                  role="tab"
                  aria-selected={activityTab === 'accessed'}
                  onClick={() => setActivityTab('accessed')}
                  className={`relative z-10 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activityTab === 'accessed'
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Recently Accessed
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activityTab === 'uploaded'}
                  onClick={() => setActivityTab('uploaded')}
                  className={`relative z-10 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activityTab === 'uploaded'
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Recently Uploaded
                </button>
              </div>

              <button
                type="button"
                onClick={() => onNavigate(activityTab === 'accessed' ? 'recent' : 'library')}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap shrink-0 pr-1"
              >
                {activityTab === 'accessed' ? 'History' : 'View all'}
              </button>
            </div>

            {activeActivityDocs.length === 0 ? (
              <div className="px-5 py-12 text-center text-xs text-[var(--text-muted)]">
                {activityTab === 'accessed'
                  ? 'Documents you open in the reader will appear here.'
                  : 'Uploaded PDFs will appear here once added.'}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-divider)]">
                {activeActivityDocs.map((doc) => {
                  const pct =
                    doc.pageCount > 0
                      ? Math.min(
                          100,
                          Math.round(((doc.readPages?.length || 0) / doc.pageCount) * 100)
                        )
                      : 0;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onOpenDocument(doc, doc.lastReadPage || 1)}
                      className="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] flex items-center justify-center shrink-0">
                        {activityTab === 'accessed' ? (
                          <Clock className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {doc.displayTitle}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
                          {doc.subject || folderName(doc.folderId)} ·{' '}
                          {activityTab === 'accessed'
                            ? `p. ${doc.lastReadPage || 1} (${pct}%)`
                            : `${doc.pageCount || 0} pages · ${formatBytes(doc.sizeBytes)}`}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-0.5 shrink-0">
                        {activityTab === 'uploaded' && <DocStatusText status={doc.status} />}
                        <span className="text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                          {formatRelativeTime(
                            activityTab === 'accessed' ? doc.lastViewedAt : doc.uploadedAt
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
