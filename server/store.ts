import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  AppSettings,
  BookmarkItem,
  ChatThread,
  DashboardStats,
  ExtractedQuestion,
  Flashcard,
  FlashcardRating,
  FolderItem,
  PageChunk,
  PdfAnnotation,
  PdfDocumentMeta,
  QuizAttempt,
  SearchHistoryItem,
  StudySession,
  WeakTopicItem,
} from '../src/types.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const TEMP_UPLOADS_DIR = path.join(UPLOADS_DIR, 'tmp');
export const PAGES_DIR = path.join(DATA_DIR, 'pages');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

export const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

export function isValidId(id: unknown): id is string {
  return typeof id === 'string' && SAFE_ID_RE.test(id);
}

export function resolveInside(baseDir: string, filename: string): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, filename);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolved;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export interface AdminAuthRecord {
  email: string;
  passwordHash: string;
  claimedAt: string;
}

export interface AdminSessionRecord {
  tokenHash: string;
  email: string;
  createdAt: string;
  expiresAt: number;
}

export interface PersistedStore {
  documents: PdfDocumentMeta[];
  folders: FolderItem[];
  bookmarks: BookmarkItem[];
  questions: ExtractedQuestion[];
  flashcards: Flashcard[];
  quizAttempts: QuizAttempt[];
  annotations: PdfAnnotation[];
  studySessions: StudySession[];
  searchHistory: SearchHistoryItem[];
  chatThreads: ChatThread[];
  settings: AppSettings;
  adminAuth?: AdminAuthRecord;
  adminSessions?: AdminSessionRecord[];
}

const LEGACY_FOLDER_IDS = new Set([
  'fld_upsc',
  'fld_ssc_chsl',
  'fld_gk',
  'fld_math',
  'fld_reasoning',
  'fld_english',
  'fld_current',
]);

function createDefaultFolders(): FolderItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'fld_ps',
      name: 'P & S',
      color: '#10B981',
      description: 'Probability distributions, random variables, hypothesis testing, and statistics',
      createdAt: now,
    },
    {
      id: 'fld_dbms',
      name: 'DBMS',
      color: '#3B82F6',
      description: 'ER modeling, SQL, normalization, transactions, and indexing',
      createdAt: now,
    },
    {
      id: 'fld_os',
      name: 'OS',
      color: '#06B6D4',
      description: 'Processes, CPU scheduling, deadlocks, memory management, and file systems',
      createdAt: now,
    },
    {
      id: 'fld_se',
      name: 'SE',
      color: '#F59E0B',
      description: 'SDLC models, requirements engineering, design, testing, and maintenance',
      createdAt: now,
    },
    {
      id: 'fld_mefa',
      name: 'MEFA',
      color: '#8B5CF6',
      description: 'Managerial economics, demand analysis, costing, and financial accounting',
      createdAt: now,
    },
  ];
}

export const DEFAULT_SETTINGS: AppSettings = {
  studentName: '',
  targetExam: '',
  storageLimitMb: 2000,
  autoIndexOnUpload: true,
  defaultReaderMode: 'smart',
  defaultZoom: 1.15,
};

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(TEMP_UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(PAGES_DIR, { recursive: true });
}

function emptyStore(): PersistedStore {
  return {
    documents: [],
    folders: createDefaultFolders(),
    bookmarks: [],
    questions: [],
    flashcards: [],
    quizAttempts: [],
    annotations: [],
    studySessions: [],
    searchHistory: [],
    chatThreads: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

let cachedStore: PersistedStore | null = null;

export function loadStore(): PersistedStore {
  ensureDirs();
  if (cachedStore) {
    return cachedStore;
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = emptyStore();
    saveStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedStore>;
    const rawFolders = Array.isArray(parsed.folders) ? parsed.folders : createDefaultFolders();
    const hasOnlyLegacyFolders =
      rawFolders.length > 0 && rawFolders.every((f) => LEGACY_FOLDER_IDS.has(f.id));
    const folders = hasOnlyLegacyFolders ? createDefaultFolders() : rawFolders;
    const validFolderIds = new Set(folders.map((f) => f.id));
    const documents = (Array.isArray(parsed.documents) ? parsed.documents : []).map((d) =>
      d.folderId && !validFolderIds.has(d.folderId) ? { ...d, folderId: null } : d
    );
    const normalized: PersistedStore = {
      documents,
      folders,
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      questions: Array.isArray(parsed.questions) ? parsed.questions : [],
      flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards : [],
      quizAttempts: Array.isArray(parsed.quizAttempts) ? parsed.quizAttempts : [],
      annotations: Array.isArray(parsed.annotations) ? parsed.annotations : [],
      studySessions: Array.isArray(parsed.studySessions) ? parsed.studySessions : [],
      searchHistory: Array.isArray(parsed.searchHistory) ? parsed.searchHistory : [],
      chatThreads: Array.isArray(parsed.chatThreads) ? parsed.chatThreads : [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
      },
      adminAuth:
        parsed.adminAuth &&
        typeof parsed.adminAuth.email === 'string' &&
        typeof parsed.adminAuth.passwordHash === 'string'
          ? parsed.adminAuth
          : undefined,
      adminSessions: Array.isArray(parsed.adminSessions)
        ? parsed.adminSessions.filter(
            (s) =>
              s &&
              typeof s.tokenHash === 'string' &&
              typeof s.email === 'string' &&
              typeof s.expiresAt === 'number' &&
              s.expiresAt > Date.now()
          )
        : [],
    };
    if (hasOnlyLegacyFolders) {
      saveStore(normalized);
    } else {
      cachedStore = normalized;
    }
    return normalized;
  } catch {
    const fresh = emptyStore();
    saveStore(fresh);
    return fresh;
  }
}

export function saveStore(store: PersistedStore): void {
  ensureDirs();
  cachedStore = store;
  const tmpPath = `${STORE_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function resetLibraryData(): PersistedStore {
  ensureDirs();
  for (const dir of [UPLOADS_DIR, PAGES_DIR]) {
    if (fs.existsSync(dir)) {
      for (const entry of fs.readdirSync(dir)) {
        try {
          fs.unlinkSync(resolveInside(dir, entry));
        } catch {
          // ignore stale entry cleanup error
        }
      }
    }
  }
  const current = loadStore();
  const next: PersistedStore = {
    documents: [],
    folders: current.folders,
    bookmarks: [],
    questions: [],
    flashcards: [],
    quizAttempts: [],
    annotations: [],
    studySessions: [],
    searchHistory: [],
    chatThreads: [],
    settings: current.settings,
    adminAuth: current.adminAuth,
    adminSessions: current.adminSessions || [],
  };
  saveStore(next);
  return next;
}

export function publicStoreSnapshot(store: PersistedStore): Omit<PersistedStore, 'adminAuth' | 'adminSessions'> {
  const { adminAuth: _adminAuth, adminSessions: _adminSessions, ...rest } = store;
  return rest;
}

export function savePdfFile(docId: string, buffer: Buffer): string {
  ensureDirs();
  if (!isValidId(docId)) {
    throw new Error('Invalid document ID');
  }
  const target = resolveInside(UPLOADS_DIR, `${docId}.pdf`);
  fs.writeFileSync(target, buffer);
  return target;
}

export function getPdfFilePath(docId: string): string | null {
  if (!isValidId(docId)) return null;
  const target = resolveInside(UPLOADS_DIR, `${docId}.pdf`);
  return fs.existsSync(target) ? target : null;
}

export function deletePdfArtifacts(docId: string): void {
  if (!isValidId(docId)) return;
  const pdfPath = resolveInside(UPLOADS_DIR, `${docId}.pdf`);
  const pagesPath = resolveInside(PAGES_DIR, `${docId}.json`);
  if (fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath);
  if (fs.existsSync(pagesPath)) fs.unlinkSync(pagesPath);
}

export function saveDocumentPages(docId: string, pages: PageChunk[]): void {
  ensureDirs();
  if (!isValidId(docId)) {
    throw new Error('Invalid document ID');
  }
  const target = resolveInside(PAGES_DIR, `${docId}.json`);
  const tmpPath = `${target}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(pages), 'utf8');
  fs.renameSync(tmpPath, target);
}

export function loadDocumentPages(docId: string): PageChunk[] {
  if (!isValidId(docId)) return [];
  const target = resolveInside(PAGES_DIR, `${docId}.json`);
  if (!fs.existsSync(target)) return [];
  try {
    const raw = fs.readFileSync(target, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PageChunk[]) : [];
  } catch {
    return [];
  }
}

export function computeSm2Review(
  card: Flashcard,
  rating: FlashcardRating,
  nowMs = Date.now()
): Flashcard {
  const prevEf = Number.isFinite(card.easeFactor) ? card.easeFactor : 2.5;
  const prevInterval = Number.isFinite(card.intervalDays) ? card.intervalDays : 0;
  const prevReps = Number.isInteger(card.repetitions) ? card.repetitions : 0;

  let easeFactor = prevEf;
  let intervalDays = prevInterval;
  let repetitions = prevReps;
  let lapseCount = card.lapseCount || 0;
  let dueAtMs = nowMs;

  const DAY_MS = 24 * 60 * 60 * 1000;

  if (rating === 'again') {
    repetitions = 0;
    intervalDays = 0;
    easeFactor = Math.max(1.3, Number((prevEf - 0.2).toFixed(2)));
    lapseCount += 1;
    // Re-queue soon (10 minutes)
    dueAtMs = nowMs + 10 * 60 * 1000;
  } else if (rating === 'hard') {
    easeFactor = Math.max(1.3, Number((prevEf - 0.15).toFixed(2)));
    intervalDays = prevReps === 0 ? 1 : Math.max(1, Math.round(Math.max(1, prevInterval) * 1.2));
    repetitions = prevReps + 1;
    dueAtMs = nowMs + intervalDays * DAY_MS;
  } else if (rating === 'good') {
    easeFactor = Number(prevEf.toFixed(2));
    if (prevReps === 0) intervalDays = 1;
    else if (prevReps === 1) intervalDays = 6;
    else intervalDays = Math.max(1, Math.round(Math.max(1, prevInterval) * prevEf));
    repetitions = prevReps + 1;
    dueAtMs = nowMs + intervalDays * DAY_MS;
  } else {
    // easy
    easeFactor = Number(Math.min(3.2, prevEf + 0.15).toFixed(2));
    if (prevReps === 0) intervalDays = 4;
    else if (prevReps === 1) intervalDays = 10;
    else intervalDays = Math.max(2, Math.round(Math.max(1, prevInterval) * prevEf * 1.3));
    repetitions = prevReps + 1;
    dueAtMs = nowMs + intervalDays * DAY_MS;
  }

  return {
    ...card,
    easeFactor,
    intervalDays,
    repetitions,
    lapseCount,
    reviewCount: (card.reviewCount || 0) + 1,
    lastRating: rating,
    lastReviewedAt: new Date(nowMs).toISOString(),
    dueAt: new Date(dueAtMs).toISOString(),
  };
}

function toDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function computeStats(store: PersistedStore): DashboardStats {
  const topicCounts = new Map<string, number>();

  for (const item of store.searchHistory) {
    for (const topic of item.topTopics || []) {
      const clean = topic.trim();
      if (!clean) continue;
      topicCounts.set(clean, (topicCounts.get(clean) || 0) + 1);
    }
    if ((!item.topTopics || item.topTopics.length === 0) && item.query.trim()) {
      const cleanQuery = item.query.trim().slice(0, 40);
      topicCounts.set(cleanQuery, (topicCounts.get(cleanQuery) || 0) + 1);
    }
  }

  const mostSearchedTopics = Array.from(topicCounts.entries())
    .map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const storageUsedBytes = store.documents.reduce(
    (sum, doc) => sum + (Number.isFinite(doc.sizeBytes) ? doc.sizeBytes : 0),
    0
  );

  // Flashcard metrics
  const nowMs = Date.now();
  const dueFlashcardsCount = store.flashcards.filter((fc) => {
    const dueMs = new Date(fc.dueAt).getTime();
    return Number.isNaN(dueMs) || dueMs <= nowMs;
  }).length;

  // Quiz accuracy
  let quizPointsEarned = 0;
  let quizPointsTotal = 0;
  for (const att of store.quizAttempts) {
    if (att.totalPoints > 0) {
      quizPointsEarned += Math.max(0, att.score);
      quizPointsTotal += att.totalPoints;
    }
  }
  const quizAccuracy =
    quizPointsTotal > 0 ? Math.round((quizPointsEarned / quizPointsTotal) * 100) : null;

  // Study streak & today's minutes across studySessions, flashcard reviews, and quiz attempts
  const todayKey = toDayKey(new Date(nowMs).toISOString());
  const activeDays = new Set<string>();
  let todayStudyMinutes = 0;

  for (const sess of store.studySessions) {
    const key = toDayKey(sess.completedAt);
    if (key) activeDays.add(key);
    if (key === todayKey && sess.mode !== 'break') {
      todayStudyMinutes += Math.max(0, sess.durationMinutes || 0);
    }
  }
  for (const att of store.quizAttempts) {
    const key = toDayKey(att.createdAt);
    if (key) activeDays.add(key);
    if (key === todayKey) {
      todayStudyMinutes += Math.max(1, Math.round((att.timeSpentSeconds || 0) / 60));
    }
  }
  for (const fc of store.flashcards) {
    if (fc.lastReviewedAt) {
      const key = toDayKey(fc.lastReviewedAt);
      if (key) activeDays.add(key);
    }
  }

  let studyStreakDays = 0;
  const cursor = new Date(nowMs);
  // If no activity logged today yet, still count consecutive streak ending yesterday
  if (!activeDays.has(toDayKey(cursor.toISOString()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDays.has(toDayKey(cursor.toISOString()))) {
    studyStreakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Weak topics computed from quiz answers & lapsed/low-ease flashcards
  const docById = new Map(store.documents.map((d) => [d.id, d]));
  const topicPerf = new Map<
    string,
    {
      topic: string;
      subject: string;
      docId?: string;
      scoreSum: number;
      total: number;
      missedCount: number;
      lapses: number;
      dueCount: number;
    }
  >();

  const ensurePerf = (topic: string, docId?: string, fallbackSubject = 'General') => {
    const key = topic.trim().toLowerCase();
    if (!key) return null;
    let entry = topicPerf.get(key);
    if (!entry) {
      const doc = docId ? docById.get(docId) : undefined;
      entry = {
        topic: topic.trim(),
        subject: doc?.subject || fallbackSubject,
        docId: doc?.id || docId,
        scoreSum: 0,
        total: 0,
        missedCount: 0,
        lapses: 0,
        dueCount: 0,
      };
      topicPerf.set(key, entry);
    }
    return entry;
  };

  for (const att of store.quizAttempts) {
    for (const ans of att.answers || []) {
      const label = ans.topic || att.topic || '';
      const entry = ensurePerf(label, ans.sourceDocId || att.docIds[0]);
      if (!entry) continue;
      entry.total += 1;
      entry.scoreSum += Math.max(0, Math.min(1, Number(ans.score) || (ans.isCorrect ? 1 : 0)));
      if (!ans.isCorrect || ans.score < 0.7) entry.missedCount += 1;
    }
  }

  for (const fc of store.flashcards) {
    const entry = ensurePerf(fc.topic || fc.subject, fc.sourceDocId, fc.subject);
    if (!entry) continue;
    if ((fc.lapseCount || 0) > 0 || fc.lastRating === 'again' || fc.lastRating === 'hard') {
      entry.lapses += (fc.lapseCount || 0) + (fc.lastRating === 'hard' ? 1 : 0);
    }
    const dueMs = new Date(fc.dueAt).getTime();
    if (Number.isNaN(dueMs) || dueMs <= nowMs) {
      entry.dueCount += 1;
    }
  }

  const weakTopics: WeakTopicItem[] = Array.from(topicPerf.values())
    .filter((p) => (p.total > 0 && p.scoreSum / p.total < 0.75) || p.lapses > 0)
    .map((p) => {
      const acc = p.total > 0 ? Math.round((p.scoreSum / p.total) * 100) : 0;
      let reason = '';
      if (p.total > 0 && p.missedCount > 0) {
        reason = `${acc}% quiz accuracy (${p.missedCount} missed)`;
      } else if (p.lapses > 0) {
        reason = `${p.lapses} card lapse${p.lapses === 1 ? '' : 's'} to revisit`;
      } else {
        reason = `${p.dueCount} flashcards due`;
      }
      return {
        topic: p.topic,
        subject: p.subject,
        docId: p.docId,
        accuracy: p.total > 0 ? acc : Math.max(0, 60 - p.lapses * 10),
        missedCount: p.missedCount + p.lapses,
        reason,
      };
    })
    .sort((a, b) => a.accuracy - b.accuracy || b.missedCount - a.missedCount)
    .slice(0, 6);

  return {
    totalDocuments: store.documents.length,
    indexedDocuments: store.documents.filter((d) => d.status === 'indexed').length,
    processingDocuments: store.documents.filter(
      (d) => d.status === 'processing' || d.status === 'uploaded'
    ).length,
    failedDocuments: store.documents.filter((d) => d.status === 'failed').length,
    totalPages: store.documents.reduce((sum, d) => sum + (d.pageCount || 0), 0),
    totalWords: store.documents.reduce((sum, d) => sum + (d.totalWords || 0), 0),
    storageUsedBytes,
    storageLimitBytes: Math.max(50, store.settings.storageLimitMb || 2000) * 1024 * 1024,
    totalBookmarks: store.bookmarks.length,
    totalQuestions: store.questions.length,
    totalFolders: store.folders.length,
    mostSearchedTopics,
    dueFlashcardsCount,
    totalFlashcards: store.flashcards.length,
    quizAccuracy,
    totalQuizAttempts: store.quizAttempts.length,
    studyStreakDays,
    todayStudyMinutes: Math.round(todayStudyMinutes),
    weakTopics,
  };
}
