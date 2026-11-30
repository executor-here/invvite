# Invvite

Print-inspired social invitation studio running full-stack on **Cloudflare Workers (`*.workers.dev`)** with **Firebase Auth + Firestore** for user accounts and saved projects, and **Cloudflare D1** for chunked binary image storage.

---

## Architecture Overview

- **Frontend:** Vite 8 + React 19 + Tailwind CSS v4 SPA served directly from Cloudflare Static Assets (`not_found_handling: "single-page-application"`).
- **Worker API (`src/worker.ts`):** Hono API (`run_worker_first: ["/api/*"]`) with Web Crypto Firebase JWKS JWT verification, tiered per-UID & per-IP rate limiting, bounded render queue, HMAC-signed synthesis spec tokens, and signed binary asset delivery.
- **Database (Structured State):** Firebase Firestore (`/users/{uid}/projects/{projectId}` + `revisions`, `assets`, `messages` subcollections) protected by ESLint-verified `firestore.rules`.
- **Image Vault (Binary Assets):** Cloudflare D1 (`ASSETS_DB`) storing PNG/WebP images in 512 KB chunks (avoiding D1's 2 MB single-row limit and requiring no credit card or GCS bucket), with automatic 48-hour pruning of unpromoted `tmp/` renders.

---

## Local Development

1. Copy `.env.example` to `.env.local` and fill in your `VITE_FIREBASE_*` values.
2. Create a `.dev.vars` file (gitignored) for local Worker secrets:
   ```env
   FIREBASE_PROJECT_ID=your-firebase-project-id
   GROQ_API_KEY=gsk_...
   GEMINI_API_KEY=...
   POLLINATIONS_API_KEY=...
   SPEC_SIGNING_SECRET=replace-with-32-char-random-hex
   ```
3. Apply the local D1 migration and start the dev server:
   ```bash
   npm install
   npm run db:migrate:local
   npm run dev
   ```

---

## Deploying to `*.workers.dev` via Private GitHub Repo & Cloudflare Git Integration

### 1. Push to a Private GitHub Repository
`.gitignore` already excludes `.env*`, `.dev.vars`, `.wrangler/`, `.aistudio/`, `metadata.json`, and `firebase-applet-config.json` so no secrets or internal workspace metadata are pushed.

```bash
git init
git add .
git commit -m "Initial Cloudflare Workers release"
git branch -M main
git remote add origin git@github.com:<your-user>/<your-private-repo>.git
git push -u origin main
```

GitHub Actions (`.github/workflows/ci.yml`) automatically runs TypeScript typechecking, Firestore security rules linting, the unit/route/golden-eval test suite, and a full production build check on every push and PR.

### 2. Provision the Cloudflare D1 Asset Database (One-Time)
```bash
npx wrangler login
npx wrangler d1 create invvite-assets
```
Copy the returned `database_id` into `wrangler.jsonc` (`d1_databases[0].database_id`), commit + push that ID, then apply the remote D1 schema once:
```bash
npm run db:migrate:remote
```

### 3. Connect Cloudflare Dashboard Git Integration
In **Cloudflare Dashboard → Workers & Pages → Create → Workers → Connect to Git**:
1. Select your private GitHub repository (`main` branch).
2. Configure commands:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
3. Under **Build → Variables and Secrets (Build Variables)**, add your public Firebase web config:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_DATABASE_ID`
4. Under **Settings → Variables and Secrets (Runtime Secrets)** (or via `npx wrangler secret put <NAME>`), add:
   - `FIREBASE_PROJECT_ID` (same project ID as `VITE_FIREBASE_PROJECT_ID`)
   - `GROQ_API_KEY`
   - `GEMINI_API_KEY` (optional fallback)
   - `POLLINATIONS_API_KEY` (optional)
   - `SPEC_SIGNING_SECRET` (required in production — generate with `openssl rand -hex 24`)

### 4. Firebase Console One-Time Setup
1. **Authorized Domains:** Go to **Firebase Console → Authentication → Settings → Authorized domains** and add your deployed `<worker-name>.<subdomain>.workers.dev` hostname so Google sign-in popups work.
2. **Anonymous Sign-In:** Under **Authentication → Sign-in method**, enable **Anonymous** so guests can try Invvite before signing in with Google.
3. **Firestore Rules:** Deploy `firestore.rules` if you update them later (`firebase deploy --only firestore:rules`).

---

## Scripts

- `npm run dev` — Runs Vite + local Cloudflare Workers (`workerd`) on port 3000.
- `npm run build` — Builds the client SPA and Worker bundle into `dist/`.
- `npm run deploy` — Builds and deploys manually via Wrangler.
- `npm run lint` — Runs `tsc --noEmit`.
- `npm run lint:rules` — Lints `firestore.rules` with `@firebase/eslint-plugin-security-rules`.
- `npm test` — Runs unit, Worker route, D1 storage, and offline golden-set eval tests.
- `npm run eval:live` — Optional manual live LLM eval against the 10 golden briefs.
