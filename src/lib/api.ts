import type {
  AnnotationColor,
  AppSettings,
  AuthState,
  BookmarkItem,
  BootstrapPayload,
  ChatMessage,
  ChatThread,
  DashboardStats,
  ExplanationDepth,
  ExtractedQuestion,
  Flashcard,
  FlashcardRating,
  FolderItem,
  PageChunk,
  PdfAnnotation,
  PdfDocumentMeta,
  QuizAttempt,
  QuizDifficulty,
  QuizQuestion,
  QuizQuestionType,
  SearchResult,
  StudySession,
  TutorMode,
} from '../types.ts';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let onAuthFailureHandler: (() => void) | null = null;

export function setOnAuthFailure(handler: (() => void) | null): void {
  onAuthFailureHandler = handler;
}

function handleAuthFailure(url: string, status: number): void {
  if (
    status === 401 &&
    !url.startsWith('/api/auth/login') &&
    !url.startsWith('/api/auth/setup')
  ) {
    onAuthFailureHandler?.();
  }
}

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'FolioIQ',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    handleAuthFailure(url, res.status);
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export const api = {
  authMe: () => jsonRequest<AuthState>('/api/auth/me'),

  authSetup: (payload: { email: string; password: string }) =>
    jsonRequest<AuthState>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  authLogin: (payload: { email: string; password: string }) =>
    jsonRequest<AuthState>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  authLogout: () =>
    jsonRequest<AuthState>('/api/auth/logout', {
      method: 'POST',
    }),

  bootstrap: () => jsonRequest<BootstrapPayload>('/api/bootstrap'),

  uploadPdfs: (
    files: File[],
    options: { folderId?: string | null; allowDuplicate?: boolean },
    onProgress?: (percent: number) => void
  ): Promise<{
    uploaded: PdfDocumentMeta[];
    duplicates: Array<{
      filename: string;
      sizeBytes: number;
      existingDoc: PdfDocumentMeta;
    }>;
    rejected: Array<{ filename: string; reason: string }>;
    stats: DashboardStats;
  }> => {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      for (const file of files) {
        formData.append('files', file);
      }
      if (options.folderId) {
        formData.append('folderId', options.folderId);
      }
      if (options.allowDuplicate) {
        formData.append('allowDuplicate', 'true');
      }

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/documents/upload');
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-Requested-With', 'FolioIQ');
      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      });
      xhr.addEventListener('load', () => {
        let data;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          reject(new ApiError('Invalid server response during upload.', xhr.status));
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          handleAuthFailure('/api/documents/upload', xhr.status);
          reject(new ApiError(data?.error || `Upload failed (${xhr.status})`, xhr.status));
        }
      });
      xhr.addEventListener('error', () => {
        reject(new Error('Network error while uploading PDF files.'));
      });
      xhr.send(formData);
    });
  },

  getDocument: (id: string, includePages = false) =>
    jsonRequest<{ document: PdfDocumentMeta; pages?: PageChunk[] }>(
      `/api/documents/${encodeURIComponent(id)}${includePages ? '?includePages=true' : ''}`
    ),

  getDocumentPages: (id: string) =>
    jsonRequest<{ pages: PageChunk[] }>(`/api/documents/${encodeURIComponent(id)}/pages`),

  updateDocument: (
    id: string,
    patch: {
      displayTitle?: string;
      folderId?: string | null;
      subject?: string;
      topics?: string[];
      markViewed?: boolean;
      lastReadPage?: number;
      markReadPage?: number;
      chapterProgress?: Record<string, number>;
    }
  ) =>
    jsonRequest<{ document: PdfDocumentMeta; stats: DashboardStats }>(
      `/api/documents/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  reindexDocument: (id: string) =>
    jsonRequest<{ document: PdfDocumentMeta; stats: DashboardStats }>(
      `/api/documents/${encodeURIComponent(id)}/reindex`,
      { method: 'POST' }
    ),

  deleteDocument: (id: string) =>
    jsonRequest<{ deleted: string; stats: DashboardStats }>(
      `/api/documents/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  createFolder: (payload: { name: string; color?: string; description?: string }) =>
    jsonRequest<{ folder: FolderItem; stats: DashboardStats }>('/api/folders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateFolder: (
    id: string,
    payload: { name?: string; color?: string; description?: string }
  ) =>
    jsonRequest<{ folder: FolderItem }>(`/api/folders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteFolder: (id: string) =>
    jsonRequest<{ deleted: string; stats: DashboardStats }>(
      `/api/folders/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  saveBookmark: (payload: { docId: string; pageNumber: number; note?: string }) =>
    jsonRequest<{ bookmark: BookmarkItem; stats: DashboardStats }>('/api/bookmarks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateBookmark: (id: string, note: string) =>
    jsonRequest<{ bookmark: BookmarkItem }>(`/api/bookmarks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ note }),
    }),

  deleteBookmark: (id: string) =>
    jsonRequest<{ deleted: string; stats: DashboardStats }>(
      `/api/bookmarks/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  search: (payload: { query: string; folderId?: string; subject?: string }) =>
    jsonRequest<{
      query: string;
      results: SearchResult[];
      aiReranked: boolean;
      aiError?: string;
      stats: DashboardStats;
    }>('/api/search', { method: 'POST', body: JSON.stringify(payload) }),

  extractQuestions: (payload: {
    docId?: string;
    scope: 'entire' | 'chapter' | 'subject' | 'topic' | 'pageRange';
    chapter?: string;
    subject?: string;
    topic?: string;
    pageStart?: number;
    pageEnd?: number;
    mode:
      | 'important'
      | 'extract-all'
      | 'repeated'
      | 'exam-oriented'
      | 'generate'
      | 'with-answers';
    customQuery?: string;
    count?: number;
  }) =>
    jsonRequest<{
      questions: ExtractedQuestion[];
      allQuestions?: ExtractedQuestion[];
      message?: string;
      stats: DashboardStats;
    }>('/api/questions/extract', { method: 'POST', body: JSON.stringify(payload) }),

  deleteQuestion: (id: string) =>
    jsonRequest<{ deleted: string; stats: DashboardStats }>(
      `/api/questions/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  clearQuestions: () =>
    jsonRequest<{ cleared: boolean; stats: DashboardStats }>('/api/questions/clear', {
      method: 'POST',
    }),

  sendChatMessage: (payload: {
    message: string;
    threadId?: string;
    docIds?: string[];
    mode?: TutorMode;
    depth?: ExplanationDepth;
  }) =>
    jsonRequest<{
      thread: ChatThread;
      userMessage: ChatMessage;
      assistantMessage: ChatMessage;
    }>('/api/chat', { method: 'POST', body: JSON.stringify(payload) }),

  deleteChatThread: (threadId: string) =>
    jsonRequest<{ deleted: string }>(`/api/chat/${encodeURIComponent(threadId)}`, {
      method: 'DELETE',
    }),

  // --- Flashcards ---
  getFlashcards: (params?: { dueOnly?: boolean; subject?: string; docId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.dueOnly) qs.set('dueOnly', 'true');
    if (params?.subject && params.subject !== 'all') qs.set('subject', params.subject);
    if (params?.docId && params.docId !== 'all') qs.set('docId', params.docId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return jsonRequest<{ flashcards: Flashcard[]; stats: DashboardStats }>(
      `/api/flashcards${suffix}`
    );
  },

  createFlashcards: (
    cards: Array<{
      front: string;
      back: string;
      sourceDocId: string;
      sourceDocTitle?: string;
      pageNumber: number;
      subject?: string;
      topic?: string;
      chapter?: string;
      sourceAnswer?: string | null;
      isAiGenerated?: boolean;
    }>
  ) =>
    jsonRequest<{ created: Flashcard[]; flashcards: Flashcard[]; stats: DashboardStats }>(
      '/api/flashcards',
      { method: 'POST', body: JSON.stringify({ cards }) }
    ),

  generateFlashcards: (payload: {
    docId?: string;
    scope: 'entire' | 'chapter' | 'subject' | 'topic' | 'pageRange';
    chapter?: string;
    subject?: string;
    topic?: string;
    pageStart?: number;
    pageEnd?: number;
    count?: number;
    customQuery?: string;
  }) =>
    jsonRequest<{
      created: Flashcard[];
      flashcards: Flashcard[];
      message?: string;
      stats: DashboardStats;
    }>('/api/flashcards/generate', { method: 'POST', body: JSON.stringify(payload) }),

  reviewFlashcard: (id: string, rating: FlashcardRating) =>
    jsonRequest<{ flashcard: Flashcard; stats: DashboardStats }>(
      `/api/flashcards/${encodeURIComponent(id)}/review`,
      { method: 'POST', body: JSON.stringify({ rating }) }
    ),

  deleteFlashcard: (id: string) =>
    jsonRequest<{ deleted: string; stats: DashboardStats }>(
      `/api/flashcards/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  // --- Quizzes ---
  generateQuiz: (payload: {
    docId?: string;
    scope: 'entire' | 'chapter' | 'subject' | 'topic' | 'pageRange';
    chapter?: string;
    subject?: string;
    topic?: string;
    pageStart?: number;
    pageEnd?: number;
    count?: number;
    difficulty?: QuizDifficulty | 'Mixed';
    types?: QuizQuestionType[];
    customQuery?: string;
  }) =>
    jsonRequest<{
      title: string;
      questions: QuizQuestion[];
      docIds: string[];
      topic?: string;
      message?: string;
    }>('/api/quizzes/generate', { method: 'POST', body: JSON.stringify(payload) }),

  gradeShortAnswer: (payload: {
    prompt: string;
    modelAnswer: string;
    userAnswer: string;
    sourceDocTitle?: string;
    pageNumber?: number;
  }) =>
    jsonRequest<{
      score: number;
      isCorrect: boolean;
      feedback: string;
      missingPoints: string[];
    }>('/api/quizzes/grade-short-answer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getQuizAttempts: () =>
    jsonRequest<{ attempts: QuizAttempt[]; stats: DashboardStats }>('/api/quizzes/attempts'),

  saveQuizAttempt: (payload: Omit<QuizAttempt, 'id' | 'createdAt'>) =>
    jsonRequest<{ attempt: QuizAttempt; attempts: QuizAttempt[]; stats: DashboardStats }>(
      '/api/quizzes/attempts',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // --- Annotations (Highlights & Notes) ---
  getAnnotations: (docId?: string) =>
    jsonRequest<{ annotations: PdfAnnotation[] }>(
      `/api/annotations${docId ? `?docId=${encodeURIComponent(docId)}` : ''}`
    ),

  createAnnotation: (payload: {
    docId: string;
    pageNumber: number;
    quote: string;
    note?: string;
    color?: AnnotationColor;
  }) =>
    jsonRequest<{ annotation: PdfAnnotation }>('/api/annotations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAnnotation: (id: string, patch: { note?: string; color?: AnnotationColor }) =>
    jsonRequest<{ annotation: PdfAnnotation }>(
      `/api/annotations/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  deleteAnnotation: (id: string) =>
    jsonRequest<{ deleted: string }>(`/api/annotations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // --- Study Sessions (Focus Timer & Streaks) ---
  getStudySessions: () =>
    jsonRequest<{ studySessions: StudySession[]; stats: DashboardStats }>(
      '/api/study-sessions'
    ),

  logStudySession: (payload: {
    durationMinutes: number;
    mode: StudySession['mode'];
    docId?: string;
    topic?: string;
    completedAt?: string;
  }) =>
    jsonRequest<{ session: StudySession; stats: DashboardStats }>('/api/study-sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSettings: (patch: Partial<AppSettings>) =>
    jsonRequest<{ settings: AppSettings; stats: DashboardStats }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  clearSearchHistory: () =>
    jsonRequest<{ cleared: boolean; stats: DashboardStats }>('/api/search-history', {
      method: 'DELETE',
    }),

  clearRecent: () =>
    jsonRequest<{ cleared: boolean }>('/api/recent/clear', { method: 'POST' }),

  resetLibrary: () =>
    jsonRequest<BootstrapPayload>('/api/reset-library', { method: 'POST' }),
};
