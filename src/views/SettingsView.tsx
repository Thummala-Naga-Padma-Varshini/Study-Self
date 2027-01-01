import { useEffect, useState } from 'react';
import { Blend, Check, Download, Lock, LogOut, Moon, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import type { AppSettings, AuthState, DashboardStats } from '../types.ts';
import { formatBytes, triggerDownload } from '../lib/format.tsx';
import { toggleThemeWithTransition } from '../lib/themeTransition.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';

interface SettingsViewProps {
  settings: AppSettings;
  stats: DashboardStats;
  theme: 'light' | 'dark';
  ambientEnabled: boolean;
  auth: AuthState;
  onChangeTheme: (theme: 'light' | 'dark') => void;
  onChangeAmbient: (enabled: boolean) => void;
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onResetLibrary: () => Promise<void>;
  onOpenAdminAuth: () => void;
  onSignOut: () => void;
}

export function SettingsView({
  settings,
  stats,
  theme,
  ambientEnabled,
  auth,
  onChangeTheme,
  onChangeAmbient,
  onSaveSettings,
  onResetLibrary,
  onOpenAdminAuth,
  onSignOut,
}: SettingsViewProps) {
  const isAdmin = auth.role === 'admin' && auth.authenticated;
  const [studentName, setStudentName] = useState(settings.studentName);
  const [targetExam, setTargetExam] = useState(settings.targetExam);
  const [storageLimitMb, setStorageLimitMb] = useState(settings.storageLimitMb);
  const [autoIndexOnUpload, setAutoIndexOnUpload] = useState(settings.autoIndexOnUpload);
  const [defaultReaderMode, setDefaultReaderMode] = useState(settings.defaultReaderMode);
  const [defaultZoom, setDefaultZoom] = useState(settings.defaultZoom);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    setStudentName(settings.studentName);
    setTargetExam(settings.targetExam);
    setStorageLimitMb(settings.storageLimitMb);
    setAutoIndexOnUpload(settings.autoIndexOnUpload);
    setDefaultReaderMode(settings.defaultReaderMode);
    setDefaultZoom(settings.defaultZoom);
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const patch: Partial<AppSettings> = {
        studentName: studentName.trim(),
        targetExam: targetExam.trim(),
        defaultReaderMode,
        defaultZoom: Number(defaultZoom) || 1.15,
      };
      if (isAdmin) {
        patch.storageLimitMb = Number(storageLimitMb) || 2000;
        patch.autoIndexOnUpload = autoIndexOnUpload;
      }
      await onSaveSettings(patch);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const usedPct =
    stats.storageLimitBytes > 0
      ? Math.min(100, (stats.storageUsedBytes / stats.storageLimitBytes) * 100)
      : 0;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-xl font-semibold text-[var(--text-primary)]">Settings</h2>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Configure your study atmosphere, profile, PDF reader defaults, indexing behavior, and
          library storage quota.
        </p>
      </div>

      {/* Library Access & Admin Controls */}
      <section className="surface-card rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center shrink-0">
            {isAdmin ? (
              <ShieldCheck className="w-4 h-4 text-[var(--accent-text)]" />
            ) : (
              <Lock className="w-4 h-4 text-[var(--accent-text)]" />
            )}
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {isAdmin ? 'Admin Access Active' : 'Student Mode (Read-Only Library)'}
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
              {isAdmin
                ? `Signed in${auth.email ? ` as ${auth.email}` : ''}. You can upload, rename, move, re-index, delete PDFs, manage folders, and reset the library.`
                : 'You can read PDFs, search, bookmark, highlight, review flashcards, take quizzes, and chat with the AI assistant. Uploading and library changes require Admin sign-in.'}
            </p>
          </div>
        </div>
        <div className="shrink-0">
          {isAdmin ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAdminAuth}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              {auth.needsSetup ? 'Set Up Admin' : 'Admin Sign In'}
            </button>
          )}
        </div>
      </section>

      {/* Appearance & Atmosphere */}
      <section className="surface-card rounded-2xl p-6 space-y-5">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Appearance & Study Atmosphere
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Choose a peaceful backdrop that helps you focus. Changes apply immediately and are
            saved on this device.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={(e) => {
              if (theme !== 'light') {
                toggleThemeWithTransition(e, () => onChangeTheme('light'));
              }
            }}
            className={`text-left rounded-xl p-4 border transition-colors ${
              theme === 'light'
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                : 'bg-[var(--bg-elevated)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Sun className="w-4 h-4 text-[var(--warn)]" />
                <span>Light Mode</span>
              </div>
              <Blend className="w-4 h-4 text-[var(--accent-text)]" />
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Warm paper glass surfaces with forest-green accents, aurora orbs multiplied softly over the page, and gentle pastel micro-motes.
            </p>
          </button>

          <button
            type="button"
            onClick={(e) => {
              if (theme !== 'dark') {
                toggleThemeWithTransition(e, () => onChangeTheme('dark'));
              }
            }}
            className={`text-left rounded-xl p-4 border transition-colors ${
              theme === 'dark'
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                : 'bg-[var(--bg-elevated)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Moon className="w-4 h-4 text-[var(--info)]" />
                <span>Dark Mode</span>
              </div>
              <Blend className="w-4 h-4 text-[var(--accent-text)]" />
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Midnight slate glass with the exact same aurora motion, screen-blended orbs, and warm-white/mint micro-motes.
            </p>
          </button>
        </div>

        <label className="flex items-start justify-between gap-4 pt-3 border-t border-[var(--border-divider)] cursor-pointer">
          <div>
            <div className="text-xs font-medium text-[var(--text-primary)]">
              Ambient background animations
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Show unified drifting aurora orbs and gentle micro-motes in both Light and Dark modes. Pauses automatically when the tab is hidden or reduced motion is enabled.
            </div>
          </div>
          <input
            type="checkbox"
            checked={ambientEnabled}
            onChange={(e) => onChangeAmbient(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
          />
        </label>
      </section>

      <form onSubmit={handleSubmit} className="surface-card rounded-2xl p-6 space-y-6">
        {/* Study Profile */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Study Profile</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Student Name
              </label>
              <input
                type="text"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="e.g. Ananya Sharma"
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Target Exam / Course
              </label>
              <input
                type="text"
                value={targetExam}
                onChange={(e) => setTargetExam(e.target.value)}
                placeholder="e.g. B.Tech CSE — Semester Exams"
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>
        </div>

        <hr className="border-[var(--border-divider)]" />

        {/* Indexing & Reader */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Indexing & PDF Reader
          </h3>

          {isAdmin && (
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">
                  Auto-index documents on upload
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Automatically extract page text, chapters, subjects, topics, and keywords right
                  after uploading a PDF.
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoIndexOnUpload}
                onChange={(e) => setAutoIndexOnUpload(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
              />
            </label>
          )}

          <div className={`grid grid-cols-1 ${isAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-4`}>
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Default Reader Mode
              </label>
              <select
                value={defaultReaderMode}
                onChange={(e) =>
                  setDefaultReaderMode(e.target.value as 'smart' | 'native')
                }
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="smart">Smart Reader (with highlights)</option>
                <option value="native">Original Browser Embed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                Default Zoom Level
              </label>
              <select
                value={defaultZoom}
                onChange={(e) => setDefaultZoom(Number(e.target.value))}
                className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs font-mono text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value={0.9}>90%</option>
                <option value={1}>100%</option>
                <option value={1.15}>115%</option>
                <option value={1.3}>130%</option>
                <option value={1.5}>150%</option>
              </select>
            </div>
            {isAdmin && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-body)] mb-1.5">
                  Storage Quota (MB)
                </label>
                <input
                  type="number"
                  min={50}
                  max={20000}
                  step={50}
                  value={storageLimitMb}
                  onChange={(e) => setStorageLimitMb(Number(e.target.value))}
                  className="w-full rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs font-mono tabular-nums text-[var(--text-primary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div className="text-xs text-[var(--accent-text)] font-medium min-h-[1rem]">
            {savedNotice && (
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                Settings saved
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </form>

      {/* Storage & Backup */}
      <section className="surface-card rounded-2xl p-6 space-y-5">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-2">
            Library Storage & Data
          </h3>
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mb-2 tabular-nums">
            <span>
              {formatBytes(stats.storageUsedBytes)} used of{' '}
              {formatBytes(stats.storageLimitBytes)}
            </span>
            <span>{usedPct.toFixed(1)}%</span>
          </div>
          <div className="h-2 rounded-full bg-[var(--bar-track)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--accent)]"
              style={{ width: `${Math.max(usedPct > 0 ? 2 : 0, usedPct)}%` }}
            />
          </div>
          <p className="mt-2.5 text-xs text-[var(--text-muted)] tabular-nums">
            {stats.totalDocuments} PDFs · {stats.totalPages} pages ·{' '}
            {stats.totalBookmarks} bookmarks · {stats.totalQuestions} extracted questions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[var(--border-divider)]">
          <button
            type="button"
            onClick={() =>
              triggerDownload('/api/export/index', 'folioiq-study-index.json')
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--bg-sidebar)] hover:bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export Study Index (JSON)
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--danger-bg)] hover:opacity-90 border border-[var(--danger-border)] text-xs font-medium text-[var(--danger)] transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear All Library Data
            </button>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={confirmReset}
        title="Clear entire PDF library?"
        description="This permanently deletes all uploaded PDFs, extracted page indexes, bookmarks, search history, chat threads, and saved questions. Your custom folders and settings will remain."
        confirmLabel="Clear Library"
        loading={resetting}
        onCancel={() => setConfirmReset(false)}
        onConfirm={async () => {
          setResetting(true);
          try {
            await onResetLibrary();
          } finally {
            setResetting(false);
            setConfirmReset(false);
          }
        }}
      />
    </div>
  );
}
