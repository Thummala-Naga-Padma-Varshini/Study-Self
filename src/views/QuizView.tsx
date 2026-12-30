import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Flag,
  Layers,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  Flashcard,
  PdfDocumentMeta,
  QuizAnswerRecord,
  QuizAttempt,
  QuizDifficulty,
  QuizMode,
  QuizQuestion,
  QuizQuestionType,
} from '../types.ts';
import { api } from '../lib/api.ts';

interface QuizViewProps {
  documents: PdfDocumentMeta[];
  attempts: QuizAttempt[];
  preset?: { docId?: string; topic?: string; chapter?: string; subject?: string } | null;
  onClearPreset: () => void;
  onAttemptsUpdated: (next: QuizAttempt[]) => void;
  onFlashcardsUpdated?: (next: Flashcard[]) => void;
  onOpenDocumentAtPage: (docId: string, pageNumber: number) => void;
  onStatsRefresh?: () => void;
}

type ScopeType = 'entire' | 'chapter' | 'subject' | 'topic' | 'pageRange';
type Phase = 'setup' | 'taking' | 'results';

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function QuizView({
  documents,
  attempts,
  preset,
  onClearPreset,
  onAttemptsUpdated,
  onFlashcardsUpdated,
  onOpenDocumentAtPage,
  onStatsRefresh,
}: QuizViewProps) {
  const indexedDocs = useMemo(
    () => documents.filter((d) => d.status === 'indexed' || d.totalWords > 0),
    [documents]
  );
  const subjects = useMemo(
    () => Array.from(new Set(indexedDocs.map((d) => d.subject).filter(Boolean))).sort(),
    [indexedDocs]
  );

  // Setup state
  const [phase, setPhase] = useState<Phase>('setup');
  const [docId, setDocId] = useState('all');
  const [scope, setScope] = useState<ScopeType>('entire');
  const [chapter, setChapter] = useState('');
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [pageStart, setPageStart] = useState('1');
  const [pageEnd, setPageEnd] = useState('10');
  const [mode, setMode] = useState<QuizMode>('practice');
  const [count, setCount] = useState(6);
  const [difficulty, setDifficulty] = useState<QuizDifficulty | 'Mixed'>('Mixed');
  const [selectedTypes, setSelectedTypes] = useState<QuizQuestionType[]>([
    'mcq',
    'true-false',
    'short-answer',
  ]);
  const [examMinutes, setExamMinutes] = useState(10);
  const [customQuery, setCustomQuery] = useState('');
  const [generating, setGenerating] = useState(false);

  // Active quiz state
  const [quizTitle, setQuizTitle] = useState('');
  const [quizDocIds, setQuizDocIds] = useState<string[]>([]);
  const [quizTopic, setQuizTopic] = useState<string | undefined>(undefined);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [userAnswers, setUserAnswers] = useState<Record<string, string | number>>({});
  const [checkedMap, setCheckedMap] = useState<Record<string, QuizAnswerRecord>>({});
  const [flaggedMap, setFlaggedMap] = useState<Record<string, boolean>>({});
  const [gradingId, setGradingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  // Results state
  const [latestAttempt, setLatestAttempt] = useState<QuizAttempt | null>(null);
  const [missedSaved, setMissedSaved] = useState(false);
  const [savingMissed, setSavingMissed] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const submitGuardRef = useRef(false);

  useEffect(() => {
    if (!preset) return;
    setPhase('setup');
    if (preset.docId) setDocId(preset.docId);
    if (preset.topic) {
      setScope('topic');
      setTopic(preset.topic);
    } else if (preset.chapter) {
      setScope('chapter');
      setChapter(preset.chapter);
    } else if (preset.subject) {
      setScope('subject');
      setSubject(preset.subject);
    }
    onClearPreset();
  }, [preset, onClearPreset]);

  // Timer tick during active quiz
  useEffect(() => {
    if (phase !== 'taking') return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
      if (mode === 'exam') {
        setRemainingSeconds((prev) => {
          if (prev === null) return null;
          if (prev <= 1) return 0;
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, mode]);

  const toggleType = (t: QuizQuestionType) => {
    setSelectedTypes((prev) => {
      if (prev.includes(t)) {
        if (prev.length === 1) return prev; // Keep at least one selected
        return prev.filter((x) => x !== t);
      }
      return [...prev, t];
    });
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setGenerating(true);
    try {
      const res = await api.generateQuiz({
        docId,
        scope,
        chapter: scope === 'chapter' ? chapter : undefined,
        subject: scope === 'subject' ? subject : undefined,
        topic: scope === 'topic' ? topic : undefined,
        pageStart: scope === 'pageRange' ? Number(pageStart) || 1 : undefined,
        pageEnd: scope === 'pageRange' ? Number(pageEnd) || 10 : undefined,
        count,
        difficulty,
        types: selectedTypes,
        customQuery: customQuery.trim() || undefined,
      });

      if (res.questions.length === 0) {
        setNotice(res.message || 'No quiz questions could be generated from that scope.');
        return;
      }

      setQuizTitle(res.title);
      setQuizDocIds(res.docIds);
      setQuizTopic(res.topic);
      setQuestions(res.questions);
      setCurrentIdx(0);
      setUserAnswers({});
      setCheckedMap({});
      setFlaggedMap({});
      setElapsedSeconds(0);
      setRemainingSeconds(mode === 'exam' && examMinutes > 0 ? examMinutes * 60 : null);
      setLatestAttempt(null);
      setMissedSaved(false);
      submitGuardRef.current = false;
      setPhase('taking');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const evaluateObjective = (q: QuizQuestion, answer: string | number | undefined): QuizAnswerRecord => {
    const idx = typeof answer === 'number' ? answer : -1;
    const isCorrect = q.correctOptionIndex !== undefined && idx === q.correctOptionIndex;
    return {
      questionId: q.id,
      topic: q.topic,
      sourceDocId: q.sourceDocId,
      sourceDocTitle: q.sourceDocTitle,
      pageNumber: q.pageNumber,
      userAnswer: answer ?? '',
      isCorrect,
      score: isCorrect ? 1 : 0,
    };
  };

  const handleCheckPracticeAnswer = async (q: QuizQuestion) => {
    const ans = userAnswers[q.id];
    if (ans === undefined || (typeof ans === 'string' && !ans.trim())) return;
    setError('');

    if (q.type === 'mcq' || q.type === 'true-false') {
      const rec = evaluateObjective(q, ans);
      setCheckedMap((prev) => ({ ...prev, [q.id]: rec }));
      return;
    }

    setGradingId(q.id);
    try {
      const graded = await api.gradeShortAnswer({
        prompt: q.prompt,
        modelAnswer: q.modelAnswer,
        userAnswer: String(ans),
        sourceDocTitle: q.sourceDocTitle,
        pageNumber: q.pageNumber,
      });
      setCheckedMap((prev) => ({
        ...prev,
        [q.id]: {
          questionId: q.id,
          topic: q.topic,
          sourceDocId: q.sourceDocId,
          sourceDocTitle: q.sourceDocTitle,
          pageNumber: q.pageNumber,
          userAnswer: String(ans),
          isCorrect: graded.isCorrect,
          score: graded.score,
          aiFeedback: graded.feedback,
          missingPoints: graded.missingPoints,
        },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Short-answer grading failed.');
    } finally {
      setGradingId(null);
    }
  };

  const handleFinishQuiz = async () => {
    if (submitGuardRef.current || submitting || questions.length === 0) return;
    submitGuardRef.current = true;
    setSubmitting(true);
    setError('');

    try {
      const finalRecords: QuizAnswerRecord[] = [];
      for (const q of questions) {
        if (checkedMap[q.id]) {
          finalRecords.push(checkedMap[q.id]);
          continue;
        }
        const ans = userAnswers[q.id];
        if (q.type === 'mcq' || q.type === 'true-false') {
          finalRecords.push(evaluateObjective(q, ans));
        } else {
          const text = typeof ans === 'string' ? ans.trim() : '';
          if (!text) {
            finalRecords.push({
              questionId: q.id,
              topic: q.topic,
              sourceDocId: q.sourceDocId,
              sourceDocTitle: q.sourceDocTitle,
              pageNumber: q.pageNumber,
              userAnswer: '',
              isCorrect: false,
              score: 0,
              aiFeedback: 'Skipped without entering a response.',
            });
          } else {
            try {
              const graded = await api.gradeShortAnswer({
                prompt: q.prompt,
                modelAnswer: q.modelAnswer,
                userAnswer: text,
                sourceDocTitle: q.sourceDocTitle,
                pageNumber: q.pageNumber,
              });
              finalRecords.push({
                questionId: q.id,
                topic: q.topic,
                sourceDocId: q.sourceDocId,
                sourceDocTitle: q.sourceDocTitle,
                pageNumber: q.pageNumber,
                userAnswer: text,
                isCorrect: graded.isCorrect,
                score: graded.score,
                aiFeedback: graded.feedback,
                missingPoints: graded.missingPoints,
              });
            } catch {
              finalRecords.push({
                questionId: q.id,
                topic: q.topic,
                sourceDocId: q.sourceDocId,
                sourceDocTitle: q.sourceDocTitle,
                pageNumber: q.pageNumber,
                userAnswer: text,
                isCorrect: false,
                score: 0,
                aiFeedback: 'Could not grade automatically; compare with the model answer.',
              });
            }
          }
        }
      }

      const nextChecked: Record<string, QuizAnswerRecord> = {};
      for (const rec of finalRecords) nextChecked[rec.questionId] = rec;
      setCheckedMap(nextChecked);

      const totalScore = finalRecords.reduce((sum, r) => sum + r.score, 0);
      const res = await api.saveQuizAttempt({
        title: quizTitle || 'Study Quiz',
        mode,
        docIds: quizDocIds,
        topic: quizTopic,
        questionCount: questions.length,
        score: Number(totalScore.toFixed(2)),
        totalPoints: questions.length,
        timeSpentSeconds: elapsedSeconds,
        answers: finalRecords,
      });

      setLatestAttempt(res.attempt);
      onAttemptsUpdated(res.attempts);
      onStatsRefresh?.();
      setPhase('results');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit quiz.');
      submitGuardRef.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  // Auto-submit exam when countdown reaches 0
  useEffect(() => {
    if (phase === 'taking' && mode === 'exam' && remainingSeconds === 0) {
      void handleFinishQuiz();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingSeconds, phase, mode]);

  const missedQuestions = useMemo(() => {
    return questions.filter((q) => {
      const rec = checkedMap[q.id];
      return rec && (!rec.isCorrect || rec.score < 0.7);
    });
  }, [questions, checkedMap]);

  const weakBreakdown = useMemo(() => {
    const map = new Map<string, { topic: string; earned: number; total: number }>();
    for (const q of questions) {
      const rec = checkedMap[q.id];
      if (!rec) continue;
      const key = q.topic || 'General';
      const entry = map.get(key) || { topic: key, earned: 0, total: 0 };
      entry.earned += rec.score;
      entry.total += 1;
      map.set(key, entry);
    }
    return Array.from(map.values())
      .map((e) => ({
        ...e,
        pct: e.total > 0 ? Math.round((e.earned / e.total) * 100) : 0,
      }))
      .sort((a, b) => a.pct - b.pct);
  }, [questions, checkedMap]);

  const handleAddMissedToFlashcards = async () => {
    if (missedQuestions.length === 0 || savingMissed) return;
    setSavingMissed(true);
    setError('');
    try {
      const res = await api.createFlashcards(
        missedQuestions.map((q) => ({
          front: q.prompt,
          back: `${q.modelAnswer}\n\n${q.explanation}`,
          sourceDocId: q.sourceDocId,
          sourceDocTitle: q.sourceDocTitle,
          pageNumber: q.pageNumber,
          subject:
            documents.find((d) => d.id === q.sourceDocId)?.subject || 'General',
          topic: q.topic,
          chapter: q.chapter,
          sourceAnswer: q.modelAnswer,
          isAiGenerated: true,
        }))
      );
      setMissedSaved(true);
      onFlashcardsUpdated?.(res.flashcards);
      onStatsRefresh?.();
      setNotice(
        `Added ${res.created.length} missed ${
          res.created.length === 1 ? 'question' : 'questions'
        } to your Flashcards deck.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save missed questions.');
    } finally {
      setSavingMissed(false);
    }
  };

  const activeQuestion = questions[currentIdx];
  const selectedDoc = indexedDocs.find((d) => d.id === docId);

  if (phase === 'taking' && activeQuestion) {
    const rec = checkedMap[activeQuestion.id];
    const currentAns = userAnswers[activeQuestion.id];
    const isPractice = mode === 'practice';
    const answeredCount = questions.filter((q) => {
      const a = userAnswers[q.id];
      return a !== undefined && (typeof a === 'number' || a.trim().length > 0);
    }).length;

    return (
      <div className="space-y-5 max-w-4xl mx-auto">
        {/* Quiz header bar */}
        <div className="surface-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {quizTitle}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {mode === 'exam' ? 'Exam Mode' : 'Practice Mode'} · {answeredCount}/
              {questions.length} answered
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-[var(--text-body)]">
              <Clock className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              {mode === 'exam' && remainingSeconds !== null
                ? formatTimer(remainingSeconds)
                : formatTimer(elapsedSeconds)}
            </span>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleFinishQuiz()}
              className="px-4 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold disabled:opacity-50"
            >
              {submitting ? 'Grading...' : mode === 'exam' ? 'Submit Exam' : 'Finish Quiz'}
            </button>
          </div>
        </div>

        {/* Navigator strip */}
        <div className="flex flex-wrap gap-1.5">
          {questions.map((q, i) => {
            const ans = userAnswers[q.id];
            const isAnswered =
              ans !== undefined && (typeof ans === 'number' || ans.trim().length > 0);
            const isFlagged = Boolean(flaggedMap[q.id]);
            const qRec = checkedMap[q.id];
            let cls =
              'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]';
            if (isPractice && qRec) {
              cls = qRec.isCorrect
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent-border)]'
                : 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger-border)]';
            } else if (isFlagged) {
              cls = 'bg-[var(--warn-bg)] text-[var(--warn)] border-[var(--border-strong)]';
            } else if (isAnswered) {
              cls = 'bg-[var(--accent-active)] text-[var(--accent-text)] border-[var(--accent-border)]';
            }
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setCurrentIdx(i)}
                className={`w-9 h-9 rounded-lg border text-xs font-mono font-semibold tabular-nums transition-all ${cls} ${
                  i === currentIdx ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-canvas)]' : ''
                }`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>

        {error && (
          <div className="rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] px-4 py-3 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        {/* Active Question Card */}
        <article className="surface-card rounded-2xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-2 tabular-nums">
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                Q{currentIdx + 1}
              </span>
              <span aria-hidden="true">·</span>
              <span className="uppercase">{activeQuestion.type.replace('-', ' ')}</span>
              <span aria-hidden="true">·</span>
              <span>{activeQuestion.difficulty}</span>
              <span aria-hidden="true">·</span>
              <span>{activeQuestion.topic}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                setFlaggedMap((prev) => ({
                  ...prev,
                  [activeQuestion.id]: !prev[activeQuestion.id],
                }))
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border ${
                flaggedMap[activeQuestion.id]
                  ? 'bg-[var(--warn-bg)] text-[var(--warn)] border-[var(--border-strong)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Flag className="w-3 h-3" />
              {flaggedMap[activeQuestion.id] ? 'Flagged' : 'Flag'}
            </button>
          </div>

          <h3 className="text-base sm:text-lg font-semibold text-[var(--text-primary)] leading-snug">
            {activeQuestion.prompt}
          </h3>

          {/* Answer Input */}
          {(activeQuestion.type === 'mcq' || activeQuestion.type === 'true-false') &&
          activeQuestion.options ? (
            <div className="space-y-2.5">
              {activeQuestion.options.map((opt, optIdx) => {
                const selected = currentAns === optIdx;
                const isCorrectOpt = activeQuestion.correctOptionIndex === optIdx;
                let optStyle =
                  'bg-[var(--bg-elevated)] border-[var(--border-hairline)] hover:border-[var(--accent-border)] text-[var(--text-primary)]';
                if (isPractice && rec) {
                  if (isCorrectOpt) {
                    optStyle =
                      'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)] font-medium';
                  } else if (selected && !isCorrectOpt) {
                    optStyle =
                      'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger)]';
                  }
                } else if (selected) {
                  optStyle =
                    'bg-[var(--accent-active)] border-[var(--accent)] text-[var(--accent-text)] font-medium';
                }

                return (
                  <button
                    key={`${activeQuestion.id}-opt-${optIdx}`}
                    type="button"
                    disabled={isPractice && Boolean(rec)}
                    onClick={() =>
                      setUserAnswers((prev) => ({
                        ...prev,
                        [activeQuestion.id]: optIdx,
                      }))
                    }
                    className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-all duration-[180ms] flex items-center gap-3 ${optStyle}`}
                    style={{ transitionTimingFunction: 'var(--ease-calm)' }}
                  >
                    <span className="font-mono text-xs w-6 h-6 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                      {String.fromCharCode(65 + optIdx)}
                    </span>
                    <span className="flex-1">{opt}</span>
                    {isPractice && rec && isCorrectOpt && (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    )}
                    {isPractice && rec && selected && !isCorrectOpt && (
                      <XCircle className="w-4 h-4 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <textarea
              rows={4}
              value={typeof currentAns === 'string' ? currentAns : ''}
              disabled={isPractice && Boolean(rec)}
              onChange={(e) =>
                setUserAnswers((prev) => ({
                  ...prev,
                  [activeQuestion.id]: e.target.value,
                }))
              }
              placeholder="Write your concise answer grounded in your PDF notes..."
              className="w-full rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-4 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-70"
            />
          )}

          {/* Practice check button */}
          {isPractice && !rec && (
            <div>
              <button
                type="button"
                disabled={
                  gradingId === activeQuestion.id ||
                  currentAns === undefined ||
                  (typeof currentAns === 'string' && !currentAns.trim())
                }
                onClick={() => void handleCheckPracticeAnswer(activeQuestion)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold disabled:opacity-45"
              >
                {gradingId === activeQuestion.id ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Grading...
                  </>
                ) : (
                  'Check Answer'
                )}
              </button>
            </div>
          )}

          {/* Practice instant feedback */}
          {isPractice && rec && (
            <div className="space-y-3 pt-3 border-t border-[var(--border-divider)]">
              <div
                className={`motion-fade-msg rounded-xl px-4 py-3 text-xs border ${
                  rec.isCorrect
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                    : 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger)]'
                }`}
              >
                <div className="font-semibold mb-1">
                  {rec.isCorrect
                    ? `Correct (${Math.round(rec.score * 100)}%)`
                    : `Needs review (${Math.round(rec.score * 100)}%)`}
                </div>
                {rec.aiFeedback && <p className="text-[var(--text-primary)]">{rec.aiFeedback}</p>}
                {rec.missingPoints && rec.missingPoints.length > 0 && (
                  <ul className="mt-1.5 list-disc list-inside text-[var(--text-body)] space-y-0.5">
                    {rec.missingPoints.map((mp, idx) => (
                      <li key={idx}>{mp}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-4 space-y-2">
                <div className="text-[11px] font-semibold text-[var(--text-body)]">
                  Model Answer &amp; Explanation
                </div>
                <p className="text-xs text-[var(--text-primary)] font-medium">
                  {activeQuestion.modelAnswer}
                </p>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {activeQuestion.explanation}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onOpenDocumentAtPage(activeQuestion.sourceDocId, activeQuestion.pageNumber)
                  }
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--accent-text)] hover:underline pt-1"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Open {activeQuestion.sourceDocTitle}, p. {activeQuestion.pageNumber}
                </button>
              </div>
            </div>
          )}

          {/* Prev / Next */}
          <div className="flex items-center justify-between pt-3 border-t border-[var(--border-divider)]">
            <button
              type="button"
              disabled={currentIdx <= 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="px-4 py-2 rounded-lg bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] disabled:opacity-40"
            >
              Previous
            </button>
            {currentIdx + 1 < questions.length ? (
              <button
                type="button"
                onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                className="px-4 py-2 rounded-lg bg-[var(--bg-sidebar)] hover:bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent-text)]"
              >
                Next Question
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleFinishQuiz()}
                className="px-5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold disabled:opacity-50"
              >
                {submitting ? 'Grading...' : mode === 'exam' ? 'Submit Exam' : 'View Results'}
              </button>
            )}
          </div>
        </article>
      </div>
    );
  }

  if (phase === 'results' && latestAttempt) {
    const pct =
      latestAttempt.totalPoints > 0
        ? Math.round((latestAttempt.score / latestAttempt.totalPoints) * 100)
        : 0;

    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        {notice && (
          <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-4 py-3 text-xs text-[var(--accent-text)] font-medium">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] px-4 py-3 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        <div className="surface-card rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold text-[var(--text-primary)]">
                {latestAttempt.title} — Results
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
                {latestAttempt.mode === 'exam' ? 'Exam Mode' : 'Practice Mode'} · Completed in{' '}
                {formatTimer(latestAttempt.timeSpentSeconds)}
              </p>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              {missedQuestions.length > 0 && (
                <button
                  type="button"
                  disabled={savingMissed || missedSaved}
                  onClick={() => void handleAddMissedToFlashcards()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--accent-active)] border border-[var(--accent-border)] text-xs font-semibold text-[var(--accent-text)] disabled:opacity-60"
                >
                  {missedSaved ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Layers className="w-3.5 h-3.5" />
                  )}
                  {missedSaved
                    ? 'Missed Added to Deck'
                    : `Add Missed Questions (${missedQuestions.length}) to Flashcards`}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPhase('setup')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                New Quiz
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-4">
              <div className="text-[11px] text-[var(--text-muted)]">Score</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[var(--text-primary)] mt-1">
                {latestAttempt.score} / {latestAttempt.totalPoints}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-4">
              <div className="text-[11px] text-[var(--text-muted)]">Accuracy</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[var(--accent-text)] mt-1">
                {pct}%
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-4">
              <div className="text-[11px] text-[var(--text-muted)]">To Revisit</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[var(--text-primary)] mt-1">
                {missedQuestions.length}
              </div>
            </div>
          </div>

          {/* Weak-topic breakdown */}
          {weakBreakdown.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-[var(--border-divider)]">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Topic Breakdown
              </h3>
              <div className="space-y-2">
                {weakBreakdown.map((item) => (
                  <div key={item.topic} className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-[var(--text-body)] font-medium">{item.topic}</span>
                      <span className="font-mono text-[var(--text-muted)]">
                        {item.earned.toFixed(1).replace(/\.0$/, '')}/{item.total} ({item.pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--bar-track)] overflow-hidden">
                      <div
                        className={`h-full w-full rounded-full motion-progress-fill ${
                          item.pct >= 75 ? 'bg-[var(--accent)]' : 'bg-[var(--warn)]'
                        }`}
                        style={{
                          transform: `scaleX(${Math.max(item.pct > 0 ? 0.04 : 0, item.pct / 100)})`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Question-by-question review */}
        <div className="space-y-3">
          {questions.map((q, i) => {
            const rec = checkedMap[q.id];
            const ok = rec?.isCorrect;
            return (
              <article key={q.id} className="surface-card rounded-xl p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-[var(--text-muted)] tabular-nums mb-1 flex items-center gap-2">
                      <span className="font-mono font-semibold text-[var(--text-primary)]">
                        Q{i + 1}
                      </span>
                      <span
                        className={`font-semibold ${
                          ok ? 'text-[var(--accent-text)]' : 'text-[var(--danger)]'
                        }`}
                      >
                        {ok ? 'Correct' : 'Review'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{q.topic}</span>
                    </div>
                    <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                      {q.prompt}
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDocumentAtPage(q.sourceDocId, q.pageNumber)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    p. {q.pageNumber}
                  </button>
                </div>

                {rec && (
                  <p className="text-xs text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text-primary)]">Your answer:</span>{' '}
                    {q.options && typeof rec.userAnswer === 'number'
                      ? q.options[rec.userAnswer] || 'No answer'
                      : rec.userAnswer || 'No answer'}
                  </p>
                )}

                <div className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-3.5 text-xs space-y-1">
                  <div className="font-semibold text-[var(--text-body)]">
                    Model Answer: {q.modelAnswer}
                  </div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">{q.explanation}</p>
                  {rec?.aiFeedback && (
                    <p className="text-[var(--accent-text)] pt-1">{rec.aiFeedback}</p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-[var(--text-primary)]">
          Interactive Quizzes &amp; Mock Exams
        </h2>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Test yourself with strictly PDF-grounded MCQs, True/False, and AI-graded short answers.
        </p>
      </div>

      <form onSubmit={handleGenerate} className="surface-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
              Mode
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setMode('practice')}
                className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                  mode === 'practice'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Practice
              </button>
              <button
                type="button"
                onClick={() => setMode('exam')}
                className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                  mode === 'exam'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Exam
              </button>
            </div>
          </div>
        </div>

        {scope === 'chapter' && (
          <input
            type="text"
            value={chapter}
            onChange={(e) => setChapter(e.target.value)}
            placeholder={
              selectedDoc?.chapters?.[0]?.title
                ? `e.g. ${selectedDoc.chapters[0].title}`
                : 'Chapter name or number'
            }
            className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        )}
        {scope === 'subject' && (
          <select
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="">Select a subject...</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
        {scope === 'topic' && (
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. CPU scheduling, Normalization, Hypothesis testing"
            className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        )}
        {scope === 'pageRange' && (
          <div className="grid grid-cols-2 max-w-xs gap-3">
            <input
              type="number"
              min={1}
              value={pageStart}
              onChange={(e) => setPageStart(e.target.value)}
              className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs font-mono tabular-nums text-[var(--text-primary)]"
            />
            <input
              type="number"
              min={1}
              value={pageEnd}
              onChange={(e) => setPageEnd(e.target.value)}
              className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2 text-xs font-mono tabular-nums text-[var(--text-primary)]"
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Questions
            </label>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] tabular-nums"
            >
              {[4, 6, 8, 10, 15].map((n) => (
                <option key={n} value={n}>
                  {n} questions
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
              Difficulty
            </label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as QuizDifficulty | 'Mixed')}
              className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)]"
            >
              <option value="Mixed">Mixed</option>
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
          </div>
          {mode === 'exam' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Countdown Timer (minutes)
              </label>
              <input
                type="number"
                min={0}
                max={120}
                value={examMinutes}
                onChange={(e) => setExamMinutes(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs font-mono tabular-nums text-[var(--text-primary)]"
              />
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--text-body)] mb-2">
            Question Types
          </label>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'mcq', label: 'Multiple Choice' },
                { id: 'true-false', label: 'True / False' },
                { id: 'short-answer', label: 'Short Answer (AI Graded)' },
              ] as const
            ).map((item) => {
              const active = selectedTypes.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleType(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-[var(--accent-active)] text-[var(--accent-text)] border-[var(--accent-border)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-transparent hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={customQuery}
            onChange={(e) => setCustomQuery(e.target.value)}
            placeholder="Optional focus (e.g. emphasize numericals, definitions, or tradeoffs)"
            className="flex-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-4 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={generating || indexedDocs.length === 0}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Building Quiz...
              </>
            ) : (
              'Start Quiz'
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

      {/* Attempt History */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
          Recent Attempts ({attempts.length})
        </h3>
        {attempts.length === 0 ? (
          <div className="surface-card rounded-xl p-8 text-center">
            <ClipboardCheck className="w-7 h-7 text-[var(--text-muted)] opacity-60 mx-auto mb-2" />
            <p className="text-xs text-[var(--text-muted)]">
              No quiz attempts yet. Start a Practice quiz or timed Exam above to track accuracy.
            </p>
          </div>
        ) : (
          <div className="surface-card rounded-xl divide-y divide-[var(--border-divider)] overflow-hidden">
            {attempts.slice(0, 12).map((att) => {
              const pct =
                att.totalPoints > 0 ? Math.round((att.score / att.totalPoints) * 100) : 0;
              return (
                <div
                  key={att.id}
                  className="px-4 py-3.5 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {att.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                      {att.mode === 'exam' ? 'Exam' : 'Practice'} · {att.questionCount} items ·{' '}
                      {formatTimer(att.timeSpentSeconds)} ·{' '}
                      {new Date(att.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div
                      className={`text-sm font-semibold font-mono ${
                        pct >= 75 ? 'text-[var(--accent-text)]' : 'text-[var(--warn)]'
                      }`}
                    >
                      {pct}%
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono">
                      {att.score}/{att.totalPoints}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
