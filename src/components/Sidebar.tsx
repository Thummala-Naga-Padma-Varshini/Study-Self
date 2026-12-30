import {
  Bookmark,
  BookOpen,
  ClipboardCheck,
  Clock,
  FileText,
  HelpCircle,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { DashboardStats, NavSection } from '../types.ts';
import { formatBytes } from '../lib/format.tsx';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenAssistant: () => void;
  stats: DashboardStats;
  isAdmin: boolean;
  authEmail?: string;
  needsSetup: boolean;
  onOpenAdminAuth: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'library', label: 'My PDF Library', icon: FileText },
  { id: 'upload', label: 'Upload Documents', icon: Upload },
  { id: 'search', label: 'AI Document Search', icon: Search },
  { id: 'questions', label: 'Important Questions', icon: HelpCircle },
  { id: 'flashcards', label: 'Flashcards', icon: Layers },
  { id: 'quiz', label: 'Quizzes & Exams', icon: ClipboardCheck },
  { id: 'explorer', label: 'Subject & Topic Explorer', icon: BookOpen },
  { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { id: 'recent', label: 'Recently Viewed', icon: Clock },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activeSection,
  onSelect,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onOpenAssistant,
  stats,
  isAdmin,
  authEmail,
  needsSetup,
  onOpenAdminAuth,
  onSignOut,
}: SidebarProps) {
  const visibleNavItems = isAdmin
    ? NAV_ITEMS
    : NAV_ITEMS.filter((item) => item.id !== 'upload');
  const usedPct =
    stats.storageLimitBytes > 0
      ? Math.min(100, (stats.storageUsedBytes / stats.storageLimitBytes) * 100)
      : 0;

  const content = (
    <div className="flex flex-col h-full sidebar-glass border-r border-[var(--border-hairline)] select-none">
      {/* Brand header */}
      <div
        className={`flex items-center h-16 px-4 border-b border-[var(--border-hairline)] ${
          collapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        {!collapsed && (
          <button
            type="button"
            onClick={() => {
              onSelect('dashboard');
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <div className="w-7 h-7 rounded-lg bg-[var(--accent)] flex items-center justify-center">
              <FileText className="w-4 h-4 text-[var(--accent-ink)]" />
            </div>
            <span className="font-display text-[17px] font-bold tracking-tight text-[var(--text-primary)]">
              FolioIQ
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:flex items-center justify-center w-8 h-8 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors shrink-0"
        >
          {collapsed ? (
            <PanelLeftOpen className="w-4 h-4" />
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="flex lg:hidden items-center justify-center w-8 h-8 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation items with smooth sliding 3px active bar */}
      <nav className="relative flex-1 overflow-y-auto px-2.5 py-4 space-y-0.5" aria-label="Primary">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={collapsed ? item.label : undefined}
              onClick={() => {
                onSelect(item.id);
                onCloseMobile();
              }}
              className={`relative w-full flex items-center ${
                collapsed ? 'justify-center px-2' : 'gap-3 px-3'
              } py-2.5 rounded-lg text-[13.5px] font-medium transition-colors duration-[200ms] whitespace-nowrap ${
                active
                  ? 'bg-[var(--accent-active)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
              }`}
            >
              <span
                aria-hidden="true"
                className="absolute left-0 top-1/2 w-[3px] rounded-full bg-[var(--accent)] transition-all duration-[200ms]"
                style={{
                  height: active ? '20px' : '0px',
                  opacity: active ? 1 : 0,
                  transform: `translateY(-50%) scaleY(${active ? 1 : 0.3})`,
                  transitionTimingFunction: 'var(--ease-calm)',
                }}
              />
              <Icon
                className={`w-[17px] h-[17px] shrink-0 transition-colors duration-[180ms] ${
                  active ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
                }`}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
              {!collapsed && item.id === 'library' && stats.totalDocuments > 0 && (
                <span className="ml-auto font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {stats.totalDocuments}
                </span>
              )}
              {!collapsed && item.id === 'bookmarks' && stats.totalBookmarks > 0 && (
                <span className="ml-auto font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {stats.totalBookmarks}
                </span>
              )}
              {!collapsed && item.id === 'flashcards' && stats.dueFlashcardsCount > 0 && (
                <span className="ml-auto font-mono text-[11px] tabular-nums font-semibold text-[var(--accent-text)]">
                  {stats.dueFlashcardsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Assistant button + Storage indicator */}
      <div className="p-3 border-t border-[var(--border-hairline)] space-y-3">
        <button
          type="button"
          onClick={() => {
            onOpenAssistant();
            onCloseMobile();
          }}
          title={collapsed ? 'Ask AI Assistant' : undefined}
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-center gap-2 px-3'
          } py-2.5 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--accent-text)] text-xs font-semibold transition-colors whitespace-nowrap`}
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
          {!collapsed && <span>AI Study Assistant</span>}
        </button>

        {!collapsed && (
          <div className="px-1 pt-0.5 space-y-1.5" title={`${stats.indexedDocuments} of ${stats.totalDocuments} indexed · ${formatBytes(stats.storageLimitBytes)} limit`}>
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
              <span>Storage</span>
              <span className="font-mono text-[var(--text-secondary)]">
                {formatBytes(stats.storageUsedBytes)} / {formatBytes(stats.storageLimitBytes)}
              </span>
            </div>
            <div className="h-1 rounded-full bg-[var(--bar-track)] overflow-hidden">
              <div
                className="h-full w-full rounded-full bg-[var(--accent)] motion-progress-fill"
                style={{
                  transform: `scaleX(${Math.max(usedPct > 0 ? 0.03 : 0, usedPct / 100)})`,
                }}
              />
            </div>
          </div>
        )}

        {/* Role & Admin Sign In / Sign Out */}
        {isAdmin ? (
          collapsed ? (
            <button
              type="button"
              onClick={() => {
                onSignOut();
                onCloseMobile();
              }}
              title="Admin signed in · Sign out"
              aria-label="Sign out of Admin"
              className="w-full flex items-center justify-center p-2 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] hover:opacity-90 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)]">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[var(--accent-text)] leading-tight">
                    Admin
                  </div>
                  {authEmail && (
                    <div className="text-[10px] text-[var(--text-muted)] truncate leading-tight">
                      {authEmail}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  onCloseMobile();
                }}
                title="Sign out to Student view"
                aria-label="Sign out"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors shrink-0"
              >
                <LogOut className="w-3 h-3" />
                <span>Sign Out</span>
              </button>
            </div>
          )
        ) : (
          <button
            type="button"
            onClick={() => {
              onOpenAdminAuth();
              onCloseMobile();
            }}
            title={collapsed ? (needsSetup ? 'Set Up Admin' : 'Admin Sign In') : undefined}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center p-2' : 'justify-between px-2.5 py-1.5'
            } rounded-lg text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] border border-transparent hover:border-[var(--border-hairline)] transition-colors whitespace-nowrap`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3 h-3 shrink-0" />
              {!collapsed && <span>Read-Only</span>}
            </span>
            {!collapsed && (
              <span className="font-medium text-[var(--accent-text)]">
                {needsSetup ? 'Admin Setup' : 'Admin Sign In'}
              </span>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop rail */}
      <aside
        className={`hidden lg:block shrink-0 h-full relative z-30 transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[68px]' : 'w-[256px]'
        }`}
      >
        {content}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B0F14]/45 dark:bg-black/60 backdrop-blur-xs motion-overlay-dim"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[270px] max-w-[85vw] h-full z-10 motion-drawer-left">{content}</aside>
        </div>
      )}
    </>
  );
}
