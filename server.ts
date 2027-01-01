import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import type {
  AnnotationColor,
  BookmarkItem,
  ChatMessage,
  ChatThread,
  ExplanationDepth,
  ExtractedQuestion,
  Flashcard,
  FlashcardRating,
  FolderItem,
  PdfAnnotation,
  PdfDocumentMeta,
  QuizAttempt,
  QuizDifficulty,
  QuizQuestion,
  QuizQuestionType,
  SearchResult,
  StudySession,
  TutorMode,
} from './src/types.ts';
import {
  analyzeImportantTopicsWithGemini,
  chatWithDocumentsGemini,
  extractQuestionsWithGemini,
  generateFlashcardsWithGemini,
  generateQuizWithGemini,
  gradeShortAnswerWithGemini,
  rerankSearchResults,
  summarizeWithGemini,
} from './server/geminiService.ts';
import { aiRateLimiter } from './server/rateLimit.ts';
import { connectDB } from './server/db.ts';
import {
  computeSha256,
  findChapterForPage,
  isPdfMagicBytes,
  processDocumentPipeline,
  retrieveRelevantPages,
} from './server/pdfProcessor.ts';
import {
  computeSm2Review,
  computeStats,
  TEMP_UPLOADS_DIR,
  deletePdfArtifacts,
  getPdfFilePath,
  isValidId,
  loadDocumentPages,
  loadStore,
  newId,
  publicStoreSnapshot,
  resetLibraryData,
  savePdfFile,
  saveStore,
} from './server/store.ts';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  clearSessionCookie,
  createAdminSession,
  getAuthState,
  hashPassword,
  isAdminSetupNeeded,
  recordLoginFailure,
  requireAdmin,
  revokeSessionFromRequest,
  saveAdminCredentials,
  setSessionCookie,
  verifyAdminCredentials,
} from './server/auth.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, TEMP_UPLOADS_DIR);
    },
    filename: (_req, _file, cb) => {
      cb(null, `${newId('tmp')}.pdf`);
    },
  }),
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 30,
  },
  fileFilter: (_req, file, cb) => {
    const extOk = file.originalname.toLowerCase().endsWith('.pdf');
    const mimeOk =
      file.mimetype === 'application/pdf' ||
      file.mimetype === 'application/octet-stream';
    if (!extOk && !mimeOk) {
      cb(new Error('Only PDF files are supported.'));
      return;
    }
    cb(null, true);
  },
});

function sanitizeDownloadName(name: string): string {
  const base = name.replace(/[^\w.\-\s()]/g, '_').trim() || 'document.pdf';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function parseDepth(raw: unknown): ExplanationDepth {
  if (raw === 'eli5' || raw === 'deep' || raw === 'exam') {
    return raw;
  }
  return 'exam';
}

// --- Health Check ---
app.get('/api/health', (_req, res) => {
  const store = loadStore();
  const hasGeminiKey = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  res.json({
    ok: true,
    service: 'FolioIQ Study Shelf',
    documents: store.documents.length,
    geminiConfigured: hasGeminiKey,
    timestamp: new Date().toISOString(),
  });
});

// --- Auth & RBAC ---
app.get('/api/auth/me', async (req, res, next) => {
  try {
    res.json(await getAuthState(req));
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/setup', async (req, res, next) => {
  try {
    if (!(await isAdminSetupNeeded())) {
      res.status(403).json({
        error: 'Admin account is already configured. Please sign in instead.',
      });
      return;
    }

    const email =
      typeof req.body?.email === 'string'
        ? req.body.email.trim().toLowerCase()
        : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid admin email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const saved = await saveAdminCredentials(email, hashPassword(password));
    if (!saved) {
      res.status(403).json({
        error: 'Admin account is already configured. Please sign in instead.',
      });
      return;
    }

    const token = await createAdminSession(email);
    setSessionCookie(req, res, token);
    res.status(201).json(await getAuthState(req));
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rate = checkLoginRateLimit(clientIp);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many sign-in attempts. Please wait ${rate.retryAfterSec}s and try again.`,
      });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Password or passcode is required.' });
      return;
    }

    const result = await verifyAdminCredentials(email, password);
    if (!result.ok) {
      recordLoginFailure(clientIp);
      res.status(401).json({ error: 'Invalid admin credentials.' });
      return;
    }

    clearLoginFailures(clientIp);

    const token = await createAdminSession(result.email);
    setSessionCookie(req, res, token);
    res.json(await getAuthState(req));
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/logout', async (req, res, next) => {
  try {
    await revokeSessionFromRequest(req);
    clearSessionCookie(req, res);
    res.json(await getAuthState(req));
  } catch (error) {
    next(error);
  }
});

// --- Bootstrap ---
app.get('/api/bootstrap', (_req, res) => {
  const store = loadStore();
  res.json({
    ...publicStoreSnapshot(store),
    stats: computeStats(store),
  });
});

// --- Document Upload ---
app.post('/api/documents/upload', requireAdmin, (req, res) => {
  upload.array('files', 30)(req, res, (uploadErr) => {
    const files = (req.files as Express.Multer.File[]) || [];

    if (uploadErr) {
      for (const file of files) {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // Ignore cleanup errors.
        }
      }

      const uploadErrCode = (uploadErr as NodeJS.ErrnoException).code;
      const status = uploadErrCode === 'LIMIT_FILE_SIZE' ? 413 : 400;
      res.status(status).json({
        error:
          uploadErrCode === 'LIMIT_FILE_SIZE'
            ? 'A PDF exceeds the 50 MB per-file upload limit.'
            : uploadErr.message || 'Upload failed.',
      });
      return;
    }

    if (files.length === 0) {
      res.status(400).json({ error: 'No PDF files were provided.' });
      return;
    }

    const folderIdRaw =
      typeof req.body?.folderId === 'string' ? req.body.folderId.trim() : '';
    const allowDuplicate = req.body?.allowDuplicate === 'true';

    const store = loadStore();
    const folderId =
      folderIdRaw && store.folders.some((f) => f.id === folderIdRaw)
        ? folderIdRaw
        : null;

    const currentStats = computeStats(store);
    let projectedBytes = currentStats.storageUsedBytes;
    const limitBytes = currentStats.storageLimitBytes;

    const uploaded: PdfDocumentMeta[] = [];
    const duplicates: Array<{
      filename: string;
      sizeBytes: number;
      existingDoc: PdfDocumentMeta;
    }> = [];
    const rejected: Array<{ filename: string; reason: string }> = [];

    let quotaRejected = false;

    for (const file of files) {
      try {
        const buffer = fs.readFileSync(file.path);

        if (!isPdfMagicBytes(buffer)) {
          rejected.push({
            filename: file.originalname,
            reason: 'File header is not a valid PDF document.',
          });
          continue;
        }

        const hash = computeSha256(buffer);
        const existing = store.documents.find((doc) => doc.sha256Hash === hash);

        if (existing && !allowDuplicate) {
          duplicates.push({
            filename: file.originalname,
            sizeBytes: file.size,
            existingDoc: existing,
          });
          continue;
        }

        if (projectedBytes + file.size > limitBytes) {
          quotaRejected = true;
          rejected.push({
            filename: file.originalname,
            reason:
              'Storage quota exceeded. Increase Storage Limit in Settings or delete unused PDFs.',
          });
          continue;
        }

        const id = newId('doc');
        savePdfFile(id, buffer);
        projectedBytes += file.size;

        const cleanTitle = file.originalname
          .replace(/\.pdf$/i, '')
          .replace(/[_-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        const meta: PdfDocumentMeta = {
          id,
          filename: file.originalname,
          displayTitle: cleanTitle || file.originalname,
          sizeBytes: file.size,
          sha256Hash: hash,
          uploadedAt: new Date().toISOString(),
          lastViewedAt: null,
          folderId,
          status: 'uploaded',
          pageCount: 0,
          subject: 'Pending Analysis',
          topics: [],
          keywords: [],
          chapters: [],
          summary: '',
          totalWords: 0,
          viewCount: 0,
        };

        store.documents.unshift(meta);
        uploaded.push(meta);
      } catch {
        rejected.push({
          filename: file.originalname,
          reason: 'The uploaded file could not be read or saved.',
        });
      } finally {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // Ignore cleanup errors.
        }
      }
    }

    saveStore(store);

    if (store.settings.autoIndexOnUpload) {
      for (const doc of uploaded) {
        void processDocumentPipeline(doc.id);
      }
    }

    const status = uploaded.length === 0 && quotaRejected ? 413 : 201;

    res.status(status).json({
      uploaded,
      duplicates,
      rejected,
      stats: computeStats(store),
    });
  });
});

// --- Single Document & Pages ---
app.get('/api/documents/:id', (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const store = loadStore();
  const doc = store.documents.find((d) => d.id === id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const pages = req.query.includePages === 'true' ? loadDocumentPages(id) : undefined;
  res.json({ document: doc, pages });
});

app.get('/api/documents/:id/pages', (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const store = loadStore();
  const doc = store.documents.find((d) => d.id === id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json({ pages: loadDocumentPages(id) });
});

// --- Stream Original PDF File ---
app.get('/api/documents/:id/file', (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const store = loadStore();
  const doc = store.documents.find((d) => d.id === id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const filePath = getPdfFilePath(id);
  if (!filePath) {
    res.status(404).json({ error: 'Original PDF file missing on disk.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const download = req.query.download === '1';
  const safeName = sanitizeDownloadName(doc.displayTitle || doc.filename);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader(
    'Content-Disposition',
    `${download ? 'attachment' : 'inline'}; filename="${safeName}"`
  );

  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    if (Number.isNaN(start) || start >= stat.size || end >= stat.size || start > end) {
      res.status(416).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(filePath).pipe(res);
  }
});

// --- Update / Rename / Move / Mark Viewed ---
app.patch('/api/documents/:id', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const hasAdminField =
    body.displayTitle !== undefined ||
    Object.prototype.hasOwnProperty.call(body, 'folderId') ||
    body.subject !== undefined ||
    body.topics !== undefined;

  const applyPatch = () => {
    const { id } = req.params;
    if (!isValidId(id)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    const store = loadStore();
    const doc = store.documents.find((d) => d.id === id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    if (typeof req.body?.displayTitle === 'string' && req.body.displayTitle.trim()) {
      doc.displayTitle = req.body.displayTitle.trim().slice(0, 200);
      for (const bm of store.bookmarks) {
        if (bm.docId === id) bm.docTitle = doc.displayTitle;
      }
      for (const q of store.questions) {
        if (q.sourceDocId === id) q.sourceDocTitle = doc.displayTitle;
      }
      for (const fc of store.flashcards) {
        if (fc.sourceDocId === id) fc.sourceDocTitle = doc.displayTitle;
      }
      for (const ann of store.annotations) {
        if (ann.docId === id) ann.docTitle = doc.displayTitle;
      }
    }
    if ('folderId' in (req.body || {})) {
      const fId = req.body.folderId;
      doc.folderId =
        typeof fId === 'string' && store.folders.some((f) => f.id === fId)
          ? fId
          : null;
    }
    if (typeof req.body?.subject === 'string' && req.body.subject.trim()) {
      doc.subject = req.body.subject.trim().slice(0, 100);
    }
    if (Array.isArray(req.body?.topics)) {
      doc.topics = req.body.topics
        .filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t: string) => t.trim().slice(0, 80))
        .slice(0, 20);
    }
    if (req.body?.markViewed === true) {
      doc.lastViewedAt = new Date().toISOString();
      doc.viewCount = (doc.viewCount || 0) + 1;
    }
    if (typeof req.body?.lastReadPage === 'number' && Number.isInteger(req.body.lastReadPage)) {
      const maxP = Math.max(1, doc.pageCount || 9999);
      const clamped = Math.max(1, Math.min(maxP, req.body.lastReadPage));
      doc.lastReadPage = clamped;
      const prevRead = Array.isArray(doc.readPages) ? doc.readPages : [];
      if (!prevRead.includes(clamped)) {
        doc.readPages = [...prevRead, clamped].sort((a, b) => a - b).slice(0, 1000);
      }
    }
    if (typeof req.body?.markReadPage === 'number' && Number.isInteger(req.body.markReadPage)) {
      const maxP = Math.max(1, doc.pageCount || 9999);
      const clamped = Math.max(1, Math.min(maxP, req.body.markReadPage));
      const prevRead = Array.isArray(doc.readPages) ? doc.readPages : [];
      if (!prevRead.includes(clamped)) {
        doc.readPages = [...prevRead, clamped].sort((a, b) => a - b).slice(0, 1000);
      }
    }
    if (
      req.body?.chapterProgress &&
      typeof req.body.chapterProgress === 'object' &&
      !Array.isArray(req.body.chapterProgress)
    ) {
      const nextProgress: Record<string, number> = { ...(doc.chapterProgress || {}) };
      for (const [k, v] of Object.entries(req.body.chapterProgress)) {
        if (typeof k === 'string' && k.trim() && typeof v === 'number' && Number.isFinite(v)) {
          nextProgress[k.trim().slice(0, 120)] = Math.max(0, Math.min(100, Math.round(v)));
        }
      }
      doc.chapterProgress = nextProgress;
    }

    saveStore(store);
    res.json({ document: doc, stats: computeStats(store) });
  };

  if (hasAdminField) {
    requireAdmin(req, res, applyPatch);
    return;
  }
  applyPatch();
});

// --- Re-index Document ---
app.post('/api/documents/:id/reindex', requireAdmin, (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const store = loadStore();
  const doc = store.documents.find((d) => d.id === id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  doc.status = 'processing';
  doc.statusError = undefined;
  saveStore(store);

  void processDocumentPipeline(id);
  res.json({ document: doc, stats: computeStats(store) });
});

// --- Delete Document ---
app.delete('/api/documents/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const store = loadStore();
  const index = store.documents.findIndex((d) => d.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  store.documents.splice(index, 1);
  store.bookmarks = store.bookmarks.filter((b) => b.docId !== id);
  store.questions = store.questions.filter((q) => q.sourceDocId !== id);
  store.flashcards = store.flashcards.filter((fc) => fc.sourceDocId !== id);
  store.annotations = store.annotations.filter((ann) => ann.docId !== id);
  deletePdfArtifacts(id);
  saveStore(store);

  res.json({ deleted: id, stats: computeStats(store) });
});

// --- Folders ---
app.post('/api/folders', requireAdmin, (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Folder name is required.' });
    return;
  }
  const store = loadStore();
  if (store.folders.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
    res.status(409).json({ error: 'A folder with this name already exists.' });
    return;
  }
  const folder: FolderItem = {
    id: newId('fld'),
    name: name.slice(0, 60),
    color:
      typeof req.body?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.color)
        ? req.body.color
        : '#10B981',
    description:
      typeof req.body?.description === 'string'
        ? req.body.description.trim().slice(0, 160)
        : '',
    createdAt: new Date().toISOString(),
  };
  store.folders.push(folder);
  saveStore(store);
  res.status(201).json({ folder, stats: computeStats(store) });
});

app.patch('/api/folders/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  const folder = store.folders.find((f) => f.id === id);
  if (!folder) {
    res.status(404).json({ error: 'Folder not found.' });
    return;
  }
  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    folder.name = req.body.name.trim().slice(0, 60);
  }
  if (typeof req.body?.description === 'string') {
    folder.description = req.body.description.trim().slice(0, 160);
  }
  if (typeof req.body?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.color)) {
    folder.color = req.body.color;
  }
  saveStore(store);
  res.json({ folder });
});

app.delete('/api/folders/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  store.folders = store.folders.filter((f) => f.id !== id);
  for (const doc of store.documents) {
    if (doc.folderId === id) doc.folderId = null;
  }
  saveStore(store);
  res.json({ deleted: id, stats: computeStats(store) });
});

// --- Bookmarks ---
app.post('/api/bookmarks', (req, res) => {
  const docId = typeof req.body?.docId === 'string' ? req.body.docId : '';
  const pageNumber = Number(req.body?.pageNumber);
  if (!isValidId(docId) || !Number.isInteger(pageNumber) || pageNumber < 1) {
    res.status(400).json({ error: 'Valid docId and pageNumber are required.' });
    return;
  }
  const store = loadStore();
  const doc = store.documents.find((d) => d.id === docId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const existing = store.bookmarks.find(
    (b) => b.docId === docId && b.pageNumber === pageNumber
  );
  if (existing) {
    if (typeof req.body?.note === 'string') {
      existing.note = req.body.note.trim().slice(0, 500);
    }
    saveStore(store);
    res.json({ bookmark: existing, stats: computeStats(store) });
    return;
  }

  const pages = loadDocumentPages(docId);
  const pageObj = pages.find((p) => p.pageNumber === pageNumber);
  const snippet = pageObj ? pageObj.text.replace(/\s+/g, ' ').trim().slice(0, 220) : '';

  const bookmark: BookmarkItem = {
    id: newId('bm'),
    docId,
    docTitle: doc.displayTitle,
    pageNumber,
    note: typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '',
    snippet,
    createdAt: new Date().toISOString(),
  };
  store.bookmarks.unshift(bookmark);
  saveStore(store);
  res.status(201).json({ bookmark, stats: computeStats(store) });
});

app.patch('/api/bookmarks/:id', (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  const bm = store.bookmarks.find((b) => b.id === id);
  if (!bm) {
    res.status(404).json({ error: 'Bookmark not found.' });
    return;
  }
  if (typeof req.body?.note === 'string') {
    bm.note = req.body.note.trim().slice(0, 500);
  }
  saveStore(store);
  res.json({ bookmark: bm });
});

app.delete('/api/bookmarks/:id', (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  store.bookmarks = store.bookmarks.filter((b) => b.id !== id);
  saveStore(store);
  res.json({ deleted: id, stats: computeStats(store) });
});

// --- Intelligent AI PDF Search ---
app.post('/api/search', aiRateLimiter, async (req, res) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const folderId = typeof req.body?.folderId === 'string' ? req.body.folderId : '';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';

  if (!query) {
    res.status(400).json({ error: 'Please enter a search query.' });
    return;
  }

  const store = loadStore();
  let scopedDocs = store.documents;
  if (folderId && folderId !== 'all') {
    scopedDocs = scopedDocs.filter((d) => d.folderId === folderId);
  }
  if (subject && subject !== 'all') {
    scopedDocs = scopedDocs.filter(
      (d) => d.subject.toLowerCase() === subject.toLowerCase()
    );
  }

  if (scopedDocs.length === 0) {
    res.json({
      query,
      results: [],
      aiReranked: false,
      stats: computeStats(store),
    });
    return;
  }

  const candidates = retrieveRelevantPages(query, scopedDocs, 18);
  let results: SearchResult[] = [];
  let aiReranked = false;
  let aiError: string | undefined;

  if (candidates.length > 0) {
    try {
      const ranked = await rerankSearchResults(query, candidates);
      aiReranked = true;
      for (const r of ranked) {
        const cand = candidates.find(
          (c) => c.docId === r.docId && c.pageNumber === r.pageNumber
        );
        if (!cand) continue;
        results.push({
          docId: cand.docId,
          docTitle: cand.docTitle,
          filename: cand.filename,
          subject: cand.subject,
          folderId: cand.folderId,
          chapter: r.chapter || cand.chapter,
          topic: r.topic || cand.topic,
          pageNumber: cand.pageNumber,
          preview: cand.preview,
          matchScore: r.relevanceScore,
          matchReason: r.matchReason,
          matchedTerms: cand.matchedTerms,
        });
      }
    } catch (err) {
      aiError = err instanceof Error ? err.message : String(err);
      const maxScore = Math.max(...candidates.map((c) => c.lexicalScore), 1);
      results = candidates.slice(0, 12).map((c) => ({
        docId: c.docId,
        docTitle: c.docTitle,
        filename: c.filename,
        subject: c.subject,
        folderId: c.folderId,
        chapter: c.chapter,
        topic: c.topic,
        pageNumber: c.pageNumber,
        preview: c.preview,
        matchScore: Math.max(25, Math.min(98, Math.round((c.lexicalScore / maxScore) * 95))),
        matchReason:
          c.matchedTerms.length > 0
            ? `Direct keyword match on: ${c.matchedTerms.slice(0, 4).join(', ')}`
            : 'Matched document text content.',
        matchedTerms: c.matchedTerms,
      }));
    }
  }

  const topTopics = Array.from(
    new Set(results.slice(0, 4).map((r) => r.topic).filter(Boolean))
  );
  store.searchHistory.unshift({
    id: newId('srch'),
    query: query.slice(0, 160),
    timestamp: new Date().toISOString(),
    resultCount: results.length,
    topTopics,
  });
  store.searchHistory = store.searchHistory.slice(0, 60);
  saveStore(store);

  res.json({
    query,
    results,
    aiReranked,
    aiError,
    stats: computeStats(store),
  });
});

interface ScopedExcerpt {
  docId: string;
  docTitle: string;
  subject: string;
  chapter: string;
  pageNumber: number;
  text: string;
}

function collectScopedExcerpts(params: {
  targetDocs: PdfDocumentMeta[];
  scope: string;
  chapter?: string;
  subject?: string;
  topic?: string;
  pageStart?: number;
  pageEnd?: number;
  customQuery?: string;
}): { excerpts: ScopedExcerpt[]; scopeDescription: string } {
  const {
    targetDocs,
    scope,
    chapter = '',
    subject = '',
    topic = '',
    pageStart,
    pageEnd,
    customQuery = '',
  } = params;
  const excerpts: ScopedExcerpt[] = [];
  let scopeDescription = 'Entire selected PDF(s)';

  if (scope === 'chapter' && chapter.trim()) {
    const chQuery = chapter.trim().toLowerCase();
    scopeDescription = `Chapter "${chapter.trim()}"`;
    for (const doc of targetDocs) {
      const pages = loadDocumentPages(doc.id);
      const matchedChapter = doc.chapters.find((c) =>
        c.title.toLowerCase().includes(chQuery)
      );
      const filteredPages = matchedChapter
        ? pages.filter(
            (p) =>
              p.pageNumber >= matchedChapter.startPage &&
              p.pageNumber <= matchedChapter.endPage
          )
        : pages.filter((p) => p.text.toLowerCase().includes(chQuery));

      for (const p of filteredPages.slice(0, 12)) {
        excerpts.push({
          docId: doc.id,
          docTitle: doc.displayTitle,
          subject: doc.subject,
          chapter: matchedChapter?.title || findChapterForPage(doc.chapters, p.pageNumber),
          pageNumber: p.pageNumber,
          text: p.text,
        });
      }
    }
  } else if (scope === 'pageRange') {
    const start = Math.max(1, Number(pageStart) || 1);
    const end = Math.max(start, Number(pageEnd) || start);
    scopeDescription = `Pages ${start} to ${end}`;
    for (const doc of targetDocs) {
      const pages = loadDocumentPages(doc.id).filter(
        (p) => p.pageNumber >= start && p.pageNumber <= end
      );
      for (const p of pages.slice(0, 14)) {
        excerpts.push({
          docId: doc.id,
          docTitle: doc.displayTitle,
          subject: doc.subject,
          chapter: findChapterForPage(doc.chapters, p.pageNumber),
          pageNumber: p.pageNumber,
          text: p.text,
        });
      }
    }
  } else if (scope === 'topic' && topic.trim()) {
    scopeDescription = `Topic "${topic.trim()}"`;
    const scored = retrieveRelevantPages(`${topic} ${customQuery}`, targetDocs, 14);
    for (const s of scored) {
      excerpts.push({
        docId: s.docId,
        docTitle: s.docTitle,
        subject: s.subject,
        chapter: s.chapter,
        pageNumber: s.pageNumber,
        text: s.text,
      });
    }
  } else {
    if (scope === 'subject' && subject) {
      scopeDescription = `Subject "${subject}"`;
    }
    const querySeed = customQuery.trim();
    if (querySeed) {
      const scored = retrieveRelevantPages(querySeed, targetDocs, 14);
      for (const s of scored) {
        excerpts.push({
          docId: s.docId,
          docTitle: s.docTitle,
          subject: s.subject,
          chapter: s.chapter,
          pageNumber: s.pageNumber,
          text: s.text,
        });
      }
    } else {
      const sampledDocs = targetDocs.slice(0, 30);
      const maxExcerpts = 30;

      const pagesByDoc = sampledDocs.map((doc) => ({
        doc,
        pages: loadDocumentPages(doc.id).filter((p) => p.wordCount > 15),
      }));

      for (let pageIndex = 0; excerpts.length < maxExcerpts; pageIndex++) {
        let addedInThisRound = false;

        for (const { doc, pages } of pagesByDoc) {
          if (excerpts.length >= maxExcerpts) break;
          if (pageIndex >= pages.length) continue;

          const p = pages[pageIndex];

          excerpts.push({
            docId: doc.id,
            docTitle: doc.displayTitle,
            subject: doc.subject,
            chapter: findChapterForPage(doc.chapters, p.pageNumber),
            pageNumber: p.pageNumber,
            text: p.text,
          });

          addedInThisRound = true;
        }

        if (!addedInThisRound) break;
      }
    }
  }

  return { excerpts, scopeDescription };
}

// --- AI Important Questions Extraction ---
app.post('/api/questions/extract', aiRateLimiter, async (req, res) => {
  const {
    docId = 'all',
    scope = 'entire',
    chapter = '',
    subject = '',
    topic = '',
    pageStart,
    pageEnd,
    mode = 'important',
    customQuery = '',
    count = 8,
  } = req.body || {};

  const store = loadStore();
  let targetDocs = store.documents.filter((d) => d.status === 'indexed' || d.totalWords > 0);

  if (docId && docId !== 'all') {
    if (!isValidId(docId)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    targetDocs = targetDocs.filter((d) => d.id === docId);
  }
  if (scope === 'subject' && typeof subject === 'string' && subject.trim()) {
    targetDocs = targetDocs.filter(
      (d) => d.subject.toLowerCase() === subject.trim().toLowerCase()
    );
  }

  if (targetDocs.length === 0) {
    res.status(400).json({
      error: 'No indexed PDFs match the selected filter. Upload and index a PDF first.',
    });
    return;
  }

  const { excerpts, scopeDescription } = collectScopedExcerpts({
    targetDocs,
    scope: String(scope),
    chapter: typeof chapter === 'string' ? chapter : '',
    subject: typeof subject === 'string' ? subject : '',
    topic: typeof topic === 'string' ? topic : '',
    pageStart: Number(pageStart),
    pageEnd: Number(pageEnd),
    customQuery: typeof customQuery === 'string' ? customQuery : '',
  });

  if (excerpts.length === 0) {
    res.json({
      questions: [],
      message: 'No matching text was found in the selected scope.',
      stats: computeStats(store),
    });
    return;
  }

  try {
    const maxCount = Math.max(1, Math.min(20, Number(count) || 8));
    const extracted = await extractQuestionsWithGemini({
      mode: String(mode),
      scopeDescription,
      customQuery: typeof customQuery === 'string' ? customQuery.trim() : undefined,
      maxCount,
      excerpts,
    });

    const nextStartNum = store.questions.length + 1;
    const now = new Date().toISOString();
    const savedQuestions: ExtractedQuestion[] = extracted.map((item, i) => ({
      id: newId('q'),
      questionNumber: nextStartNum + i,
      questionText: item.questionText,
      sourceDocId: item.sourceDocId,
      sourceDocTitle: item.sourceDocTitle,
      pageNumber: item.pageNumber,
      chapter: item.chapter,
      topic: item.topic,
      subject: item.subject,
      sourceAnswer: item.sourceAnswer,
      aiExplanation: item.aiExplanation,
      isAiGeneratedExplanation: true,
      importance: item.importance,
      importanceReason: item.importanceReason,
      kind: item.kind,
      createdAt: now,
    }));

    store.questions = [...savedQuestions, ...store.questions].slice(0, 300);
    saveStore(store);

    res.json({
      questions: savedQuestions,
      allQuestions: store.questions,
      stats: computeStats(store),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

app.delete('/api/questions/:id', (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  store.questions = store.questions.filter((q) => q.id !== id);
  saveStore(store);
  res.json({ deleted: id, stats: computeStats(store) });
});

app.post('/api/questions/clear', requireAdmin, (_req, res) => {
  const store = loadStore();
  store.questions = [];
  saveStore(store);
  res.json({ cleared: true, stats: computeStats(store) });
});

// --- Flashcards & SM-2 Spaced Repetition ---
app.get('/api/flashcards', (req, res) => {
  const store = loadStore();
  const dueOnly = req.query.dueOnly === 'true';
  const subject = typeof req.query.subject === 'string' ? req.query.subject.trim() : '';
  const docId = typeof req.query.docId === 'string' ? req.query.docId.trim() : '';
  const nowMs = Date.now();

  let list = store.flashcards;
  if (subject && subject !== 'all') {
    list = list.filter((fc) => fc.subject.toLowerCase() === subject.toLowerCase());
  }
  if (docId && docId !== 'all') {
    list = list.filter((fc) => fc.sourceDocId === docId);
  }
  if (dueOnly) {
    list = list.filter((fc) => {
      const dueMs = new Date(fc.dueAt).getTime();
      return Number.isNaN(dueMs) || dueMs <= nowMs;
    });
  }

  res.json({ flashcards: list, stats: computeStats(store) });
});

app.post('/api/flashcards', (req, res) => {
  const rawCards = Array.isArray(req.body?.cards)
    ? req.body.cards
    : req.body && typeof req.body === 'object'
    ? [req.body]
    : [];

  if (rawCards.length === 0) {
    res.status(400).json({ error: 'At least one flashcard payload is required.' });
    return;
  }

  const store = loadStore();
  const docMap = new Map(store.documents.map((d) => [d.id, d]));
  const nowIso = new Date().toISOString();
  const created: Flashcard[] = [];

  for (const raw of rawCards.slice(0, 60)) {
    const front = typeof raw?.front === 'string' ? raw.front.trim().slice(0, 800) : '';
    const back = typeof raw?.back === 'string' ? raw.back.trim().slice(0, 2000) : '';
    const sourceDocId = typeof raw?.sourceDocId === 'string' ? raw.sourceDocId : '';
    const pageNumber = Number(raw?.pageNumber);

    if (
      !front ||
      !back ||
      !isValidId(sourceDocId) ||
      !Number.isInteger(pageNumber) ||
      pageNumber < 1
    ) {
      continue;
    }

    const doc = docMap.get(sourceDocId);
    const sourceDocTitle =
      doc?.displayTitle ||
      (typeof raw?.sourceDocTitle === 'string'
        ? raw.sourceDocTitle.trim().slice(0, 200)
        : 'Document');

    const dup = store.flashcards.find(
      (fc) =>
        fc.sourceDocId === sourceDocId &&
        fc.front.trim().toLowerCase() === front.toLowerCase()
    );
    if (dup) continue;

    const card: Flashcard = {
      id: newId('fc'),
      front,
      back,
      sourceDocId,
      sourceDocTitle,
      pageNumber: doc ? Math.max(1, Math.min(doc.pageCount || 9999, pageNumber)) : pageNumber,
      subject:
        typeof raw?.subject === 'string' && raw.subject.trim()
          ? raw.subject.trim().slice(0, 100)
          : doc?.subject || 'General',
      topic:
        typeof raw?.topic === 'string' && raw.topic.trim()
          ? raw.topic.trim().slice(0, 100)
          : doc?.topics?.[0] || doc?.subject || 'General',
      chapter:
        typeof raw?.chapter === 'string' && raw.chapter.trim()
          ? raw.chapter.trim().slice(0, 120)
          : doc
          ? findChapterForPage(doc.chapters, pageNumber)
          : 'Document',
      sourceAnswer:
        typeof raw?.sourceAnswer === 'string' && raw.sourceAnswer.trim()
          ? raw.sourceAnswer.trim().slice(0, 1500)
          : null,
      isAiGenerated: Boolean(raw?.isAiGenerated),
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      dueAt: nowIso,
      lastReviewedAt: null,
      createdAt: nowIso,
      lastRating: null,
      reviewCount: 0,
      lapseCount: 0,
    };

    created.push(card);
    store.flashcards.unshift(card);
  }

  store.flashcards = store.flashcards.slice(0, 1000);
  saveStore(store);

  res.status(201).json({
    created,
    flashcards: store.flashcards,
    stats: computeStats(store),
  });
});

app.post('/api/flashcards/generate', aiRateLimiter, async (req, res) => {
  const {
    docId = 'all',
    scope = 'entire',
    chapter = '',
    subject = '',
    topic = '',
    pageStart,
    pageEnd,
    customQuery = '',
    count = 8,
  } = req.body || {};

  const store = loadStore();
  let targetDocs = store.documents.filter((d) => d.status === 'indexed' || d.totalWords > 0);
  if (docId && docId !== 'all') {
    if (!isValidId(docId)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    targetDocs = targetDocs.filter((d) => d.id === docId);
  }
  if (scope === 'subject' && typeof subject === 'string' && subject.trim()) {
    targetDocs = targetDocs.filter(
      (d) => d.subject.toLowerCase() === subject.trim().toLowerCase()
    );
  }
  if (targetDocs.length === 0) {
    res.status(400).json({
      error: 'No indexed PDFs match the selected filter. Upload and index a PDF first.',
    });
    return;
  }

  const { excerpts, scopeDescription } = collectScopedExcerpts({
    targetDocs,
    scope: String(scope),
    chapter: typeof chapter === 'string' ? chapter : '',
    subject: typeof subject === 'string' ? subject : '',
    topic: typeof topic === 'string' ? topic : '',
    pageStart: Number(pageStart),
    pageEnd: Number(pageEnd),
    customQuery: typeof customQuery === 'string' ? customQuery : '',
  });

  if (excerpts.length === 0) {
    res.json({
      created: [],
      flashcards: store.flashcards,
      message: 'No matching text was found in the selected scope.',
      stats: computeStats(store),
    });
    return;
  }

  try {
    const maxCount = Math.max(1, Math.min(20, Number(count) || 8));
    const generated = await generateFlashcardsWithGemini({
      scopeDescription,
      customQuery: typeof customQuery === 'string' ? customQuery.trim() : undefined,
      maxCount,
      excerpts,
    });

    const nowIso = new Date().toISOString();
    const created: Flashcard[] = generated.map((item) => ({
      id: newId('fc'),
      front: item.front,
      back: item.back,
      sourceDocId: item.sourceDocId,
      sourceDocTitle: item.sourceDocTitle,
      pageNumber: item.pageNumber,
      subject: item.subject,
      topic: item.topic,
      chapter: item.chapter,
      sourceAnswer: item.sourceAnswer,
      isAiGenerated: true,
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      dueAt: nowIso,
      lastReviewedAt: null,
      createdAt: nowIso,
      lastRating: null,
      reviewCount: 0,
      lapseCount: 0,
    }));

    store.flashcards = [...created, ...store.flashcards].slice(0, 1000);
    saveStore(store);

    res.status(201).json({
      created,
      flashcards: store.flashcards,
      stats: computeStats(store),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

app.post('/api/flashcards/:id/review', (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid flashcard ID.' });
    return;
  }
  const rating = req.body?.rating as FlashcardRating;
  if (!['again', 'hard', 'good', 'easy'].includes(rating)) {
    res.status(400).json({ error: 'Rating must be again, hard, good, or easy.' });
    return;
  }
  const store = loadStore();
  const idx = store.flashcards.findIndex((fc) => fc.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Flashcard not found.' });
    return;
  }
  const updated = computeSm2Review(store.flashcards[idx], rating);
  store.flashcards[idx] = updated;
  saveStore(store);
  res.json({ flashcard: updated, stats: computeStats(store) });
});

app.delete('/api/flashcards/:id', (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid flashcard ID.' });
    return;
  }
  const store = loadStore();
  store.flashcards = store.flashcards.filter((fc) => fc.id !== id);
  saveStore(store);
  res.json({ deleted: id, stats: computeStats(store) });
});

// --- Quizzes & Mock Exam Engine ---
app.post('/api/quizzes/generate', aiRateLimiter, async (req, res) => {
  const {
    docId = 'all',
    scope = 'entire',
    chapter = '',
    subject = '',
    topic = '',
    pageStart,
    pageEnd,
    customQuery = '',
    count = 6,
    difficulty = 'Mixed',
    types = ['mcq', 'true-false', 'short-answer'],
  } = req.body || {};

  const store = loadStore();
  let targetDocs = store.documents.filter((d) => d.status === 'indexed' || d.totalWords > 0);
  if (docId && docId !== 'all') {
    if (!isValidId(docId)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    targetDocs = targetDocs.filter((d) => d.id === docId);
  }
  if (scope === 'subject' && typeof subject === 'string' && subject.trim()) {
    targetDocs = targetDocs.filter(
      (d) => d.subject.toLowerCase() === subject.trim().toLowerCase()
    );
  }
  if (targetDocs.length === 0) {
    res.status(400).json({
      error: 'No indexed PDFs match the selected filter. Upload and index a PDF first.',
    });
    return;
  }

  const { excerpts, scopeDescription } = collectScopedExcerpts({
    targetDocs,
    scope: String(scope),
    chapter: typeof chapter === 'string' ? chapter : '',
    subject: typeof subject === 'string' ? subject : '',
    topic: typeof topic === 'string' ? topic : '',
    pageStart: Number(pageStart),
    pageEnd: Number(pageEnd),
    customQuery: typeof customQuery === 'string' ? customQuery : '',
  });

  if (excerpts.length === 0) {
    res.json({
      title: scopeDescription,
      questions: [],
      docIds: targetDocs.map((d) => d.id),
      message: 'No matching text was found in the selected scope.',
    });
    return;
  }

  const safeTypes: QuizQuestionType[] = Array.isArray(types)
    ? types.filter(
        (t): t is QuizQuestionType =>
          t === 'mcq' || t === 'true-false' || t === 'short-answer'
      )
    : ['mcq', 'true-false', 'short-answer'];

  const safeDifficulty: QuizDifficulty | 'Mixed' =
    difficulty === 'Easy' || difficulty === 'Medium' || difficulty === 'Hard'
      ? difficulty
      : 'Mixed';

  try {
    const maxCount = Math.max(1, Math.min(20, Number(count) || 6));
    const generated = await generateQuizWithGemini({
      scopeDescription,
      customQuery: typeof customQuery === 'string' ? customQuery.trim() : undefined,
      maxCount,
      difficulty: safeDifficulty,
      types: safeTypes.length > 0 ? safeTypes : ['mcq'],
      excerpts,
    });

    const questions: QuizQuestion[] = generated.map((item) => ({
      id: newId('qq'),
      ...item,
    }));

    const title =
      typeof topic === 'string' && topic.trim()
        ? `${topic.trim()} Quiz`
        : typeof chapter === 'string' && chapter.trim()
        ? `${chapter.trim()} Quiz`
        : targetDocs.length === 1
        ? `${targetDocs[0].displayTitle} Quiz`
        : 'Study Library Quiz';

    res.json({
      title,
      questions,
      docIds: Array.from(new Set(questions.map((q) => q.sourceDocId))),
      topic: typeof topic === 'string' && topic.trim() ? topic.trim() : undefined,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

app.post('/api/quizzes/grade-short-answer', aiRateLimiter, async (req, res) => {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  const modelAnswer =
    typeof req.body?.modelAnswer === 'string' ? req.body.modelAnswer.trim() : '';
  const userAnswer =
    typeof req.body?.userAnswer === 'string' ? req.body.userAnswer.trim() : '';

  if (!prompt || !modelAnswer) {
    res.status(400).json({ error: 'Prompt and modelAnswer are required.' });
    return;
  }
  if (!userAnswer) {
    res.json({
      score: 0,
      isCorrect: false,
      feedback: 'No answer was entered for this question.',
      missingPoints: ['Provide a brief response grounded in the PDF concept.'],
    });
    return;
  }

  try {
    const graded = await gradeShortAnswerWithGemini({
      prompt: prompt.slice(0, 1200),
      modelAnswer: modelAnswer.slice(0, 2000),
      userAnswer: userAnswer.slice(0, 2000),
      sourceDocTitle:
        typeof req.body?.sourceDocTitle === 'string'
          ? req.body.sourceDocTitle.slice(0, 200)
          : undefined,
      pageNumber: Number.isInteger(req.body?.pageNumber) ? req.body.pageNumber : undefined,
    });
    res.json(graded);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

app.get('/api/quizzes/attempts', (_req, res) => {
  const store = loadStore();
  res.json({ attempts: store.quizAttempts, stats: computeStats(store) });
});

app.post('/api/quizzes/attempts', (req, res) => {
  const body = req.body || {};
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : 'Study Quiz';
  const mode = body.mode === 'exam' ? 'exam' : 'practice';
  const docIds = Array.isArray(body.docIds)
    ? body.docIds.filter((d: unknown): d is string => isValidId(d))
    : [];
  const answers = Array.isArray(body.answers) ? body.answers.slice(0, 100) : [];
  const totalPoints = Math.max(0, Number(body.totalPoints) || answers.length);
  const score = Math.max(0, Math.min(totalPoints || 999, Number(body.score) || 0));
  const timeSpentSeconds = Math.max(
    0,
    Math.min(86400, Math.round(Number(body.timeSpentSeconds) || 0))
  );

  const attempt: QuizAttempt = {
    id: newId('qa'),
    title,
    mode,
    docIds,
    topic:
      typeof body.topic === 'string' && body.topic.trim()
        ? body.topic.trim().slice(0, 100)
        : undefined,
    questionCount: Math.max(answers.length, Number(body.questionCount) || 0),
    score: Number(score.toFixed(2)),
    totalPoints: Number(totalPoints.toFixed(2)),
    timeSpentSeconds,
    answers: answers.map((a: Record<string, unknown>) => ({
      questionId: typeof a?.questionId === 'string' ? a.questionId.slice(0, 80) : newId('qq'),
      topic: typeof a?.topic === 'string' ? a.topic.slice(0, 100) : undefined,
      sourceDocId:
        typeof a?.sourceDocId === 'string' && isValidId(a.sourceDocId)
          ? a.sourceDocId
          : undefined,
      sourceDocTitle:
        typeof a?.sourceDocTitle === 'string' ? a.sourceDocTitle.slice(0, 200) : undefined,
      pageNumber: Number.isInteger(a?.pageNumber) ? Number(a.pageNumber) : undefined,
      userAnswer:
        typeof a?.userAnswer === 'number' || typeof a?.userAnswer === 'string'
          ? a.userAnswer
          : '',
      isCorrect: Boolean(a?.isCorrect),
      score: Math.max(0, Math.min(1, Number(a?.score) || (a?.isCorrect ? 1 : 0))),
      aiFeedback: typeof a?.aiFeedback === 'string' ? a.aiFeedback.slice(0, 1000) : undefined,
      missingPoints: Array.isArray(a?.missingPoints)
        ? a.missingPoints.filter((m): m is string => typeof m === 'string').slice(0, 4)
        : undefined,
    })),
    createdAt: new Date().toISOString(),
  };

  const store = loadStore();
  store.quizAttempts.unshift(attempt);
  store.quizAttempts = store.quizAttempts.slice(0, 100);
  saveStore(store);

  res.status(201).json({
    attempt,
    attempts: store.quizAttempts,
    stats: computeStats(store),
  });
});

// --- PDF Annotations (Highlights & Notes) ---
const VALID_COLORS = new Set<AnnotationColor>(['sage', 'amber', 'sky', 'lavender']);

app.get('/api/annotations', (req, res) => {
  const docId = typeof req.query.docId === 'string' ? req.query.docId.trim() : '';
  const store = loadStore();
  const annotations = docId
    ? store.annotations.filter((a) => a.docId === docId)
    : store.annotations;
  res.json({ annotations });
});

app.post('/api/annotations', (req, res) => {
  const docId = typeof req.body?.docId === 'string' ? req.body.docId : '';
  const pageNumber = Number(req.body?.pageNumber);
  const quote =
    typeof req.body?.quote === 'string' ? req.body.quote.trim().slice(0, 1800) : '';
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1200) : '';
  const colorRaw = req.body?.color as AnnotationColor;
  const color: AnnotationColor = VALID_COLORS.has(colorRaw) ? colorRaw : 'sage';

  if (!isValidId(docId) || !Number.isInteger(pageNumber) || pageNumber < 1 || !quote) {
    res
      .status(400)
      .json({ error: 'Valid docId, pageNumber, and highlighted quote are required.' });
    return;
  }

  const store = loadStore();
  const doc = store.documents.find((d) => d.id === docId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const annotation: PdfAnnotation = {
    id: newId('ann'),
    docId,
    docTitle: doc.displayTitle,
    pageNumber: Math.max(1, Math.min(doc.pageCount || 9999, pageNumber)),
    quote,
    note,
    color,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.annotations.unshift(annotation);
  store.annotations = store.annotations.slice(0, 2000);
  saveStore(store);

  res.status(201).json({ annotation });
});

app.patch('/api/annotations/:id', (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid annotation ID.' });
    return;
  }
  const store = loadStore();
  const ann = store.annotations.find((a) => a.id === id);
  if (!ann) {
    res.status(404).json({ error: 'Annotation not found.' });
    return;
  }
  if (typeof req.body?.note === 'string') {
    ann.note = req.body.note.trim().slice(0, 1200);
  }
  if (VALID_COLORS.has(req.body?.color)) {
    ann.color = req.body.color;
  }
  ann.updatedAt = new Date().toISOString();
  saveStore(store);
  res.json({ annotation: ann });
});

app.delete('/api/annotations/:id', (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    res.status(400).json({ error: 'Invalid annotation ID.' });
    return;
  }
  const store = loadStore();
  store.annotations = store.annotations.filter((a) => a.id !== id);
  saveStore(store);
  res.json({ deleted: id });
});

// --- AI Topic / Chapter / Document Summarizer ---
app.post('/api/summarize', aiRateLimiter, async (req, res) => {
  const {
    docId = 'all',
    scope = 'entire',
    chapter = '',
    subject = '',
    topic = '',
    pageStart,
    pageEnd,
    depth = 'exam',
    focusPrompt = '',
  } = req.body || {};

  const store = loadStore();
  let targetDocs = store.documents.filter((d) => d.status === 'indexed' || d.totalWords > 0);
  if (docId && docId !== 'all') {
    if (!isValidId(docId)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    targetDocs = targetDocs.filter((d) => d.id === docId);
  }
  if (scope === 'subject' && typeof subject === 'string' && subject.trim()) {
    targetDocs = targetDocs.filter(
      (d) => d.subject.toLowerCase() === subject.trim().toLowerCase()
    );
  }

  if (targetDocs.length === 0) {
    res.status(400).json({
      error: 'No indexed study PDFs match the selected filter.',
    });
    return;
  }

  const { excerpts, scopeDescription } = collectScopedExcerpts({
    targetDocs,
    scope: String(scope),
    chapter: typeof chapter === 'string' ? chapter : '',
    subject: typeof subject === 'string' ? subject : '',
    topic: typeof topic === 'string' ? topic : '',
    pageStart: pageStart !== undefined ? Number(pageStart) : undefined,
    pageEnd: pageEnd !== undefined ? Number(pageEnd) : undefined,
    customQuery: typeof focusPrompt === 'string' ? focusPrompt : '',
  });

  if (excerpts.length === 0) {
    res.json({
      title: scopeDescription,
      overview: 'No matching text was found in the selected scope.',
      keyPoints: [],
      definitionsOrFormulas: [],
      examTips: [],
      references: [],
      foundInDocs: false,
    });
    return;
  }

  const safeDepth: ExplanationDepth = parseDepth(depth);

  try {
    const summary = await summarizeWithGemini({
      scopeDescription,
      depth: safeDepth,
      focusPrompt: typeof focusPrompt === 'string' ? focusPrompt.trim() : undefined,
      excerpts,
    });
    res.json(summary);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

// --- AI Important / High-Yield Topics Analyzer ---
app.post('/api/topics/analyze', aiRateLimiter, async (req, res) => {
  const {
    docId = 'all',
    scope = 'entire',
    chapter = '',
    subject = '',
    topic = '',
    pageStart,
    pageEnd,
    count = 8,
  } = req.body || {};

  const store = loadStore();
  let targetDocs = store.documents.filter((d) => d.status === 'indexed' || d.totalWords > 0);
  if (docId && docId !== 'all') {
    if (!isValidId(docId)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    targetDocs = targetDocs.filter((d) => d.id === docId);
  }
  if (scope === 'subject' && typeof subject === 'string' && subject.trim()) {
    targetDocs = targetDocs.filter(
      (d) => d.subject.toLowerCase() === subject.trim().toLowerCase()
    );
  }

  if (targetDocs.length === 0) {
    res.status(400).json({
      error: 'No indexed study PDFs match the selected filter.',
    });
    return;
  }

  const { excerpts, scopeDescription } = collectScopedExcerpts({
    targetDocs,
    scope: String(scope),
    chapter: typeof chapter === 'string' ? chapter : '',
    subject: typeof subject === 'string' ? subject : '',
    topic: typeof topic === 'string' ? topic : '',
    pageStart: pageStart !== undefined ? Number(pageStart) : undefined,
    pageEnd: pageEnd !== undefined ? Number(pageEnd) : undefined,
  });

  if (excerpts.length === 0) {
    res.json({
      scope: scopeDescription,
      topics: [],
      message: 'No matching text found in selected scope.',
    });
    return;
  }

  try {
    const maxTopics = Math.max(1, Math.min(15, Number(count) || 8));
    const topics = await analyzeImportantTopicsWithGemini({
      scopeDescription,
      maxTopics,
      excerpts,
    });
    res.json({ scope: scopeDescription, topics });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

// --- Study Sessions (Focus Timer & Streaks) ---
app.get('/api/study-sessions', (_req, res) => {
  const store = loadStore();
  res.json({ studySessions: store.studySessions, stats: computeStats(store) });
});

app.post('/api/study-sessions', (req, res) => {
  const rawMin = Number(req.body?.durationMinutes);
  if (!Number.isFinite(rawMin) || rawMin < 1 || rawMin > 480) {
    res.status(400).json({ error: 'durationMinutes must be between 1 and 480.' });
    return;
  }
  const allowedModes = new Set(['focus', 'break', 'flashcards', 'quiz', 'reading']);
  const mode = allowedModes.has(req.body?.mode) ? req.body.mode : 'focus';
  const docId = isValidId(req.body?.docId) ? req.body.docId : undefined;
  const topic =
    typeof req.body?.topic === 'string' && req.body.topic.trim()
      ? req.body.topic.trim().slice(0, 100)
      : undefined;

  const session: StudySession = {
    id: newId('ss'),
    durationMinutes: Math.round(rawMin),
    mode,
    docId,
    topic,
    completedAt:
      typeof req.body?.completedAt === 'string' &&
      !Number.isNaN(Date.parse(req.body.completedAt))
        ? new Date(req.body.completedAt).toISOString()
        : new Date().toISOString(),
  };

  const store = loadStore();
  store.studySessions.unshift(session);
  store.studySessions = store.studySessions.slice(0, 500);
  saveStore(store);

  res.status(201).json({ session, stats: computeStats(store) });
});

// --- Advanced AI Document Assistant ---
app.post('/api/chat', aiRateLimiter, async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const threadId = typeof req.body?.threadId === 'string' ? req.body.threadId : '';
  const docIds = Array.isArray(req.body?.docIds)
    ? req.body.docIds.filter((id: unknown): id is string => isValidId(id))
    : [];
  const mode: TutorMode = req.body?.mode === 'socratic' ? 'socratic' : 'direct';
  const depth: ExplanationDepth = parseDepth(req.body?.depth);

  if (!message) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  const store = loadStore();
  const availableDocs =
    docIds.length > 0
      ? store.documents.filter((d) => docIds.includes(d.id))
      : store.documents;

  if (availableDocs.length === 0) {
    res.status(400).json({
      error: 'Upload at least one PDF document before asking the document assistant.',
    });
    return;
  }

  let thread: ChatThread | undefined = threadId
    ? store.chatThreads.find((t) => t.id === threadId)
    : undefined;

  if (!thread) {
    thread = {
      id: newId('thr'),
      title: message.slice(0, 64),
      docIds: availableDocs.map((d) => d.id),
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.chatThreads.unshift(thread);
  }

  const userMsg: ChatMessage = {
    id: newId('msg'),
    role: 'user',
    content: message,
    references: [],
    mode,
    depth,
    createdAt: new Date().toISOString(),
  };

  const isCompare = /\b(compare|difference|differences|versus|vs|contrast)\b/i.test(
    message
  );
  let retrievedExcerpts: Array<{
    docId: string;
    docTitle: string;
    pageNumber: number;
    chapter: string;
    text: string;
  }> = [];

  if (isCompare && availableDocs.length >= 2) {
    for (const doc of availableDocs.slice(0, 4)) {
      const perDoc = retrieveRelevantPages(message, [doc], 4);
      retrievedExcerpts.push(
        ...perDoc.map((p) => ({
          docId: p.docId,
          docTitle: p.docTitle,
          pageNumber: p.pageNumber,
          chapter: p.chapter,
          text: p.text,
        }))
      );
    }
  } else {
    const scored = retrieveRelevantPages(message, availableDocs, 14);
    retrievedExcerpts = scored.map((p) => ({
      docId: p.docId,
      docTitle: p.docTitle,
      pageNumber: p.pageNumber,
      chapter: p.chapter,
      text: p.text,
    }));
  }

  try {
    const reply = await chatWithDocumentsGemini({
      question: message,
      history: thread.messages,
      availableDocs,
      retrievedExcerpts,
      mode,
      depth,
    });

    const assistantMsg: ChatMessage = {
      id: newId('msg'),
      role: 'assistant',
      content: reply.answer,
      references: reply.references,
      foundInDocs: reply.foundInDocs,
      mode,
      depth,
      createdAt: new Date().toISOString(),
    };

    thread.messages.push(userMsg, assistantMsg);
    thread.updatedAt = new Date().toISOString();
    thread.docIds = availableDocs.map((d) => d.id);
    store.chatThreads = store.chatThreads.slice(0, 40);
    saveStore(store);

    res.json({
      thread,
      userMessage: userMsg,
      assistantMessage: assistantMsg,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: msg });
  }
});

app.delete('/api/chat/:threadId', (req, res) => {
  const { threadId } = req.params;
  const store = loadStore();
  store.chatThreads = store.chatThreads.filter((t) => t.id !== threadId);
  saveStore(store);
  res.json({ deleted: threadId });
});

// --- Search History ---
app.delete('/api/search-history', requireAdmin, (_req, res) => {
  const store = loadStore();
  store.searchHistory = [];
  saveStore(store);
  res.json({ cleared: true, stats: computeStats(store) });
});

// --- Settings ---
app.patch('/api/settings', (req, res) => {
  const s = req.body && typeof req.body === 'object' ? req.body : {};
  const hasAdminField =
    s.storageLimitMb !== undefined || s.autoIndexOnUpload !== undefined;

  const applySettings = () => {
    const store = loadStore();
    if (typeof s.studentName === 'string') {
      store.settings.studentName = s.studentName.trim().slice(0, 80);
    }
    if (typeof s.targetExam === 'string') {
      store.settings.targetExam = s.targetExam.trim().slice(0, 80);
    }
    if (typeof s.storageLimitMb === 'number' && Number.isFinite(s.storageLimitMb)) {
      store.settings.storageLimitMb = Math.max(
        50,
        Math.min(20000, Math.round(s.storageLimitMb))
      );
    }
    if (typeof s.autoIndexOnUpload === 'boolean') {
      store.settings.autoIndexOnUpload = s.autoIndexOnUpload;
    }
    if (s.defaultReaderMode === 'smart' || s.defaultReaderMode === 'native') {
      store.settings.defaultReaderMode = s.defaultReaderMode;
    }
    if (typeof s.defaultZoom === 'number' && Number.isFinite(s.defaultZoom)) {
      store.settings.defaultZoom = Math.max(0.6, Math.min(2.4, s.defaultZoom));
    }
    saveStore(store);
    res.json({ settings: store.settings, stats: computeStats(store) });
  };

  if (hasAdminField) {
    requireAdmin(req, res, applySettings);
    return;
  }
  applySettings();
});

// --- Export Study Index ---
app.get('/api/export/index', (_req, res) => {
  const store = loadStore();
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'FolioIQ',
    documents: store.documents,
    folders: store.folders,
    bookmarks: store.bookmarks,
    questions: store.questions,
    flashcards: store.flashcards,
    quizAttempts: store.quizAttempts,
    annotations: store.annotations,
    studySessions: store.studySessions,
    searchHistory: store.searchHistory,
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="folioiq-study-index.json"');
  res.send(JSON.stringify(payload, null, 2));
});

// --- Clear Library ---
const handleResetLibrary: express.RequestHandler = (_req, res) => {
  const next = resetLibraryData();
  res.json({ ...publicStoreSnapshot(next), stats: computeStats(next) });
};
app.post('/api/reset-library', requireAdmin, handleResetLibrary);
app.post('/api/settings/reset', requireAdmin, handleResetLibrary);

// --- Clear Recent Viewed ---
app.post('/api/recent/clear', requireAdmin, (_req, res) => {
  const store = loadStore();
  for (const doc of store.documents) {
    doc.lastViewedAt = null;
  }
  saveStore(store);
  res.json({ cleared: true });
});

// --- Global JSON Error Handler ---
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error('Unhandled API error:', err);
    if (res.headersSent) return;
    res.status(500).json({ error: err.message || 'Internal server error.' });
  }
);

async function startServer() {
  await connectDB();
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FolioIQ server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});