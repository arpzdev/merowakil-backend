import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';

// Mock config
vi.mock('../../src/config/index.js', () => ({
  appConfig: {
    PORT: 3000,
    NODE_ENV: 'test',
    OPENAI_API_KEY: 'sk-test',
    LLM_PROVIDER: 'openai',
    LLM_MODEL: 'gpt-4o',
    CHROMA_URL: 'http://localhost:8000',
    CHROMA_COLLECTION: 'nepali_supreme_court_cases_batch_v2',
    SIMILARITY_THRESHOLD: 0.5,
    TOP_K: 10,
    RATE_LIMIT_CHAT: 3, // Low limit for testing
    RATE_LIMIT_EXPORT: 5,
    CORS_ORIGINS: 'http://localhost:5173',
  },
}));

// Mock the RAG pipeline
vi.mock('../../src/services/rag.js', () => ({
  executeRagPipeline: vi.fn(),
}));

import { chatRouter } from '../../src/routes/chat.js';
import { executeRagPipeline } from '../../src/services/rag.js';
import { resetRateLimits } from '../../src/middleware/rate-limiter.js';

function createNoResultsMock() {
  return {
    metadata: {
      caseIds: [],
      sources: [],
      totalChunksUsed: 0,
      queryTimeMs: 100,
    },
    hasResults: false,
    noResultsText: 'No relevant cases found in our database.',
  };
}

describe('Chat Endpoint', () => {
  let app: Hono;

  beforeEach(() => {
    app = new Hono();
    app.route('/api/chat', chatRouter);
    resetRateLimits();
    vi.clearAllMocks();
  });

  it('should return 400 for missing message', async () => {
    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('should return 400 for empty message', async () => {
    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '' }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('should return 400 for invalid JSON', async () => {
    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not json',
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('should return 429 when rate limit is exceeded', async () => {
    vi.mocked(executeRagPipeline).mockResolvedValue(createNoResultsMock());

    // Send 3 requests (the limit)
    for (let i = 0; i < 3; i++) {
      await app.request('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: `query ${i}` }),
      });
    }

    // 4th request should be rate limited
    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'one more' }),
    });

    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(body.error.retryAfter).toBeGreaterThan(0);
  });

  it('should include rate limit headers', async () => {
    vi.mocked(executeRagPipeline).mockResolvedValue(createNoResultsMock());

    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'test query' }),
    });

    expect(res.headers.get('X-RateLimit-Limit')).toBe('3');
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('2');
  });

  it('should stream no-results response when hasResults is false', async () => {
    vi.mocked(executeRagPipeline).mockResolvedValue(createNoResultsMock());

    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'test query' }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('text-delta');
    expect(text).toContain('[DONE]');
  });

  it('should return 500 on pipeline error', async () => {
    vi.mocked(executeRagPipeline).mockRejectedValue(
      new Error('Something broke'),
    );

    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'test query' }),
    });

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error.code).toBe('INTERNAL_ERROR');
  });

  it('should return 503 on ChromaDB connection error', async () => {
    vi.mocked(executeRagPipeline).mockRejectedValue(
      new Error('ECONNREFUSED: ChromaDB not available'),
    );

    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'test query' }),
    });

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe('CHROMA_UNAVAILABLE');
  });

  it('should validate topK and threshold optional params', async () => {
    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'test',
        topK: -1,
      }),
    });

    expect(res.status).toBe(400);
  });
});
