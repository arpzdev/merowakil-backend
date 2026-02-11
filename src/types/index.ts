// ── Request / Response Types ──

export interface ChatRequest {
  message: string;
  topK?: number;
  threshold?: number;
}

export interface ExportRequest {
  content: string;
  query: string;
  metadata: ChatResponseMetadata;
}

// ── ChromaDB Types ──

export interface CaseChunk {
  id: string;
  document: string;
  metadata: CaseChunkMetadata;
  distance: number;
}

export interface CaseChunkMetadata {
  case_id: string;
  chunk_index: number;
  source_url: string;
  decision_date_bs: string;
  decision_date_ad: string;
  original_language: string;
  stored_at_utc: string;
}

export interface GroupedCase {
  caseId: string;
  sourceUrl: string;
  decisionDateBs: string;
  decisionDateAd: string;
  chunks: CaseChunk[];
  /** The best (lowest) distance among this case's chunks */
  bestDistance: number;
  /** Full reconstructed text from all matching chunks, ordered by chunk_index */
  fullText: string;
}

// ── Chat Response Metadata ──

export interface CaseSource {
  caseId: string;
  sourceUrl: string;
  decisionDateBs: string;
  decisionDateAd: string;
  distance: number;
}

export interface ChatResponseMetadata {
  caseIds: string[];
  sources: CaseSource[];
  totalChunksUsed: number;
  queryTimeMs: number;
}

// ── RAG Pipeline Types ──

export interface RetrievalResult {
  relevantCases: GroupedCase[];
  totalChunksRetrieved: number;
  totalChunksAfterFilter: number;
  hasRelevantResults: boolean;
}

// ── Error Types ──

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'RATE_LIMIT_EXCEEDED'
  | 'CHROMA_UNAVAILABLE'
  | 'LLM_ERROR'
  | 'INTERNAL_ERROR';

export interface ApiErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    retryAfter?: number;
  };
}
