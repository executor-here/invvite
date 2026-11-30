# Invvite — Codebase, Product & UI Technical Documentation

> **Purpose**: Comprehensive architecture, product, UI/UX, and engineering reference for senior developer review and advisory feedback.  
> **App**: **Invvite** — Print-Grade Social Invitation Studio  
> **Stack**: React 19 · TypeScript · Tailwind CSS v4 · Vite 8 · Express 4 · Node.js 22 (native TS) · PostgreSQL (Cloud SQL) + Drizzle ORM · Firebase Auth · Groq (`openai/gpt-oss-120b`) + Gemini fallback · Pollinations AI

---

## 1. Product Overview

### Core Value Proposition
Invvite turns a rough, natural-language event brief into two strictly separated deliverables governed by a print-editorial specification (`sys.md`):
1. **Clean, print-inspired invitation artwork** — maximum 3 lines of legible text on the artwork (*Headline*, *Date line with verified weekday*, *Short venue name*), generated across multiple social aspect ratios from a single approved visual concept.
2. **Ready-to-paste host caption** — carries all logistical details (time, full address, RSVP notes, personal host voice) so the image stays clean and error-free.

### Core User Workflow
```text
[1. Home Composer]
  User enters rough brief + selects target platforms/formats
        │
        ▼
[2. Clarification Pass] (/api/clarify)
  LLM checks 5 dimensions (date, venue, tone, visual_vibe, audience).
  • If all essentials are present → skips directly to Step 3.
  • If gaps exist → renders 1–4 inline skippable questions in chat.
        │
        ▼
[3. Editorial Synthesis + Moodboard Proof] (/api/synthesize → /api/moodboard)
  Generates concept, energy (quiet|warm|loud), print direction, 3–4 hex palette,
  3-line on-image text, moodboard prompt, invitation artwork prompt, caption,
  and deterministic locked seed. Renders a 4:3 moodboard proof on the canvas.
        │
        ▼
[4. Open Multi-Turn Studio Chat + Approval & Multi-Ratio Export]
  Chat stays unlocked. User can:
  • Ask normal questions / print advice / caption edits → text reply (/api/chat)
  • Request visual changes → revises spec & re-renders moodboard (/api/revise)
  • Ask for extra platform sizes → renders missing formats (/api/generate-resolution)
  • Request a brand-new invite → triggers full pipeline inline in same thread
  • Click "Approve & export" → sequentially renders all selected formats & saves to DB
```

### Supported Platforms & Output Formats (`src/lib/studio-logic.ts`)
| Platform | Formats | Aspect Ratios | Target Export px | Generation px (Pollinations) |
| :--- | :--- | :--- | :--- | :--- |
| **Instagram** | Story*, Square*, Portrait | `9:16`, `1:1`, `3:4` | `1080×1920`, `1080×1080`, `1080×1440` | `768×1344`, `1024×1024`, `896×1152` |
| **WhatsApp** | Status*, Forward Card, Wide Banner | `9:16`, `1:1`, `16:9` | `1080×1920`, `1080×1080`, `1600×900` | `768×1344`, `1024×1024`, `1280×720` |
| **LinkedIn** | Feed Post*, Event Cover, Vertical Post | `1:1`, `16:9`, `3:4` | `1200×1200`, `1920×1080`, `1200×1600` | `1024×1024`, `1280×720`, `896×1152` |
| **Luma / Eventbrite** | Event Header*, Social Preview | `16:9`, `1:1` | `1600×900`, `1080×1080` | `1280×720`, `1024×1024` |

*\*Default selected when toggling a platform on. Initial default on load: Instagram Story + Instagram Square.*

### Hidden Developer Mode (`?dev=1`)
Appending `?dev=1` to the URL unlocks non-production diagnostics (`isDevFlagEnabled()` in `src/lib/ascii-field.ts`):
- Sidebar link to the live `sys.md` Spec Viewer (`SysSpecView`).
- Starter test briefs on the Home screen.
- Collapsible pipeline execution traces (`CollapsibleStepCard`) in the conversation pane.
- Stripped clichés, raw `deSlopedPrompt`, renderer model names, and locked seeds on the canvas.

---

## 2. System Architecture & Runtime

### High-Level Architecture
```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Browser SPA (React 19 + Vite 8 + Tailwind v4)                            │
│  ├── AuthContext (Firebase Auth Web SDK — Google Popup Sign-In)          │
│  ├── useInvitationStudio (central state & async workflow orchestrator)   │
│  ├── client-cache.ts (in-memory SWR-style query cache for Projects/Spec) │
│  ├── studio-proof-canvas.ts (Canvas 2D fallback renderer + PNG export)   │
│  └── UI Shell: ChatSidebar | HomeComposer | ConversationPane | Canvas    │
└───────────────────────────────────┬──────────────────────────────────────┘
                                    │ HTTP JSON + Bearer Firebase ID Token
                                    ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Express 4 Server (`server.ts`, Port 3000)                                │
│  Dev: `tsx server.ts` + Vite middlewareMode                              │
│  Prod: `node server.ts` (Node 22 native TS) + static `dist/`             │
│                                                                          │
│  ├── Rate Limiters (in-memory sliding window: AI 30/5m, Image 45/5m)     │
│  ├── Auth Middleware (`requireAuth` → Firebase Admin `verifyIdToken`)    │
│  ├── LLM Client (`src/server/llm-client.ts`)                             │
│  │     ├── Reads `sys.md` verbatim (cached in memory)                    │
│  │     ├── Injects authoritative UTC calendar block (`calendar-context`) │
│  │     ├── Primary: Groq API (`openai/gpt-oss-120b`, JSON mode)          │
│  │     └── Fallback: @google/genai (`gemini-4-hydrogen` →                │
│  │                   `gemini-3.1-flash-lite` → `gemini-4-neon`)          │
│  ├── Image Client (`src/server/image-client.ts`)                         │
│  │     └── Serialized queue (650ms gap) → Pollinations AI → Base64 URI   │
│  └── Persistence (`src/db/repository.ts` via Drizzle ORM + `pg.Pool`)    │
└──────────────────────────┬───────────────────────┬───────────────────────┘
                           │                       │
                           ▼                       ▼
           ┌───────────────────────┐   ┌─────────────────────────────────┐
           │ Cloud SQL PostgreSQL  │   │ External APIs                   │
           │ • users               │   │ • api.groq.com (allowlisted)    │
           │ • projects            │   │ • Google GenAI API              │
           │ • project_revisions   │   │ • gen.pollinations.ai           │
           │ • generated_assets    │   │ • Firebase Auth (token verify)  │
           └───────────────────────┘   └─────────────────────────────────┘
```

### Repository Structure
```text
/
├── server.ts                      # Express server, API routes, Vite dev / static prod serving
├── sys.md                         # Visual & editorial system prompt injected into all LLM calls
├── index.html                     # Entry HTML, Google Fonts (Fraunces, Plus Jakarta Sans, JetBrains Mono)
├── vite.config.ts                 # Vite + React + Tailwind v4 + unbundled asset copy hook
├── package.json                   # Scripts: dev, start, build, lint
├── .env.example                   # Env contract (GROQ_*, GEMINI_API_KEY, POLLINATIONS_*, APP_URL)
├── firebase-applet-config.json    # Firebase project config (loaded via fs.readFileSync on server)
└── src/
    ├── main.tsx & App.tsx         # Root mount + top-level layout & pane switching
    ├── index.css                  # Tailwind v4 import + monochrome CSS custom properties
    ├── context/AuthContext.tsx    # Firebase Auth state, Google popup sign-in, getIdToken()
    ├── middleware/auth.ts         # Express Bearer JWT verifier via firebase-admin
    ├── db/
    │   ├── index.ts               # Global singleton pg.Pool (max 10) + Drizzle instance
    │   ├── schema.ts              # 4 tables + Drizzle relations + JSONB types
    │   ├── repository.ts          # User upsert + transactional project CRUD + batch list query
    │   └── drizzle.config.ts      # Drizzle Kit PostgreSQL migration config
    ├── server/
    │   ├── llm-client.ts          # Groq primary + Gemini fallback, clarify/synthesize/revise/chat
    │   ├── image-client.ts        # Pollinations model discovery, serialized queue, proxy to data URI
    │   ├── calendar-context.ts    # Regex date extractor + 28-day authoritative weekday table
    │   ├── rate-limit.ts          # In-memory sliding-window IP rate limiter (max 2,000 buckets)
    │   └── *.test.ts              # Unit tests for calendar resolution & rate limiting
    ├── hooks/
    │   └── useInvitationStudio.ts # ~1,578 LOC central state & workflow orchestrator
    ├── lib/
    │   ├── studio-logic.ts        # Platform/resolution catalog, validation, seed hash, Pollinations URL builder
    │   ├── studio-api.ts          # Typed fetch wrappers with 1-shot retry on transient 429/502/HTML errors
    │   ├── studio-proof-canvas.ts # Client Canvas 2D fallback renderer (moodboard + ratio proofs) & PNG download
    │   ├── client-cache.ts        # Custom in-memory stale-while-revalidate query hook + deduplication
    │   ├── conversation-types.ts  # Thread entry types, home greetings, saved-project thread rehydration
    │   ├── drafting-progress.ts   # 4-stage pipeline stepper derivation
    │   ├── format-picker.ts       # Compact format summary labels & first-name helper
    │   ├── ascii-field.ts         # Dev-flag check & ASCII frame helpers
    │   ├── ascii-sharks/          # Interactive canvas-based ASCII ocean & sharks backdrop for HomeComposer
    │   ├── firebase.ts / firebase-admin.ts
    │   └── *.test.ts              # Unit tests (logic, progress, picker, dev flag)
    └── components/
        ├── ChatSidebar.tsx        # Collapsible desktop sidebar / mobile drawer, saved projects, Google account menu
        ├── HomeComposer.tsx       # Hero landing view with ASCII ocean, auto-growing textarea, FormatPopover
        ├── FormatPopover.tsx      # Accessible platform tabs + format checkboxes + quick Add/Clear footer
        ├── ConversationPane.tsx   # Chat stream, DraftingProgress, inline clarification card, unlocked chat composer
        ├── DraftingProgress.tsx   # 4-step editorial pipeline progress bar
        ├── CollapsibleStepCard.tsx# Dev-only pipeline telemetry accordion
        ├── GammaCanvasPane.tsx    # Right workspace pane (Moodboard / Exports / Copy tabs + Batch PNG download)
        ├── canvas/
        │   ├── ArtboardSkeletonView.tsx # Pre-synthesis proportional format skeletons
        │   ├── MoodboardReviewView.tsx  # 4:3 moodboard, Concept/Direction/Energy strip, hex swatches, 3-col directives
        │   ├── ExportsGalleryView.tsx   # Save bar, partial-failure recovery banner, 2-col asset grid w/ PNG download
        │   └── CopySpecView.tsx         # Editable caption textarea, copy button, 3-line text spec, revision list
        ├── LightboxModal.tsx      # Native `<dialog>` fullscreen artwork inspector with focus restoration
        └── SysSpecView.tsx        # Dev-mode read-only `sys.md` viewer
```

---

## 3. AI, Prompting & Image Pipeline

### LLM Provider Waterfall (`src/server/llm-client.ts`)
Every AI operation injects `sys.md` verbatim as the system prompt, plus an authoritative UTC calendar block (`calendar-context.ts`) that pre-computes today's date, the next 28 days, and exact weekdays for any ISO/`Month Day`/`Day Month` dates mentioned in the brief (preventing LLM weekday hallucinations).

1. **Primary — Groq (`openai/gpt-oss-120b`)**:
   - Triggered when `GROQ_API_KEY` is configured and not in cooldown.
   - Calls `https://api.groq.com/openai/v1/chat/completions` (strictly host-allowlisted to `api.groq.com` over HTTPS) with `response_format: { type: "json_object" }` and a `45s` abort timeout.
   - Cooldown circuit breaker: `10 min` on 401/403, `30s` on 429/5xx, `15s` on network/timeout errors.
2. **Automatic Fallback — Gemini (`@google/genai`)**:
   - Triggered if `GROQ_API_KEY` is absent, cooling down, or fails.
   - Sequential attempt ladder (bounded to `maxOutputTokens: 2400`):
     1. `gemini-4-hydrogen` (`ThinkingLevel.LOW`, strict `responseSchema`, `20s` timeout)
     2. `gemini-3.1-flash-lite` (no thinking config, `responseMimeType: "application/json"` **without** nested `responseSchema` grammar constraints to prevent constrained-decoding stalls, `25s` timeout)
     3. `gemini-4-neon` (`ThinkingLevel.LOW`, strict `responseSchema`, `30s` timeout)
   - Immediately aborts retries on `API_KEY_INVALID`.

### Multi-Turn Chat Intent Router (`/api/chat` → `runStudioChatTurn`)
After the first invitation is drafted, the chat composer remains unlocked. Incoming messages (plus the last 10–12 user/assistant turns and current synthesis context) are classified by the LLM into one of 4 structured intents:
- `text_reply`: General Q&A, print/paper advice, or wording help. Optionally returns `updatedCaption` to directly patch the editable Copy tab without re-rendering images.
- `revise_current`: Visual/style/palette/text adjustments to the active invitation → calls `/api/revise` and re-renders the moodboard.
- `export_formats`: Renders additional requested format IDs (validated against `ALL_RESOLUTIONS`) and appends them to existing exports without wiping already-rendered PNGs.
- `generate_new_invite`: Starts the full `clarify → synthesize → moodboard` pipeline inline in the same conversation thread while resetting `savedProjectId` so the new invite saves as its own project.

### Image Generation Pipeline (`src/server/image-client.ts`)
- **Provider**: Pollinations AI (`https://gen.pollinations.ai/image/<encodedPrompt>`), with optional `POLLINATIONS_API_KEY` Bearer auth.
- **Model Discovery**: Queries `/image/models` and `/v1/models` (cached 10 minutes), prioritizing configured primary (`flux` / `mai-2.7-flash`) → fallback (`zimage`) → `flux` → `zimage` → `turbo`.
- **Rate-Limit Protection**: Module-level serialized Promise queue (`scheduleOutboundRender`) enforcing `MIN_REQUEST_GAP_MS = 650ms` between outbound renders, plus up to 2 retries per model on retryable errors (`408`, `429`, `5xx`), `45s` timeout, and `15 MB` max payload cap.
- **Proxy to Data URI**: Images are fetched server-side and returned to the browser as `data:<mime>;base64,...` strings (avoiding CORS tainting during PNG download and keeping API keys server-side).
- **Self-Reference Guard**: Explicitly strips Pollinations URLs from `referenceImageUrl` (`isSelfPollinationsUrl`) because passing a generated Pollinations URL back as `image=` caused upstream timeouts/500s; visual continuity instead relies on the locked seed + shared prompt directives.
- **Local Fallback Renderer (`src/lib/studio-proof-canvas.ts`)**: If Pollinations fails on the moodboard or any resolution, users can click **"Create typographic proof"** to generate a deterministic, contrast-checked (WCAG 4.5:1 luminance calculation) print proof PNG directly on an offscreen HTML5 Canvas using the synthesized palette, paper grain, and 3-line typography.

---

## 4. Backend API & Persistence

### REST Endpoints (`server.ts`)
Express mounts `express.json({ limit: '15mb' })` to accommodate base64 Data URI image payloads during project saves.

| Method & Route | Auth | Rate Limit | Purpose |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | Public | None | Provider config status (`groqConfigured`, `groqModel`, `geminiConfigured`, `pollinationsKeyConfigured`) |
| `GET /api/sys-prompt` | Prod-only `requireAuth` | None | Returns raw `sys.md` text for dev spec viewer |
| `POST /api/clarify` | Public | 30 req / 5m / IP | Analyzes brief (10–2000 chars) → returns 0–4 clarifying questions |
| `POST /api/synthesize` | Public | 30 req / 5m / IP | Runs `sys.md` synthesis → returns `SynthesisResult` + deterministic `lockedSeed` |
| `POST /api/revise` | Public | 30 req / 5m / IP | Applies feedback (3–1000 chars) to current synthesis → returns updated spec + new seed |
| `POST /api/chat` | Public | 30 req / 5m / IP | Routes post-generation chat messages into `text_reply` / `revise_current` / `export_formats` / `generate_new_invite` |
| `POST /api/moodboard` | Public | 45 req / 5m / IP | Renders `1024×768` (4:3) moodboard image via Pollinations |
| `POST /api/generate-resolution` | Public | 45 req / 5m / IP | Renders a specific platform format (`spec.genWidth × spec.genHeight`) with 3-line text directive |
| `GET /api/projects` | `requireAuth` | None | Lists signed-in user's projects + batch-fetched revisions & assets |
| `POST /api/projects` | `requireAuth` | None | Creates a new project with revisions & assets in a single DB transaction |
| `PUT /api/projects/:id` | `requireAuth` | None | Updates an owned project in place (verifies `userId` ownership) |
| `DELETE /api/projects/:id` | `requireAuth` | None | Deletes an owned project (cascades to revisions & assets) |

### Database Schema (`src/db/schema.ts` — PostgreSQL / Drizzle ORM)
```text
users (1) ──< projects (N) ──< project_revisions (N)
                  │
                  └──< generated_assets (N)
```
- **`users`**: `id (serial PK)`, `uid (text unique — Firebase UID)`, `email`, `display_name`, `created_at`. Upserted lazily on first authenticated API call (`getOrCreateUser`).
- **`projects`**: `id`, `user_id (FK cascade)`, `title`, `raw_prompt`, `selected_platforms (jsonb)`, `selected_resolutions (jsonb)`, `clarifications (jsonb)`, `de_sloped_prompt`, `moodboard_prompt`, `invitation_caption`, `design_directives (jsonb)`, `on_image_text (jsonb)`, `moodboard_url (text — base64 data URI)`, `locked_seed (int)`, `status`, `created_at`, `updated_at`.
- **`project_revisions`**: `id`, `project_id (FK cascade)`, `revision_number`, `feedback`, `updated_prompt`, `updated_caption`, `moodboard_url`, `seed`, `created_at`.
- **`generated_assets`**: `id`, `project_id (FK cascade)`, `resolution_id`, `platform`, `format_label`, `aspect_ratio`, `width`, `height`, `image_url (text — base64 data URI)`, `seed`, `model_used`, `created_at`.

### Security & Validation Controls
- **Auth**: Firebase ID tokens verified server-side via `firebase-admin`; every project query scopes by `and(eq(projects.id, projectId), eq(projects.userId, userId))`.
- **SSRF Prevention**: Outbound URLs strictly allowlist `https://api.groq.com` (`llm-client.ts`) and `https://gen.pollinations.ai` / `https://image.pollinations.ai` (`studio-logic.ts`).
- **XSS / Image Safety**: React text bindings only (no `dangerouslySetInnerHTML`); `isSafeImageUrl()` permits only `https:`, `/src/assets/`, or explicit raster/svg `data:image/*;base64,` URIs; images use `referrerPolicy="no-referrer"`.
- **Native Node 22 Compatibility**: Server imports use explicit `.ts` extensions and `fs.readFileSync` for `firebase-applet-config.json` (avoiding Node 22 `ERR_IMPORT_ATTRIBUTE_MISSING` crashes on Cloud Run).

---

## 5. Frontend & UI/UX Architecture

### Design System & Visual Identity (`src/index.css`, `index.html`)
- **Aesthetic**: Pure dark monochrome editorial studio chrome so generated invitations and custom color palettes are the only color on screen.
- **Tokens**:
  - Surfaces: `--bg: #0A0A0A`, `--sidebar: #050505`, `--surface: #141414`, `--surface-2: #222222`
  - Ink: `--text: #F5F5F5`, `--text-2: #A3A3A3`, `--text-3: #6B6B6B`
  - Hairlines: `--border: rgba(255,255,255,0.1)`, `--border-focus: rgba(255,255,255,0.28)`
  - High-contrast Primary CTA: `--accent: #FFFFFF` with `--accent-fg: #0A0A0A`
- **Typography**:
  - Display: `Fraunces` (editorial serif, weight 400, tight tracking `-0.02em`)
  - UI Body: `Plus Jakarta Sans`
  - Technical / Dev Mode: `JetBrains Mono` + `.tabular-nums` for dimensions and counters
- **Accessibility & Motion**: Full `focus-visible` outlines, keyboard navigation (`ArrowLeft/Right/Up/Down`, `Home/End`, `Escape`, focus trap in `FormatPopover`), native `<dialog>` with focus restoration in `LightboxModal`, inline 4-second auto-dismiss delete confirmations (zero `window.alert`/`window.confirm`), and global `prefers-reduced-motion` clamp.

### Layout & Workspace Modes (`src/App.tsx`)
1. **Collapsible Left Sidebar (`ChatSidebar`)**: `260px` desktop rail / `276px` mobile overlay drawer. Holds Brand home button, "New invitation", collapsible saved `Projects` list with inline hover-revealed delete confirmation, dev-only `sys.md Spec` link, and Google Sign-In / account popover.
2. **Mode A — `home` (`HomeComposer`)**:
   - Centered `720px` floating composer over an interactive full-bleed ASCII ocean/sharks canvas (`src/lib/ascii-sharks/`, pointer-reactive with cleared center and radial headline scrim for contrast).
   - Rotating sample brief placeholders (pauses on focus or reduced motion), auto-growing textarea (`72px–280px`), embedded `FormatPopover`, and `Enter`-to-submit.
3. **Mode B — `conversation` (12-column desktop split: 5 cols Chat / 7 cols Canvas; tabbed `Chat | Canvas` with unread dot on mobile `<1024px`)**:
   - **Left — `ConversationPane`**:
     - User bubbles, 4-stage `DraftingProgress` stepper (*Reading brief → Art direction → Moodboard → Export*), inline skippable clarification card (`A few quick details`), assistant replies, inline retry card on clarify/synthesis failure, and the always-unlocked bottom chat composer with `FormatPopover`.
   - **Right — `GammaCanvasPane`**:
     - Header with project title, format count, **Approve & export** / **Export +N** / **Download all (N)** / **Delete** controls, and 3 canvas tabs:
       - **Moodboard (`MoodboardReviewView`)**: 4:3 image with Inspect lightbox button, loading state displaying derived palette chips + 3-line headline preview, **Concept / Direction / Energy** strip, derived hex swatch bar, and 3-column **Art direction** breakdown (Composition, Typography, Lighting & paper).
       - **Exports (`ExportsGalleryView`)**: Google sign-in / save-in-place status strip, partial-failure batch fallback banner, and 2-column responsive format grid with per-card PNG download, lightbox inspect, retry, and local proof fallback.
       - **Copy (`CopySpecView`)**: Live editable `invitationCaption` textarea with char counter, unsaved/synced indicator, Save Changes CTA, Copy button, 3-line On-Image Text breakdown, and Revision history list.

### Client State & Concurrency (`src/hooks/useInvitationStudio.ts`)
- Central custom hook managing workspace mode, brief/clarification state, synthesis, moodboard, exports, revisions, chat turns, and project persistence.
- **Race Condition Guard**: Increments `workflowEpochRef.current` whenever starting a new brief, opening a saved project, or resetting; every async callback checks `epoch === workflowEpochRef.current` before mutating state so slow responses from abandoned sessions never corrupt the active view.
- **Client Query Cache (`src/lib/client-cache.ts`)**: Lightweight custom SWR cache with in-flight request deduplication, `45s` stale time for `projects:<uid>`, optimistic cache updates on save/delete, and `AbortController` cleanup.

---

## 6. Testing & Verification

Run via `npx tsx --test src/lib/*.test.ts src/server/*.test.ts` (**21 unit tests passing**):
- `src/lib/studio-logic.test.ts`: Platform/resolution selection invariants, brief validation, clarification skip/payload rules, PNG filename sanitization, `isSafeImageUrl` allowlisting, Pollinations URL construction & host allowlist.
- `src/lib/drafting-progress.test.ts`: Stage transitions across clarify/pause/synthesize/moodboard/export, dimension label deduping.
- `src/lib/format-picker.test.ts`: Summary label formatting & display-name extraction.
- `src/lib/ascii-field.test.ts`: Aspect-ratio ASCII framing & `?dev=1` flag parsing.
- `src/server/calendar-context.test.ts`: ISO/Month-Day/Day-Month parsing, upcoming year rollover, invalid date rejection (e.g., Feb 30), 28-day reference block.
- `src/server/rate-limit.test.ts`: Sliding-window enforcement, `429` + `Retry-After` header, window expiration reset.

Build & type-check commands: `npm run lint` (`tsc --noEmit`), `npm run build` (`vite build`), `npm start` (`node server.ts`).

---

## 7. Known Gaps, Trade-Offs & Questions for Senior Review

Below are the most important technical and product areas where senior architectural advice would be high-leverage:

### 1. Gap Between `sys.md` and Actual Image Prompts (Highest Product Priority)
- **Positive/Negative Prompt Leakage**: `sys.md` Section 6 specifies keeping exclusions in a negative-prompt field rather than the main prompt, yet `normalizeSynthesis` fallbacks append `Strict exclusions: No neon...` into the positive prompt, and `buildPollinationsImageUrl()` does not pass a separate `negative_prompt` parameter. Diffusion models often render objects named in `"No ..."` clauses.
- **No Structured Prompt Compiler**: The LLM writes free-form `moodboardPrompt` and `deSlopedPrompt` paragraphs, which occasionally drift into generic work-desk props or cream-and-olive defaults (`normalizeSynthesis` still hardcodes `#F4F1EA` / `#4B5842` as fallback swatches despite `sys.md` Section 3 forbidding cream-and-olive defaults).
- **No Anti-Repetition Memory**: `sys.md` Sections 2 & 3 require never repeating the same direction or palette twice in a row, but synthesis is stateless across invitations.
- **URL Length Truncation**: `buildPollinationsImageUrl` truncates prompts at `1,400` chars via URL path encoding; verbose prompts risk silently clipping the trailing framing/text instructions.

### 2. Base64 Image Storage in PostgreSQL (`projects.moodboard_url`, `generated_assets.image_url`)
- Currently, Pollinations responses are converted to base64 Data URIs and persisted directly into PostgreSQL `TEXT` columns (necessitating `express.json({ limit: '15mb' })`).
- **Risk**: `GET /api/projects` returns every project with **all** base64 moodboards and assets in a single JSON response. Once a user saves 10–20 multi-format projects, payload sizes and DB bloat will degrade load times significantly.
- **Candidate Improvement**: Offload PNGs to Google Cloud Storage / S3 and store only object keys/URLs in PostgreSQL, plus split `GET /api/projects` into lightweight sidebar metadata + `GET /api/projects/:id` detail fetches.

### 3. Single-Instance In-Memory Server State
- Rate-limiter buckets (`rate-limit.ts`), Groq circuit-breaker cooldown (`llm-client.ts`), Pollinations model discovery cache, and the outbound render queue (`image-client.ts`) all live in Node process memory.
- **Risk**: On horizontally scaled Cloud Run instances, per-IP rate limits and Pollinations burst pacing will not be shared across replicas. (Acceptable for low-traffic single-instance MVP; Redis/Upstash or Cloud Tasks needed for scale.)

### 4. `useInvitationStudio.ts` Monolith (~1,578 LOC)
- A single hook owns 30+ `useState` variables and every API workflow. Because many `useCallback` hooks close over `synthesis`, `assets`, `revisions`, and `entries`, dependency arrays are large and subtle stale-closure bugs are easy to introduce when extending chat flows.
- **Candidate Improvement**: Decompose into a `useReducer` / XState-style workflow state machine + dedicated hooks (`useProjectLibrary`, `useChatSession`, `useExportPipeline`) or adopt TanStack Query for server state.

### 5. Chat Persistence & In-Place Update Destructiveness
- Free-form Q&A turns from the unlocked chat are client-only; reopening a saved project reconstructs a synthetic thread from `rawPrompt`, `clarifications`, and `revisions`, losing conversational Q&A history.
- `updateUserProject()` deletes and re-inserts all `project_revisions` and `generated_assets` rows inside a transaction on every save, churning primary keys and overwriting original `created_at` timestamps.

### 6. Database Indexing & Production Observability
- `schema.ts` defines foreign keys (`projects.user_id`, `project_revisions.project_id`, `generated_assets.project_id`) without explicit B-tree indexes (PostgreSQL does not auto-index FK columns). Adding indexes on `(user_id, updated_at)` and `project_id` is an easy win.
- AI endpoints (`/api/clarify`, `/api/synthesize`, `/api/chat`, `/api/moodboard`, `/api/generate-resolution`) are intentionally unauthenticated so guests can try Invvite before signing in—relying solely on IP rate limiting (`x-forwarded-for`, which can be spoofed unless Express `trust proxy` is configured explicitly for Cloud Run's load balancer).
- Multi-format exports currently execute sequentially on the client with `450ms` sleeps between HTTP calls; moving batch export to a server-side job with SSE streaming would make mobile backgrounding and progress reporting much more resilient.
