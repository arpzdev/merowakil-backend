import { describe, it, expect, vi, beforeEach } from 'vitest';
import { filterAndGroupChunks } from '../../src/services/chroma.js';
import type { CaseChunk } from '../../src/types/index.js';

// Mock the config module
vi.mock('../../src/config/index.js', () => ({
  appConfig: {
    CHROMA_URL: 'http://localhost:8000',
    CHROMA_COLLECTION: 'test_collection',
    SIMILARITY_THRESHOLD: 0.5,
    TOP_K: 10,
  },
}));

function createMockChunk(
  caseId: string,
  chunkIndex: number,
  distance: number,
  document: string = `Chunk ${chunkIndex} of case ${caseId}`,
): CaseChunk {
  return {
    id: `${caseId}-${chunkIndex}`,
    document,
    metadata: {
      case_id: caseId,
      chunk_index: chunkIndex,
      source_url: `https://nkp.gov.np/full_detail/${caseId}`,
      decision_date_bs: '2079/01/13',
      decision_date_ad: 'N/A',
      original_language: 'ne',
      stored_at_utc: '2025-06-06T14:20:17Z',
    },
    distance,
  };
}

describe('ChromaDB Service - filterAndGroupChunks', () => {
  it('should return no results when all chunks exceed threshold', () => {
    const chunks: CaseChunk[] = [
      createMockChunk('11000', 0, 0.5),
      createMockChunk('11001', 0, 0.8),
      createMockChunk('11002', 0, 1.2),
    ];

    const result = filterAndGroupChunks(chunks, 0.3);
    expect(result.hasRelevantResults).toBe(false);
    expect(result.relevantCases).toHaveLength(0);
    expect(result.totalChunksRetrieved).toBe(3);
    expect(result.totalChunksAfterFilter).toBe(0);
  });

  it('should filter chunks by threshold', () => {
    const chunks: CaseChunk[] = [
      createMockChunk('11000', 0, 0.1), // passes
      createMockChunk('11000', 1, 0.2), // passes
      createMockChunk('11001', 0, 0.5), // filtered out
    ];

    const result = filterAndGroupChunks(chunks, 0.3);
    expect(result.hasRelevantResults).toBe(true);
    expect(result.relevantCases).toHaveLength(1);
    expect(result.totalChunksRetrieved).toBe(3);
    expect(result.totalChunksAfterFilter).toBe(2);
  });

  it('should group chunks by case_id', () => {
    const chunks: CaseChunk[] = [
      createMockChunk('11000', 0, 0.1),
      createMockChunk('11000', 1, 0.15),
      createMockChunk('11001', 0, 0.2),
      createMockChunk('11001', 1, 0.25),
    ];

    const result = filterAndGroupChunks(chunks, 0.3);
    expect(result.relevantCases).toHaveLength(2);
    expect(result.relevantCases[0].caseId).toBe('11000');
    expect(result.relevantCases[0].chunks).toHaveLength(2);
    expect(result.relevantCases[1].caseId).toBe('11001');
    expect(result.relevantCases[1].chunks).toHaveLength(2);
  });

  it('should sort chunks within a case by chunk_index', () => {
    const chunks: CaseChunk[] = [
      createMockChunk('11000', 3, 0.1, 'Third chunk'),
      createMockChunk('11000', 0, 0.2, 'First chunk'),
      createMockChunk('11000', 1, 0.15, 'Second chunk'),
    ];

    const result = filterAndGroupChunks(chunks, 0.3);
    const case11000 = result.relevantCases[0];
    expect(case11000.chunks[0].metadata.chunk_index).toBe(0);
    expect(case11000.chunks[1].metadata.chunk_index).toBe(1);
    expect(case11000.chunks[2].metadata.chunk_index).toBe(3);
  });

  it('should reconstruct full text from ordered chunks', () => {
    const chunks: CaseChunk[] = [
      createMockChunk('11000', 1, 0.1, 'Part 2'),
      createMockChunk('11000', 0, 0.2, 'Part 1'),
    ];

    const result = filterAndGroupChunks(chunks, 0.3);
    expect(result.relevantCases[0].fullText).toBe('Part 1\n\nPart 2');
  });

  it('should sort cases by best distance (most relevant first)', () => {
    const chunks: CaseChunk[] = [
      createMockChunk('11001', 0, 0.2),
      createMockChunk('11000', 0, 0.1),
      createMockChunk('11002', 0, 0.15),
    ];

    const result = filterAndGroupChunks(chunks, 0.3);
    expect(result.relevantCases[0].caseId).toBe('11000'); // distance 0.1
    expect(result.relevantCases[1].caseId).toBe('11002'); // distance 0.15
    expect(result.relevantCases[2].caseId).toBe('11001'); // distance 0.2
  });

  it('should calculate bestDistance from the lowest distance chunk', () => {
    const chunks: CaseChunk[] = [
      createMockChunk('11000', 0, 0.25),
      createMockChunk('11000', 1, 0.1), // best
      createMockChunk('11000', 2, 0.2),
    ];

    const result = filterAndGroupChunks(chunks, 0.3);
    expect(result.relevantCases[0].bestDistance).toBe(0.1);
  });

  it('should preserve metadata from the best chunk', () => {
    const chunks: CaseChunk[] = [
      createMockChunk('11000', 0, 0.15),
    ];

    const result = filterAndGroupChunks(chunks, 0.3);
    const case0 = result.relevantCases[0];
    expect(case0.sourceUrl).toBe('https://nkp.gov.np/full_detail/11000');
    expect(case0.decisionDateBs).toBe('2079/01/13');
    expect(case0.decisionDateAd).toBe('N/A');
  });

  it('should handle empty input', () => {
    const result = filterAndGroupChunks([], 0.3);
    expect(result.hasRelevantResults).toBe(false);
    expect(result.relevantCases).toHaveLength(0);
    expect(result.totalChunksRetrieved).toBe(0);
  });

  it('should use default threshold from config when not specified', () => {
    const chunks: CaseChunk[] = [
      createMockChunk('11000', 0, 0.25), // passes 0.5 default
      createMockChunk('11001', 0, 0.55), // fails 0.5 default
    ];

    const result = filterAndGroupChunks(chunks); // no threshold arg
    expect(result.relevantCases).toHaveLength(1);
    expect(result.relevantCases[0].caseId).toBe('11000');
  });
});
