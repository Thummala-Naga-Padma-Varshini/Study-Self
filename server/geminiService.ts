import { GoogleGenAI } from '@google/genai';
import type {
  ChapterInfo,
  ChatMessage,
  ChatReference,
  ExplanationDepth,
  PageChunk,
  PdfDocumentMeta,
  QuestionImportance,
  QuestionKind,
  QuizDifficulty,
  QuizQuestionType,
  TutorMode,
} from '../src/types.ts';

const MODEL = 'gemini-helium';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return 'Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.';
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return 'Gemini API rate limit reached. Please wait briefly and try again.';
  }
  return msg;
}

function parseJsonSafe<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

export interface DocumentMetadataAnalysis {
  displayTitle: string;
  subject: string;
  summary: string;
  topics: string[];
  keywords: string[];
  chapters: ChapterInfo[];
}

export async function transcribePdfWithGemini(
  base64Pdf: string,
  filename: string
): Promise<PageChunk[]> {
  const ai = getAiClient();
  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction:
        'You transcribe PDF documents page by page accurately. Return strict JSON array of pages preserving exact page numbers starting at 1. Do not invent content not visible in the document.',
      input: [
        {
          type: 'document',
          mime_type: 'application/pdf',
          data: base64Pdf,
        },
        {
          type: 'text',
          text: `Extract readable text from "${filename}" page by page. Include every page with its 1-based pageNumber and extracted text.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              pageNumber: { type: 'integer' },
              text: { type: 'string' },
            },
            required: ['pageNumber', 'text'],
          },
        },
      },
    });

    const parsed = parseJsonSafe<Array<{ pageNumber: number; text: string }>>(
      interaction.output_text,
      []
    );

    return parsed
      .filter((p) => p && typeof p.text === 'string' && p.text.trim().length > 0)
      .map((p, idx) => {
        const cleanText = p.text.trim();
        return {
          pageNumber: Number.isInteger(p.pageNumber) && p.pageNumber > 0 ? p.pageNumber : idx + 1,
          text: cleanText,
          wordCount: cleanText.split(/\s+/).filter(Boolean).length,
        };
      });
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export async function analyzeDocumentMetadata(
  filename: string,
  pages: PageChunk[]
): Promise<DocumentMetadataAnalysis> {
  const ai = getAiClient();
  const totalPages = pages.length || 1;

  // Sample pages evenly so large PDFs stay well within prompt limits
  const maxSampleChars = 28000;
  let sampleText = '';
  const sampleIndices = new Set<number>();

  // Always include first 5 pages (table of contents, title, intro)
  for (let i = 0; i < Math.min(5, pages.length); i++) sampleIndices.add(i);
  // Sample evenly across the rest
  if (pages.length > 5) {
    const step = Math.max(1, Math.floor(pages.length / 18));
    for (let i = 5; i < pages.length; i += step) sampleIndices.add(i);
    sampleIndices.add(pages.length - 1);
  }

  for (const idx of Array.from(sampleIndices).sort((a, b) => a - b)) {
    const p = pages[idx];
    const snippet = p.text.slice(0, 1400).trim();
    if (!snippet) continue;
    const block = `\n--- PAGE ${p.pageNumber} ---\n${snippet}\n`;
    if (sampleText.length + block.length > maxSampleChars) break;
    sampleText += block;
  }

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction:
        'You analyze student study PDFs and extract structured metadata strictly grounded in the provided pages. Never fabricate chapters or topics not supported by the text. Keep displayTitle clean and readable (without file extensions or underscores).',
      input: `Filename: ${filename}\nTotal pages: ${totalPages}\n\nExtracted sample content:\n${sampleText}\n\nIdentify:\n1. Clean document title (displayTitle)\n2. Primary subject (e.g., P & S, DBMS, OS, SE, MEFA)\n3. Concise 2-sentence summary grounded in the content\n4. Up to 10 key study topics actually covered\n5. Up to 18 searchable keywords/terms\n6. Chapters or major sections with accurate startPage and endPage (1 to ${totalPages}). If the document has no explicit chapters, group logical sections.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            displayTitle: { type: 'string' },
            subject: { type: 'string' },
            summary: { type: 'string' },
            topics: { type: 'array', items: { type: 'string' } },
            keywords: { type: 'array', items: { type: 'string' } },
            chapters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  startPage: { type: 'integer' },
                  endPage: { type: 'integer' },
                  summary: { type: 'string' },
                },
                required: ['title', 'startPage', 'endPage'],
              },
            },
          },
          required: ['displayTitle', 'subject', 'summary', 'topics', 'keywords', 'chapters'],
        },
      },
    });

    const fallbackTitle = filename
      .replace(/\.pdf$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();

    const parsed = parseJsonSafe<Partial<DocumentMetadataAnalysis>>(interaction.output_text, {});
    const chapters = Array.isArray(parsed.chapters)
      ? parsed.chapters
          .filter((c) => c && typeof c.title === 'string' && c.title.trim())
          .map((c) => ({
            title: c.title.trim(),
            startPage: Math.max(1, Math.min(totalPages, Number(c.startPage) || 1)),
            endPage: Math.max(
              Math.max(1, Math.min(totalPages, Number(c.startPage) || 1)),
              Math.min(totalPages, Number(c.endPage) || totalPages)
            ),
            summary: typeof c.summary === 'string' ? c.summary.trim() : undefined,
          }))
      : [];

    return {
      displayTitle:
        typeof parsed.displayTitle === 'string' && parsed.displayTitle.trim()
          ? parsed.displayTitle.trim()
          : fallbackTitle || filename,
      subject:
        typeof parsed.subject === 'string' && parsed.subject.trim()
          ? parsed.subject.trim()
          : 'General Studies',
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim()
          : 'Indexed PDF document ready for AI search and study.',
      topics: Array.isArray(parsed.topics)
        ? parsed.topics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 12)
        : [],
      keywords: Array.isArray(parsed.keywords)
        ? parsed.keywords
            .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
            .slice(0, 20)
        : [],
      chapters:
        chapters.length > 0
          ? chapters
          : [
              {
                title: 'Full Document',
                startPage: 1,
                endPage: totalPages,
              },
            ],
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface SearchCandidate {
  docId: string;
  docTitle: string;
  filename: string;
  subject: string;
  folderId: string | null;
  chapter: string;
  topic: string;
  pageNumber: number;
  preview: string;
  lexicalScore: number;
  matchedTerms: string[];
}

export interface RankedSearchResult {
  docId: string;
  pageNumber: number;
  relevanceScore: number;
  matchReason: string;
  topic: string;
  chapter: string;
}

export async function rerankSearchResults(
  query: string,
  candidates: SearchCandidate[]
): Promise<RankedSearchResult[]> {
  if (candidates.length === 0) return [];
  const ai = getAiClient();

  const compactCandidates = candidates.slice(0, 18).map((c, idx) => ({
    idx,
    docId: c.docId,
    title: c.docTitle,
    subject: c.subject,
    chapter: c.chapter,
    topic: c.topic,
    pageNumber: c.pageNumber,
    preview: c.preview.slice(0, 520),
    lexicalScore: c.lexicalScore,
  }));

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction:
        'You rank PDF search candidates against a student query. Only return indices that genuinely match the query (semantic or keyword). Never fabricate page numbers or documents.',
      input: `Student query: "${query}"\n\nCandidates:\n${JSON.stringify(compactCandidates, null, 2)}\n\nReturn the best matching candidates sorted by relevanceScore (0 to 100 integer). For each match, give a concise 1-sentence matchReason explaining why that page matches, and refine chapter/topic labels based on the preview if appropriate.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              idx: { type: 'integer' },
              relevanceScore: { type: 'integer' },
              matchReason: { type: 'string' },
              chapter: { type: 'string' },
              topic: { type: 'string' },
            },
            required: ['idx', 'relevanceScore', 'matchReason'],
          },
        },
      },
    });

    const parsed = parseJsonSafe<
      Array<{
        idx: number;
        relevanceScore: number;
        matchReason: string;
        chapter?: string;
        topic?: string;
      }>
    >(interaction.output_text, []);

    const results: RankedSearchResult[] = [];
    const seen = new Set<number>();

    for (const item of parsed) {
      if (
        typeof item.idx !== 'number' ||
        item.idx < 0 ||
        item.idx >= compactCandidates.length ||
        seen.has(item.idx)
      ) {
        continue;
      }
      const cand = compactCandidates[item.idx];
      const score = Math.max(0, Math.min(100, Math.round(Number(item.relevanceScore) || 0)));
      if (score < 20) continue;
      seen.add(item.idx);
      results.push({
        docId: cand.docId,
        pageNumber: cand.pageNumber,
        relevanceScore: score,
        matchReason: item.matchReason?.trim() || 'Matches your search terms.',
        topic: item.topic?.trim() || cand.topic,
        chapter: item.chapter?.trim() || cand.chapter,
      });
    }

    return results.sort((a, b) => b.relevanceScore - a.relevanceScore);
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface QuestionExtractionItem {
  questionText: string;
  sourceDocId: string;
  sourceDocTitle: string;
  pageNumber: number;
  chapter: string;
  topic: string;
  subject: string;
  sourceAnswer: string | null;
  aiExplanation: string;
  importance: QuestionImportance;
  importanceReason: string;
  kind: QuestionKind;
}

export async function extractQuestionsWithGemini(params: {
  mode: string;
  scopeDescription: string;
  customQuery?: string;
  maxCount: number;
  excerpts: Array<{
    docId: string;
    docTitle: string;
    subject: string;
    chapter: string;
    pageNumber: number;
    text: string;
  }>;
}): Promise<QuestionExtractionItem[]> {
  const ai = getAiClient();

  if (params.excerpts.length === 0) {
    return [];
  }

  let contextBlock = '';
  for (const ex of params.excerpts) {
    const chunk = `\n[SOURCE docId="${ex.docId}" title="${ex.docTitle}" subject="${ex.subject}" chapter="${ex.chapter}" page=${ex.pageNumber}]\n${ex.text.slice(0, 2200)}\n`;
    if (contextBlock.length + chunk.length > 34000) break;
    contextBlock += chunk;
  }

  const modeInstructions: Record<string, string> = {
    important: 'Identify the most important exam-relevant questions or testable concepts from these pages.',
    'extract-all': 'Extract all actual questions explicitly printed in the provided pages, keeping exact wording where possible.',
    repeated: 'Identify questions or concepts that appear repeatedly or are emphasized as frequently asked / high-yield across the provided pages.',
    'exam-oriented': 'Focus strictly on exam-oriented conceptual, analytical, and factual questions derived from the provided pages.',
    generate: 'Generate high-quality important study questions strictly grounded in facts stated inside these pages.',
    'with-answers': 'Extract or formulate important questions from these pages along with verified source answers (if present) and clear AI explanations.',
  };

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction: `You are an academic exam-prep extractor.
STRICT GROUNDING RULES:
- Use ONLY information present in the provided SOURCE excerpts. Never invent facts, dates, or statistics and attribute them to the PDF.
- For "sourceAnswer": ONLY populate if the answer is explicitly written in the source PDF excerpt! Otherwise set sourceAnswer to "".
- For "aiExplanation": Provide a clear, concise student-friendly explanation (this is ALWAYS clearly labelled as AI-generated in the UI).
- Always copy the EXACT docId, sourceDocTitle, and pageNumber from the SOURCE header where the question comes from.
- For "kind": use "extracted" if printed verbatim in the PDF, "repeated" if emphasized/recurring, "exam-oriented" if distilled for exam focus, or "generated" if newly authored from source facts.`,
      input: `Task mode: ${params.mode} — ${modeInstructions[params.mode] || modeInstructions.important}
Scope: ${params.scopeDescription}
${params.customQuery ? `Specific student request: ${params.customQuery}` : ''}
Maximum questions to return: ${params.maxCount}

Source PDF excerpts:
${contextBlock}

Return a JSON array of structured questions grounded in the excerpts above. If the requested topic or chapter has no matching content in the excerpts, return an empty array [].`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              questionText: { type: 'string' },
              sourceDocId: { type: 'string' },
              sourceDocTitle: { type: 'string' },
              pageNumber: { type: 'integer' },
              chapter: { type: 'string' },
              topic: { type: 'string' },
              subject: { type: 'string' },
              sourceAnswer: { type: 'string' },
              aiExplanation: { type: 'string' },
              importance: { type: 'string', enum: ['High', 'Medium', 'Low'] },
              importanceReason: { type: 'string' },
              kind: {
                type: 'string',
                enum: ['extracted', 'repeated', 'exam-oriented', 'generated'],
              },
            },
            required: [
              'questionText',
              'sourceDocId',
              'sourceDocTitle',
              'pageNumber',
              'chapter',
              'topic',
              'subject',
              'sourceAnswer',
              'aiExplanation',
              'importance',
              'importanceReason',
              'kind',
            ],
          },
        },
      },
    });

    const parsed = parseJsonSafe<Array<Record<string, unknown>>>(interaction.output_text, []);
    const validDocIds = new Map(params.excerpts.map((e) => [e.docId, e]));

    return parsed
      .filter((item) => {
        const q = typeof item.questionText === 'string' ? item.questionText.trim() : '';
        return q.length > 5 && typeof item.sourceDocId === 'string' && validDocIds.has(item.sourceDocId);
      })
      .slice(0, params.maxCount)
      .map((item) => {
        const ref = validDocIds.get(String(item.sourceDocId))!;
        const sourceAns =
          typeof item.sourceAnswer === 'string' && item.sourceAnswer.trim().length > 0
            ? item.sourceAnswer.trim()
            : null;
        const imp =
          item.importance === 'High' || item.importance === 'Medium' || item.importance === 'Low'
            ? item.importance
            : 'Medium';
        const kind: QuestionKind =
          item.kind === 'extracted' ||
          item.kind === 'repeated' ||
          item.kind === 'exam-oriented' ||
          item.kind === 'generated'
            ? item.kind
            : 'exam-oriented';

        return {
          questionText: String(item.questionText).trim(),
          sourceDocId: ref.docId,
          sourceDocTitle: ref.docTitle,
          pageNumber: Math.max(1, Number(item.pageNumber) || ref.pageNumber),
          chapter:
            typeof item.chapter === 'string' && item.chapter.trim()
              ? item.chapter.trim()
              : ref.chapter,
          topic:
            typeof item.topic === 'string' && item.topic.trim()
              ? item.topic.trim()
              : ref.subject,
          subject:
            typeof item.subject === 'string' && item.subject.trim()
              ? item.subject.trim()
              : ref.subject,
          sourceAnswer: sourceAns,
          aiExplanation:
            typeof item.aiExplanation === 'string' && item.aiExplanation.trim()
              ? item.aiExplanation.trim()
              : 'Explanation could not be generated for this item.',
          importance: imp,
          importanceReason:
            typeof item.importanceReason === 'string' && item.importanceReason.trim()
              ? item.importanceReason.trim()
              : 'Relevant concept covered in the selected pages.',
          kind,
        };
      });
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface AssistantReply {
  answer: string;
  references: ChatReference[];
  foundInDocs: boolean;
}

export async function chatWithDocumentsGemini(params: {
  question: string;
  history: ChatMessage[];
  availableDocs: PdfDocumentMeta[];
  retrievedExcerpts: Array<{
    docId: string;
    docTitle: string;
    pageNumber: number;
    chapter: string;
    text: string;
  }>;
  mode?: TutorMode;
  depth?: ExplanationDepth;
}): Promise<AssistantReply> {
  const ai = getAiClient();

  let excerptBlock = '';
  for (const ex of params.retrievedExcerpts) {
    const chunk = `\n[DOC docId="${ex.docId}" title="${ex.docTitle}" chapter="${ex.chapter}" page=${ex.pageNumber}]\n${ex.text.slice(0, 2000)}\n`;
    if (excerptBlock.length + chunk.length > 34000) break;
    excerptBlock += chunk;
  }

  const recentHistory = params.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Assistant'}: ${m.content.slice(0, 700)}`)
    .join('\n');

  const docCatalog = params.availableDocs
    .map((d) => `- "${d.displayTitle}" (docId: ${d.id}, subject: ${d.subject}, pages: ${d.pageCount})`)
    .join('\n');

  const mode = params.mode === 'socratic' ? 'socratic' : 'direct';
  const depth =
    params.depth === 'eli5' || params.depth === 'deep' ? params.depth : 'exam';

  const modeInstruction =
    mode === 'socratic'
      ? `SOCRATIC TUTOR MODE (active):
- Do NOT immediately spoil the complete final answer on the first turn of a question unless the student already gave a correct attempt or explicitly says "reveal the answer".
- Instead, give a concise, grounded hint pointing to the relevant concept from the PDFs, followed by 1–2 focused guiding questions that lead the student to reason out the answer themselves.
- Still cite **(Document Title, p. X)** for any clue or concept referenced from the PDFs.`
      : `DIRECT TUTOR MODE (active):
- Give a clear, complete, accurate answer grounded in the uploaded PDFs.`;

  const depthInstruction =
    depth === 'eli5'
      ? `EXPLANATION DEPTH — Simple (ELI5):
- Use plain everyday language, intuitive analogies, short sentences, and avoid unexplained jargon while remaining factually faithful to the PDFs.`
      : depth === 'deep'
      ? `EXPLANATION DEPTH — Deep Dive:
- Provide rigorous conceptual depth, edge cases, derivations/mechanisms, tradeoffs, and connections across excerpts supported by the PDFs.`
      : `EXPLANATION DEPTH — Exam-Ready:
- Structure crisply for exam revision: key definitions, bulleted high-yield points, exact formulas/rules if present, and quick comparison tables when helpful.`;

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction: `You are FolioIQ Study Assistant, an accurate document intelligence tutor.
STRICT GROUNDING RULES:
1. Answer ONLY using the provided uploaded PDF excerpts.
2. Always include inline source references like **(Document Title, p. X)** for verification whenever making a factual claim.
3. If the answer is NOT present in the provided uploaded document excerpts, set "foundInDocs": false and clearly state in "answer" that the information could not be found in the uploaded documents. Never fabricate or extrapolate facts as if they came from the PDFs.
4. Use clean Markdown formatting (headings, bullet lists, tables for comparisons, numbered MCQs, clear formula blocks) suitable for focused student revision.
5. In "references", return only real docId/docTitle/pageNumber pairs copied verbatim from the provided DOC headers that support your answer.

${modeInstruction}

${depthInstruction}`,
      input: `Selected documents:\n${docCatalog || '(None)'}\n\n${
        recentHistory ? `Recent conversation:\n${recentHistory}\n\n` : ''
      }Relevant PDF excerpts:\n${excerptBlock || '(No matching text found in uploaded PDFs)'}\n\nStudent request: ${params.question}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            answer: { type: 'string' },
            foundInDocs: { type: 'boolean' },
            references: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  docId: { type: 'string' },
                  docTitle: { type: 'string' },
                  pageNumber: { type: 'integer' },
                  excerpt: { type: 'string' },
                },
                required: ['docId', 'docTitle', 'pageNumber'],
              },
            },
          },
          required: ['answer', 'foundInDocs', 'references'],
        },
      },
    });

    const parsed = parseJsonSafe<Partial<AssistantReply>>(interaction.output_text, {});
    const validDocs = new Map(params.availableDocs.map((d) => [d.id, d]));

    const dedupedRefs: ChatReference[] = [];
    const seen = new Set<string>();
    for (const ref of Array.isArray(parsed.references) ? parsed.references : []) {
      if (!ref || typeof ref.docId !== 'string' || !validDocs.has(ref.docId)) continue;
      const docMeta = validDocs.get(ref.docId)!;
      const pageNum = Math.max(1, Math.min(docMeta.pageCount || 9999, Number(ref.pageNumber) || 1));
      const key = `${docMeta.id}:${pageNum}`;
      if (seen.has(key)) continue;
      seen.add(key);
      dedupedRefs.push({
        docId: docMeta.id,
        docTitle: docMeta.displayTitle,
        pageNumber: pageNum,
        excerpt: typeof ref.excerpt === 'string' ? ref.excerpt.slice(0, 220) : undefined,
      });
    }

    return {
      answer:
        typeof parsed.answer === 'string' && parsed.answer.trim()
          ? parsed.answer.trim()
          : 'I could not find relevant information in your uploaded documents.',
      foundInDocs: Boolean(parsed.foundInDocs),
      references: dedupedRefs.slice(0, 8),
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface GeneratedFlashcardItem {
  front: string;
  back: string;
  sourceAnswer: string | null;
  sourceDocId: string;
  sourceDocTitle: string;
  pageNumber: number;
  subject: string;
  topic: string;
  chapter: string;
}

export async function generateFlashcardsWithGemini(params: {
  scopeDescription: string;
  customQuery?: string;
  maxCount: number;
  excerpts: Array<{
    docId: string;
    docTitle: string;
    subject: string;
    chapter: string;
    pageNumber: number;
    text: string;
  }>;
}): Promise<GeneratedFlashcardItem[]> {
  const ai = getAiClient();
  if (params.excerpts.length === 0) return [];

  let contextBlock = '';
  for (const ex of params.excerpts) {
    const chunk = `\n[SOURCE docId="${ex.docId}" title="${ex.docTitle}" subject="${ex.subject}" chapter="${ex.chapter}" page=${ex.pageNumber}]\n${ex.text.slice(0, 2200)}\n`;
    if (contextBlock.length + chunk.length > 34000) break;
    contextBlock += chunk;
  }

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction: `You create high-yield active-recall flashcards strictly grounded in student PDF excerpts.
STRICT GROUNDING RULES:
- Use ONLY concepts, definitions, formulas, and facts present in the SOURCE excerpts.
- Keep "front" concise and question-focused (tests one atomic concept).
- Keep "back" crisp, memorable, and clearly structured for recall.
- Populate "sourceAnswer" ONLY if a verbatim definition/answer appears in the PDF excerpt; otherwise set "sourceAnswer" to "".
- Always copy the EXACT docId, sourceDocTitle, and pageNumber from the SOURCE header where the card comes from.`,
      input: `Scope: ${params.scopeDescription}
${params.customQuery ? `Focus request: ${params.customQuery}` : ''}
Maximum flashcards to return: ${params.maxCount}

Source PDF excerpts:
${contextBlock}

Return a JSON array of flashcards grounded in the excerpts above. Return [] if the excerpts lack usable content.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              front: { type: 'string' },
              back: { type: 'string' },
              sourceAnswer: { type: 'string' },
              sourceDocId: { type: 'string' },
              sourceDocTitle: { type: 'string' },
              pageNumber: { type: 'integer' },
              subject: { type: 'string' },
              topic: { type: 'string' },
              chapter: { type: 'string' },
            },
            required: [
              'front',
              'back',
              'sourceAnswer',
              'sourceDocId',
              'sourceDocTitle',
              'pageNumber',
              'subject',
              'topic',
              'chapter',
            ],
          },
        },
      },
    });

    const parsed = parseJsonSafe<Array<Record<string, unknown>>>(interaction.output_text, []);
    const validDocIds = new Map(params.excerpts.map((e) => [e.docId, e]));

    return parsed
      .filter((item) => {
        const front = typeof item.front === 'string' ? item.front.trim() : '';
        const back = typeof item.back === 'string' ? item.back.trim() : '';
        return (
          front.length > 3 &&
          back.length > 1 &&
          typeof item.sourceDocId === 'string' &&
          validDocIds.has(item.sourceDocId)
        );
      })
      .slice(0, params.maxCount)
      .map((item) => {
        const ref = validDocIds.get(String(item.sourceDocId))!;
        const sourceAns =
          typeof item.sourceAnswer === 'string' && item.sourceAnswer.trim().length > 0
            ? item.sourceAnswer.trim()
            : null;
        return {
          front: String(item.front).trim(),
          back: String(item.back).trim(),
          sourceAnswer: sourceAns,
          sourceDocId: ref.docId,
          sourceDocTitle: ref.docTitle,
          pageNumber: Math.max(1, Number(item.pageNumber) || ref.pageNumber),
          subject:
            typeof item.subject === 'string' && item.subject.trim()
              ? item.subject.trim()
              : ref.subject,
          topic:
            typeof item.topic === 'string' && item.topic.trim()
              ? item.topic.trim()
              : ref.subject,
          chapter:
            typeof item.chapter === 'string' && item.chapter.trim()
              ? item.chapter.trim()
              : ref.chapter,
        };
      });
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface GeneratedQuizQuestionItem {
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
}

export async function generateQuizWithGemini(params: {
  scopeDescription: string;
  customQuery?: string;
  maxCount: number;
  difficulty: QuizDifficulty | 'Mixed';
  types: QuizQuestionType[];
  excerpts: Array<{
    docId: string;
    docTitle: string;
    subject: string;
    chapter: string;
    pageNumber: number;
    text: string;
  }>;
}): Promise<GeneratedQuizQuestionItem[]> {
  const ai = getAiClient();
  if (params.excerpts.length === 0) return [];

  let contextBlock = '';
  for (const ex of params.excerpts) {
    const chunk = `\n[SOURCE docId="${ex.docId}" title="${ex.docTitle}" subject="${ex.subject}" chapter="${ex.chapter}" page=${ex.pageNumber}]\n${ex.text.slice(0, 2200)}\n`;
    if (contextBlock.length + chunk.length > 34000) break;
    contextBlock += chunk;
  }

  const allowedTypes = params.types.length > 0 ? params.types : (['mcq', 'true-false', 'short-answer'] as QuizQuestionType[]);

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction: `You create strictly PDF-grounded interactive quiz questions for students.
STRICT GROUNDING RULES:
- Every question, option, modelAnswer, and explanation must be grounded in the SOURCE excerpts. Never invent facts or page numbers.
- Copy EXACT docId, sourceDocTitle, and pageNumber from the SOURCE header.
- Allowed question types: ${allowedTypes.join(', ')}.
- For "mcq": provide 4 plausible options in "options" and set "correctOptionIndex" (0–3). Set "modelAnswer" to the exact correct option text.
- For "true-false": provide ["True", "False"] in "options" and set "correctOptionIndex" to 0 (True) or 1 (False). Set "modelAnswer" to "True" or "False".
- For "short-answer": set "options" to [] and "correctOptionIndex" to -1. Provide a crisp, complete "modelAnswer".
- Always write a clear student-friendly "explanation" referencing the source fact.`,
      input: `Scope: ${params.scopeDescription}
Difficulty: ${params.difficulty}
Allowed types: ${allowedTypes.join(', ')}
${params.customQuery ? `Focus request: ${params.customQuery}` : ''}
Number of questions: ${params.maxCount}

Source PDF excerpts:
${contextBlock}

Return a JSON array of quiz questions grounded strictly in the excerpts above. Return [] if there is insufficient content.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['mcq', 'true-false', 'short-answer'] },
              prompt: { type: 'string' },
              options: { type: 'array', items: { type: 'string' } },
              correctOptionIndex: { type: 'integer' },
              modelAnswer: { type: 'string' },
              explanation: { type: 'string' },
              sourceDocId: { type: 'string' },
              sourceDocTitle: { type: 'string' },
              pageNumber: { type: 'integer' },
              topic: { type: 'string' },
              chapter: { type: 'string' },
              difficulty: { type: 'string', enum: ['Easy', 'Medium', 'Hard'] },
            },
            required: [
              'type',
              'prompt',
              'options',
              'correctOptionIndex',
              'modelAnswer',
              'explanation',
              'sourceDocId',
              'sourceDocTitle',
              'pageNumber',
              'topic',
              'chapter',
              'difficulty',
            ],
          },
        },
      },
    });

    const parsed = parseJsonSafe<Array<Record<string, unknown>>>(interaction.output_text, []);
    const validDocIds = new Map(params.excerpts.map((e) => [e.docId, e]));

    const results: GeneratedQuizQuestionItem[] = [];
    for (const item of parsed) {
      if (results.length >= params.maxCount) break;
      const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : '';
      if (prompt.length < 6) continue;
      if (typeof item.sourceDocId !== 'string' || !validDocIds.has(item.sourceDocId)) continue;
      const ref = validDocIds.get(item.sourceDocId)!;

      const qType: QuizQuestionType =
        item.type === 'mcq' || item.type === 'true-false' || item.type === 'short-answer'
          ? item.type
          : allowedTypes[0];

      let options: string[] | undefined;
      let correctOptionIndex: number | undefined;
      let modelAnswer =
        typeof item.modelAnswer === 'string' ? item.modelAnswer.trim() : '';

      if (qType === 'mcq') {
        const rawOpts = Array.isArray(item.options)
          ? item.options
              .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
              .map((o) => o.trim())
              .slice(0, 4)
          : [];
        if (rawOpts.length < 2) continue;
        options = rawOpts;
        const idx = Number(item.correctOptionIndex);
        correctOptionIndex =
          Number.isInteger(idx) && idx >= 0 && idx < options.length ? idx : 0;
        if (!modelAnswer) modelAnswer = options[correctOptionIndex];
      } else if (qType === 'true-false') {
        options = ['True', 'False'];
        const idx = Number(item.correctOptionIndex);
        correctOptionIndex = idx === 1 ? 1 : 0;
        modelAnswer = options[correctOptionIndex];
      } else {
        options = undefined;
        correctOptionIndex = undefined;
        if (!modelAnswer) continue;
      }

      const difficulty: QuizDifficulty =
        item.difficulty === 'Easy' || item.difficulty === 'Medium' || item.difficulty === 'Hard'
          ? item.difficulty
          : 'Medium';

      results.push({
        type: qType,
        prompt,
        options,
        correctOptionIndex,
        modelAnswer,
        explanation:
          typeof item.explanation === 'string' && item.explanation.trim()
            ? item.explanation.trim()
            : modelAnswer,
        sourceDocId: ref.docId,
        sourceDocTitle: ref.docTitle,
        pageNumber: Math.max(1, Number(item.pageNumber) || ref.pageNumber),
        topic:
          typeof item.topic === 'string' && item.topic.trim()
            ? item.topic.trim()
            : ref.subject,
        chapter:
          typeof item.chapter === 'string' && item.chapter.trim()
            ? item.chapter.trim()
            : ref.chapter,
        difficulty,
      });
    }

    return results;
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface ShortAnswerGradeResult {
  score: number;
  isCorrect: boolean;
  feedback: string;
  missingPoints: string[];
}

export async function gradeShortAnswerWithGemini(params: {
  prompt: string;
  modelAnswer: string;
  userAnswer: string;
  sourceDocTitle?: string;
  pageNumber?: number;
}): Promise<ShortAnswerGradeResult> {
  const ai = getAiClient();

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction: `You grade a student's short-answer response fairly against the verified PDF-grounded model answer.
- Return "score" between 0.0 and 1.0 (use partial credit like 0.5 or 0.75 when conceptually close).
- Set "isCorrect": true if score >= 0.7.
- Write concise, encouraging, specific "feedback" explaining what was right and what was missed.
- List up to 4 concise "missingPoints" (empty array if answer is complete).`,
      input: `Question: ${params.prompt}
Source: ${params.sourceDocTitle ? `${params.sourceDocTitle}${params.pageNumber ? `, p. ${params.pageNumber}` : ''}` : 'Uploaded PDF'}
Model Answer: ${params.modelAnswer}
Student Answer: ${params.userAnswer}

Grade this response accurately.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            score: { type: 'number' },
            isCorrect: { type: 'boolean' },
            feedback: { type: 'string' },
            missingPoints: { type: 'array', items: { type: 'string' } },
          },
          required: ['score', 'isCorrect', 'feedback', 'missingPoints'],
        },
      },
    });

    const parsed = parseJsonSafe<Partial<ShortAnswerGradeResult>>(interaction.output_text, {});
    const rawScore = Number(parsed.score);
    const score = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(1, Number(rawScore.toFixed(2))))
      : 0;

    return {
      score,
      isCorrect: typeof parsed.isCorrect === 'boolean' ? parsed.isCorrect : score >= 0.7,
      feedback:
        typeof parsed.feedback === 'string' && parsed.feedback.trim()
          ? parsed.feedback.trim()
          : 'Graded against the source model answer.',
      missingPoints: Array.isArray(parsed.missingPoints)
        ? parsed.missingPoints
            .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
            .slice(0, 4)
        : [],
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface TopicSummaryResult {
  title: string;
  overview: string;
  keyPoints: string[];
  definitionsOrFormulas: Array<{ term: string; explanation: string; pageNumber: number }>;
  examTips: string[];
  references: ChatReference[];
  foundInDocs: boolean;
}

/**
 * Generates a structured, exam-ready summary for a document, chapter, topic,
 * or page range strictly grounded in the provided PDF excerpts.
 */
export async function summarizeWithGemini(params: {
  scopeDescription: string;
  depth?: ExplanationDepth;
  focusPrompt?: string;
  excerpts: Array<{
    docId: string;
    docTitle: string;
    subject: string;
    chapter: string;
    pageNumber: number;
    text: string;
  }>;
}): Promise<TopicSummaryResult> {
  const ai = getAiClient();
  if (params.excerpts.length === 0) {
    return {
      title: params.scopeDescription,
      overview: 'No readable content was found in the selected study material.',
      keyPoints: [],
      definitionsOrFormulas: [],
      examTips: [],
      references: [],
      foundInDocs: false,
    };
  }

  let contextBlock = '';
  for (const ex of params.excerpts) {
    const chunk = `\n[SOURCE docId="${ex.docId}" title="${ex.docTitle}" subject="${ex.subject}" chapter="${ex.chapter}" page=${ex.pageNumber}]\n${ex.text.slice(0, 2200)}\n`;
    if (contextBlock.length + chunk.length > 34000) break;
    contextBlock += chunk;
  }

  const depthInstruction: Record<string, string> = {
    simple: 'Write in clear, beginner-friendly language (ELI5 style) with intuitive takeaways.',
    'exam-ready': 'Write crisp, high-yield bullet points optimized for fast exam revision.',
    'deep-dive': 'Provide thorough conceptual depth, relationships between ideas, and edge cases.',
  };

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction: `You are FolioIQ Summary Engine for a shared student study shelf.
STRICT GROUNDING RULES:
- Use ONLY facts present in the provided SOURCE excerpts. Never invent facts, dates, or formulas.
- Copy exact docId, docTitle, and pageNumber from the SOURCE headers.
- If the excerpts do not contain relevant content, set foundInDocs to false.`,
      input: `Scope: ${params.scopeDescription}
Style: ${depthInstruction[params.depth || 'exam-ready'] || depthInstruction['exam-ready']}
${params.focusPrompt ? `Student focus: ${params.focusPrompt}` : ''}

Source PDF excerpts:
${contextBlock}

Return a structured JSON summary for focused student revision.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            overview: { type: 'string' },
            keyPoints: { type: 'array', items: { type: 'string' } },
            definitionsOrFormulas: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  term: { type: 'string' },
                  explanation: { type: 'string' },
                  pageNumber: { type: 'integer' },
                },
                required: ['term', 'explanation', 'pageNumber'],
              },
            },
            examTips: { type: 'array', items: { type: 'string' } },
            foundInDocs: { type: 'boolean' },
            references: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  docId: { type: 'string' },
                  docTitle: { type: 'string' },
                  pageNumber: { type: 'integer' },
                  excerpt: { type: 'string' },
                },
                required: ['docId', 'docTitle', 'pageNumber'],
              },
            },
          },
          required: ['title', 'overview', 'keyPoints', 'definitionsOrFormulas', 'examTips', 'foundInDocs', 'references'],
        },
      },
    });

    const parsed = parseJsonSafe<Partial<TopicSummaryResult>>(interaction.output_text, {});
    const validDocs = new Map(params.excerpts.map((e) => [e.docId, e]));

    const dedupedRefs: ChatReference[] = [];
    const seen = new Set<string>();
    for (const ref of Array.isArray(parsed.references) ? parsed.references : []) {
      if (!ref || typeof ref.docId !== 'string' || !validDocs.has(ref.docId)) continue;
      const meta = validDocs.get(ref.docId)!;
      const pageNumber = Math.max(1, Number(ref.pageNumber) || meta.pageNumber);
      const key = `${meta.docId}:${pageNumber}`;
      if (seen.has(key)) continue;
      seen.add(key);
      dedupedRefs.push({
        docId: meta.docId,
        docTitle: meta.docTitle,
        pageNumber,
        excerpt: typeof ref.excerpt === 'string' ? ref.excerpt.slice(0, 220) : undefined,
      });
    }

    return {
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : params.scopeDescription,
      overview: typeof parsed.overview === 'string' && parsed.overview.trim() ? parsed.overview.trim() : 'Summary generated from the selected PDF pages.',
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 12)
        : [],
      definitionsOrFormulas: Array.isArray(parsed.definitionsOrFormulas)
        ? parsed.definitionsOrFormulas
            .filter((d) => d && typeof d.term === 'string' && typeof d.explanation === 'string')
            .slice(0, 10)
            .map((d) => ({
              term: d.term.trim(),
              explanation: d.explanation.trim(),
              pageNumber: Math.max(1, Number(d.pageNumber) || 1),
            }))
        : [],
      examTips: Array.isArray(parsed.examTips)
        ? parsed.examTips.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 6)
        : [],
      references: dedupedRefs.slice(0, 10),
      foundInDocs: parsed.foundInDocs !== false,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface AnalyzedImportantTopic {
  topic: string;
  priority: QuestionImportance;
  reason: string;
  keySubpoints: string[];
  sourceDocId: string;
  sourceDocTitle: string;
  pages: number[];
}

/**
 * Analyzes uploaded PDF excerpts to rank the most important / high-yield study topics
 * with rationale, sub-points, and exact source page citations.
 */
export async function analyzeImportantTopicsWithGemini(params: {
  scopeDescription: string;
  maxTopics: number;
  excerpts: Array<{
    docId: string;
    docTitle: string;
    subject: string;
    chapter: string;
    pageNumber: number;
    text: string;
  }>;
}): Promise<AnalyzedImportantTopic[]> {
  const ai = getAiClient();
  if (params.excerpts.length === 0) return [];

  let contextBlock = '';
  for (const ex of params.excerpts) {
    const chunk = `\n[SOURCE docId="${ex.docId}" title="${ex.docTitle}" subject="${ex.subject}" chapter="${ex.chapter}" page=${ex.pageNumber}]\n${ex.text.slice(0, 2000)}\n`;
    if (contextBlock.length + chunk.length > 34000) break;
    contextBlock += chunk;
  }

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      store: false,
      system_instruction: `You are an academic curriculum analyst for a student study shelf.
STRICT GROUNDING RULES:
- Identify the most important, high-yield exam topics ONLY from the provided SOURCE excerpts.
- Prioritize topics based on emphasis, recurrence, definitions, theorems, or exam relevance in the text.
- Copy EXACT docId, sourceDocTitle, and page numbers from the SOURCE headers.`,
      input: `Scope: ${params.scopeDescription}
Maximum topics to return: ${params.maxTopics}

Source PDF excerpts:
${contextBlock}

Return a JSON array sorted by priority (High first, then Medium, then Low).`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              topic: { type: 'string' },
              priority: { type: 'string', enum: ['High', 'Medium', 'Low'] },
              reason: { type: 'string' },
              keySubpoints: { type: 'array', items: { type: 'string' } },
              sourceDocId: { type: 'string' },
              sourceDocTitle: { type: 'string' },
              pages: { type: 'array', items: { type: 'integer' } },
            },
            required: ['topic', 'priority', 'reason', 'keySubpoints', 'sourceDocId', 'sourceDocTitle', 'pages'],
          },
        },
      },
    });

    const parsed = parseJsonSafe<Array<Record<string, unknown>>>(interaction.output_text, []);
    const validDocs = new Map(params.excerpts.map((e) => [e.docId, e]));

    return parsed
      .filter(
        (item) =>
          item &&
          typeof item.topic === 'string' &&
          item.topic.trim().length > 0 &&
          typeof item.sourceDocId === 'string' &&
          validDocs.has(item.sourceDocId)
      )
      .slice(0, params.maxTopics)
      .map((item) => {
        const ref = validDocs.get(String(item.sourceDocId))!;
        const priority: QuestionImportance =
          item.priority === 'High' || item.priority === 'Medium' || item.priority === 'Low'
            ? item.priority
            : 'Medium';
        const pages = Array.isArray(item.pages)
          ? Array.from(
              new Set(
                item.pages
                  .map((p) => Number(p))
                  .filter((p) => Number.isInteger(p) && p >= 1)
              )
            ).slice(0, 8)
          : [ref.pageNumber];

        return {
          topic: String(item.topic).trim(),
          priority,
          reason:
            typeof item.reason === 'string' && item.reason.trim()
              ? item.reason.trim()
              : 'Frequently emphasized concept in the study material.',
          keySubpoints: Array.isArray(item.keySubpoints)
            ? item.keySubpoints
                .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
                .slice(0, 6)
            : [],
          sourceDocId: ref.docId,
          sourceDocTitle: ref.docTitle,
          pages: pages.length > 0 ? pages : [ref.pageNumber],
        };
      });
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

