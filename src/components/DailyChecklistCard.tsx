import { useEffect, useState } from 'react';
import { CheckSquare, RotateCcw, Square } from 'lucide-react';

interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

interface StoredChecklist {
  date: string;
  items: ChecklistItem[];
}

const STORAGE_KEY = 'folioiq_daily_checklist_v1';

const DEFAULT_ITEMS: ChecklistItem[] = [
  { id: 'read', label: 'Read 10 pages from an active PDF', done: false },
  { id: 'recall', label: 'Review 10 flashcards or key questions', done: false },
  { id: 'practice', label: 'Complete 1 practice quiz set', done: false },
];

function getTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function loadTodayChecklist(): StoredChecklist {
  const today = getTodayKey();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredChecklist;
      if (parsed.date === today && Array.isArray(parsed.items) && parsed.items.length === 3) {
        return parsed;
      }
    }
  } catch {
    // fall back to fresh checklist
  }
  return { date: today, items: DEFAULT_ITEMS.map((item) => ({ ...item })) };
}

export function DailyChecklistCard() {
  const [data, setData] = useState<StoredChecklist>(() => loadTodayChecklist());

  // Persist changes and detect midnight rollover
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage errors
    }
  }, [data]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const today = getTodayKey();
      setData((prev) =>
        prev.date === today
          ? prev
          : { date: today, items: DEFAULT_ITEMS.map((item) => ({ ...item })) }
      );
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const doneCount = data.items.filter((i) => i.done).length;
  const pct = Math.round((doneCount / data.items.length) * 100);

  const toggleItem = (id: string) => {
    setData((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item
      ),
    }));
  };

  const resetToday = () => {
    setData({
      date: getTodayKey(),
      items: DEFAULT_ITEMS.map((item) => ({ ...item })),
    });
  };

  return (
    <section className="surface-card rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Daily Study Checklist
          </h3>
          <p className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
            {doneCount} of {data.items.length} done today · resets at midnight
          </p>
        </div>
        {doneCount > 0 && (
          <button
            type="button"
            onClick={resetToday}
            title="Reset today's checklist"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        )}
      </div>

      <div className="h-1 rounded-full bg-[var(--bar-track)] overflow-hidden">
        <div
          className="h-full w-full rounded-full bg-[var(--accent)] motion-progress-fill"
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>

      <div className="divide-y divide-[var(--border-divider)]">
        {data.items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => toggleItem(item.id)}
            className="w-full py-2.5 flex items-center gap-2.5 text-left group"
          >
            {item.done ? (
              <CheckSquare className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
            ) : (
              <Square className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-text)] shrink-0" />
            )}
            <span
              className={`text-xs transition-colors ${
                item.done
                  ? 'line-through text-[var(--text-muted)]'
                  : 'text-[var(--text-body)] group-hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
