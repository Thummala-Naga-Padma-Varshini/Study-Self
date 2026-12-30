import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  ClipboardCheck,
  Copy,
  FileText,
  Layers,
  MessageSquarePlus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  ChatThread,
  ExplanationDepth,
  Flashcard,
  PdfDocumentMeta,
  TutorMode,
} from '../types.ts';
import { api } from '../lib/api.ts';

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  documents: PdfDocumentMeta[];
  threads: ChatThread[];
  onThreadsChange: (threads: ChatThread[]) => void;
  onOpenDocumentAtPage: (docId: string, pageNumber: number) => void;
  scopedDocIds?: string[];
  embedded?: boolean;
  prefillPrompt?: string | null;
  prefillDepth?: ExplanationDepth | null;
  prefillAutoSend?: boolean;
  onClearPrefill?: () => void;
  onFlashcardsUpdated?: (next: Flashcard[]) => void;
  onQuizFromAssistant?: (preset: { docId?: string; topic?: string }) => void;
}

const QUICK_PROMPTS = [
  'Explain the main topic in simple language',
  'Summarize the key chapters',
  'What are the important concepts here?',
  'Generate concise revision notes',
  'Create 5 MCQs from these documents',
  'List all important formulas or key definitions',
  'Compare the selected PDFs and highlight differences',
];

export function AssistantDrawer({
  open,
  onClose,
  documents,
  threads,
  onThreadsChange,
  onOpenDocumentAtPage,
  scopedDocIds,
  embedded = false,
  prefillPrompt,
  prefillDepth,
  prefillAutoSend = false,
  onClearPrefill,
  onFlashcardsUpdated,
  onQuizFromAssistant,
}: AssistantDrawerProps) {
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(scopedDocIds || []);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showDocPicker, setShowDocPicker] = useState(false);
  const [tutorMode, setTutorMode] = useState<TutorMode>('direct');
  const [depth, setDepth] = useState<ExplanationDepth>('exam');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [savedCardMsgId, setSavedCardMsgId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scopedDocIds && scopedDocIds.length > 0) {
      setSelectedDocIds(scopedDocIds);
    }
  }, [scopedDocIds]);

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, sending]);

  const sendMessage = async (text: string, overrideDepth?: ExplanationDepth) => {
    const clean = text.trim();
    if (!clean || sending) return;
    setError('');
    setNotice('');
    setSending(true);
    setInput('');
    try {
      const res = await api.sendChatMessage({
        message: clean,
        threadId: activeThreadId || undefined,
        docIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
        mode: tutorMode,
        depth: overrideDepth || depth,
      });
      setActiveThreadId(res.thread.id);
      const exists = threads.some((t) => t.id === res.thread.id);
      const next = exists
        ? threads.map((t) => (t.id === res.thread.id ? res.thread : t))
        : [res.thread, ...threads];
      onThreadsChange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed.');
      setInput(clean);
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (!prefillPrompt) return;
    if (prefillDepth) setDepth(prefillDepth);
    if (prefillAutoSend) {
      void sendMessage(prefillPrompt, prefillDepth || undefined);
    } else {
      setInput(prefillPrompt);
    }
    onClearPrefill?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillPrompt, prefillDepth, prefillAutoSend]);

  if (!open && !embedded) return null;

  const toggleDoc = (id: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleDeleteThread = async (id: string) => {
    await api.deleteChatThread(id);
    const next = threads.filter((t) => t.id !== id);
    onThreadsChange(next);
    if (activeThreadId === id) setActiveThreadId('');
  };

  const handleCopyMsg = (msg: ChatMessage) => {
    void navigator.clipboard.writeText(msg.content);
    setCopiedMsgId(msg.id);
    window.setTimeout(() => setCopiedMsgId(null), 1500);
  };

  const handleSaveMsgAsFlashcard = async (msg: ChatMessage, msgIdx: number) => {
    const prevUser = activeThread?.messages
      .slice(0, msgIdx)
      .reverse()
      .find((m) => m.role === 'user');
    const primaryRef = msg.references[0];
    const fallbackDocId = primaryRef?.docId || selectedDocIds[0] || documents[0]?.id;
    if (!fallbackDocId) {
      setError('Upload a PDF document first to save flashcards.');
      return;
    }
    const cleanFront = (prevUser?.content || 'Study concept note').slice(0, 400);
    const cleanBack = msg.content.replace(/\*\*/g, '').slice(0, 1800);
    try {
      const res = await api.createFlashcards([
        {
          front: cleanFront,
          back: cleanBack,
          sourceDocId: fallbackDocId,
          sourceDocTitle: primaryRef?.docTitle,
          pageNumber: primaryRef?.pageNumber || 1,
          isAiGenerated: true,
        },
      ]);
      onFlashcardsUpdated?.(res.flashcards);
      setSavedCardMsgId(msg.id);
      setNotice('Saved assistant reply as a flashcard.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save flashcard.');
    }
  };

  const body = (
    <div className="flex flex-col h-full bg-[var(--bg-surface)]">
      {/* Header */}
      <div className="h-14 px-4 border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
            AI Document Assistant
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] truncate">
            {selectedDocIds.length > 0
              ? `Scoped to ${selectedDocIds.length} ${
                  selectedDocIds.length === 1 ? 'PDF' : 'PDFs'
                }`
              : `Searching all ${documents.length} PDFs`}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowDocPicker((p) => !p)}
            className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-[var(--text-body)] whitespace-nowrap"
          >
            {showDocPicker ? 'Hide PDFs' : 'Select PDFs'}
          </button>
          <button
            type="button"
            title="New conversation"
            aria-label="New conversation"
            onClick={() => {
              setActiveThreadId('');
              setError('');
            }}
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
          >
            <MessageSquarePlus className="w-4 h-4" />
          </button>
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close assistant"
              className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-sidebar)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Tutor mode & explanation depth controls */}
      <div className="px-3.5 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div
          className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-hairline)]"
          role="group"
          aria-label="Tutor mode"
        >
          {(
            [
              { id: 'direct', label: 'Direct' },
              { id: 'socratic', label: 'Socratic' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setTutorMode(m.id)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                tutorMode === m.id
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <select
          aria-label="Explanation depth"
          value={depth}
          onChange={(e) => setDepth(e.target.value as ExplanationDepth)}
          className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-body)] focus:border-[var(--accent)] focus:outline-none"
        >
          <option value="eli5">Simple (ELI5)</option>
          <option value="exam">Exam-Ready</option>
          <option value="deep">Deep Dive</option>
        </select>
      </div>

      {/* Optional doc selector */}
      {showDocPicker && (
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] max-h-48 overflow-y-auto space-y-1.5 shrink-0">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Filter assistant context (select 2+ to compare PDFs)
            </span>
            {selectedDocIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedDocIds([])}
                className="text-[11px] font-medium text-[var(--accent-text)] hover:underline"
              >
                Use All
              </button>
            )}
          </div>
          {documents.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No PDFs uploaded yet.</p>
          ) : (
            documents.map((doc) => {
              const checked = selectedDocIds.includes(doc.id);
              return (
                <label
                  key={doc.id}
                  className="flex items-center gap-2 text-xs text-[var(--text-body)] cursor-pointer py-1 hover:text-[var(--text-primary)]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDoc(doc.id)}
                    className="rounded border-[var(--border-strong)] accent-[var(--accent)]"
                  />
                  <span className="truncate">{doc.displayTitle}</span>
                </label>
              );
            })
          )}
        </div>
      )}

      {/* Recent thread tabs */}
      {!embedded && threads.length > 0 && (
        <div className="px-4 py-2 border-b border-[var(--border-divider)] flex items-center gap-1.5 overflow-x-auto shrink-0 bg-[var(--bg-canvas)]">
          {threads.slice(0, 5).map((thr) => (
            <div
              key={thr.id}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] shrink-0 max-w-[160px] ${
                thr.id === activeThreadId
                  ? 'bg-[var(--accent-active)] text-[var(--accent-text)] font-medium'
                  : 'bg-[var(--bg-sidebar)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveThreadId(thr.id)}
                className="truncate"
              >
                {thr.title}
              </button>
              <button
                type="button"
                aria-label="Delete chat"
                onClick={() => void handleDeleteThread(thr.id)}
                className="opacity-60 hover:opacity-100 hover:text-[var(--danger)]"
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {!activeThread || activeThread.messages.length === 0 ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-4">
              <p className="text-xs text-[var(--text-body)] leading-relaxed">
                Ask anything about your uploaded PDFs. Every factual answer cites the exact
                document title and page number. If information is missing from your files, I
                will tell you clearly.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--text-muted)] mb-2">
                Suggested study prompts
              </div>
              {QUICK_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={documents.length === 0}
                  onClick={() => void sendMessage(p)}
                  className="w-full text-left text-xs text-[var(--text-body)] hover:text-[var(--accent-text)] bg-[var(--bg-canvas)] hover:bg-[var(--accent-soft)] border border-[var(--border-hairline)] hover:border-[var(--accent-border)] rounded-lg px-3 py-2 transition-colors disabled:opacity-45"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          activeThread.messages.map((msg, msgIdx) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs ${
                  msg.role === 'user'
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[var(--text-primary)] w-full motion-fade-msg'
                }`}
              >
                {msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap leading-relaxed text-[13px]">
                    {msg.content}
                  </p>
                ) : (
                  <div className="assistant-prose">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {msg.content}
                    </ReactMarkdown>
                  </div>
                )}

                {msg.role === 'assistant' && msg.foundInDocs === false && (
                  <div className="mt-2.5 pt-2 border-t border-[var(--border-hairline)] text-[11px] text-[var(--warn)] font-medium">
                    Not found in the selected uploaded documents.
                  </div>
                )}

                {msg.role === 'assistant' && msg.references.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-[var(--border-hairline)] space-y-1.5 motion-fade-msg">
                    <div className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
                      Source References
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.references.map((ref, idx) => (
                        <button
                          key={`${ref.docId}-${ref.pageNumber}-${idx}`}
                          type="button"
                          onClick={() => onOpenDocumentAtPage(ref.docId, ref.pageNumber)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--accent-soft)] text-[11px] text-[var(--accent-text)] border border-[var(--border-hairline)] hover:border-[var(--accent-border)] transition-colors"
                        >
                          <FileText className="w-3 h-3 shrink-0" />
                          <span className="max-w-[160px] truncate">{ref.docTitle}</span>
                          <span className="font-mono tabular-nums text-[var(--text-muted)]">
                            p.{ref.pageNumber}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quiet per-reply study action bar */}
                {msg.role === 'assistant' && (
                  <div className="mt-2.5 pt-2 border-t border-[var(--border-divider)] flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyMsg(msg)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
                    >
                      {copiedMsgId === msg.id ? (
                        <Check className="w-3 h-3 text-[var(--accent-text)]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveMsgAsFlashcard(msg, msgIdx)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors"
                    >
                      {savedCardMsgId === msg.id ? (
                        <Check className="w-3 h-3 text-[var(--accent-text)]" />
                      ) : (
                        <Layers className="w-3 h-3" />
                      )}
                      {savedCardMsgId === msg.id ? 'Saved' : 'Save as Flashcard'}
                    </button>
                    {onQuizFromAssistant && (
                      <button
                        type="button"
                        onClick={() => {
                          const ref = msg.references[0];
                          const docId = ref?.docId || selectedDocIds[0];
                          onQuizFromAssistant({
                            docId,
                            topic: activeThread?.title?.slice(0, 60),
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors"
                      >
                        <ClipboardCheck className="w-3 h-3" />
                        Quiz Me on This
                      </button>
                    )}
                    {msg.mode === 'socratic' && (
                      <span className="ml-auto text-[10px] text-[var(--text-muted)]">
                        Socratic
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {sending && (
          <div className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)] px-1 motion-fade-msg">
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <span
                className="typing-wave-dot w-1.5 h-1.5 rounded-full bg-[var(--accent)]"
                style={{ animationDelay: '0ms' }}
              />
              <span
                className="typing-wave-dot w-1.5 h-1.5 rounded-full bg-[var(--accent)]"
                style={{ animationDelay: '150ms' }}
              />
              <span
                className="typing-wave-dot w-1.5 h-1.5 rounded-full bg-[var(--accent)]"
                style={{ animationDelay: '300ms' }}
              />
            </span>
            <span>
              {tutorMode === 'socratic'
                ? 'Preparing a guided hint from your PDFs...'
                : 'Reading your PDFs and verifying page citations...'}
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Notice / Error */}
      {notice && (
        <div className="mx-4 mb-2 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3 py-2 text-[11px] text-[var(--accent-text)] font-medium">
          {notice}
        </div>
      )}
      {error && (
        <div className="mx-4 mb-2 rounded-lg bg-[var(--danger-bg)] border border-[var(--danger-border)] px-3 py-2 text-[11px] text-[var(--danger)]">
          {error}
        </div>
      )}

      {/* Input box */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="p-3 border-t border-[var(--border-hairline)] bg-[var(--bg-elevated)] shrink-0"
      >
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder={
              documents.length === 0
                ? 'Upload a PDF first to ask questions...'
                : 'Ask a question about your PDFs...'
            }
            disabled={documents.length === 0 || sending}
            className="flex-1 resize-none rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={documents.length === 0 || !input.trim() || sending}
            aria-label="Send message"
            className="h-10 w-10 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] flex items-center justify-center shrink-0 transition-colors disabled:opacity-40"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );

  if (embedded) return body;

  return (
    <div className="fixed inset-0 z-[55] flex justify-end">
      <div
        className="fixed inset-0 bg-[#0B0F14]/35 dark:bg-black/60 backdrop-blur-xs motion-overlay-dim"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className="relative z-10 w-full max-w-[440px] h-full border-l border-[var(--border-hairline)] shadow-2xl motion-drawer-right"
        aria-label="AI Document Assistant"
      >
        {body}
      </aside>
    </div>
  );
}
