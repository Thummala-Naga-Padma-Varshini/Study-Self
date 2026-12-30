import { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GROUPS: Array<{ title: string; items: Array<{ keys: string[]; label: string }> }> = [
  {
    title: 'Global Navigation',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Open Command Palette (jump to PDF, folder, or view)' },
      { keys: ['⌘', 'K'], label: 'Command Palette on macOS' },
      { keys: ['Alt', 'T'], label: 'Toggle Light / Dark theme' },
      { keys: ['Alt', 'N'], label: 'Open Study Scratchpad' },
      { keys: ['?'], label: 'Show this keyboard shortcuts sheet' },
      { keys: ['Esc'], label: 'Close open modal, drawer, or palette' },
    ],
  },
  {
    title: 'Flashcards & Questions',
    items: [
      { keys: ['Space'], label: 'Flip flashcard or reveal hidden answer' },
      { keys: ['1', '–', '4'], label: 'Rate card: Again, Hard, Good, Easy' },
      { keys: ['J', 'K'], label: 'Next / previous flashcard (or ← / → arrows)' },
    ],
  },
  {
    title: 'PDF Reader',
    items: [
      { keys: ['←', '→'], label: 'Previous / next PDF page' },
      { keys: ['+', '−'], label: 'Zoom in / zoom out' },
      { keys: ['Select'], label: 'Select text to highlight, ask AI, or make flashcard' },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
    >
      <div
        className="fixed inset-0 bg-[#0B0F14]/45 dark:bg-black/60 backdrop-blur-xs motion-overlay-dim"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg rounded-2xl surface-card border border-[var(--border-strong)] shadow-2xl overflow-hidden motion-pop">
        <div className="px-5 py-4 border-b border-[var(--border-divider)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4 text-[var(--accent-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-5">
          {GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                {group.title}
              </h3>
              <div className="divide-y divide-[var(--border-divider)] border border-[var(--border-hairline)] rounded-xl overflow-hidden">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-4 bg-[var(--bg-elevated)]/40"
                  >
                    <span className="text-xs text-[var(--text-body)]">{item.label}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k, idx) => (
                        <kbd
                          key={`${item.label}-${idx}`}
                          className="px-1.5 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-strong)] font-mono text-[10.5px] font-medium text-[var(--text-primary)] whitespace-nowrap"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border-divider)] text-[11px] text-[var(--text-muted)]">
          Press <span className="font-mono text-[var(--text-secondary)]">?</span> anytime outside a text input to reopen this guide.
        </div>
      </div>
    </div>
  );
}
