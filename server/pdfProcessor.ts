import crypto from 'crypto';
import fs from 'fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { ChapterInfo, PageChunk, PdfDocumentMeta } from '../src/types.ts';
import {
  analyzeDocumentMetadata,
  transcribePdfWithGemini,
} from './geminiService.ts';
import {
  getPdfFilePath,
  loadDocumentPages,
  loadStore,
  saveDocumentPages,
  saveStore,
} from './store.ts';

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function isPdfMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  // Standard PDF header starts with %PDF- (allow brief leading whitespace)
  const head = buffer.subarray(0, 32).toString('latin1');
  return head.includes('%PDF-');
}

export async function extractPagesFromPdfBuffer(buffer: Buffer): Promise<{
  pageCount: number;
  pages: PageChunk[];
}> {
  const data = new Uint8Array(buffer);
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const pageCount = doc.numPages;
  const pages: PageChunk[] = [];

  try {
    for (let p = 1; p <= pageCount; p++) {
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;

      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const str = item.str;
        const y = Array.isArray(item.transform) ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 5) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = str;
        } else {
          currentLine += (currentLine && !currentLine.endsWith(' ') && !str.startsWith(' ') ? ' ' : '') + str;
        }
        if (item.hasEOL) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = '';
          lastY = null;
        } else if (y !== null) {
          lastY = y;
        }
      }
      if (currentLine.trim()) lines.push(currentLine.trim());

      const cleanedText = lines
        .join('\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();

      pages.push({
        pageNumber: p,
        text: cleanedText,
        wordCount: cleanedText ? cleanedText.split(/\s+/).filter(Boolean).length : 0,
      });
    }
  } finally {
    await doc.cleanup();
    await loadingTask.destroy();
  }

  return { pageCount, pages };
}

async function processDocumentPipelineNow(docId: string): Promise<void> {
  const updateDoc = (mutator: (d: PdfDocumentMeta) => void): PdfDocumentMeta | null => {
    const store = loadStore();
    const target = store.documents.find((d) => d.id === docId);
    if (!target) return null;
    mutator(target);
    saveStore(store);
    return target;
  };

  const doc = updateDoc((d) => {
    d.status = 'processing';
    d.statusError = undefined;
  });
  if (!doc) return;

  try {
    const filePath = getPdfFilePath(docId);
    if (!filePath) {
      throw new Error('Stored PDF file could not be located on the server.');
    }

    const buffer = fs.readFileSync(filePath);
    const { pageCount, pages: rawPages } = await extractPagesFromPdfBuffer(buffer);
    const totalRawWords = rawPages.reduce((sum, p) => sum + p.wordCount, 0);

    let finalPages = rawPages;
    let extractionMethod: PdfDocumentMeta['extractionMethod'] = 'text-layer';

    // Save extracted pages right away so exact keyword search works even if AI analysis hits a key/rate issue
    saveDocumentPages(docId, finalPages);
    updateDoc((d) => {
      d.pageCount = pageCount;
      d.totalWords = totalRawWords;
      d.extractionMethod = totalRawWords > 0 ? 'text-layer' : 'none';
    });

    // For scanned/image-only PDFs under 10 MB, try Gemini multimodal OCR
    if (totalRawWords < 25 && buffer.length <= 10 * 1024 * 1024) {
      try {
        const ocrPages = await transcribePdfWithGemini(
          buffer.toString('base64'),
          doc.filename
        );
        const ocrWords = ocrPages.reduce((sum, p) => sum + p.wordCount, 0);
        if (ocrWords > totalRawWords) {
          finalPages = ocrPages;
          extractionMethod = 'gemini-ocr';
          saveDocumentPages(docId, finalPages);
          updateDoc((d) => {
            d.pageCount = Math.max(pageCount, ocrPages.length);
            d.totalWords = ocrWords;
            d.extractionMethod = 'gemini-ocr';
          });
        }
      } catch (ocrErr) {
        console.warn(`OCR fallback skipped for ${docId}:`, ocrErr);
      }
    }

    const finalWords = finalPages.reduce((sum, p) => sum + p.wordCount, 0);
    if (finalWords < 5) {
      updateDoc((d) => {
        d.status = 'failed';
        d.extractionMethod = 'none';
        d.statusError =
          'No selectable text layer found in this PDF. Try a text-based PDF or a smaller scanned document (under 10 MB) for AI transcription.';
      });
      return;
    }

    const metadata = await analyzeDocumentMetadata(doc.filename, finalPages);

    updateDoc((d) => {
      d.displayTitle = metadata.displayTitle || d.displayTitle;
      d.subject = metadata.subject;
      d.summary = metadata.summary;
      d.topics = metadata.topics;
      d.keywords = metadata.keywords;
      d.chapters = metadata.chapters;
      d.pageCount = Math.max(pageCount, finalPages.length);
      d.totalWords = finalWords;
      d.extractionMethod = extractionMethod;
      d.status = 'indexed';
      d.statusError = undefined;
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateDoc((d) => {
      d.status = 'failed';
      d.statusError = message;
    });
  }
}

const MAX_CONCURRENT_INDEXING = 2;

const indexingQueue: Array<{
  docId: string;
  resolve: () => void;
}> = [];

const queuedDocIds = new Set<string>();
const activeDocIds = new Set<string>();

let activeIndexingCount = 0;

function runIndexingQueue(): void {
  while (
    activeIndexingCount < MAX_CONCURRENT_INDEXING &&
    indexingQueue.length > 0
  ) {
    const job = indexingQueue.shift();
    if (!job) break;

    queuedDocIds.delete(job.docId);
    activeDocIds.add(job.docId);
    activeIndexingCount++;

    void processDocumentPipelineNow(job.docId).finally(() => {
      activeDocIds.delete(job.docId);
      activeIndexingCount--;
      job.resolve();
      runIndexingQueue();
    });
  }
}

export function processDocumentPipeline(docId: string): Promise<void> {
  if (queuedDocIds.has(docId) || activeDocIds.has(docId)) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    queuedDocIds.add(docId);
    indexingQueue.push({ docId, resolve });
    runIndexingQueue();
  });
}

export function findChapterForPage(chapters: ChapterInfo[], pageNumber: number): string {
  if (!Array.isArray(chapters) || chapters.length === 0) {
    return `Page ${pageNumber}`;
  }
  const match = chapters.find(
    (c) => pageNumber >= c.startPage && pageNumber <= c.endPage
  );
  return match?.title || chapters[0].title || `Page ${pageNumber}`;
}

export function buildSnippet(text: string, terms: string[], maxLen = 280): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (!compact) return '';
  if (compact.length <= maxLen) return compact;

  const lower = compact.toLowerCase();
  let bestPos = -1;
  for (const term of terms) {
    if (!term || term.length < 2) continue;
    const pos = lower.indexOf(term.toLowerCase());
    if (pos !== -1 && (bestPos === -1 || pos < bestPos)) {
      bestPos = pos;
    }
  }

  if (bestPos === -1) {
    return compact.slice(0, maxLen).trim() + '...';
  }
  const start = Math.max(0, bestPos - 70);
  const end = Math.min(compact.length, start + maxLen);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < compact.length ? '...' : '';
  return prefix + compact.slice(start, end).trim() + suffix;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'which', 'where',
  'when', 'find', 'show', 'about', 'into', 'your', 'give', 'all', 'pdf', 'pdfs',
  'document', 'documents', 'uploaded', 'file', 'files', 'containing', 'related',
  'studied', 'explain', 'please', 'have', 'are', 'was', 'were', 'can', 'how',
  'list', 'chapter', 'topic', 'questions', 'question', 'notes', 'page', 'pages',
]);

export function extractQueryTerms(query: string): string[] {
  return Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9&\s-]/g, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
    )
  ).slice(0, 14);
}

export interface ScoredExcerpt {
  docId: string;
  docTitle: string;
  filename: string;
  subject: string;
  folderId: string | null;
  chapter: string;
  topic: string;
  pageNumber: number;
  text: string;
  preview: string;
  lexicalScore: number;
  matchedTerms: string[];
}

export function retrieveRelevantPages(
  query: string,
  docs: PdfDocumentMeta[],
  maxResults = 18
): ScoredExcerpt[] {
  const terms = extractQueryTerms(query);
  const lowerQuery = query.toLowerCase().trim();
  const candidates: ScoredExcerpt[] = [];

  for (const doc of docs) {
    const pages = loadDocumentPages(doc.id);
    const metaBlob = [
      doc.displayTitle,
      doc.filename,
      doc.subject,
      ...(doc.topics || []),
      ...(doc.keywords || []),
      doc.summary,
    ]
      .join(' ')
      .toLowerCase();

    let metaBonus = 0;
    const metaMatched: string[] = [];
    if (lowerQuery && doc.displayTitle.toLowerCase().includes(lowerQuery)) metaBonus += 25;
    if (lowerQuery && doc.filename.toLowerCase().includes(lowerQuery)) metaBonus += 25;
    for (const term of terms) {
      if (metaBlob.includes(term)) {
        metaBonus += 4;
        metaMatched.push(term);
      }
    }

    if (pages.length === 0) {
      if (metaBonus > 0) {
        candidates.push({
          docId: doc.id,
          docTitle: doc.displayTitle,
          filename: doc.filename,
          subject: doc.subject,
          folderId: doc.folderId,
          chapter: doc.chapters[0]?.title || 'Document Overview',
          topic: doc.topics[0] || doc.subject,
          pageNumber: 1,
          text: doc.summary || doc.displayTitle,
          preview: doc.summary || `Matched document metadata for "${doc.displayTitle}".`,
          lexicalScore: Math.min(99, metaBonus * 2),
          matchedTerms: Array.from(new Set(metaMatched)),
        });
      }
      continue;
    }

    // Limit candidate pages per document so one large PDF doesn't crowd out others
    const docMatches: ScoredExcerpt[] = [];
    for (const page of pages) {
      const lowerText = page.text.toLowerCase();
      let score = metaBonus;
      const matched: string[] = [...metaMatched];

      if (terms.length === 0 && lowerQuery) {
        if (lowerText.includes(lowerQuery)) {
          score += 20;
          matched.push(lowerQuery);
        }
      } else {
        for (const term of terms) {
          let idx = 0;
          let count = 0;
          while ((idx = lowerText.indexOf(term, idx)) !== -1 && count < 6) {
            count++;
            idx += term.length;
          }
          if (count > 0) {
            score += 6 + Math.min(count, 4) * 3;
            matched.push(term);
          }
        }
        // Phrase bonus
        if (lowerQuery.length >= 4 && lowerText.includes(lowerQuery)) {
          score += 18;
        }
      }

      if (score > 0 && matched.length > 0) {
        const chapter = findChapterForPage(doc.chapters, page.pageNumber);
        const matchingTopic =
          doc.topics.find((t) =>
            terms.some((term) => t.toLowerCase().includes(term))
          ) ||
          doc.topics[0] ||
          doc.subject;
        docMatches.push({
          docId: doc.id,
          docTitle: doc.displayTitle,
          filename: doc.filename,
          subject: doc.subject,
          folderId: doc.folderId,
          chapter,
          topic: matchingTopic,
          pageNumber: page.pageNumber,
          text: page.text,
          preview: buildSnippet(page.text, matched),
          lexicalScore: score,
          matchedTerms: Array.from(new Set(matched)),
        });
      }
    }

    docMatches.sort((a, b) => b.lexicalScore - a.lexicalScore);
    candidates.push(...docMatches.slice(0, 4));
  }

  candidates.sort((a, b) => b.lexicalScore - a.lexicalScore);

  // If query is broad (e.g. "summarize", "compare these two PDFs", "important concepts"), grab representative pages
  if (candidates.length === 0 && docs.length > 0) {
    for (const doc of docs.slice(0, 6)) {
      const pages = loadDocumentPages(doc.id);
      for (const p of pages.slice(0, 3)) {
        candidates.push({
          docId: doc.id,
          docTitle: doc.displayTitle,
          filename: doc.filename,
          subject: doc.subject,
          folderId: doc.folderId,
          chapter: findChapterForPage(doc.chapters, p.pageNumber),
          topic: doc.topics[0] || doc.subject,
          pageNumber: p.pageNumber,
          text: p.text,
          preview: buildSnippet(p.text, [], 280),
          lexicalScore: 10,
          matchedTerms: [],
        });
      }
    }
  }

  return candidates.slice(0, maxResults);
}
