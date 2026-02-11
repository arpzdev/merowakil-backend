import { streamText } from 'ai';
import { getLLM } from './llm.js';
import { queryChroma, filterAndGroupChunks } from './chroma.js';
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  buildNoResultsResponse,
} from '../prompts/legal-template.js';
import type {
  ChatResponseMetadata,
  CaseSource,
  RetrievalResult,
} from '../types/index.js';

export interface RagStreamResult {
  /** Metadata about retrieved cases (available immediately after retrieval) */
  metadata: ChatResponseMetadata;
  /** Whether relevant results were found (false = "no results" response) */
  hasResults: boolean;
  /** Pre-built no-results text (only when hasResults is false) */
  noResultsText?: string;
  /** The full Vercel AI SDK result object (only when hasResults is true) */
  aiResult?: Awaited<ReturnType<typeof streamText>>;
}

/**
 * Execute the full RAG pipeline:
 * 1. Query ChromaDB for relevant case chunks
 * 2. Filter by similarity threshold
 * 3. Group chunks by case
 * 4. Build prompt with case context
 * 5. Stream LLM response
 *
 * If no relevant results are found, returns a pre-built "no results"
 * response without calling the LLM (saves cost and latency).
 */
export async function executeRagPipeline(
  userQuery: string,
  topK: number,
  threshold: number,
): Promise<RagStreamResult> {
  const startTime = Date.now();

  // Step 1 & 2: Query ChromaDB and filter
  const chunks = await queryChroma(userQuery, topK);
  const retrieval: RetrievalResult = filterAndGroupChunks(chunks, threshold);

  const queryTimeMs = Date.now() - startTime;

  // Build metadata
  const sources: CaseSource[] = retrieval.relevantCases.map((c) => ({
    caseId: c.caseId,
    sourceUrl: c.sourceUrl,
    decisionDateBs: c.decisionDateBs,
    decisionDateAd: c.decisionDateAd,
    distance: c.bestDistance,
  }));

  const metadata: ChatResponseMetadata = {
    caseIds: sources.map((s) => s.caseId),
    sources,
    totalChunksUsed: retrieval.totalChunksAfterFilter,
    queryTimeMs,
  };

  // Step 3: Handle no-results case (skip LLM entirely)
  if (!retrieval.hasRelevantResults) {
    return {
      metadata,
      hasResults: false,
      noResultsText: buildNoResultsResponse(userQuery),
    };
  }

  // Step 4: Build prompt with case context
  const userPrompt = buildUserPrompt(userQuery, retrieval.relevantCases);

  // Step 5: Stream LLM response
  const result = streamText({
    model: getLLM(),
    system: SYSTEM_PROMPT,
    prompt: userPrompt,
    temperature: 0.1, // Low temperature for factual legal responses
    maxOutputTokens: 4096,
  });

  return {
    metadata,
    hasResults: true,
    aiResult: result,
  };
}
