import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  Trash2,
} from 'lucide-react';
import type { ExtractedQuestion, Flashcard, PdfDocumentMeta } from '../types.ts';
import { api } from '../lib/api.ts';
import { exportQuestionsAsMarkdown } from '../lib/format.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';

interface QuestionsViewProps {
  documents: PdfDocumentMeta[];
  questions: ExtractedQuestion[];
  presetFilter?: { docId?: string; topic?: string; chapter?: string } | null;
  onClearPreset: () => void;
  onQuestionsUpdated: (next: ExtractedQuestion[]) => void;
  onFlashcardsUpdated?: (next: Flashcard[]) => void;
  onOpenDocumentAtPage: (docId: string, pageNumber: number) => void;
}

type ExtractionMode =
  | 'important'
  | 'extract-all'
  | 'repeated'
  | 'exam-oriented'
  | 'generate'
  | 'with-answers';

type ScopeType = 'entire' | 'chapter' | 'subject' | 'topic' | 'pageRange';

const MODE_LABELS: Array<{ id: ExtractionMode; label: string }> = [
  { id: 'important', label: 'Important Questions' },
  { id: 'extract-all', label: 'Extract All Questions' },
  { id: 'repeated', label: 'Frequently Repeated' },
  { id: 'exam-oriented', label: 'Exam-Oriented' },
  { id: 'generate', label: 'Generate Practice Questions' },
  { id: 'with-answers', label: 'With Answers & Explanations' },
];

export function QuestionsView({
  documents,
  questions,
  presetFilter,
  onClearPreset,
  onQuestionsUpdated,
  onFlashcardsUpdated,
  onOpenDocumentAtPage,
}: QuestionsViewProps) {
  const indexedDocs = useMemo(
    () => documents.filter((d) => d.status === 'indexed' || d.totalWords > 0),
    [documents]
  );

  const [docId, setDocId] = useState<string>('all');
  const [scope, setScope] = useState<ScopeType>('entire');
  const [chapter, setChapter] = useState('');
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [pageStart, setPageStart] = useState('1');
  const [pageEnd, setPageEnd] = useState('10');
  const [mode, setMode] = useState<ExtractionMode>('important');
  const [customQuery, setCustomQuery] = useState('');
  const [count, setCount] = useState(8);

  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filterImportance, setFilterImportance] = useState<'all' | 'High' | 'Medium' | 'Low'>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [studyMode, setStudyMode] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [savedFlashcardIds, setSavedFlashcardIds] = useState<Record<string, boolean>>({});
  const [savingDeck, setSavingDeck] = useState(false);

  const selectedDoc = documents.find((d) => d.id === docId);
  const availableSubjects = Array.from(
    new Set(indexedDocs.map((d) => d.subject).filter(Boolean))
  ).sort();

  useEffect(() => {
    if (!presetFilter) return;
    if (presetFilter.docId) setDocId(presetFilter.docId);
    if (presetFilter.topic) {
      setScope('topic');
      setTopic(presetFilter.topic);
    } else if (presetFilter.chapter) {
      setScope('chapter');
      setChapter(presetFilter.chapter);
    }
    onClearPreset();
  }, [presetFilter, onClearPreset]);

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setExtracting(true);
    try {
      const res = await api.extractQuestions({
        docId,
        scope,
        chapter: scope === 'chapter' ? chapter : undefined,
        subject: scope === 'subject' ? subject : undefined,
        topic: scope === 'topic' ? topic : undefined,
        pageStart: scope === 'pageRange' ? Number(pageStart) || 1 : undefined,
        pageEnd: scope === 'pageRange' ? Number(pageEnd) || 10 : undefined,
        mode,
        customQuery: customQuery.trim() || undefined,
        count,
      });

      if (res.questions.length === 0) {
        setNotice(
          res.message ||
            'No matching questions could be found in the selected scope. Try broadening the chapter, topic, or page range.'
        );
      } else {
        setNotice(
          `Extracted ${res.questions.length} grounded ${
            res.questions.length === 1 ? 'question' : 'questions'
          } with exact source page references.`
        );
      }

      if (res.allQuestions) {
        onQuestionsUpdated(res.allQuestions);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Question extraction failed.');
    } finally {
      setExtracting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteQuestion(id);
      onQuestionsUpdated(questions.filter((q) => q.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete question.');
    }
  };

  const handleCopy = (q: ExtractedQuestion) => {
    const text = `Q${q.questionNumber}. ${q.questionText}\nSource: ${q.sourceDocTitle} (p. ${q.pageNumber})\n${
      q.sourceAnswer ? `Source Answer: ${q.sourceAnswer}\n` : ''
    }AI Explanation: ${q.aiExplanation}`;
    void navigator.clipboard.writeText(text);
    setCopiedId(q.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleExportMd = () => {
    const md = exportQuestionsAsMarkdown(visibleQuestions);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'folioiq-important-questions.md';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const visibleQuestions = questions.filter(
    (q) => filterImportance === 'all' || q.importance === filterImportance
  );

  useEffect(() => {
    if (!studyMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button') {
        return;
      }
      const nextHidden = visibleQuestions.find((q) => !revealedIds[q.id]);
      if (nextHidden) {
        e.preventDefault();
        setRevealedIds((prev) => ({ ...prev, [nextHidden.id]: true }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studyMode, visibleQuestions, revealedIds]);

  const toFlashcardPayload = (q: ExtractedQuestion) => ({
    front: q.questionText,
    back: q.aiExplanation || q.sourceAnswer || 'Review source page for answer.',
    sourceDocId: q.sourceDocId,
    sourceDocTitle: q.sourceDocTitle,
    pageNumber: q.pageNumber,
    subject: q.subject,
    topic: q.topic,
    chapter: q.chapter,
    sourceAnswer: q.sourceAnswer,
    isAiGenerated: q.isAiGeneratedExplanation,
  });

  const handleSaveAsFlashcard = async (q: ExtractedQuestion) => {
    setError('');
    try {
      const res = await api.createFlashcards([toFlashcardPayload(q)]);
      setSavedFlashcardIds((prev) => ({ ...prev, [q.id]: true }));
      onFlashcardsUpdated?.(res.flashcards);
      setNotice(
        res.created.length > 0
          ? `Saved Q${q.questionNumber} to your Flashcards deck.`
          : `Q${q.questionNumber} is already in your Flashcards deck.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save flashcard.');
    }
  };

  const handleBulkSaveFlashcards = async () => {
    if (visibleQuestions.length === 0 || savingDeck) return;
    setError('');
    setSavingDeck(true);
    try {
      const res = await api.createFlashcards(visibleQuestions.map(toFlashcardPayload));
      const nextMap: Record<string, boolean> = { ...savedFlashcardIds };
      for (const q of visibleQuestions) nextMap[q.id] = true;
      setSavedFlashcardIds(nextMap);
      onFlashcardsUpdated?.(res.flashcards);
      setNotice(
        res.created.length > 0
          ? `Added ${res.created.length} ${res.created.length === 1 ? 'card' : 'cards'} to your Flashcards deck.`
          : 'All filtered questions are already in your Flashcards deck.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send questions to deck.');
    } finally {
      setSavingDeck(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">
            Important Questions Extraction
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Extract exam-relevant questions strictly grounded in your uploaded PDFs. Source
            answers from the PDF and AI-generated explanations are always clearly separated.
          </p>
        </div>

        {questions.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportMd}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Markdown
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-muted)] hover:text-[var(--danger)] bg-[var(--bg-sidebar)] hover:bg-[var(--danger-bg)] whitespace-nowrap"
            >
              Clear All
            </button>
          </div>
        )}
      </div>

      {/* Extraction Controls */}
      <form
        onSubmit={handleExtract}
        className="surface-card rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Source Document
            </label>
            <select
              value={docId}
              onChange={(e) => {
                setDocId(e.target.value);
                setChapter('');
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
              Scope Filter
            </label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as ScopeType)}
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
              Question Count
            </label>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none tabular-nums"
            >
              {[5, 8, 10, 15, 20].map((n) => (
                <option key={n} value={n}>
                  Up to {n} questions
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Conditional scope inputs */}
        {scope === 'chapter' && (
          <div>
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Chapter Name or Number
            </label>
            {selectedDoc && selectedDoc.chapters.length > 0 ? (
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={chapter}
                  onChange={(e) => setChapter(e.target.value)}
                  className="flex-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option value="">Choose a detected chapter...</option>
                  {selectedDoc.chapters.map((c, idx) => (
                    <option key={`${c.title}-${idx}`} value={c.title}>
                      {c.title} (pp. {c.startPage}–{c.endPage})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={chapter}
                  onChange={(e) => setChapter(e.target.value)}
                  placeholder="Or type chapter name"
                  className="flex-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            ) : (
              <input
                type="text"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="e.g. Chapter 2, Transactions & Concurrency"
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              />
            )}
          </div>
        )}

        {scope === 'subject' && (
          <div>
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Subject
            </label>
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="">Select a subject...</option>
              {availableSubjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        )}

        {scope === 'topic' && (
          <div>
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Topic Focus
            </label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Normal forms, Deadlocks, Bayes theorem, COCOMO"
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        )}

        {scope === 'pageRange' && (
          <div className="grid grid-cols-2 max-w-xs gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Start Page
              </label>
              <input
                type="number"
                min={1}
                value={pageStart}
                onChange={(e) => setPageStart(e.target.value)}
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs font-mono text-[var(--text-primary)] tabular-nums focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                End Page
              </label>
              <input
                type="number"
                min={1}
                value={pageEnd}
                onChange={(e) => setPageEnd(e.target.value)}
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs font-mono text-[var(--text-primary)] tabular-nums focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Mode segmented buttons */}
        <div>
          <label className="block text-xs font-medium text-[var(--text-body)] mb-2">
            Extraction Mode
          </label>
          <div className="flex flex-wrap gap-1.5">
            {MODE_LABELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === item.id
                    ? 'bg-[var(--accent-active)] text-[var(--accent-text)] border border-[var(--accent-border)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Natural language instruction */}
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={customQuery}
            onChange={(e) => setCustomQuery(e.target.value)}
            placeholder="Optional instruction (e.g. Focus on SQL queries, numericals, or short-answer definitions)"
            className="flex-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-4 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={extracting || indexedDocs.length === 0}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {extracting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Extracting...
              </>
            ) : (
              'Extract Questions'
            )}
          </button>
        </div>
      </form>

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

      {/* Results Header, Study Mode & Importance filter */}
      {questions.length > 0 && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
              Saved Questions ({visibleQuestions.length})
            </h3>
            <button
              type="button"
              onClick={() => {
                setStudyMode((prev) => {
                  const next = !prev;
                  if (next) setRevealedIds({});
                  return next;
                });
              }}
              aria-pressed={studyMode}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                studyMode
                  ? 'bg-[var(--accent-active)] text-[var(--accent-text)] border-[var(--accent-border)]'
                  : 'bg-[var(--bg-sidebar)] text-[var(--text-body)] hover:text-[var(--text-primary)] border-[var(--border-hairline)]'
              }`}
            >
              {studyMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {studyMode ? 'Study Mode: Answers Hidden' : 'Study Mode (Hide Answers)'}
            </button>
            <button
              type="button"
              onClick={() => void handleBulkSaveFlashcards()}
              disabled={savingDeck || visibleQuestions.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-sidebar)] hover:bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--border-hairline)] hover:border-[var(--accent-border)] transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Layers className="w-3.5 h-3.5" />
              {savingDeck ? 'Sending...' : 'Send Filtered to Deck'}
            </button>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-hairline)]">
            {(['all', 'High', 'Medium', 'Low'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setFilterImportance(lvl)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  filterImportance === lvl
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {lvl === 'all' ? 'All' : lvl}
              </button>
            ))}
          </div>
        </div>
      )}

      {studyMode && visibleQuestions.length > 0 && (
        <p className="text-[11px] text-[var(--text-muted)]">
          Recall each answer first, then click Reveal Answer or press{' '}
          <kbd className="font-mono px-1.5 py-0.5 rounded bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] text-[var(--text-body)]">
            Space
          </kbd>{' '}
          to check the next hidden card.
        </p>
      )}

      {/* Questions List */}
      {visibleQuestions.length === 0 ? (
        <div className="surface-card rounded-xl p-10 text-center">
          <HelpCircle className="w-8 h-8 text-[var(--text-muted)] opacity-60 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
            {indexedDocs.length === 0
              ? 'Upload and index a PDF first'
              : 'No questions extracted yet'}
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            Choose a PDF, chapter, topic, or page range above and extract grounded exam
            questions with verified page citations.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleQuestions.map((q) => (
            <article key={q.id} className="surface-card rounded-xl p-5 sm:p-6 space-y-4">
              {/* Top line: quiet unboxed metadata */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-[var(--text-muted)] mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      Q{q.questionNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-semibold ${
                        q.importance === 'High'
                          ? 'text-[#1E5641] dark:text-[#6FC2A4]'
                          : q.importance === 'Medium'
                          ? 'text-[#925713] dark:text-[#E8B96A]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {q.importance} Priority
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{q.kind.replace('-', ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span>{q.chapter}</span>
                    <span aria-hidden="true">·</span>
                    <span>{q.topic}</span>
                  </div>
                  <h4 className="text-[15px] sm:text-base font-semibold text-[var(--text-primary)] leading-snug">
                    {q.questionText}
                  </h4>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void handleSaveAsFlashcard(q)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                      savedFlashcardIds[q.id]
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent-border)]'
                        : 'bg-[var(--bg-sidebar)] text-[var(--text-body)] hover:text-[var(--accent-text)] hover:bg-[var(--accent-soft)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {savedFlashcardIds[q.id] ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Layers className="w-3.5 h-3.5" />
                    )}
                    {savedFlashcardIds[q.id] ? 'In Deck' : 'Save as Flashcard'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDocumentAtPage(q.sourceDocId, q.pageNumber)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--accent-active)] text-xs font-medium text-[var(--accent-text)] whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    p. {q.pageNumber}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(q)}
                    aria-label="Copy question"
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
                  >
                    {copiedId === q.id ? (
                      <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(q.id)}
                    aria-label="Delete question"
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Source & Importance reason */}
              <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                <span className="text-[var(--text-primary)] font-medium">Why important:</span>{' '}
                {q.importanceReason}
                <span className="mx-2 text-[var(--border-strong)]" aria-hidden="true">
                  |
                </span>
                <span className="text-[var(--text-muted)]">
                  Source PDF: {q.sourceDocTitle} (Page {q.pageNumber})
                </span>
              </div>

              {/* Clear separation between Source Answer and AI Explanation, with Study Mode blur-to-reveal */}
              <div className="space-y-2.5 pt-2 border-t border-[var(--border-divider)]">
                <div className="relative">
                  <div
                    aria-hidden={studyMode && !revealedIds[q.id]}
                    className={`grid grid-cols-1 md:grid-cols-2 gap-3 ${
                      studyMode && !revealedIds[q.id]
                        ? 'answer-blur-hidden pointer-events-none'
                        : 'answer-blur-revealed'
                    }`}
                  >
                    <div className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-3.5">
                      <div className="text-[11px] font-semibold text-[var(--text-body)] mb-1.5">
                        Source Answer (from PDF)
                      </div>
                      <p className="text-xs text-[var(--text-body)] leading-relaxed">
                        {q.sourceAnswer
                          ? q.sourceAnswer
                          : 'No explicit answer was printed in the source PDF excerpt.'}
                      </p>
                    </div>

                    <div className="rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] p-3.5">
                      <div className="text-[11px] font-semibold text-[var(--accent-text)] mb-1.5">
                        AI-Generated Explanation
                      </div>
                      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                        {q.aiExplanation}
                      </p>
                    </div>
                  </div>

                  {studyMode && !revealedIds[q.id] && (
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [q.id]: true }))
                      }
                      className="motion-pop absolute inset-0 rounded-lg bg-[var(--surface-glass)]/55 hover:bg-[var(--accent-soft)]/70 border border-dashed border-[var(--border-strong)] hover:border-[var(--accent-border)] flex flex-col items-center justify-center gap-1 transition-colors duration-[220ms] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)]">
                        <Eye className="w-4 h-4" />
                        Reveal Answer
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Click or press Space to sharpen
                      </span>
                    </button>
                  )}
                </div>

                {studyMode && revealedIds[q.id] && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => {
                          const next = { ...prev };
                          delete next[q.id];
                          return next;
                        })
                      }
                      className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      Hide answer again
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        title="Clear all saved questions?"
        description="This permanently removes all extracted and generated questions from your list. Your uploaded PDFs will not be affected."
        confirmLabel="Clear Questions"
        onCancel={() => setConfirmClear(false)}
        onConfirm={async () => {
          await api.clearQuestions();
          onQuestionsUpdated([]);
          setConfirmClear(false);
        }}
      />
    </div>
  );
}
