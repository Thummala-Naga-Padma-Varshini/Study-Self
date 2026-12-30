import React from 'react';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, exp);
  return `${value >= 10 || exp === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exp]}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  if (Number.isNaN(diffMs)) return '—';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(iso);
}

/**
 * Safely highlights matched terms inside text using plain React nodes.
 * Zero dangerouslySetInnerHTML usage.
 */
export function highlightText(text: string, terms: string[]): React.ReactNode {
  const cleanTerms = Array.from(
    new Set(
      terms
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  ).slice(0, 10);

  if (cleanTerms.length === 0 || !text) {
    return text;
  }

  const escaped = cleanTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);

  return parts.map((part, idx) => {
    const isMatch = cleanTerms.some(
      (term) => part.toLowerCase() === term.toLowerCase()
    );
    if (!isMatch) {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }
    return (
      <mark
        key={idx}
        className="bg-[#FCE9A8] text-[#1F2421] dark:bg-[#5E4919] dark:text-[#FCE9A8] rounded-sm px-0.5 font-medium"
      >
        {part}
      </mark>
    );
  });
}

export function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function exportQuestionsAsMarkdown(
  questions: Array<{
    questionNumber: number;
    questionText: string;
    sourceDocTitle: string;
    pageNumber: number;
    chapter: string;
    topic: string;
    subject: string;
    sourceAnswer: string | null;
    aiExplanation: string;
    importance: string;
    importanceReason: string;
  }>
): string {
  const lines: string[] = [
    '# FolioIQ — Extracted Important Questions',
    '',
    `Exported on ${new Date().toLocaleString()}`,
    '',
    '---',
    '',
  ];
  for (const q of questions) {
    lines.push(`## Q${q.questionNumber}. ${q.questionText}`);
    lines.push('');
    lines.push(
      `- **Source:** ${q.sourceDocTitle} (Page ${q.pageNumber}) | ${q.subject} · ${q.chapter} · ${q.topic}`
    );
    lines.push(`- **Importance:** ${q.importance} — ${q.importanceReason}`);
    if (q.sourceAnswer) {
      lines.push(`- **Source Answer (from PDF):** ${q.sourceAnswer}`);
    } else {
      lines.push(`- **Source Answer (from PDF):** Not explicitly provided in the PDF.`);
    }
    lines.push(`- **AI-Generated Explanation:** ${q.aiExplanation}`);
    lines.push('');
  }
  return lines.join('\n');
}
