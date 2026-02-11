# Mero Wakil - Backend Architecture & Plan

> **Status**: Phase 1 Code Complete — Google Gemini Wired Up — E2E Blocked on API Quota
> **Last Updated**: 2026-02-07

## Overview

Mero Wakil ("My Lawyer" in Nepali) is an AI-powered legal research assistant for Nepali law students and lawyers. It enables users to query past Supreme Court case records using natural language, retrieves relevant cases from a vector database via RAG (Retrieval-Augmented Generation), and streams structured, citation-backed responses in real-time.

### Core Use Case

A user (law student or lawyer) prompts the system:
> "Can I get past case records regarding land disputes between siblings?"

The system:
1. Queries the ChromaDB vector database for semantically similar case chunks
2. Filters results by a relevance threshold (cosine distance <= 0.5)
3. If relevant cases are found, builds a structured prompt with the retrieved context and a legal response template
4. Streams the LLM response back via Server-Sent Events (SSE) — token by token, like ChatGPT
5. If NO relevant cases pass the threshold, responds honestly: "No relevant cases found in our database matching your query"
6. Optionally exports the response as a formatted PDF document

### Non-Negotiable Principles

1. **Legal correctness over helpfulness** — The system MUST NOT fabricate cases, citations, or legal principles. If the vector DB has no relevant matches, it says so.
2. **Provider agnosticism** — Switching LLM providers (OpenAI, Anthropic, Google, etc.) requires changing a single environment variable, zero code changes.
3. **Streaming-first** — All LLM responses are streamed via SSE. No long-polling, no waiting for full completion.

---

## Tech Stack

| Component | Technology | Version | Purpose |
|---|---|---|---|
| Runtime | Node.js | 20+ LTS | JavaScript runtime |
| Language | TypeScript | 5.x | Type safety |
| Web Framework | Hono | 4.x | HTTP server, routing, middleware |
| AI/LLM SDK | Vercel AI SDK (`ai`) | 4.x | Provider-agnostic LLM abstraction, SSE streaming |
| LLM Provider | Google Gemini (`gemini-2.0-flash`) | - | Current LLM (swappable via env; was OpenAI, quota exhausted) |
| Vector Database | ChromaDB | 3.x (server: latest) | Semantic search over case law |
| Embedding Model | `Xenova/all-mpnet-base-v2` | via `@chroma-core/sentence-transformer` | 768-dim embeddings, runs locally via transformers.js |
| PDF Generation | PDFKit | 0.15.x | Export responses as PDF documents |
| Testing | Vitest | 2.x | Unit and integration tests |
| Build Tool | tsx | 4.x | TypeScript execution (dev) |
| Package Manager | npm | 10.x | Dependency management |

### Why This Stack?

- **Single language** (TypeScript) for backend, future frontend (React), and future mobile (React Native)
- **Hono** is lightweight, fast, and has first-class streaming support
- **Vercel AI SDK** provides the provider abstraction layer — `openai("gpt-4o")` becomes `anthropic("claude-sonnet-4-20250514")` with a single line change
- **ChromaDB server mode** decouples the vector DB from the app process, enabling independent scaling
- **`Xenova/all-mpnet-base-v2`** via transformers.js — runs embeddings locally in Node.js (no Python required, no API cost for query embedding)

---

## Data Model

### Existing ChromaDB Collection

| Property | Value |
|---|---|
| Collection Name | `nepali_supreme_court_cases_batch_v2` |
| Total Embeddings | 8,460 chunks |
| Unique Cases | 411 (NKP case IDs 10000–11225) |
| Embedding Dimension | 768 |
| Embedding Model | `Xenova/all-mpnet-base-v2` (via `@chroma-core/sentence-transformer` / transformers.js) |
| Distance Metric | Cosine |
| Avg Chunks per Case | ~20.6 |
| Content Language | English (translated from Nepali) |
| Source | Nepal Kanoon Patrika (nkp.gov.np) |

> **Note**: The original `chroma.sqlite3` was ingested with a Python embedding model that is incompatible with the JavaScript runtime (transformers.js ONNX models produce different vectors than PyTorch sentence-transformers for the same model). All 8,460 chunks must be re-embedded using `Xenova/all-mpnet-base-v2` via `@chroma-core/sentence-transformer` so queries produce accurate similarity scores. A migration script exists at `scripts/re-embed.mjs`.

### Chunk Metadata Schema

| Field | Type | Example |
|---|---|---|
| `case_id` | string | `"11000"` |
| `chunk_index` | integer | `0` |
| `source_url` | string | `"https://nkp.gov.np/full_detail/11000"` |
| `decision_date_bs` | string | `"2079/01/13"` or `"N/A"` |
| `decision_date_ad` | string | `"N/A"` (many missing) |
| `original_language` | string | `"ne"` |
| `stored_at_utc` | string | ISO 8601 timestamp |

### Document Content Structure (per chunk)

Chunk 0 of each case typically contains structured header information:
- Decision Number, Part, Year, Month, Issue No.
- Court name and bench composition (judge names)
- Case type (e.g., Habeas Corpus, Land Dispute)
- Petitioner and Respondent names
- Key holding/summary paragraph
- Advocate names

Subsequent chunks contain:
- Relevant precedents and laws cited
- Full order/judgment text
- Legal reasoning and analysis

---

## API Design

### Base URL

```
http://localhost:3000/api
```

### Endpoints

#### 1. Chat (Streaming)

```
POST /api/chat
Content-Type: application/json

Request Body:
{
  "message": "land disputes between siblings",
  "topK": 10,           // optional, default: 10
  "threshold": 0.5       // optional, default: 0.5
}

Response: text/event-stream (SSE)
- Streams tokens as they are generated
- Final message includes metadata (case IDs, source URLs, relevance scores)
```

**SSE Event Format:**
```
data: {"type": "text-delta", "textDelta": "Based on"}
data: {"type": "text-delta", "textDelta": " the cases"}
...
data: {"type": "finish", "metadata": {"caseIds": ["11000", "11050"], "sources": [...]}}
```

#### 2. PDF Export

```
POST /api/export/pdf
Content-Type: application/json

Request Body:
{
  "content": "The full AI response text to export",
  "query": "Original user query",
  "metadata": {
    "caseIds": ["11000"],
    "sources": ["https://nkp.gov.np/full_detail/11000"],
    "generatedAt": "2026-02-07T10:00:00Z"
  }
}

Response: application/pdf (binary stream)
Content-Disposition: attachment; filename="mero-wakil-report-{timestamp}.pdf"
```

#### 3. Health Check

```
GET /api/health

Response:
{
  "status": "ok",
  "chromadb": "connected",
  "collection": "nepali_supreme_court_cases_batch_v2",
  "documentCount": 8460,
  "timestamp": "2026-02-07T10:00:00Z"
}
```

### Rate Limiting

- **Chat endpoint**: 10 requests per minute per IP address
- **Export endpoint**: 5 requests per minute per IP address
- **Health endpoint**: No rate limit
- Implementation: In-memory sliding window (will move to Redis when user auth is added)
- Response on limit exceeded: `429 Too Many Requests` with `Retry-After` header

### Error Responses

All errors follow a consistent format:
```json
{
  "error": {
    "code": "RATE_LIMIT_EXCEEDED",
    "message": "Too many requests. Please try again in 30 seconds.",
    "retryAfter": 30
  }
}
```

Error codes:
- `VALIDATION_ERROR` — Invalid request body (400)
- `RATE_LIMIT_EXCEEDED` — Too many requests (429)
- `NO_RELEVANT_CASES` — Query returned no results above threshold (200, but in the streamed response)
- `CHROMA_UNAVAILABLE` — ChromaDB server not reachable (503)
- `LLM_ERROR` — LLM provider error (502)
- `INTERNAL_ERROR` — Unexpected server error (500)

---

## RAG Pipeline

### Flow

```
User Query
    │
    ▼
┌─────────────────────┐
│ 1. Query ChromaDB   │ ── Semantic search with user's query
│    top_k = 10       │    Returns chunks + distances
└─────────┬───────────┘
          │
          ▼
┌─────────────────────┐
│ 2. Relevance Filter │ ── Remove chunks with cosine distance > 0.5
│    threshold = 0.5  │    Group remaining by case_id
└─────────┬───────────┘
          │
          ▼
    ┌─────┴──────┐
    │            │
 No results   Has results
    │            │
    ▼            ▼
┌──────────┐  ┌─────────────────────┐
│ Stream:  │  │ 3. Build RAG Prompt │ ── System prompt + template
│ "No      │  │    with case context│    + retrieved case text
│ relevant │  └─────────┬───────────┘
│ cases    │            │
│ found"   │            ▼
└──────────┘  ┌─────────────────────┐
              │ 4. Stream LLM       │ ── GPT-4o via Vercel AI SDK
              │    Response (SSE)   │    Token-by-token streaming
              └─────────────────────┘
```

### Relevance Scoring

ChromaDB returns cosine distances (0 = identical, 2 = opposite). Our threshold:
- **distance <= 0.5**: Relevant — include in prompt context
- **distance > 0.5**: Not relevant enough — exclude
- **All results > 0.5**: No relevant cases — trigger honest "not found" response

### Chunk Deduplication & Grouping

When multiple chunks from the same case match, we:
1. Group chunks by `case_id`
2. Sort chunks within each case by `chunk_index`
3. Concatenate to reconstruct the relevant portions of each case
4. Include case metadata (decision number, source URL, date)

---

## Prompt Engineering

### System Prompt Strategy

The system prompt has three critical sections:

1. **Role & Constraints** — You are a Nepali legal research assistant. You ONLY use the provided case context. You NEVER fabricate cases, citations, or legal principles.

2. **Response Template** — Based on the Supreme Court decision template:
   - Decision Number, Date, Court
   - Parties (Petitioner vs. Respondent)
   - Keywords
   - Key Points (numbered)
   - Facts of the Case
   - Petitioner's Contention
   - Respondent's Contention
   - Legal Issues (numbered)
   - Judgment
   - Significance
   - Source URL

3. **Guardrails** — Explicit instructions:
   - If no relevant cases are provided in context, say "No relevant cases found"
   - Never invent case numbers, dates, judge names, or legal provisions
   - Always cite the NKP source URL for each case referenced
   - If the context is insufficient to answer fully, acknowledge the limitation

### Hallucination Prevention

Multiple layers of defense:
1. **Pre-LLM**: Similarity threshold filter (distance > 0.5 = excluded)
2. **In-Prompt**: Explicit "ONLY use provided context" instruction
3. **In-Prompt**: "If you cannot find relevant information in the provided cases, state: 'I could not find relevant cases in our database matching your query.'"
4. **Post-LLM** (future): Response validation against known case IDs

---

## Response Template

Based on `supreme_court_decision_template.docx`, the AI is instructed to format responses as:

```
## Decision No. {decision_number}

**Decision Date**: {decision_date_bs} ({decision_date_ad})
**Final Decision**: {court_name}
**Petitioner**: {petitioner_name}
**Respondent**: {respondent_name}
**Keywords**: {keywords}

### Key Points
1. {point_1}
2. {point_2}
...

### Facts of the Case
{facts}

### Petitioner's Contention
{petitioner_contention}

### Respondent's Contention
{respondent_contention}

### Legal Issues
1. {issue_1}
2. {issue_2}
...

### Judgment
{judgment}

### Significance
{significance}

### Source
{source_url}

---
*Generated on: {date} by Mero Wakil*
```

When multiple cases are relevant, each case gets its own section following this template, with a summary/comparison section at the end.

---

## Project Structure

```
merowakil-backend/
├── src/
│   ├── index.ts                 # App entry point — creates Hono app, mounts routes
│   ├── config/
│   │   └── index.ts             # Environment config (validated with defaults)
│   ├── routes/
│   │   ├── chat.ts              # POST /api/chat — SSE streaming endpoint
│   │   ├── export.ts            # POST /api/export/pdf — PDF generation
│   │   └── health.ts            # GET /api/health — System health check
│   ├── services/
│   │   ├── chroma.ts            # ChromaDB client — query, metadata extraction
│   │   ├── rag.ts               # RAG pipeline — retrieve, filter, augment, generate
│   │   ├── llm.ts               # Provider-agnostic LLM factory (via Vercel AI SDK)
│   │   └── pdf.ts               # PDF document generation
│   ├── prompts/
│   │   └── legal-template.ts    # System prompts, response templates, guardrails
│   ├── middleware/
│   │   └── rate-limiter.ts      # Sliding window rate limiter
│   └── types/
│       └── index.ts             # Shared TypeScript types
├── scripts/
│   └── re-embed.mjs             # One-time migration: re-embed all chunks with transformers.js
├── tests/
│   ├── unit/
│   │   ├── chroma.test.ts       # ChromaDB service tests
│   │   ├── llm.test.ts          # LLM factory tests
│   │   ├── pdf.test.ts          # PDF generation tests
│   │   ├── rate-limiter.test.ts # Rate limiter tests
│   │   └── prompts.test.ts      # Prompt construction tests
│   └── integration/
│       ├── chat.test.ts         # Chat endpoint integration tests
│       └── health.test.ts       # Health endpoint tests
├── chroma-data/                 # ChromaDB persistence (mounted into Docker)
│   └── chroma.sqlite3           # Vector DB data (copied from root)
├── docker-compose.yml           # ChromaDB server container
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── .env.example                 # Environment variable template
├── .gitignore
├── Plan.md                      # This file
├── FrontendPlan.md              # React web app integration guide
├── MobileAppPlan.md             # React Native mobile app guide
├── chroma.sqlite3               # Original vector DB (96 MB, 411 cases)
├── extracted_data.json          # Extracted docs/metadata for re-embedding (temporary)
└── supreme_court_decision_template.docx  # Response format template
```

---

## Configuration

### Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `3000` | Server port |
| `OPENAI_API_KEY` | Conditional | - | OpenAI API key (required if `LLM_PROVIDER=openai`) |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Conditional | - | Google Gemini API key (required if `LLM_PROVIDER=google`) |
| `LLM_PROVIDER` | No | `openai` | LLM provider: `openai`, `anthropic`, `google` |
| `LLM_MODEL` | No | `gpt-4o` | Model identifier |
| `CHROMA_URL` | No | `http://localhost:8000` | ChromaDB server URL |
| `CHROMA_COLLECTION` | No | `nepali_supreme_court_cases_batch_v2` | Collection name |
| `EMBEDDING_MODEL` | No | `Xenova/all-mpnet-base-v2` | Sentence-transformer model for query embedding |
| `SIMILARITY_THRESHOLD` | No | `0.5` | Max cosine distance for relevance |
| `TOP_K` | No | `10` | Number of chunks to retrieve |
| `RATE_LIMIT_CHAT` | No | `10` | Chat requests per minute per IP |
| `RATE_LIMIT_EXPORT` | No | `5` | Export requests per minute per IP |
| `NODE_ENV` | No | `development` | Environment mode |

---

## Docker Setup (ChromaDB)

The ChromaDB server runs in Docker with data persisted to `./chroma-data/`. The latest ChromaDB image uses `/data` as its internal persistence path.

```yaml
# docker-compose.yml
services:
  chromadb:
    image: chromadb/chroma:latest
    ports:
      - "8000:8000"
    volumes:
      - ./chroma-data:/data  # Maps to ChromaDB's /data persistence dir
    environment:
      - IS_PERSISTENT=TRUE
      - ANONYMIZED_TELEMETRY=FALSE
    restart: unless-stopped
```

**Setup Steps**:
1. Copy `chroma.sqlite3` into `./chroma-data/`
2. Run `docker compose up -d`
3. Run `node scripts/re-embed.mjs` to re-embed all data with transformers.js (one-time migration)
4. Verify with `curl http://localhost:8000/api/v2/heartbeat`

---

## Testing Strategy

### Unit Tests
- **ChromaDB service**: Mock the ChromaDB client, test query construction, metadata extraction, chunk grouping
- **RAG service**: Mock ChromaDB + LLM, test the full pipeline including threshold filtering and "no results" path
- **LLM factory**: Test provider switching, verify correct provider instantiation
- **Rate limiter**: Test sliding window logic, verify limit enforcement and reset
- **Prompt templates**: Test prompt construction with various inputs (single case, multiple cases, no cases)

### Integration Tests
- **Chat endpoint**: Test SSE streaming, request validation, error responses
- **Health endpoint**: Test health check response format
- **Rate limiting**: Test actual request throttling on endpoints

### Running Tests

```bash
npm test              # Run all tests
npm run test:unit     # Unit tests only
npm run test:int      # Integration tests only
npm run test:coverage # With coverage report
```

---

## Future Phases (Not Implemented Now)

### Phase 2: User Management
- MySQL database for user accounts, sessions, bookmarks
- JWT authentication with refresh tokens
- Per-user rate limiting (replaces per-IP)
- User query history and saved searches

### Phase 3: Enhanced Features
- Custom response templates (user-uploaded)
- File upload for new case ingestion
- Multi-language support (Nepali/English toggle)
- Case bookmarking and collections

### Phase 4: Real-Time Features
- WebSocket support for real-time collaboration
- Video calling rooms (WebRTC via Socket.io or LiveKit)
- Live case discussion sessions

### Phase 5: Mobile & Frontend
- React web application (see FrontendPlan.md)
- React Native mobile app (see MobileAppPlan.md)
- Push notifications for new relevant cases

---

## Development Commands

```bash
# Install dependencies
npm install

# Start ChromaDB (Docker)
docker compose up -d

# One-time: re-embed all data with transformers.js
node scripts/re-embed.mjs

# Development server (hot reload)
npm run dev

# Production build
npm run build

# Start production server
npm start

# Run tests
npm test

# Lint
npm run lint
```

---

## Implementation Checklist

### Phase 1a: Core Implementation (Complete)

- [x] Project initialization (package.json, tsconfig, etc.)
- [x] Docker Compose for ChromaDB
- [x] Environment config module (Zod-validated)
- [x] ChromaDB client service (query, filter, group)
- [x] LLM provider factory (Vercel AI SDK — OpenAI/Anthropic/Google)
- [x] Legal prompt templates (system prompt, guardrails, template)
- [x] RAG pipeline service (retrieve → filter → augment → stream)
- [x] Hallucination guard (threshold filter + 4 prompt guardrails)
- [x] Chat streaming endpoint (SSE via Hono `stream()`)
- [x] Rate limiting middleware (sliding window, auto-cleanup)
- [x] PDF export endpoint (PDFKit with markdown parsing)
- [x] Health check endpoint (ChromaDB connectivity)
- [x] Unit tests (46 tests, all passing — 7 test files)
- [x] Integration tests (11 tests across health + chat)
- [x] FrontendPlan.md (React web app guide)
- [x] MobileAppPlan.md (React Native mobile app guide)

### Phase 1b: Runtime Setup (Complete — E2E Blocked on API Quota)

- [x] Set up ChromaDB Docker container (pulled image, running on port 8000)
- [x] Fix docker-compose volume path (`/data` not `/chroma/chroma`)
- [x] Copy `chroma.sqlite3` into `./chroma-data/`
- [x] Verify ChromaDB server sees the collection (8,460 documents confirmed)
- [x] Install `@chroma-core/sentence-transformer` for embedding function
- [x] Extract all 8,460 documents + metadata to `extracted_data.json`
- [x] Write re-embedding migration script (`scripts/re-embed.mjs`)
- [x] Update `src/services/chroma.ts` for ChromaDB v3 API:
  - [x] Replace deprecated `path` constructor with `host`/`port`/`ssl` (parsed from `CHROMA_URL`)
  - [x] Pass `SentenceTransformersEmbeddingFunction` to `getCollection()` using `appConfig.EMBEDDING_MODEL`
  - [x] Add `normalizeEmbeddings: true` for cosine similarity
- [x] Add `EMBEDDING_MODEL` to `.env.example`
- [x] Add `extracted_data.json` to `.gitignore`
- [x] Verify all 46 tests still pass after ChromaDB client changes
- [x] Verify TypeScript compilation passes (`tsc --noEmit`)
- [x] Run re-embedding migration (re-embed all chunks with `sentence-transformers/all-mpnet-base-v2` via Google Colab GPU)
- [x] Import pre-computed embeddings into ChromaDB (`scripts/import-embeddings.mjs`)
- [x] Raise similarity threshold from 0.3 to 0.5 (tuned for this dataset's distance distribution)
- [x] Verify similarity scores are < 0.5 for relevant queries after re-embedding
  - [x] Tested: "land dispute between siblings" — top 5 all < 0.43
  - [x] Tested: "habeas corpus family rights" — top 5 all < 0.37
  - [x] Tested: "corruption government official bribery" — top 5 all < 0.45
- [x] Switch LLM from OpenAI to Google Gemini (OpenAI quota exhausted)
  - [x] Install `@ai-sdk/google`
  - [x] Wire `createGoogleGenerativeAI` into `src/services/llm.ts`
  - [x] Add `GOOGLE_GENERATIVE_AI_API_KEY` to config schema (conditional validation via `superRefine`)
  - [x] Make `OPENAI_API_KEY` optional (only required when `LLM_PROVIDER=openai`)
  - [x] Update `.env.example` with Google API key placeholder
  - [x] Update LLM unit test (Google provider now creates model instance instead of throwing)
  - [x] All 46 tests passing
  - [x] End-to-end testing (partial — LLM streaming blocked on API quota)
  - [x] `GET /api/health` — ChromaDB connected, 8,460 docs
  - [x] `POST /api/chat` — ChromaDB query works (~479ms), metadata SSE streams correctly, 6 cases returned (distances 0.31-0.39)
  - [x] `POST /api/chat` — Validation errors: missing message, empty message, invalid JSON all return correct 400 responses
  - [x] `POST /api/chat` — No-results path: nonsense query with low threshold returns "No relevant cases found" streamed word-by-word, finishes correctly
  - [x] `POST /api/chat` — LLM error handling: Google quota error caught and streamed as `LLM_ERROR` event gracefully
  - [x] Fix case number search — semantic search fails on exact case IDs (e.g., "11146" returns distance 0.83)
    - [x] Add `extractCaseId()` function to detect case number patterns
    - [x] Use ChromaDB `collection.get({ where: { case_id } })` for exact metadata lookup
    - [x] Tested: "11146", "case 11146", "case number 11146", "decision no 11146" all return correct case
  - [ ] **BLOCKED**: LLM text streaming — both OpenAI and Google free tier quotas exhausted. Need API key with billing enabled.
  - [ ] **BLOCKED**: PDF export — needs LLM-generated content to test full flow

### Known Issue: Embedding Model Mismatch (RESOLVED)

The original `chroma.sqlite3` was ingested using Python's `sentence-transformers` (PyTorch). Our Node.js backend uses `@chroma-core/sentence-transformer` (transformers.js / ONNX). Even for the same model name (`all-mpnet-base-v2`), PyTorch and ONNX produce **different embeddings**, causing all queries to return distances > 0.9 (effectively no matches).

**Solution (Applied)**: Re-embedded all 8,460 chunks using `sentence-transformers/all-mpnet-base-v2` via Google Colab GPU (Python PyTorch). Imported via `scripts/import-embeddings.mjs`. Query-time embedding uses `@chroma-core/sentence-transformer` with `Xenova/all-mpnet-base-v2` (transformers.js ONNX). Despite PyTorch vs ONNX, embeddings for the same model are close enough — verified with distances 0.31-0.45 for relevant queries.

### Known Issue: Case Number Search Fails (RESOLVED)

Semantic search performs poorly on exact case number lookups. When querying "11146", the vector DB returned unrelated cases with distances > 0.8 (above the 0.5 threshold), failing to find case 11146 even though it exists. This is because semantic embeddings don't capture numeric identifiers well.

**Solution (Applied)**: Added smart query detection in `src/services/chroma.ts`:
- Detects case number patterns: "11146", "case 11146", "case number 11146", "decision no 11146"
- For case numbers: Uses ChromaDB metadata filtering (`where: { case_id: '11146' }`) for exact matches
- For natural language: Falls back to semantic search as before

All 46 tests passing. TypeScript compilation clean.

### Known Issue: LLM API Quota (CURRENT BLOCKER)

Both OpenAI and Google Gemini free tier API quotas are exhausted. The full RAG pipeline works end-to-end except for the final LLM text generation step. To unblock:
1. Enable billing on Google AI Studio (ai.google.dev) for the current API key, OR
2. Generate a new Google API key with available quota, OR
3. Use a different LLM provider (set `LLM_PROVIDER` and corresponding API key in `.env`)

Once an LLM key with quota is available, run:
```bash
npm run dev
curl -N -X POST http://localhost:3000/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "land dispute between siblings inheritance"}'
```
