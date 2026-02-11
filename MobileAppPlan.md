# Mero Wakil - Mobile App Plan (React Native)

> **Purpose**: This document provides everything needed to build the React Native mobile app for Mero Wakil in a separate project. It covers the same API as the web frontend but addresses mobile-specific concerns: offline behavior, native features, performance, and platform differences.
>
> **Target Stack**: React Native (Expo) with TypeScript
>
> **Backend Reference**: See `Plan.md` in the `merowakil-backend` repository for full API documentation.
> **Web Frontend Reference**: See `FrontendPlan.md` for shared API types and integration patterns.
>
> **Backend Status**: Code complete. Runtime setup in progress — re-embedding migration must be run before the backend API is functional. See Plan.md "Phase 1b" checklist.

---

## Quick Context

Mero Wakil is an AI-powered Nepali legal research assistant. Users query past Supreme Court cases in natural language, and the AI streams back structured, citation-backed responses. The mobile app consumes the same backend API as the web frontend.

### What the Backend Provides
- `POST /api/chat` — SSE streaming chat (legal case search)
- `POST /api/export/pdf` — PDF export of AI responses
- `GET /api/health` — Health check
- Rate limiting: 10 req/min chat, 5 req/min export per IP
- Future: JWT auth, user accounts, video calling

---

## Recommended Tech Stack

| Component | Technology | Why |
|---|---|---|
| Framework | React Native (Expo SDK 52+) | Cross-platform, shared knowledge with React web |
| Language | TypeScript | Type safety, shared types across all apps |
| Navigation | Expo Router (file-based) | Similar to Next.js, familiar pattern |
| State Management | Zustand | Same as web frontend, shared patterns |
| HTTP Client | Native `fetch` | SSE streaming support |
| Markdown Rendering | `react-native-markdown-display` | Render AI responses |
| PDF Viewer | `expo-sharing` + `expo-file-system` | Download and share exported PDFs |
| Storage | `expo-secure-store` | Secure token storage (for future auth) |
| Haptics | `expo-haptics` | Tactile feedback on actions |

---

## Project Structure (Recommended)

```
merowakil-mobile/
├── app/                          # Expo Router file-based routes
│   ├── _layout.tsx               # Root layout (navigation container)
│   ├── index.tsx                 # Home/chat screen
│   ├── chat/
│   │   └── index.tsx             # Main chat interface
│   ├── history/
│   │   └── index.tsx             # Query history (future)
│   ├── settings/
│   │   └── index.tsx             # Settings screen
│   └── auth/                     # Future: login/register
│       ├── login.tsx
│       └── register.tsx
├── src/
│   ├── api/
│   │   ├── client.ts             # Base API client config
│   │   ├── chat.ts               # SSE streaming (same logic as web)
│   │   └── export.ts             # PDF export
│   ├── components/
│   │   ├── chat/
│   │   │   ├── ChatInput.tsx     # Text input with send button
│   │   │   ├── ChatBubble.tsx    # Message bubble (user/AI)
│   │   │   ├── StreamingText.tsx # Animated streaming text display
│   │   │   ├── CaseCard.tsx      # Case result card
│   │   │   └── TypingIndicator.tsx
│   │   ├── export/
│   │   │   └── ExportButton.tsx  # PDF export + share
│   │   └── ui/
│   │       ├── Button.tsx
│   │       ├── Input.tsx
│   │       └── LoadingSpinner.tsx
│   ├── hooks/
│   │   ├── useChat.ts            # SSE streaming hook
│   │   ├── useExport.ts          # PDF download + share hook
│   │   └── useKeyboard.ts       # Keyboard avoidance helpers
│   ├── stores/
│   │   └── chatStore.ts          # Same Zustand store as web
│   ├── types/
│   │   └── index.ts              # Shared types (identical to web frontend)
│   ├── utils/
│   │   ├── formatDate.ts
│   │   └── haptics.ts            # Haptic feedback utilities
│   └── config/
│       └── index.ts              # API URL, feature flags
├── assets/
│   ├── images/
│   └── fonts/
├── app.json                      # Expo config
├── package.json
├── tsconfig.json
└── .env
```

---

## API Integration

### Shared Types

The types are **identical** to the web frontend. Copy them directly from `FrontendPlan.md` or create a shared npm package:

```typescript
// src/types/index.ts — IDENTICAL to web frontend
export interface ChatRequest {
  message: string;
  topK?: number;
  threshold?: number;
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

export interface ApiError {
  error: {
    code: string;
    message: string;
    retryAfter?: number;
  };
}
```

### SSE Streaming on React Native

React Native supports `fetch` with streaming via `ReadableStream` (Expo SDK 50+). The implementation is nearly identical to the web:

```typescript
// src/api/chat.ts
import { config } from '../config';

export async function streamChat(
  request: ChatRequest,
  onToken: (token: string) => void,
  onMetadata: (metadata: ChatMetadata) => void,
  onError: (error: ApiError) => void,
  onDone: () => void,
): Promise<void> {
  try {
    const response = await fetch(`${config.apiBaseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      // React Native fetch supports streaming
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
  } catch (err) {
    onError({
      error: {
        code: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Network error',
      },
    });
  }
}
```

### Important: React Native SSE Polyfill

If your Expo/RN version doesn't support `ReadableStream` on `fetch`, use `react-native-sse` or `expo-server-sent-events`:

```bash
npx expo install react-native-sse
```

```typescript
// Alternative SSE approach using EventSource polyfill
import EventSource from 'react-native-sse';

export function createChatStream(request: ChatRequest) {
  // Note: EventSource is GET-only, so you may need a
  // query-param approach or stick with fetch streaming
}
```

The `fetch` + `ReadableStream` approach (shown above) is preferred because the chat endpoint uses POST.

---

## PDF Export on Mobile

Mobile PDF export differs from web — instead of triggering a browser download, you save the file and open the native share sheet:

```typescript
// src/hooks/useExport.ts
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { config } from '../config';

export function useExport() {
  const exportAndShare = async (request: ExportRequest) => {
    try {
      // Download PDF to local file system
      const response = await fetch(`${config.apiBaseUrl}/api/export/pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });

      if (!response.ok) throw new Error('Export failed');

      const blob = await response.blob();
      const filename = `mero-wakil-report-${Date.now()}.pdf`;
      const fileUri = `${FileSystem.documentDirectory}${filename}`;

      // Convert blob to base64 and write
      const reader = new FileReader();
      reader.readAsDataURL(blob);
      reader.onloadend = async () => {
        const base64 = (reader.result as string).split(',')[1];
        await FileSystem.writeAsStringAsync(fileUri, base64, {
          encoding: FileSystem.EncodingType.Base64,
        });

        // Open native share sheet
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(fileUri, {
            mimeType: 'application/pdf',
            dialogTitle: 'Share Case Report',
          });
        }
      };
    } catch (error) {
      console.error('Export failed:', error);
      throw error;
    }
  };

  return { exportAndShare };
}
```

---

## Mobile-Specific Concerns

### 1. Keyboard Handling

The chat input must handle the keyboard properly on both iOS and Android:

```tsx
import { KeyboardAvoidingView, Platform } from 'react-native';

<KeyboardAvoidingView
  behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
  keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
>
  {/* Chat messages + input */}
</KeyboardAvoidingView>
```

### 2. FlatList for Messages (Performance)

Use `FlatList` instead of `ScrollView` for the message list — it virtualizes long lists:

```tsx
<FlatList
  data={messages}
  renderItem={({ item }) => <ChatBubble message={item} />}
  keyExtractor={(_, i) => i.toString()}
  inverted={false}
  onContentSizeChange={() => flatListRef.current?.scrollToEnd()}
  keyboardDismissMode="interactive"
/>
```

### 3. Network State

Handle offline/poor connectivity gracefully:

```typescript
import NetInfo from '@react-native-community/netinfo';

// Check network before making requests
const netState = await NetInfo.fetch();
if (!netState.isConnected) {
  // Show offline banner
  // Disable chat input
}
```

### 4. Background / App State

Handle app going to background mid-stream:

```typescript
import { AppState } from 'react-native';

useEffect(() => {
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background' && isStreaming) {
      // Optionally: abort the stream and show partial results
      // Or: let it continue and show results when app resumes
    }
  });
  return () => sub.remove();
}, [isStreaming]);
```

### 5. Haptic Feedback

Add subtle haptic feedback for key actions:

```typescript
import * as Haptics from 'expo-haptics';

// On message send
await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

// On export complete
await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

// On error
await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
```

### 6. Deep Linking (Future)

When auth and sharing are added, support deep links:

```
merowakil://chat?query=land+disputes
merowakil://case/11000
```

Configure in `app.json`:
```json
{
  "expo": {
    "scheme": "merowakil"
  }
}
```

---

## Platform Differences (iOS vs Android)

| Feature | iOS | Android | Notes |
|---|---|---|---|
| SSE Streaming | Works with fetch | Works with fetch | Both support ReadableStream in Expo 50+ |
| PDF Sharing | Native share sheet | Native share sheet | Uses `expo-sharing` |
| Keyboard | `behavior="padding"` | `behavior="height"` | Different KeyboardAvoidingView configs |
| Status Bar | Light/dark automatic | Needs manual config | Use `expo-status-bar` |
| Safe Areas | Notch, Dynamic Island | Navigation bar | Use `react-native-safe-area-context` |
| Push Notifications | APNs | FCM | Use `expo-notifications` (future) |
| Biometric Auth | Face ID, Touch ID | Fingerprint | Use `expo-local-authentication` (future) |

---

## Future Features (Mobile-Specific)

### Push Notifications
When the backend adds case alerting:
- "New cases matching your saved searches have been added"
- Use `expo-notifications` with FCM (Android) and APNs (iOS)

### Offline Support
- Cache recent chat history locally using `expo-sqlite` or `@react-native-async-storage/async-storage`
- Show cached results when offline
- Queue queries and send when back online

### Voice Input
- Add microphone button for voice-to-text queries
- Use `expo-speech` for text-to-speech of AI responses
- Particularly useful for Nepali language queries

### Video Calling (Future Phase)
- Use `react-native-webrtc` or LiveKit React Native SDK
- Support for video call rooms between lawyers
- Screen sharing for document review

---

## State Management

Use the **same Zustand store** as the web frontend:

```typescript
// src/stores/chatStore.ts — IDENTICAL to web frontend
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

## Environment Variables

```env
# .env
EXPO_PUBLIC_API_BASE_URL=http://localhost:3000
```

Access via `process.env.EXPO_PUBLIC_API_BASE_URL` (Expo automatically exposes `EXPO_PUBLIC_*` variables).

For local development on a physical device, use your machine's local IP:
```env
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.100:3000
```

---

## Key Dependencies

```json
{
  "dependencies": {
    "expo": "~52.0.0",
    "expo-router": "~4.0.0",
    "expo-file-system": "~18.0.0",
    "expo-sharing": "~13.0.0",
    "expo-haptics": "~14.0.0",
    "expo-secure-store": "~14.0.0",
    "react": "18.3.1",
    "react-native": "0.76.x",
    "react-native-safe-area-context": "~5.0.0",
    "react-native-markdown-display": "^7.x",
    "zustand": "^5.x",
    "@react-native-community/netinfo": "^11.x"
  },
  "devDependencies": {
    "typescript": "^5.x",
    "@types/react": "~18.3.0"
  }
}
```

---

## Development Workflow

```bash
# Create project
npx create-expo-app merowakil-mobile --template tabs

# Install dependencies
npm install

# Start dev server
npx expo start

# Run on iOS simulator
npx expo run:ios

# Run on Android emulator
npx expo run:android

# Build for production
eas build --platform all
```

### Running with Backend (Local Development)

1. Start ChromaDB: `docker compose up -d` (in backend repo)
2. Start backend: `npm run dev` (in backend repo)
3. Find your local IP: `ifconfig | grep "inet " | grep -v 127.0.0.1`
4. Set `EXPO_PUBLIC_API_BASE_URL=http://<your-ip>:3000` in `.env`
5. Start Expo: `npx expo start` (in mobile repo)
6. Scan QR code with Expo Go on your phone

---

## Code Sharing Strategy

To maximize code reuse between web and mobile:

### Option A: Copy Shared Files (Simple)
Copy these files identically between projects:
- `src/types/index.ts`
- `src/stores/chatStore.ts`
- `src/api/chat.ts`
- `src/api/export.ts` (with platform-specific save logic)

### Option B: Shared npm Package (Scalable)
Create a `@merowakil/shared` package:
```
merowakil-shared/
├── src/
│   ├── types.ts
│   ├── api/chat.ts
│   ├── api/export.ts
│   └── stores/chatStore.ts
├── package.json
└── tsconfig.json
```

Install in both projects:
```bash
npm install ../merowakil-shared  # local link
# or publish to npm private registry
```

### Option C: Monorepo (Most Scalable)
Use a monorepo with Turborepo or Nx:
```
merowakil/
├── apps/
│   ├── backend/     # This Hono backend
│   ├── web/         # React web frontend
│   └── mobile/      # React Native mobile app
├── packages/
│   └── shared/      # Shared types, API clients, stores
├── turbo.json
└── package.json
```

Recommended: **Start with Option A** (copy files), migrate to Option B or C when the codebase grows.
