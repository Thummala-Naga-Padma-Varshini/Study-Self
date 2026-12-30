import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock,
  FileText,
  Loader2,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  FolderItem,
  PdfDocumentMeta,
  SearchHistoryItem,
  SearchResult,
} from '../types.ts';
import { api } from '../lib/api.ts';
import { formatRelativeTime, highlightText } from '../lib/format.tsx';

interface SearchViewProps {
  documents: PdfDocumentMeta[];
  folders: FolderItem[];
  searchHistory: SearchHistoryItem[];
  initialQuery?: string;
  onClearInitialQuery: () => void;
  onOpenDocumentAtPage: (docId: string, pageNumber: number, highlight?: string) => void;
  onHistoryUpdated: () => Promise<void>;
  onClearHistory: () => Promise<void>;
}

const EXAMPLE_QUERIES = [
  'Find the PDF containing P & S probability distributions',
  'Search for all uploaded PDFs related to DBMS normalization',
  'Find the document explaining CPU scheduling in OS',
  'Show PDFs covering SDLC models and testing in SE',
  'Find the PDF where I studied demand analysis and break-even in MEFA',
];

export function SearchView({
  documents,
  folders,
  searchHistory,
  initialQuery,
  onClearInitialQuery,
  onOpenDocumentAtPage,
  onHistoryUpdated,
  onClearHistory,
}: SearchViewProps) {
  const [query, setQuery] = useState(initialQuery || '');
  const [folderId, setFolderId] = useState('all');
  const [subject, setSubject] = useState('all');
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [aiReranked, setAiReranked] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const subjects = Array.from(
    new Set(documents.map((d) => d.subject).filter((s) => s && s !== 'Pending Analysis'))
  ).sort();

  const runSearch = async (rawQuery: string) => {
    const clean = rawQuery.trim();
    if (!clean) return;
    setQuery(clean);
    setSearching(true);
    setHasSearched(true);
    setError('');
    setNotice('');
    try {
      const res = await api.search({
        query: clean,
        folderId: folderId !== 'all' ? folderId : undefined,
        subject: subject !== 'all' ? subject : undefined,
      });
      setResults(res.results);
      setAiReranked(res.aiReranked);
      if (res.aiError) {
        setNotice(`Showing direct keyword matches (AI ranking note: ${res.aiError})`);
      }
      await onHistoryUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (initialQuery && initialQuery.trim()) {
      void runSearch(initialQuery);
      onClearInitialQuery();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-[var(--text-primary)]">AI Document Search</h2>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Search by exact filename, subject, chapter, topic, keyword, or natural-language
          question. Click any result to jump straight to that exact page.
        </p>
      </div>

      {/* Search Form */}
      <form
        onSubmit={handleSubmit}
        className="surface-card rounded-2xl p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search inside your PDFs in plain English..."
              className="w-full rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] pl-10 pr-4 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {searching ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Searching...
              </>
            ) : (
              <>
                <span>Search</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
            aria-label="Filter by folder"
            className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-body)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="all">All Folders</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <select
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            aria-label="Filter by subject"
            className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-body)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {/* Example queries */}
        {!hasSearched && (
          <div className="pt-2 border-t border-[var(--border-divider)]">
            <div className="text-[11px] font-medium text-[var(--text-muted)] mb-2">
              Example searches
            </div>
            <div className="flex flex-wrap gap-2">
              {EXAMPLE_QUERIES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => void runSearch(ex)}
                  className="text-left text-xs text-[var(--text-body)] hover:text-[var(--accent-text)] bg-[var(--bg-elevated)] hover:bg-[var(--accent-soft)] border border-[var(--border-hairline)] hover:border-[var(--accent-border)] rounded-lg px-3 py-1.5 transition-colors"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}
      </form>

      {error && (
        <div className="rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] px-4 py-3 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-border)] px-4 py-3 text-xs text-[var(--warn)]">
          {notice}
        </div>
      )}

      {/* Results */}
      {hasSearched && !searching && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4 text-xs text-[var(--text-secondary)]">
            <span className="tabular-nums">
              {results.length} matching {results.length === 1 ? 'result' : 'results'}
              {aiReranked ? ' · Ranked by AI relevance' : ''}
            </span>
          </div>

          {results.length === 0 ? (
            <div className="surface-card rounded-xl p-10 text-center">
              <FileText className="w-8 h-8 text-[var(--text-muted)] opacity-60 mx-auto mb-3" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
                No matches found in uploaded PDFs
              </h3>
              <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                {documents.length === 0
                  ? 'Your library has no uploaded PDFs yet. Upload study documents first to enable AI search.'
                  : 'Try broader keywords, switch folder/subject filters to All, or check if the relevant PDF has finished indexing.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {results.map((res, idx) => (
                <article
                  key={`${res.docId}-${res.pageNumber}-${idx}`}
                  className="surface-card-hover rounded-xl p-5 flex flex-col gap-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs text-[var(--text-muted)] truncate mb-1">
                        <span className="text-[var(--accent-text)] font-medium">{res.subject}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{res.chapter}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{res.topic}</span>
                      </div>
                      <h3 className="text-base font-semibold text-[var(--text-primary)] truncate">
                        {res.docTitle}
                      </h3>
                    </div>

                    <div className="flex items-center gap-4 shrink-0 text-xs tabular-nums">
                      <div className="text-right">
                        <div className="font-mono font-semibold text-[var(--accent-text)]">
                          {res.matchScore}% match
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          Page {res.pageNumber}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenDocumentAtPage(
                            res.docId,
                            res.pageNumber,
                            res.matchedTerms[0] || query
                          )
                        }
                        className="px-3.5 py-2 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--accent-active)] border border-[var(--accent-border)] text-[var(--accent-text)] text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        Open Page {res.pageNumber}
                      </button>
                    </div>
                  </div>

                  <p className="text-sm text-[var(--text-body)] leading-relaxed">
                    {highlightText(res.preview, res.matchedTerms.length > 0 ? res.matchedTerms : query.split(/\s+/))}
                  </p>

                  <div className="text-xs text-[var(--text-muted)] pt-1">
                    {res.matchReason}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Search History */}
      {searchHistory.length > 0 && (
        <section className="surface-card rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--text-body)]">Recent Searches</h3>
            <button
              type="button"
              onClick={() => void onClearHistory()}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--danger)] transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          </div>
          <div className="divide-y divide-[var(--border-divider)]">
            {searchHistory.slice(0, 8).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void runSearch(item.query)}
                className="w-full px-5 py-2.5 flex items-center justify-between gap-4 text-left hover:bg-[var(--bg-hover)] transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  <span className="text-xs text-[var(--text-primary)] truncate">{item.query}</span>
                </div>
                <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap tabular-nums">
                  {item.resultCount} results · {formatRelativeTime(item.timestamp)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
