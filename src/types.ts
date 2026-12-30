export type DocStatus = 'uploaded' | 'processing' | 'indexed' | 'failed';

export type NavSection =
  | 'dashboard'
  | 'library'
  | 'upload'
  | 'search'
  | 'questions'
  | 'flashcards'
  | 'quiz'
  | 'explorer'
  | 'bookmarks'
  | 'recent'
  | 'settings';

export type UserRole = 'admin' | 'student';

export type AuthState = {
  authenticated: boolean;
  role: UserRole;
  email?: string;
  needsSetup: boolean;
  envConfigured: boolean;
};

export type ChapterInfo = {
  title: string;
  startPage: number;
  endPage: number;
  summary?: string;
};

export type PageChunk = {
  pageNumber: number;
  text: string;
  wordCount: number;
};

export type PdfDocumentMeta = {
  id: string;
  filename: string;
  displayTitle: string;
  sizeBytes: number;
  sha256Hash: string;
  uploadedAt: string;
  lastViewedAt: string | null;
  folderId: string | null;
  status: DocStatus;
  statusError?: string;
  pageCount: number;
  subject: string;
  topics: string[];
  keywords: string[];
  chapters: ChapterInfo[];
  summary: string;
  totalWords: number;
  viewCount: number;
  extractionMethod?: 'text-layer' | 'gemini-ocr' | 'none';
  lastReadPage?: number;
  readPages?: number[];
  chapterProgress?: Record<string, number>;
};

export type FolderItem = {
  id: string;
  name: string;
  color: string;
  description: string;
  createdAt: string;
};

export type BookmarkItem = {
  id: string;
  docId: string;
  docTitle: string;
  pageNumber: number;
  note: string;
  snippet: string;
  createdAt: string;
};

export type QuestionImportance = 'High' | 'Medium' | 'Low';
export type QuestionKind =
  | 'extracted'
  | 'repeated'
  | 'exam-oriented'
  | 'generated';

export type ExtractedQuestion = {
  id: string;
  questionNumber: number;
  questionText: string;
  sourceDocId: string;
  sourceDocTitle: string;
  pageNumber: number;
  chapter: string;
  topic: string;
  subject: string;
  sourceAnswer: string | null;
  aiExplanation: string;
  isAiGeneratedExplanation: boolean;
  importance: QuestionImportance;
  importanceReason: string;
  kind: QuestionKind;
  createdAt: string;
};

export type FlashcardRating = 'again' | 'hard' | 'good' | 'easy';

export type Flashcard = {
  id: string;
  front: string;
  back: string;
  sourceDocId: string;
  sourceDocTitle: string;
  pageNumber: number;
  subject: string;
  topic: string;
  chapter: string;
  sourceAnswer?: string | null;
  isAiGenerated: boolean;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  dueAt: string;
  lastReviewedAt: string | null;
  createdAt: string;
  lastRating?: FlashcardRating | null;
  reviewCount?: number;
  lapseCount?: number;
};

export type QuizQuestionType = 'mcq' | 'true-false' | 'short-answer';
export type QuizDifficulty = 'Easy' | 'Medium' | 'Hard';
export type QuizMode = 'practice' | 'exam';

export type QuizQuestion = {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  modelAnswer: string;
  explanation: string;
  sourceDocId: string;
  sourceDocTitle: string;
  pageNumber: number;
  topic: string;
  chapter: string;
  difficulty: QuizDifficulty;
};

export type QuizAnswerRecord = {
  questionId: string;
  topic?: string;
  sourceDocId?: string;
  sourceDocTitle?: string;
  pageNumber?: number;
  userAnswer: string | number;
  isCorrect: boolean;
  score: number;
  aiFeedback?: string;
  missingPoints?: string[];
};

export type QuizAttempt = {
  id: string;
  title: string;
  mode: QuizMode;
  docIds: string[];
  topic?: string;
  questionCount: number;
  score: number;
  totalPoints: number;
  timeSpentSeconds: number;
  answers: QuizAnswerRecord[];
  createdAt: string;
};

export type AnnotationColor = 'sage' | 'amber' | 'sky' | 'lavender';

export type PdfAnnotation = {
  id: string;
  docId: string;
  docTitle: string;
  pageNumber: number;
  quote: string;
  note: string;
  color: AnnotationColor;
  createdAt: string;
  updatedAt: string;
};

export type StudySession = {
  id: string;
  durationMinutes: number;
  mode: 'focus' | 'break' | 'flashcards' | 'quiz' | 'reading';
  docId?: string;
  topic?: string;
  completedAt: string;
};

export type TutorMode = 'direct' | 'socratic';
export type ExplanationDepth = 'eli5' | 'exam' | 'deep';

export type SearchResult = {
  docId: string;
  docTitle: string;
  filename: string;
  subject: string;
  folderId: string | null;
  chapter: string;
  topic: string;
  pageNumber: number;
  preview: string;
  matchScore: number;
  matchReason: string;
  matchedTerms: string[];
};

export type SearchHistoryItem = {
  id: string;
  query: string;
  timestamp: string;
  resultCount: number;
  topTopics: string[];
};

export type ChatReference = {
  docId: string;
  docTitle: string;
  pageNumber: number;
  excerpt?: string;
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  references: ChatReference[];
  foundInDocs?: boolean;
  mode?: TutorMode;
  depth?: ExplanationDepth;
  createdAt: string;
};

export type ChatThread = {
  id: string;
  title: string;
  docIds: string[];
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
};

export type AppSettings = {
  studentName: string;
  targetExam: string;
  storageLimitMb: number;
  autoIndexOnUpload: boolean;
  defaultReaderMode: 'smart' | 'native';
  defaultZoom: number;
};

export type WeakTopicItem = {
  topic: string;
  subject: string;
  docId?: string;
  accuracy: number;
  missedCount: number;
  reason: string;
};

export type DashboardStats = {
  totalDocuments: number;
  indexedDocuments: number;
  processingDocuments: number;
  failedDocuments: number;
  totalPages: number;
  totalWords: number;
  storageUsedBytes: number;
  storageLimitBytes: number;
  totalBookmarks: number;
  totalQuestions: number;
  totalFolders: number;
  mostSearchedTopics: { topic: string; count: number }[];
  dueFlashcardsCount: number;
  totalFlashcards: number;
  quizAccuracy: number | null;
  totalQuizAttempts: number;
  studyStreakDays: number;
  todayStudyMinutes: number;
  weakTopics: WeakTopicItem[];
};

export type BootstrapPayload = {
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
  stats: DashboardStats;
};
