import { useEffect, useState } from 'react';
import { Check, Copy, Download, NotebookPen, Trash2, X } from 'lucide-react';

const STORAGE_KEY = 'folioiq_scratchpad_v1';

interface ScratchpadDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function ScratchpadDrawer({ open, onClose }: ScratchpadDrawerProps) {
  const [content, setContent] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [copied, setCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, content);
        if (content.trim().length > 0) {
          setSavedAt(
            new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          );
        }
      } catch {
        // ignore storage quota errors
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [content]);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleExportMarkdown = () => {
    const today = new Date().toISOString().slice(0, 10);
    const body = `# FolioIQ Study Scratchpad (${today})\n\n${content}\n`;
    const blob = new Blob([body], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `folioiq-notes-${today}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Study Scratchpad"
    >
      <div
        className="fixed inset-0 bg-[#0B0F14]/35 dark:bg-black/50 backdrop-blur-xs motion-overlay-dim"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 w-full max-w-md h-full sidebar-glass border-l border-[var(--border-strong)] shadow-2xl flex flex-col motion-drawer-right">
        <div className="h-16 px-5 border-b border-[var(--border-divider)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <NotebookPen className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                Study Scratchpad
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                {savedAt ? `Auto-saved at ${savedAt}` : 'Saved automatically on this device'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scratchpad"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 p-5 flex flex-col min-h-0">
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Jot down formulas, doubts, mnemonics, or exam reminders while reading or quizzing..."
            aria-label="Quick study notes"
            className="flex-1 w-full resize-none rounded-xl bg-[var(--surface-glass)] border border-[var(--border-hairline)] p-4 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-divider)] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
            {wordCount} {wordCount === 1 ? 'word' : 'words'}
          </span>

          <div className="flex items-center gap-2">
            {confirmClear ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setContent('');
                    setConfirmClear(false);
                    setSavedAt(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[11px] font-semibold text-[var(--danger)]"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2 py-1.5 rounded-lg text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!content}
                onClick={() => setConfirmClear(true)}
                title="Clear notes"
                aria-label="Clear notes"
                className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)] disabled:opacity-35 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              disabled={!content}
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!content}
              onClick={handleExportMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-[var(--accent-ink)] disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .md</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
