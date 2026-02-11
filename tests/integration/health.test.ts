import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';

// Mock config before importing routes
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
    RATE_LIMIT_CHAT: 10,
    RATE_LIMIT_EXPORT: 5,
    CORS_ORIGINS: 'http://localhost:5173',
  },
}));

// Mock ChromaDB service
vi.mock('../../src/services/chroma.js', () => ({
  checkChromaHealth: vi.fn().mockResolvedValue({
    connected: true,
    collection: 'nepali_supreme_court_cases_batch_v2',
    documentCount: 8460,
  }),
}));

import { healthRouter } from '../../src/routes/health.js';
import { checkChromaHealth } from '../../src/services/chroma.js';

describe('Health Endpoint', () => {
  let app: Hono;

  beforeEach(() => {
    app = new Hono();
    app.route('/api/health', healthRouter);
    vi.clearAllMocks();
  });

  it('should return 200 when ChromaDB is connected', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.chromadb).toBe('connected');
    expect(body.collection).toBe('nepali_supreme_court_cases_batch_v2');
    expect(body.documentCount).toBe(8460);
    expect(body.timestamp).toBeDefined();
  });

  it('should return 503 when ChromaDB is disconnected', async () => {
    vi.mocked(checkChromaHealth).mockResolvedValueOnce({
      connected: false,
      collection: 'nepali_supreme_court_cases_batch_v2',
      documentCount: 0,
    });

    const res = await app.request('/api/health');
    expect(res.status).toBe(503);

    const body = await res.json();
    expect(body.status).toBe('degraded');
    expect(body.chromadb).toBe('disconnected');
  });
});
