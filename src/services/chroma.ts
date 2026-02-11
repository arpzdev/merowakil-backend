import { ChromaClient, type Collection } from 'chromadb';
import { SentenceTransformersEmbeddingFunction } from '@chroma-core/sentence-transformer';
import { appConfig } from '../config/index.js';
import type {
  CaseChunk,
  CaseChunkMetadata,
  GroupedCase,
  RetrievalResult,
} from '../types/index.js';

let client: ChromaClient | null = null;
let collection: Collection | null = null;
let embedder: SentenceTransformersEmbeddingFunction | null = null;

/**
 * Parse CHROMA_URL into host and port for the v3 ChromaClient constructor.
 */
function parseChromaUrl(url: string): { host: string; port: number; ssl: boolean } {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : (parsed.protocol === 'https:' ? 443 : 80),
    ssl: parsed.protocol === 'https:',
  };
}

/**
 * Get or create the embedding function instance.
 */
export function getEmbeddingFunction(): SentenceTransformersEmbeddingFunction {
  if (!embedder) {
    embedder = new SentenceTransformersEmbeddingFunction({
      modelName: appConfig.EMBEDDING_MODEL,
      normalizeEmbeddings: true,
    });
  }
  return embedder;
}

/**
 * Get or create the ChromaDB client instance.
 */
export function getChromaClient(): ChromaClient {
  if (!client) {
    const { host, port, ssl } = parseChromaUrl(appConfig.CHROMA_URL);
    client = new ChromaClient({ host, port, ssl });
  }
  return client;
}

/**
 * Get the case law collection, caching it after first access.
 * Passes the embedding function so queryTexts works correctly.
 */
export async function getCollection(): Promise<Collection> {
  if (!collection) {
    const chromaClient = getChromaClient();
    collection = await chromaClient.getCollection({
      name: appConfig.CHROMA_COLLECTION,
      embeddingFunction: getEmbeddingFunction(),
    });
  }
  return collection;
}

/**
 * Extract case ID from query if it looks like a case number search.
 * Returns the case ID if detected, null otherwise.
 *
 * Patterns detected:
 *   - Just digits: "11146", "11000"
 *   - "case XXX" or "case number XXX": "case 11146", "case number 11000"
 *   - "decision no XXX" or "decision number XXX": "decision no 11146"
 */
function extractCaseId(query: string): string | null {
  const trimmed = query.trim().toLowerCase();

  // Pattern 1: Just digits (e.g., "11146")
  if (/^\d+$/.test(trimmed)) {
    return trimmed;
  }

  // Pattern 2: "case" or "case number" followed by digits
  const caseMatch = trimmed.match(/(?:^|\s)case\s+(?:number\s+)?(\d+)(?:\s|$)/i);
  if (caseMatch) {
    return caseMatch[1];
  }

  // Pattern 3: "decision no" or "decision number" followed by digits
  const decisionMatch = trimmed.match(
    /(?:^|\s)decision\s+(?:no\.?|number)\s+(\d+)(?:\s|$)/i,
  );
  if (decisionMatch) {
    return decisionMatch[1];
  }

  return null;
}

/**
 * Query ChromaDB for case chunks relevant to the user's query.
 *
 * For natural language queries, uses semantic search.
 * For case number patterns (e.g., "11146", "case 11146"), uses exact metadata lookup.
 */
export async function queryChroma(
  queryText: string,
  topK: number = appConfig.TOP_K,
): Promise<CaseChunk[]> {
  const col = await getCollection();

  // Check if this is a case number search
  const caseId = extractCaseId(queryText);
  if (caseId) {
    // Use metadata filter for exact case lookup
    const results = await col.get({
      where: { case_id: caseId },
      limit: topK,
      include: ['documents', 'metadatas'],
    });

    const chunks: CaseChunk[] = [];
    const ids = results.ids ?? [];
    const documents = results.documents ?? [];
    const metadatas = results.metadatas ?? [];

    for (let i = 0; i < ids.length; i++) {
      const doc = documents[i];
      const meta = metadatas[i];

      if (!doc || !meta) continue;

      chunks.push({
        id: ids[i],
        document: doc,
        metadata: {
          case_id: String(meta.case_id ?? ''),
          chunk_index: Number(meta.chunk_index ?? 0),
          source_url: String(meta.source_url ?? ''),
          decision_date_bs: String(meta.decision_date_bs ?? 'N/A'),
          decision_date_ad: String(meta.decision_date_ad ?? 'N/A'),
          original_language: String(meta.original_language ?? 'ne'),
          stored_at_utc: String(meta.stored_at_utc ?? ''),
        },
        distance: 0, // Exact match via metadata
      });
    }

    return chunks;
  }

  // Standard semantic search for natural language queries
  const results = await col.query({
    queryTexts: [queryText],
    nResults: topK,
    include: ['documents', 'metadatas', 'distances'],
  });

  const chunks: CaseChunk[] = [];

  const ids = results.ids[0] ?? [];
  const documents = results.documents[0] ?? [];
  const metadatas = results.metadatas[0] ?? [];
  const distances = results.distances?.[0] ?? [];

  for (let i = 0; i < ids.length; i++) {
    const doc = documents[i];
    const meta = metadatas[i];
    const dist = distances[i];

    if (!doc || !meta) continue;

    chunks.push({
      id: ids[i],
      document: doc,
      metadata: {
        case_id: String(meta.case_id ?? ''),
        chunk_index: Number(meta.chunk_index ?? 0),
        source_url: String(meta.source_url ?? ''),
        decision_date_bs: String(meta.decision_date_bs ?? 'N/A'),
        decision_date_ad: String(meta.decision_date_ad ?? 'N/A'),
        original_language: String(meta.original_language ?? 'ne'),
        stored_at_utc: String(meta.stored_at_utc ?? ''),
      },
      distance: dist ?? 1.0,
    });
  }

  return chunks;
}

/**
 * Filter chunks by similarity threshold and group by case ID.
 */
export function filterAndGroupChunks(
  chunks: CaseChunk[],
  threshold: number = appConfig.SIMILARITY_THRESHOLD,
): RetrievalResult {
  const totalChunksRetrieved = chunks.length;

  // Filter by threshold
  const relevant = chunks.filter((c) => c.distance <= threshold);
  const totalChunksAfterFilter = relevant.length;

  if (relevant.length === 0) {
    return {
      relevantCases: [],
      totalChunksRetrieved,
      totalChunksAfterFilter: 0,
      hasRelevantResults: false,
    };
  }

  // Group by case_id
  const caseMap = new Map<string, CaseChunk[]>();
  for (const chunk of relevant) {
    const caseId = chunk.metadata.case_id;
    if (!caseMap.has(caseId)) {
      caseMap.set(caseId, []);
    }
    caseMap.get(caseId)!.push(chunk);
  }

  // Build grouped cases
  const groupedCases: GroupedCase[] = [];
  for (const [caseId, caseChunks] of caseMap) {
    // Sort chunks by chunk_index to reconstruct order
    caseChunks.sort(
      (a, b) => a.metadata.chunk_index - b.metadata.chunk_index,
    );

    const bestChunk = caseChunks.reduce((best, c) =>
      c.distance < best.distance ? c : best,
    );

    groupedCases.push({
      caseId,
      sourceUrl: bestChunk.metadata.source_url,
      decisionDateBs: bestChunk.metadata.decision_date_bs,
      decisionDateAd: bestChunk.metadata.decision_date_ad,
      chunks: caseChunks,
      bestDistance: bestChunk.distance,
      fullText: caseChunks.map((c) => c.document).join('\n\n'),
    });
  }

  // Sort cases by best distance (most relevant first)
  groupedCases.sort((a, b) => a.bestDistance - b.bestDistance);

  return {
    relevantCases: groupedCases,
    totalChunksRetrieved,
    totalChunksAfterFilter,
    hasRelevantResults: true,
  };
}

/**
 * Check if ChromaDB is reachable and the collection exists.
 */
export async function checkChromaHealth(): Promise<{
  connected: boolean;
  collection: string;
  documentCount: number;
}> {
  try {
    const col = await getCollection();
    const count = await col.count();
    return {
      connected: true,
      collection: appConfig.CHROMA_COLLECTION,
      documentCount: count,
    };
  } catch {
    return {
      connected: false,
      collection: appConfig.CHROMA_COLLECTION,
      documentCount: 0,
    };
  }
}

/**
 * Reset the cached client/collection/embedder (useful for testing).
 */
export function resetChromaClient(): void {
  client = null;
  collection = null;
  embedder = null;
}
