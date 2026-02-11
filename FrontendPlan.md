# Mero Wakil - Frontend Plan (React Web App)

> **Purpose**: This document provides everything needed to build the React web frontend for Mero Wakil in a separate project. It covers API integration, SSE streaming consumption, state management, UI architecture, and future auth integration.
>
> **Target Stack**: React 18+ with TypeScript, Vite, TailwindCSS
>
> **Backend Reference**: See `Plan.md` in the `merowakil-backend` repository for full API documentation.
>
> **Backend Status**: Code complete. Runtime setup in progress — re-embedding migration must be run before the backend API is functional. See Plan.md "Phase 1b" checklist.

---

## Quick Context

Mero Wakil is an AI-powered Nepali legal research assistant. The backend:
- Exposes a streaming chat endpoint (`POST /api/chat`) that returns Server-Sent Events
- Provides PDF export (`POST /api/export/pdf`)
- Has a health check endpoint (`GET /api/health`)
- Uses rate limiting (10 req/min chat, 5 req/min export per IP)
- All responses follow a structured legal case template (decision number, parties, key points, judgment, etc.)

---

## Recommended Tech Stack

| Component | Technology | Why |
|---|---|---|
| Framework | React 18+ | Component-based UI, shared ecosystem with React Native |
| Language | TypeScript | Type safety, shared types with backend |
| Build Tool | Vite | Fast HMR, excellent DX |
| Styling | TailwindCSS | Utility-first, rapid UI development |
| State Management | Zustand or React Context | Lightweight, sufficient for this app |
| HTTP Client | Native `fetch` | SSE requires raw fetch, no axios needed |
| Markdown Rendering | `react-markdown` + `remark-gfm` | AI responses are in Markdown format |
| Routing | React Router v6 | Client-side navigation |
| Form Handling | React Hook Form | Validation, performance |
| AI Streaming | Vercel AI SDK (`ai/react`) | `useChat` hook handles SSE automatically |

---

## Project Structure (Recommended)

```
merowakil-frontend/
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── api/
│   │   ├── client.ts            # Base API client config (baseURL, headers)
│   │   ├── chat.ts              # Chat API (SSE streaming)
│   │   └── export.ts            # PDF export API
│   ├── components/
│   │   ├── chat/
│   │   │   ├── ChatInput.tsx    # User query input with submit
│   │   │   ├── ChatMessage.tsx  # Single message bubble (user or AI)
│   │   │   ├── ChatStream.tsx   # Streaming response display
│   │   │   ├── CaseCard.tsx     # Structured case display card
│   │   │   └── SourceLink.tsx   # NKP source URL link
│   │   ├── export/
│   │   │   └── ExportButton.tsx # PDF export trigger
│   │   ├── layout/
│   │   │   ├── Header.tsx
│   │   │   ├── Sidebar.tsx      # Query history (future)
│   │   │   └── Layout.tsx
│   │   └── ui/
│   │       ├── Button.tsx
│   │       ├── Input.tsx
│   │       ├── LoadingDots.tsx  # Typing indicator
│   │       └── ErrorBanner.tsx
│   ├── hooks/
│   │   ├── useChat.ts           # SSE streaming hook (or use Vercel AI SDK)
│   │   └── useExport.ts        # PDF export hook
│   ├── stores/
│   │   └── chatStore.ts        # Chat state (messages, loading, errors)
│   ├── types/
│   │   └── index.ts            # Shared types (mirrored from backend)
│   ├── utils/
│   │   └── formatDate.ts       # BS/AD date formatting
│   └── config/
│       └── index.ts            # API base URL, feature flags
├── public/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── tailwind.config.js
└── .env
```

---

## API Integration

### Backend Base URL

```typescript
// src/config/index.ts
export const config = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000',
};
```

### Shared Types (Mirror from Backend)

```typescript
// src/types/index.ts

export interface ChatRequest {
  message: string;
  topK?: number;       // default: 10
  threshold?: number;  // default: 0.3
}

export interface CaseMetadata {
  caseId: string;
  sourceUrl: string;
  decisionDateBs: string;
  decisionDateAd: string;
  distance: number;
}

export interface ChatMetadata {
  caseIds: string[];
  sources: CaseMetadata[];
  totalChunksUsed: number;
  queryTime: number;
}

export interface ExportRequest {
  content: string;
  query: string;
  metadata: ChatMetadata;
}

export interface HealthResponse {
  status: string;
  chromadb: string;
  collection: string;
  documentCount: number;
  timestamp: string;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    retryAfter?: number;
  };
}
```

---

## SSE Streaming Integration

### Option A: Vercel AI SDK (Recommended)

The easiest approach — install `ai` and `@ai-sdk/react`:

```typescript
// src/hooks/useChat.ts
import { useChat } from '@ai-sdk/react';

export function useLegalChat() {
  const { messages, input, handleInputChange, handleSubmit, isLoading, error } = useChat({
    api: `${config.apiBaseUrl}/api/chat`,
    // The backend streams in Vercel AI SDK format
  });

  return { messages, input, handleInputChange, handleSubmit, isLoading, error };
}
```

### Option B: Manual SSE Implementation

If you prefer no dependency on Vercel AI SDK on the frontend:

```typescript
// src/api/chat.ts
export async function streamChat(
  request: ChatRequest,
  onToken: (token: string) => void,
  onMetadata: (metadata: ChatMetadata) => void,
  onError: (error: ApiError) => void,
  onDone: () => void,
): Promise<void> {
  const response = await fetch(`${config.apiBaseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    const error = await response.json();
    onError(error);
    return;
  }

  const reader = response.body?.getReader();
  const decoder = new TextDecoder();

  if (!reader) {
    onError({ error: { code: 'STREAM_ERROR', message: 'No response body' } });
    return;
  }

  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6);
        if (data === '[DONE]') {
          onDone();
          return;
        }
        try {
          const parsed = JSON.parse(data);
          if (parsed.type === 'text-delta') {
            onToken(parsed.textDelta);
          } else if (parsed.type === 'finish') {
            onMetadata(parsed.metadata);
          }
        } catch {
          // Skip non-JSON lines
        }
      }
    }
  }
  onDone();
}
```

### Chat Component Example

```tsx
// src/components/chat/ChatStream.tsx
import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  metadata?: ChatMetadata;
}

export function ChatStream() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom as tokens arrive
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSubmit = async () => {
    if (!input.trim() || isStreaming) return;

    const userMessage: Message = { role: 'user', content: input };
    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsStreaming(true);

    // Add empty assistant message that will be filled by streaming
    setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

    await streamChat(
      { message: input },
      (token) => {
        // Append each token to the last (assistant) message
        setMessages(prev => {
          const updated = [...prev];
          const last = updated[updated.length - 1];
          updated[updated.length - 1] = { ...last, content: last.content + token };
          return updated;
        });
      },
      (metadata) => {
        setMessages(prev => {
          const updated = [...prev];
          updated[updated.length - 1] = { ...updated[updated.length - 1], metadata };
          return updated;
        });
      },
      (error) => {
        // Handle error — show in UI
        console.error(error);
      },
      () => setIsStreaming(false),
    );
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((msg, i) => (
          <div key={i} className={msg.role === 'user' ? 'text-right' : 'text-left'}>
            {msg.role === 'assistant' ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {msg.content}
              </ReactMarkdown>
            ) : (
              <p>{msg.content}</p>
            )}
            {msg.metadata?.sources.map(src => (
              <a key={src.caseId} href={src.sourceUrl} target="_blank" rel="noreferrer">
                NKP Case {src.caseId}
              </a>
            ))}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); handleSubmit(); }} className="p-4 border-t">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Search Nepali Supreme Court cases..."
          disabled={isStreaming}
          className="w-full p-3 border rounded"
        />
      </form>
    </div>
  );
}
```

---

## PDF Export Integration

```typescript
// src/api/export.ts
export async function exportPdf(request: ExportRequest): Promise<Blob> {
  const response = await fetch(`${config.apiBaseUrl}/api/export/pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw new Error('PDF export failed');
  }

  return response.blob();
}

// Usage in component:
export function ExportButton({ content, query, metadata }: ExportRequest) {
  const handleExport = async () => {
    const blob = await exportPdf({ content, query, metadata });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mero-wakil-report-${Date.now()}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return <button onClick={handleExport}>Export to PDF</button>;
}
```

---

## Error Handling

### Rate Limit Handling

```typescript
// When the backend returns 429, show a countdown timer
if (response.status === 429) {
  const error: ApiError = await response.json();
  const retryAfter = error.error.retryAfter || 60;
  // Show: "Too many requests. Please wait {retryAfter} seconds."
  // Start a countdown timer in the UI
}
```

### Common Error States to Handle

| Error Code | HTTP Status | UI Behavior |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Show inline form validation error |
| `RATE_LIMIT_EXCEEDED` | 429 | Show cooldown timer, disable input |
| `CHROMA_UNAVAILABLE` | 503 | Show "Service temporarily unavailable" banner |
| `LLM_ERROR` | 502 | Show "AI service error, please try again" |
| `INTERNAL_ERROR` | 500 | Show generic error with retry button |
| `NO_RELEVANT_CASES` | 200 (in stream) | Normal — the AI response itself says "no cases found" |

---

## UI/UX Recommendations

### Layout
- Full-height chat interface (similar to ChatGPT)
- Sidebar for query history (future, when auth is added)
- Header with logo, theme toggle, export button

### Streaming UX
- Show a typing indicator (3 bouncing dots) while waiting for first token
- Render Markdown as it streams in (use `react-markdown`)
- Smooth auto-scroll as content arrives
- Show source links (NKP URLs) after streaming completes

### Case Display
- Each case in the response should be visually distinct (card or bordered section)
- Highlight key terms matching the user's query
- Collapsible sections for long case text (Facts, Judgment, etc.)
- Clickable NKP source URLs opening in new tab

### Responsive Design
- Desktop: Full chat + sidebar layout
- Tablet: Chat only, sidebar as drawer
- Mobile: Full-width chat, bottom input

---

## State Management

Recommended: **Zustand** for simplicity, or React Context if you prefer no additional dependency.

```typescript
// src/stores/chatStore.ts (Zustand example)
import { create } from 'zustand';

interface ChatState {
  messages: Message[];
  isStreaming: boolean;
  error: string | null;
  addMessage: (msg: Message) => void;
  appendToLastMessage: (token: string) => void;
  setStreaming: (v: boolean) => void;
  setError: (e: string | null) => void;
  clearMessages: () => void;
}

export const useChatStore = create<ChatState>((set) => ({
  messages: [],
  isStreaming: false,
  error: null,
  addMessage: (msg) => set((s) => ({ messages: [...s.messages, msg] })),
  appendToLastMessage: (token) =>
    set((s) => {
      const msgs = [...s.messages];
      const last = msgs[msgs.length - 1];
      msgs[msgs.length - 1] = { ...last, content: last.content + token };
      return { messages: msgs };
    }),
  setStreaming: (isStreaming) => set({ isStreaming }),
  setError: (error) => set({ error }),
  clearMessages: () => set({ messages: [] }),
}));
```

---

## Future Auth Integration

When the backend adds JWT authentication:

1. Add login/register pages
2. Store JWT in memory (not localStorage — XSS risk) or httpOnly cookie
3. Add `Authorization: Bearer <token>` header to all API calls
4. Handle 401 responses (redirect to login)
5. Add token refresh logic

```typescript
// src/api/client.ts (future)
export function getAuthHeaders(): Record<string, string> {
  const token = useAuthStore.getState().accessToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}
```

---

## CORS Configuration

The backend enables CORS for the frontend origin. In development:
- Backend runs on `http://localhost:3000`
- Frontend runs on `http://localhost:5173` (Vite default)
- Backend CORS allows `http://localhost:5173`

In production, set the `CORS_ORIGIN` env var on the backend to the frontend's domain.

---

## Environment Variables

```env
# .env
VITE_API_BASE_URL=http://localhost:3000
```

---

## Development Workflow

```bash
# Install
npm install

# Dev server
npm run dev

# Build
npm run build

# Preview production build
npm run preview
```

### Running with Backend

1. Start ChromaDB: `docker compose up -d` (in backend repo)
2. Start backend: `npm run dev` (in backend repo)
3. Start frontend: `npm run dev` (in frontend repo)
4. Open `http://localhost:5173`

---

## Key Dependencies

```json
{
  "dependencies": {
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "react-router-dom": "^6.x",
    "react-markdown": "^9.x",
    "remark-gfm": "^4.x",
    "zustand": "^5.x"
  },
  "devDependencies": {
    "typescript": "^5.x",
    "vite": "^6.x",
    "@vitejs/plugin-react": "^4.x",
    "tailwindcss": "^4.x",
    "autoprefixer": "^10.x"
  }
}
```

Optional (if using Vercel AI SDK on frontend):
```json
{
  "dependencies": {
    "@ai-sdk/react": "^1.x"
  }
}
```
