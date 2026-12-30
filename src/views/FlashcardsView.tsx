import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { Flashcard, FlashcardRating, PdfDocumentMeta } from '../types.ts';
import { api } from '../lib/api.ts';

interface FlashcardsViewProps {
  documents: PdfDocumentMeta[];
  flashcards: Flashcard[];
  presetFilter?: { docId?: string; subject?: string; dueOnly?: boolean; topic?: string } | null;
  onClearPreset: () => void;
  onFlashcardsUpdated: (next: Flashcard[]) => void;
  onOpenDocumentAtPage: (docId: string, pageNumber: number) => void;
  onStatsRefresh?: () => void;
}

type ScopeType = 'entire' | 'chapter' | 'subject' | 'topic' | 'pageRange';

function isDueNow(card: Flashcard): boolean {
  const ms = new Date(card.dueAt).getTime();
  return Number.isNaN(ms) || ms <= Date.now();
}

function formatDueRelative(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) return 'Due now';
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `In ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `In ${hrs}h`;
  const days = Math.round(hrs / 24);
  return `In ${days}d`;
}

function previewIntervalLabel(card: Flashcard, rating: FlashcardRating): string {
  const reps = card.repetitions || 0;
  const interval = card.intervalDays || 0;
  const ef = card.easeFactor || 2.5;
  if (rating === 'again') return '10m';
  if (rating === 'hard') {
    const d = reps === 0 ? 1 : Math.max(1, Math.round(Math.max(1, interval) * 1.2));
    return `${d}d`;
  }
  if (rating === 'good') {
    const d =
      reps === 0 ? 1 : reps === 1 ? 6 : Math.max(1, Math.round(Math.max(1, interval) * ef));
    return `${d}d`;
  }
  const d =
    reps === 0
      ? 4
      : reps === 1
      ? 10
      : Math.max(2, Math.round(Math.max(1, interval) * ef * 1.3));
  return `${d}d`;
}

export function FlashcardsView({
  documents,
  flashcards,
  presetFilter,
  onClearPreset,
  onFlashcardsUpdated,
  onOpenDocumentAtPage,
  onStatsRefresh,
}: FlashcardsViewProps) {
  const indexedDocs = useMemo(
    () => documents.filter((d) => d.status === 'indexed' || d.totalWords > 0),
    [documents]
  );

  // Filters
  const [deckMode, setDeckMode] = useState<'due' | 'all'>('due');
  const [filterSubject, setFilterSubject] = useState('all');
  const [filterDocId, setFilterDocId] = useState('all');
  const [filterTopic, setFilterTopic] = useState('');

  // Study session state
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [cardExit, setCardExit] = useState<'none' | 'left' | 'right'>('none');
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [sessionCorrect, setSessionCorrect] = useState(0);
  const [sessionComplete, setSessionComplete] = useState(false);
  const [sessionQueueIds, setSessionQueueIds] = useState<string[] | null>(null);

  // AI generation panel
  const [showGenerate, setShowGenerate] = useState(false);
  const [genDocId, setGenDocId] = useState('all');
  const [genScope, setGenScope] = useState<ScopeType>('entire');
  const [genChapter, setGenChapter] = useState('');
  const [genSubject, setGenSubject] = useState('');
  const [genTopic, setGenTopic] = useState('');
  const [genPageStart, setGenPageStart] = useState('1');
  const [genPageEnd, setGenPageEnd] = useState('10');
  const [genCount, setGenCount] = useState(8);
  const [generating, setGenerating] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const subjects = useMemo(
    () =>
      Array.from(
        new Set([
          ...flashcards.map((f) => f.subject),
          ...indexedDocs.map((d) => d.subject),
        ])
      )
        .filter(Boolean)
        .sort(),
      [flashcards, indexedDocs]
  );

  useEffect(() => {
    if (!presetFilter) return;
    if (presetFilter.docId) {
      setFilterDocId(presetFilter.docId);
      setGenDocId(presetFilter.docId);
    }
    if (presetFilter.subject) {
      setFilterSubject(presetFilter.subject);
      setGenSubject(presetFilter.subject);
    }
    if (typeof presetFilter.dueOnly === 'boolean') {
      setDeckMode(presetFilter.dueOnly ? 'due' : 'all');
    }
    if (presetFilter.topic) {
      setFilterTopic(presetFilter.topic);
      setDeckMode('all');
    }
    setIndex(0);
    setFlipped(false);
    setSessionComplete(false);
    setSessionQueueIds(null);
    onClearPreset();
  }, [presetFilter, onClearPreset]);

  const filteredCards = useMemo(() => {
    return flashcards.filter((fc) => {
      if (filterSubject !== 'all' && fc.subject.toLowerCase() !== filterSubject.toLowerCase()) {
        return false;
      }
      if (filterDocId !== 'all' && fc.sourceDocId !== filterDocId) {
        return false;
      }
      if (
        filterTopic.trim() &&
        !fc.topic.toLowerCase().includes(filterTopic.trim().toLowerCase()) &&
        !fc.front.toLowerCase().includes(filterTopic.trim().toLowerCase())
      ) {
        return false;
      }
      if (deckMode === 'due' && !isDueNow(fc)) {
        return false;
      }
      return true;
    });
  }, [flashcards, filterSubject, filterDocId, filterTopic, deckMode]);

  const dueCountTotal = useMemo(
    () => flashcards.filter(isDueNow).length,
    [flashcards]
  );

  const studyCards = useMemo(() => {
    if (!sessionQueueIds) return filteredCards;
    const byId = new Map(flashcards.map((fc) => [fc.id, fc]));
    return sessionQueueIds.map((id) => byId.get(id)).filter((c): c is Flashcard => Boolean(c));
  }, [sessionQueueIds, filteredCards, flashcards]);

  const activeCard = !sessionComplete && studyCards.length > 0 ? studyCards[Math.min(index, studyCards.length - 1)] : null;

  const nextDueLabel = useMemo(() => {
    const future = flashcards
      .map((fc) => new Date(fc.dueAt).getTime())
      .filter((ms) => !Number.isNaN(ms) && ms > Date.now())
      .sort((a, b) => a - b);
    if (future.length === 0) return 'None scheduled';
    return formatDueRelative(new Date(future[0]).toISOString());
  }, [flashcards]);

  const handleRate = async (rating: FlashcardRating) => {
    if (!activeCard || ratingBusy) return;
    setRatingBusy(true);
    setError('');
    try {
      const res = await api.reviewFlashcard(activeCard.id, rating);
      const updated = flashcards.map((fc) =>
        fc.id === activeCard.id ? res.flashcard : fc
      );
      onFlashcardsUpdated(updated);
      onStatsRefresh?.();

      setSessionReviewed((r) => r + 1);
      if (rating !== 'again') {
        setSessionCorrect((c) => c + 1);
      }

      // Slide card calmly left (Again) or right (Hard/Good/Easy) before showing next card
      setCardExit(rating === 'again' ? 'left' : 'right');
      const baseQueue = sessionQueueIds || studyCards.map((c) => c.id);
      window.setTimeout(() => {
        setFlipped(false);
        setCardExit('none');
        if (index + 1 >= baseQueue.length) {
          setSessionComplete(true);
          setSessionQueueIds(baseQueue);
        } else {
          setSessionQueueIds(baseQueue);
          setIndex((prev) => prev + 1);
        }
        setRatingBusy(false);
      }, 200);
      return;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save review rating.');
      setRatingBusy(false);
    }
  };

  useEffect(() => {
    if (!activeCard || showGenerate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        const map: Record<string, FlashcardRating> = {
          '1': 'again',
          '2': 'hard',
          '3': 'good',
          '4': 'easy',
        };
        void handleRate(map[e.key]);
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'j') {
        setFlipped(false);
        setIndex((i) => Math.min(studyCards.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'k') {
        setFlipped(false);
        setIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setGenerating(true);
    try {
      const res = await api.generateFlashcards({
        docId: genDocId,
        scope: genScope,
        chapter: genScope === 'chapter' ? genChapter : undefined,
        subject: genScope === 'subject' ? genSubject : undefined,
        topic: genScope === 'topic' ? genTopic : undefined,
        pageStart: genScope === 'pageRange' ? Number(genPageStart) || 1 : undefined,
        pageEnd: genScope === 'pageRange' ? Number(genPageEnd) || 10 : undefined,
        count: genCount,
      });
      onFlashcardsUpdated(res.flashcards);
      onStatsRefresh?.();
      if (res.created.length === 0) {
        setNotice(res.message || 'No flashcards could be generated from that scope.');
      } else {
        setNotice(`Generated ${res.created.length} grounded flashcards and added them to your deck.`);
        setShowGenerate(false);
        setSessionQueueIds(null);
        setIndex(0);
        setSessionComplete(false);
        setFlipped(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Flashcard generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteCard = async (id: string) => {
    try {
      await api.deleteFlashcard(id);
      const next = flashcards.filter((fc) => fc.id !== id);
      onFlashcardsUpdated(next);
      onStatsRefresh?.();
      if (sessionQueueIds) {
        const nextQ = sessionQueueIds.filter((qId) => qId !== id);
        setSessionQueueIds(nextQ.length > 0 ? nextQ : null);
      }
      setIndex((i) => Math.max(0, Math.min(i, Math.max(0, studyCards.length - 2))));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete flashcard.');
    }
  };

  const resetSession = (mode: 'due' | 'all') => {
    setDeckMode(mode);
    setSessionQueueIds(null);
    setIndex(0);
    setFlipped(false);
    setSessionReviewed(0);
    setSessionCorrect(0);
    setSessionComplete(false);
  };

  const selectedGenDoc = indexedDocs.find((d) => d.id === genDocId);
  const accuracyPct =
    sessionReviewed > 0 ? Math.round((sessionCorrect / sessionReviewed) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">
            Spaced-Repetition Flashcards
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            {dueCountTotal} due today · {flashcards.length} total cards · SM-2 adaptive scheduling
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowGenerate((v) => !v)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Generate Flashcards
        </button>
      </div>

      {/* Collapsible Generator */}
      {showGenerate && (
        <form onSubmit={handleGenerate} className="surface-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Generate Grounded Flashcards from PDFs
            </h3>
            <button
              type="button"
              onClick={() => setShowGenerate(false)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Source Document
              </label>
              <select
                value={genDocId}
                onChange={(e) => {
                  setGenDocId(e.target.value);
                  setGenChapter('');
                }}
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="all">All Indexed PDFs ({indexedDocs.length})</option>
                {indexedDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.displayTitle} ({d.pageCount}p)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Scope
              </label>
              <select
                value={genScope}
                onChange={(e) => setGenScope(e.target.value as ScopeType)}
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="entire">Entire PDF</option>
                <option value="chapter">Specific chapter</option>
                <option value="subject">Specific subject</option>
                <option value="topic">Specific topic</option>
                <option value="pageRange">Specific page range</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Card Count
              </label>
              <select
                value={genCount}
                onChange={(e) => setGenCount(Number(e.target.value))}
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none tabular-nums"
              >
                {[5, 8, 12, 16].map((n) => (
                  <option key={n} value={n}>
                    Up to {n} flashcards
                  </option>
                ))}
              </select>
            </div>
          </div>

          {genScope === 'chapter' && (
            <input
              type="text"
              value={genChapter}
              onChange={(e) => setGenChapter(e.target.value)}
              placeholder={
                selectedGenDoc?.chapters?.[0]?.title
                  ? `e.g. ${selectedGenDoc.chapters[0].title}`
                  : 'Chapter name or number'
              }
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          )}
          {genScope === 'subject' && (
            <select
              value={genSubject}
              onChange={(e) => setGenSubject(e.target.value)}
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="">Choose a subject...</option>
              {subjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          {genScope === 'topic' && (
            <input
              type="text"
              value={genTopic}
              onChange={(e) => setGenTopic(e.target.value)}
              placeholder="e.g. Normalization, Deadlocks, Bayes theorem"
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          )}
          {genScope === 'pageRange' && (
            <div className="grid grid-cols-2 max-w-xs gap-3">
              <input
                type="number"
                min={1}
                value={genPageStart}
                onChange={(e) => setGenPageStart(e.target.value)}
                placeholder="Start"
                className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs font-mono tabular-nums text-[var(--text-primary)]"
              />
              <input
                type="number"
                min={1}
                value={genPageEnd}
                onChange={(e) => setGenPageEnd(e.target.value)}
                placeholder="End"
                className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs font-mono tabular-nums text-[var(--text-primary)]"
              />
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={generating || indexedDocs.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold disabled:opacity-50"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generating...
                </>
              ) : (
                'Create Deck Cards'
              )}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] px-4 py-3 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-4 py-3 text-xs text-[var(--accent-text)] font-medium">
          {notice}
        </div>
      )}

      {/* Deck Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => resetSession('due')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              deckMode === 'due'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Due Today ({dueCountTotal})
          </button>
          <button
            type="button"
            onClick={() => resetSession('all')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              deckMode === 'all'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            All Cards ({flashcards.length})
          </button>
        </div>

        <select
          value={filterSubject}
          onChange={(e) => {
            setFilterSubject(e.target.value);
            setSessionQueueIds(null);
            setIndex(0);
            setFlipped(false);
            setSessionComplete(false);
          }}
          className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
        >
          <option value="all">All Subjects</option>
          {subjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={filterDocId}
          onChange={(e) => {
            setFilterDocId(e.target.value);
            setSessionQueueIds(null);
            setIndex(0);
            setFlipped(false);
            setSessionComplete(false);
          }}
          className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none max-w-[240px]"
        >
          <option value="all">All Documents</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.displayTitle}
            </option>
          ))}
        </select>

        {filterTopic && (
          <button
            type="button"
            onClick={() => {
              setFilterTopic('');
              setSessionQueueIds(null);
            }}
            className="text-xs text-[var(--accent-text)] hover:underline"
          >
            Topic: {filterTopic} ×
          </button>
        )}
      </div>

      {/* Review Stage */}
      {sessionComplete ? (
        <div className="surface-card rounded-2xl p-8 sm:p-10 text-center space-y-5 max-w-2xl mx-auto">
          <CheckCircle2 className="w-10 h-10 text-[var(--accent-text)] mx-auto" />
          <div>
            <h3 className="text-lg font-semibold text-[var(--text-primary)]">
              Review session complete
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Great calm focus. Your spaced-repetition intervals have been updated.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-4 max-w-md mx-auto pt-2">
            <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">Reviewed</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-[var(--text-primary)] mt-0.5">
                {sessionReviewed}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">Recall %</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-[var(--accent-text)] mt-0.5">
                {accuracyPct}%
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">Next Due</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
                {nextDueLabel}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => resetSession('all')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Practice All Cards
            </button>
            <button
              type="button"
              onClick={() => resetSession('due')}
              className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
            >
              Check Due Queue
            </button>
          </div>
        </div>
      ) : activeCard ? (
        <div className="max-w-3xl mx-auto space-y-4">
          {/* Progress & Nav */}
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] tabular-nums">
            <span>
              Card {index + 1} of {studyCards.length} · {activeCard.subject} · {activeCard.topic}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={index <= 0}
                onClick={() => {
                  setFlipped(false);
                  setIndex((i) => Math.max(0, i - 1));
                }}
                aria-label="Previous card"
                className="p-1.5 rounded-lg hover:bg-[var(--bg-sidebar)] disabled:opacity-35"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={index + 1 >= studyCards.length}
                onClick={() => {
                  setFlipped(false);
                  setIndex((i) => Math.min(studyCards.length - 1, i + 1));
                }}
                aria-label="Next card"
                className="p-1.5 rounded-lg hover:bg-[var(--bg-sidebar)] disabled:opacity-35"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="h-1.5 rounded-full bg-[var(--bar-track)] overflow-hidden">
            <div
              className="h-full w-full bg-[var(--accent)] motion-progress-fill"
              style={{
                transform: `scaleX(${Math.max(0.03, (index + 1) / Math.max(1, studyCards.length))})`,
              }}
            />
          </div>

          {/* 3D Flip Card Stage */}
          <div
            key={activeCard.id}
            className={`flashcard-scene ${
              cardExit === 'left'
                ? 'flashcard-exit-left'
                : cardExit === 'right'
                ? 'flashcard-exit-right'
                : 'flashcard-enter'
            }`}
          >
            <div
              onClick={() => setFlipped((f) => !f)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setFlipped((f) => !f);
              }}
              className={`flashcard-inner cursor-pointer ${flipped ? 'is-flipped' : ''}`}
            >
              {/* Front Face (Prompt) */}
              <div className="flashcard-face surface-card rounded-2xl p-6 sm:p-10 min-h-[300px] flex flex-col justify-between hover:border-[var(--accent-border)] transition-colors select-text shadow-md">
                <div className="flex items-center justify-between gap-3 text-[11px] text-[var(--text-muted)]">
                  <span className="font-medium text-[var(--accent-text)]">Prompt</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDocumentAtPage(activeCard.sourceDocId, activeCard.pageNumber);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--accent-soft)] hover:bg-[var(--accent-active)] text-[var(--accent-text)] font-medium whitespace-nowrap"
                    >
                      <FileText className="w-3 h-3" />
                      {activeCard.sourceDocTitle}, p. {activeCard.pageNumber}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteCard(activeCard.id);
                      }}
                      aria-label="Delete flashcard"
                      className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="my-6">
                  <p className="text-lg sm:text-xl font-semibold text-[var(--text-primary)] leading-relaxed text-center">
                    {activeCard.front}
                  </p>
                </div>

                <div className="text-center text-[11px] text-[var(--text-muted)]">
                  Click card or press Space to reveal answer
                </div>
              </div>

              {/* Back Face (Answer) */}
              <div className="flashcard-face flashcard-back surface-card rounded-2xl p-6 sm:p-10 min-h-[300px] w-full absolute inset-0 flex flex-col justify-between overflow-y-auto hover:border-[var(--accent-border)] transition-colors select-text shadow-md">
                <div className="flex items-center justify-between gap-3 text-[11px] text-[var(--text-muted)]">
                  <span className="font-medium text-[var(--accent-text)]">Answer</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDocumentAtPage(activeCard.sourceDocId, activeCard.pageNumber);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--accent-soft)] hover:bg-[var(--accent-active)] text-[var(--accent-text)] font-medium whitespace-nowrap"
                    >
                      <FileText className="w-3 h-3" />
                      {activeCard.sourceDocTitle}, p. {activeCard.pageNumber}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteCard(activeCard.id);
                      }}
                      aria-label="Delete flashcard"
                      className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="my-4 space-y-3.5">
                  <p className="text-xs text-[var(--text-muted)] pb-2 border-b border-[var(--border-divider)]">
                    {activeCard.front}
                  </p>
                  {activeCard.sourceAnswer && (
                    <div className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-3.5">
                      <div className="text-[11px] font-semibold text-[var(--text-body)] mb-1">
                        Source Answer (from PDF)
                      </div>
                      <p className="text-xs text-[var(--text-body)] leading-relaxed">
                        {activeCard.sourceAnswer}
                      </p>
                    </div>
                  )}
                  <div className="rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] p-4">
                    <div className="text-[11px] font-semibold text-[var(--accent-text)] mb-1">
                      {activeCard.isAiGenerated ? 'AI Explanation' : 'Answer'}
                    </div>
                    <p className="text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                      {activeCard.back}
                    </p>
                  </div>
                </div>

                <div className="text-center text-[11px] text-[var(--text-muted)]">
                  Rate your recall below or press keys 1–4
                </div>
              </div>
            </div>
          </div>

          {/* SM-2 Rating Bar */}
          {flipped ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  { id: 'again', label: 'Again', key: '1', cls: 'hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] hover:border-[var(--danger-border)]' },
                  { id: 'hard', label: 'Hard', key: '2', cls: 'hover:bg-[var(--warn-bg)] hover:text-[var(--warn)]' },
                  { id: 'good', label: 'Good', key: '3', cls: 'hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] hover:border-[var(--accent-border)]' },
                  { id: 'easy', label: 'Easy', key: '4', cls: 'hover:bg-[var(--accent-active)] hover:text-[var(--accent-text)] hover:border-[var(--accent-border)]' },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  disabled={ratingBusy}
                  onClick={() => void handleRate(btn.id)}
                  className={`rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] py-3 px-3 flex flex-col items-center gap-0.5 transition-colors disabled:opacity-50 ${btn.cls}`}
                >
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {btn.label}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                    {previewIntervalLabel(activeCard, btn.id)} · [{btn.key}]
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setFlipped(true)}
                className="px-6 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
              >
                Show Answer (Space)
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="surface-card rounded-2xl p-10 text-center space-y-3">
          <Layers className="w-8 h-8 text-[var(--text-muted)] opacity-60 mx-auto" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {deckMode === 'due' && flashcards.length > 0
              ? 'All caught up for today'
              : 'No flashcards in this deck yet'}
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            {deckMode === 'due' && flashcards.length > 0
              ? `Next scheduled card is due ${nextDueLabel.toLowerCase()}. Switch to All Cards to practice early.`
              : 'Generate grounded flashcards from any PDF above, save questions from Important Questions, or create cards from highlights while reading.'}
          </p>
          {deckMode === 'due' && flashcards.length > 0 && (
            <button
              type="button"
              onClick={() => resetSession('all')}
              className="mt-2 px-4 py-2 rounded-lg bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)]"
            >
              Browse All Cards ({flashcards.length})
            </button>
          )}
        </div>
      )}

      {/* Deck List Preview */}
      {flashcards.length > 0 && (
        <div className="space-y-3 pt-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
            Deck Cards ({filteredCards.length})
          </h3>
          <div className="divide-y divide-[var(--border-divider)] surface-card rounded-xl overflow-hidden">
            {filteredCards.slice(0, 30).map((fc, idx) => (
              <div
                key={fc.id}
                className="px-4 py-3.5 flex items-start justify-between gap-4 hover:bg-[var(--bg-elevated)] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSessionQueueIds(null);
                    setIndex(idx);
                    setFlipped(false);
                    setSessionComplete(false);
                  }}
                  className="text-left min-w-0 flex-1"
                >
                  <div className="text-xs font-medium text-[var(--text-primary)] line-clamp-1">
                    {fc.front}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums flex flex-wrap items-center gap-x-2">
                    <span>{fc.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span>{fc.topic}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {fc.sourceDocTitle}, p. {fc.pageNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={isDueNow(fc) ? 'text-[var(--accent-text)] font-medium' : ''}>
                      {formatDueRelative(fc.dueAt)}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteCard(fc.id)}
                  aria-label="Delete card"
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)] shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
