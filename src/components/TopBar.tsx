import { useEffect, useRef, useState } from 'react';
import {
  Blend,
  Keyboard,
  Lock,
  Menu,
  MessageSquare,
  Moon,
  NotebookPen,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sun,
  Timer,
  Upload,
} from 'lucide-react';
import type { NavSection } from '../types.ts';
import { api } from '../lib/api.ts';
import { toggleThemeWithTransition } from '../lib/themeTransition.ts';

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  library: 'My PDF Library',
  upload: 'Upload Documents',
  search: 'AI Document Search',
  questions: 'Important Questions',
  flashcards: 'Flashcards',
  quiz: 'Quizzes & Exams',
  explorer: 'Subject & Topic Explorer',
  bookmarks: 'Bookmarks',
  recent: 'Recently Viewed',
  settings: 'Settings',
};

interface TopBarProps {
  activeSection: NavSection;
  theme: 'light' | 'dark';
  ambientEnabled: boolean;
  onToggleTheme: () => void;
  onToggleAmbient: () => void;
  onOpenMobileMenu: () => void;
  onGoUpload: () => void;
  onOpenAssistant: () => void;
  onOpenCommandPalette: () => void;
  onOpenScratchpad: () => void;
  onOpenShortcuts: () => void;
  onStudySessionLogged?: () => void;
  isAdmin: boolean;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime); // soft C5
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.95);
    osc.onended = () => {
      void ctx.close();
    };
  } catch {
    // Web Audio unavailable or blocked
  }
}

export function TopBar({
  activeSection,
  theme,
  ambientEnabled,
  onToggleTheme,
  onToggleAmbient,
  onOpenMobileMenu,
  onGoUpload,
  onOpenAssistant,
  onOpenCommandPalette,
  onOpenScratchpad,
  onOpenShortcuts,
  onStudySessionLogged,
  isAdmin,
}: TopBarProps) {
  const isDark = theme === 'dark';

  // Compact Pomodoro Focus Timer state (persists across view switches inside TopBar)
  const [timerOpen, setTimerOpen] = useState(false);
  const [phase, setPhase] = useState<'focus' | 'break'>('focus');
  const [focusMins, setFocusMins] = useState(25);
  const [breakMins, setBreakMins] = useState(5);
  const [customMins, setCustomMins] = useState('35');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [doneBanner, setDoneBanner] = useState('');
  const [pulseComplete, setPulseComplete] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  const totalBlockSeconds = Math.max(1, (phase === 'focus' ? focusMins : breakMins) * 60);
  const ringProgress = Math.max(0, Math.min(1, secondsLeft / totalBlockSeconds));
  const ringRadius = 7;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - ringProgress);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (!running || secondsLeft !== 0) return;
    setRunning(false);
    setPulseComplete(true);
    window.setTimeout(() => setPulseComplete(false), 1200);
    playGentleChime();
    const finishedPhase = phase;
    const finishedMins = finishedPhase === 'focus' ? focusMins : breakMins;
    api
      .logStudySession({
        durationMinutes: Math.max(1, finishedMins),
        mode: finishedPhase,
      })
      .then(() => {
        onStudySessionLogged?.();
      })
      .catch(() => {
        // non-blocking session log
      });

    if (finishedPhase === 'focus') {
      setDoneBanner(`Logged ${finishedMins}m focus session. Time for a break.`);
      setPhase('break');
      setSecondsLeft(breakMins * 60);
    } else {
      setDoneBanner('Break finished. Ready for your next block.');
      setPhase('focus');
      setSecondsLeft(focusMins * 60);
    }
    setTimerOpen(true);
    const hideId = window.setTimeout(() => setDoneBanner(''), 6500);
    return () => window.clearTimeout(hideId);
  }, [secondsLeft, running, phase, focusMins, breakMins, onStudySessionLogged]);

  useEffect(() => {
    if (!timerOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setTimerOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [timerOpen]);

  const applyPreset = (f: number, b: number) => {
    setRunning(false);
    setPhase('focus');
    setFocusMins(f);
    setBreakMins(b);
    setSecondsLeft(f * 60);
    setDoneBanner('');
  };

  const resetBlock = () => {
    setRunning(false);
    setSecondsLeft((phase === 'focus' ? focusMins : breakMins) * 60);
    setDoneBanner('');
  };

  return (
    <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] glass-surface shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex lg:hidden items-center justify-center w-9 h-9 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] transition-colors shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0 text-sm">
          <span className="hidden sm:inline text-[var(--text-muted)] whitespace-nowrap shrink-0">
            FolioIQ
          </span>
          <span className="hidden sm:inline text-[var(--border-strong)]" aria-hidden="true">
            /
          </span>
          <h1 className="font-display text-[16px] sm:text-[17px] font-semibold text-[var(--text-primary)] truncate">
            {SECTION_TITLES[activeSection]}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Global Command Palette trigger */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Command Palette (Ctrl+K)"
          aria-label="Open Command Palette"
          className="inline-flex items-center gap-2 h-9 px-2.5 sm:px-3 rounded-lg bg-[var(--surface-glass)] hover:bg-[var(--surface-glass-hover)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
        >
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <span className="hidden xl:inline">Jump to...</span>
          <span className="hidden md:inline font-mono text-[10.5px] text-[var(--text-muted)]">
            Ctrl+K
          </span>
        </button>

        {/* Compact Session Focus Timer (SVG ring + calm 7s breathing glow + inline controls) */}
        <div className="relative" ref={popRef}>
          <div
            className={`inline-flex items-center h-9 rounded-lg border transition-colors shrink-0 ${
              running
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)] focus-breathe'
                : 'bg-[var(--surface-glass)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
            } ${pulseComplete ? 'focus-complete-pulse' : ''}`}
          >
            <button
              type="button"
              onClick={() => setTimerOpen((o) => !o)}
              title="Focus Timer presets"
              aria-label="Open focus timer presets"
              className="inline-flex items-center gap-1.5 h-full px-2.5 text-xs font-mono tabular-nums hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              {running || secondsLeft !== totalBlockSeconds ? (
                <svg className="w-4 h-4 -rotate-90 shrink-0" viewBox="0 0 18 18" aria-hidden="true">
                  <circle
                    cx="9"
                    cy="9"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--bar-track)"
                    strokeWidth="2"
                  />
                  <circle
                    cx="9"
                    cy="9"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    style={{ transition: 'stroke-dashoffset 600ms var(--ease-calm)' }}
                  />
                </svg>
              ) : (
                <Timer className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline font-medium">{formatClock(secondsLeft)}</span>
            </button>
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              title={running ? 'Pause focus timer' : 'Start focus timer'}
              aria-label={running ? 'Pause focus timer' : 'Start focus timer'}
              className="h-full px-1.5 border-l border-[var(--border-divider)] hover:text-[var(--text-primary)] transition-colors"
            >
              {running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            </button>
            {(running || secondsLeft !== totalBlockSeconds) && (
              <button
                type="button"
                onClick={resetBlock}
                title="Reset timer"
                aria-label="Reset timer"
                className="hidden sm:inline-flex items-center h-full px-1.5 border-l border-[var(--border-divider)] hover:text-[var(--text-primary)] transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>

          {timerOpen && (
            <div className="motion-pop absolute right-0 mt-2 w-64 rounded-xl surface-card border border-[var(--border-strong)] shadow-xl p-4 space-y-3 z-50">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Focus Timer ({phase === 'focus' ? 'Study' : 'Break'})
                </span>
                <span className="text-sm font-mono font-semibold tabular-nums text-[var(--accent-text)]">
                  {formatClock(secondsLeft)}
                </span>
              </div>

              {doneBanner && (
                <div className="rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] px-2.5 py-1.5 text-[11px] text-[var(--accent-text)] font-medium">
                  {doneBanner}
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRunning((r) => !r)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
                >
                  {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {running ? 'Pause' : 'Start'}
                </button>
                <button
                  type="button"
                  onClick={resetBlock}
                  aria-label="Reset timer"
                  className="p-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => applyPreset(25, 5)}
                  className={`flex-1 py-1 rounded-md border ${
                    focusMins === 25
                      ? 'bg-[var(--accent-active)] border-[var(--accent-border)] text-[var(--accent-text)] font-medium'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  25/5
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(50, 10)}
                  className={`flex-1 py-1 rounded-md border ${
                    focusMins === 50
                      ? 'bg-[var(--accent-active)] border-[var(--accent-border)] text-[var(--accent-text)] font-medium'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  50/10
                </button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = Math.max(1, Math.min(180, parseInt(customMins, 10) || 25));
                    applyPreset(v, 5);
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={customMins}
                    onChange={(e) => setCustomMins(e.target.value)}
                    aria-label="Custom focus minutes"
                    className="w-11 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-1.5 py-1 text-[11px] font-mono tabular-nums text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    className="px-1.5 py-1 rounded-md bg-[var(--bg-sidebar)] text-[10.5px] font-medium text-[var(--text-body)]"
                  >
                    Set
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>

        {/* Floating Study Scratchpad button */}
        <button
          type="button"
          onClick={onOpenScratchpad}
          title="Study Scratchpad (Alt+N)"
          aria-label="Open Study Scratchpad"
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--surface-glass)] hover:bg-[var(--surface-glass-hover)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0"
        >
          <NotebookPen className="w-4 h-4" />
        </button>

        {/* Keyboard shortcuts cheat sheet button */}
        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Keyboard Shortcuts (?)"
          aria-label="Keyboard Shortcuts"
          className="hidden md:inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--surface-glass)] hover:bg-[var(--surface-glass-hover)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0"
        >
          <Keyboard className="w-4 h-4" />
        </button>

        {/* Unified Ambient Toggle */}
        <button
          type="button"
          onClick={onToggleAmbient}
          title={ambientEnabled ? 'Pause ambient orbs & particles' : 'Play ambient orbs & particles'}
          aria-label={ambientEnabled ? 'Pause ambient animation' : 'Play ambient animation'}
          aria-pressed={ambientEnabled}
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors shrink-0"
          style={
            ambientEnabled
              ? {
                  backgroundColor: 'var(--ambient-toggle-bg)',
                  borderColor: 'var(--ambient-toggle-border)',
                  color: 'var(--ambient-toggle-text)',
                }
              : {
                  backgroundColor: 'var(--surface-glass)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }
          }
        >
          <Blend className="w-4 h-4" />
        </button>

        {/* Theme toggle with signature circular View Transition */}
        <button
          type="button"
          onClick={(e) => toggleThemeWithTransition(e, onToggleTheme)}
          title={isDark ? 'Switch to Light Mode (Alt+T)' : 'Switch to Dark Mode (Alt+T)'}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--surface-glass)] hover:bg-[var(--surface-glass-hover)] border border-[var(--border-hairline)] text-[var(--text-primary)] transition-colors shrink-0"
        >
          {isDark ? (
            <Sun className="w-4 h-4 text-[var(--warn)]" />
          ) : (
            <Moon className="w-4 h-4 text-[var(--text-secondary)]" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenAssistant}
          className="hidden sm:inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)] bg-[var(--surface-glass)] hover:bg-[var(--surface-glass-hover)] border border-[var(--border-hairline)] transition-colors whitespace-nowrap shrink-0"
        >
          <MessageSquare className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
          <span>Ask AI</span>
        </button>

        {isAdmin ? (
          <button
            type="button"
            onClick={onGoUpload}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold text-[var(--accent-ink)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Upload PDF</span>
            <span className="sm:hidden">Upload</span>
          </button>
        ) : (
          <span
            title="Student read-only library"
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[var(--text-muted)] bg-[var(--surface-glass)] border border-[var(--border-hairline)] whitespace-nowrap shrink-0"
          >
            <Lock className="w-3 h-3 shrink-0" />
            <span>Read-Only</span>
          </span>
        )}
      </div>
    </header>
  );
}
