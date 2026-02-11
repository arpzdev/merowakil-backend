import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createLLM, resetLLM } from '../../src/services/llm.js';

// Mock the config module
vi.mock('../../src/config/index.js', () => ({
  appConfig: {
    OPENAI_API_KEY: 'sk-test-key',
    LLM_PROVIDER: 'openai',
    LLM_MODEL: 'gpt-4o',
  },
}));

describe('LLM Factory', () => {
  beforeEach(() => {
    resetLLM();
  });

  it('should create an OpenAI model instance', () => {
    const model = createLLM();
    expect(model).toBeDefined();
    expect(model.modelId).toBe('gpt-4o');
  });

  it('should throw for unsupported anthropic provider (not installed)', async () => {
    // Temporarily override config
    const config = await import('../../src/config/index.js');
    const original = config.appConfig.LLM_PROVIDER;
    (config.appConfig as any).LLM_PROVIDER = 'anthropic';

    expect(() => createLLM()).toThrow('Anthropic provider not installed');

    (config.appConfig as any).LLM_PROVIDER = original;
  });

  it('should create a Google Gemini model instance', async () => {
    const config = await import('../../src/config/index.js');
    const originalProvider = config.appConfig.LLM_PROVIDER;
    const originalModel = config.appConfig.LLM_MODEL;
    (config.appConfig as any).LLM_PROVIDER = 'google';
    (config.appConfig as any).LLM_MODEL = 'gemini-2.0-flash';
    (config.appConfig as any).GOOGLE_GENERATIVE_AI_API_KEY = 'test-google-key';

    const model = createLLM();
    expect(model).toBeDefined();
    expect(model.modelId).toBe('gemini-2.0-flash');

    (config.appConfig as any).LLM_PROVIDER = originalProvider;
    (config.appConfig as any).LLM_MODEL = originalModel;
  });

  it('should throw for unknown provider', async () => {
    const config = await import('../../src/config/index.js');
    const original = config.appConfig.LLM_PROVIDER;
    (config.appConfig as any).LLM_PROVIDER = 'unknown';

    expect(() => createLLM()).toThrow('Unknown LLM provider');

    (config.appConfig as any).LLM_PROVIDER = original;
  });
});
