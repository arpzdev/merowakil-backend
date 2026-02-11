import { config } from 'dotenv';
import { z } from 'zod';

config();

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'production', 'test'])
      .default('development'),
    PORT: z.coerce.number().default(3000),

    // LLM
    OPENAI_API_KEY: z.string().optional(),
    GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
    LLM_PROVIDER: z.enum(['openai', 'anthropic', 'google']).default('openai'),
    LLM_MODEL: z.string().default('gpt-4o'),

    // ChromaDB
    CHROMA_URL: z.string().url().default('http://localhost:8000'),
    CHROMA_COLLECTION: z
      .string()
      .default('nepali_supreme_court_cases_batch_v2'),

    // Embedding
    EMBEDDING_MODEL: z.string().default('Xenova/all-mpnet-base-v2'),

    // RAG
    SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(2).default(0.5),
    TOP_K: z.coerce.number().int().min(1).max(50).default(10),

    // Rate Limiting
    RATE_LIMIT_CHAT: z.coerce.number().int().min(1).default(10),
    RATE_LIMIT_EXPORT: z.coerce.number().int().min(1).default(5),

    // CORS
    CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3001'),
  })
  .superRefine((data, ctx) => {
    if (data.LLM_PROVIDER === 'openai' && !data.OPENAI_API_KEY) {
      ctx.addIssue({
        code: "custom",
        message: 'OPENAI_API_KEY is required when LLM_PROVIDER is "openai"',
        path: ['OPENAI_API_KEY'],
      });
    }
    if (data.LLM_PROVIDER === 'google' && !data.GOOGLE_GENERATIVE_AI_API_KEY) {
      ctx.addIssue({
        code: "custom",
        message:
          'GOOGLE_GENERATIVE_AI_API_KEY is required when LLM_PROVIDER is "google"',
        path: ['GOOGLE_GENERATIVE_AI_API_KEY'],
      });
    }
  });

function loadConfig() {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    console.error('Invalid environment configuration:');
    for (const issue of parsed.error.issues) {
      console.error(`  ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
  }

  return parsed.data;
}

export type AppConfig = z.infer<typeof envSchema>;

export const appConfig = loadConfig();
