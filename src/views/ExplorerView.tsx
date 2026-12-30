import { useMemo, useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  FileText,
  HelpCircle,
  Layers,
  MessageSquare,
  Search,
} from 'lucide-react';
import type { Flashcard, PdfDocumentMeta, QuizAttempt } from '../types.ts';

interface ExplorerViewProps {
  documents: PdfDocumentMeta[];
  flashcards?: Flashcard[];
  quizAttempts?: QuizAttempt[];
  onOpenDocumentAtPage: (docId: string, pageNumber: number) => void;
  onExtractForTopic: (docId: string | undefined, topic: string) => void;
  onSearchTopic: (topic: string) => void;
  onQuizTopic?: (docId: string | undefined, topic: string) => void;
  onFlashcardsTopic?: (docId: string | undefined, topic: string) => void;
  onAskAiTopic?: (docId: string | undefined, topic: string) => void;
}

export function ExplorerView({
  documents,
  flashcards = [],
  quizAttempts = [],
  onOpenDocumentAtPage,
  onExtractForTopic,
  onSearchTopic,
  onQuizTopic,
  onFlashcardsTopic,
  onAskAiTopic,
}: ExplorerViewProps) {
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [filterText, setFilterText] = useState('');

  const subjectMap = useMemo(() => {
    const map = new Map<
      string,
      {
        subject: string;
        docs: PdfDocumentMeta[];
        topics: Map<string, Array<{ doc: PdfDocumentMeta; page: number }>>;
        chapters: Array<{ doc: PdfDocumentMeta; title: string; startPage: number; endPage: number }>;
      }
    >();

    for (const doc of documents) {
      const key = doc.subject || 'General Studies';
      if (!map.has(key)) {
        map.set(key, { subject: key, docs: [], topics: new Map(), chapters: [] });
      }
      const entry = map.get(key)!;
      entry.docs.push(doc);

      for (const topic of doc.topics || []) {
        if (!entry.topics.has(topic)) {
          entry.topics.set(topic, []);
        }
        entry.topics.get(topic)!.push({ doc, page: 1 });
      }

      for (const ch of doc.chapters || []) {
        entry.chapters.push({
          doc,
          title: ch.title,
          startPage: ch.startPage,
          endPage: ch.endPage,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.docs.length - a.docs.length);
  }, [documents]);

  const activeEntries = subjectMap.filter((entry) => {
    if (selectedSubject !== 'all' && entry.subject !== selectedSubject) return false;
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.subject.toLowerCase().includes(q) ||
      Array.from(entry.topics.keys()).some((t) => t.toLowerCase().includes(q)) ||
      entry.chapters.some((c) => c.title.toLowerCase().includes(q))
    );
  });

  if (documents.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">
            Subject & Topic Explorer
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Browse every automatically detected subject, chapter, and topic across your PDF library.
          </p>
        </div>
        <div className="surface-card rounded-xl p-10 text-center">
          <BookOpen className="w-8 h-8 text-[var(--text-muted)] opacity-60 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
            No subjects indexed yet
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            Upload and index your study PDFs to automatically map chapters, subjects, and linked topics here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-[var(--text-primary)]">Subject & Topic Explorer</h2>
        <p className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
          {subjectMap.length} detected {subjectMap.length === 1 ? 'subject' : 'subjects'} across{' '}
          {documents.length} {documents.length === 1 ? 'document' : 'documents'}
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter subjects, topics, or chapters..."
            className="w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedSubject('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              selectedSubject === 'all'
                ? 'bg-[var(--accent-active)] text-[var(--accent-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]'
            }`}
          >
            All Subjects
          </button>
          {subjectMap.map((entry) => (
            <button
              key={entry.subject}
              type="button"
              onClick={() => setSelectedSubject(entry.subject)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                selectedSubject === entry.subject
                  ? 'bg-[var(--accent-active)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]'
              }`}
            >
              {entry.subject} ({entry.docs.length})
            </button>
          ))}
        </div>
      </div>

      {/* Subject sections */}
      <div className="space-y-6">
        {activeEntries.map((entry) => (
          <section
            key={entry.subject}
            className="surface-card rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">{entry.subject}</h3>
                <p className="text-xs text-[var(--text-muted)] tabular-nums mt-0.5">
                  {entry.docs.length} PDFs · {entry.topics.size} topics ·{' '}
                  {entry.chapters.length} chapters
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSearchTopic(entry.subject)}
                className="text-xs font-semibold text-[var(--accent-text)] hover:underline whitespace-nowrap"
              >
                Search this subject
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Topics */}
              <div>
                <div className="text-xs font-semibold text-[var(--text-body)] mb-3">
                  Key Topics
                </div>
                {entry.topics.size === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    Topics will appear once indexing completes.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-divider)]">
                    {Array.from(entry.topics.entries()).map(([topicName, refs]) => {
                      const lower = topicName.toLowerCase();
                      const relatedCards = flashcards.filter(
                        (fc) =>
                          fc.topic.toLowerCase() === lower ||
                          fc.topic.toLowerCase().includes(lower)
                      );
                      const cardGood = relatedCards.filter(
                        (fc) => fc.repetitions >= 2 && fc.lastRating !== 'again'
                      ).length;
                      const cardRetention =
                        relatedCards.length > 0 ? cardGood / relatedCards.length : null;

                      let quizEarned = 0;
                      let quizTotal = 0;
                      for (const att of quizAttempts) {
                        for (const ans of att.answers || []) {
                          const t = (ans.topic || att.topic || '').toLowerCase();
                          if (t === lower || (t && t.includes(lower))) {
                            quizTotal += 1;
                            quizEarned += ans.score;
                          }
                        }
                      }
                      const quizAcc = quizTotal > 0 ? quizEarned / quizTotal : null;

                      let mastery: 'Mastered' | 'Reviewing' | 'Not Started' = 'Not Started';
                      if (quizAcc !== null && cardRetention !== null) {
                        const avg = (quizAcc + cardRetention) / 2;
                        mastery = avg >= 0.8 ? 'Mastered' : 'Reviewing';
                      } else if (quizAcc !== null) {
                        mastery = quizAcc >= 0.8 ? 'Mastered' : 'Reviewing';
                      } else if (relatedCards.length > 0) {
                        mastery =
                          cardRetention !== null && cardRetention >= 0.8
                            ? 'Mastered'
                            : 'Reviewing';
                      }

                      const primaryDocId = refs.length === 1 ? refs[0].doc.id : undefined;

                      return (
                        <div
                          key={topicName}
                          className="py-3 flex flex-col gap-1.5"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => onSearchTopic(topicName)}
                              className="text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] text-left truncate"
                            >
                              {topicName}
                            </button>
                            <span
                              className={`text-[11px] font-medium shrink-0 tabular-nums ${
                                mastery === 'Mastered'
                                  ? 'text-[var(--accent-text)]'
                                  : mastery === 'Reviewing'
                                  ? 'text-[var(--warn)]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {mastery}
                              {quizAcc !== null ? ` · ${Math.round(quizAcc * 100)}%` : ''}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                            <span className="text-[var(--text-muted)] tabular-nums">
                              {refs.length} {refs.length === 1 ? 'doc' : 'docs'}
                            </span>
                            <button
                              type="button"
                              onClick={() => onExtractForTopic(primaryDocId, topicName)}
                              className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent-text)]"
                            >
                              <HelpCircle className="w-3 h-3" />
                              Questions
                            </button>
                            {onQuizTopic && (
                              <button
                                type="button"
                                onClick={() => onQuizTopic(primaryDocId, topicName)}
                                className="inline-flex items-center gap-1 font-medium text-[var(--accent-text)] hover:underline"
                              >
                                <ClipboardCheck className="w-3 h-3" />
                                Quiz
                              </button>
                            )}
                            {onFlashcardsTopic && (
                              <button
                                type="button"
                                onClick={() => onFlashcardsTopic(primaryDocId, topicName)}
                                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent-text)]"
                              >
                                <Layers className="w-3 h-3" />
                                Flashcards
                              </button>
                            )}
                            {onAskAiTopic && (
                              <button
                                type="button"
                                onClick={() => onAskAiTopic(primaryDocId, topicName)}
                                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent-text)]"
                              >
                                <MessageSquare className="w-3 h-3" />
                                Ask AI
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Chapters */}
              <div>
                <div className="text-xs font-semibold text-[var(--text-body)] mb-3">
                  Detected Chapters
                </div>
                {entry.chapters.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No chapters detected yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-divider)] max-h-[300px] overflow-y-auto pr-1">
                    {entry.chapters.map((ch, idx) => (
                      <button
                        key={`${ch.doc.id}-${ch.title}-${idx}`}
                        type="button"
                        onClick={() => onOpenDocumentAtPage(ch.doc.id, ch.startPage)}
                        className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)] px-2 -mx-2 rounded-lg transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {ch.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 truncate mt-0.5">
                            <FileText className="w-3 h-3 shrink-0" />
                            <span className="truncate">{ch.doc.displayTitle}</span>
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)] whitespace-nowrap tabular-nums shrink-0">
                          pp. {ch.startPage}–{ch.endPage}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
