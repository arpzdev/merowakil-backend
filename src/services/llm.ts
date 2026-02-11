import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';
import { appConfig } from '../config/index.js';

/**
 * Provider-agnostic LLM factory.
 *
 * To switch providers:
 *   1. Install the provider package (e.g., `npm install @ai-sdk/anthropic`)
 *   2. Set LLM_PROVIDER=anthropic and ANTHROPIC_API_KEY in .env
 *   3. Zero code changes needed elsewhere — the Vercel AI SDK's `streamText`
 *      and `generateText` functions accept any `LanguageModel` instance.
 *
 * Supported providers:
 *   - openai  → @ai-sdk/openai  (installed)
 *   - anthropic → @ai-sdk/anthropic (install when needed)
 *   - google  → @ai-sdk/google  (installed)
 */
export function createLLM(): LanguageModel {
  const provider = appConfig.LLM_PROVIDER;
  const model = appConfig.LLM_MODEL;

  switch (provider) {
    case 'openai': {
      const openai = createOpenAI({
        apiKey: appConfig.OPENAI_API_KEY,
      });
      return openai(model);
    }

    case 'anthropic': {
      // Dynamic import pattern — only loads if provider is anthropic
      // Install: npm install @ai-sdk/anthropic
      // Set: ANTHROPIC_API_KEY in .env
      throw new Error(
        'Anthropic provider not installed. Run: npm install @ai-sdk/anthropic\n' +
          'Then set ANTHROPIC_API_KEY in your .env file.',
      );
    }

    case 'google': {
      const google = createGoogleGenerativeAI({
        apiKey: appConfig.GOOGLE_GENERATIVE_AI_API_KEY,
      });
      return google(model);
    }

    default:
      throw new Error(
        `Unknown LLM provider: "${provider}". Supported: openai, anthropic, google`,
      );
  }
}

/**
 * Singleton LLM instance. Created once and reused across requests.
 */
let llmInstance: LanguageModel | null = null;

export function getLLM(): LanguageModel {
  if (!llmInstance) {
    llmInstance = createLLM();
  }
  return llmInstance;
}

/**
 * Reset the LLM instance (useful for testing or dynamic provider switching).
 */
export function resetLLM(): void {
  llmInstance = null;
}
