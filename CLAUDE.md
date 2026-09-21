# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project
English Jet: React 18 + Vite 8 + Tailwind v4 SPA for learning EN→ES vocabulary with Leitner spaced repetition, flashcard/typing/cloze study sessions, server-side neural TTS, and an optional multi-user backend (Vercel Functions + Turso/libSQL). UI strings, comments and docs are in Spanish; keep that.

`AGENTS.md` is the project changelog (problem → solution per feature). **Every significant change gets an entry there** (project rule). It is history, not a spec: it can lag the code (e.g. it still mentions `pendingWords`; the context exposes `dueWords`). Trust the code.

## Commands
```bash
npm run dev            # Vite + dev-only CSV edit endpoints + api/ handlers mounted as middleware (no `vercel dev`)
npm run build          # tsc -b (app + node + api tsconfigs) && vite build → dist/
npm run lint           # oxlint (react, typescript, oxc plugins; ignores public/ dist/)
npm run preview        # serve dist/
npm run db:migrate     # apply db/schema.sql to TURSO_DATABASE_URL from .env.local (local: file:.data/dev.db)
npm run download:voice # fetch the Piper voice model into api/_models/ (gitignored; build runs it too)
npm run fetch:examples # regenerate public/extra_examples.csv from Tatoeba (needs curl + bunzip2)
```
Type-check alone: `npx tsc -b`. There is **no test runner and no checked-in tests**. Past E2E checks were ad hoc headless Firefox + geckodriver scripts and curl smoke tests, never committed. Verification = `npx tsc -b` + `npm run lint` + manual run; for api changes, curl against `npm run dev`.

Local backend setup: `cp .env.example .env.local && npm run db:migrate && npm run download:voice`. `REGISTRATION_CODE` empty = open registration. The voice model (~80 MB, gitignored) is required by `/api/tts`; `npm run build` downloads it too.

## Architecture

### Two runtime modes, one provider
`src/services/deckStore.ts` defines `DeckStore`; `VocabularyProvider` receives it as a **prop** and knows nothing about local vs remote. `src/App.tsx` picks the store from auth state and remounts the provider with `key={user?.id ?? "anon"}` — that remount is the entire identity-switch mechanism. Do not add cross-mode reload logic.

| | `localDeckStore` | `remoteDeckStore` |
|---|---|---|
| Source of words | CSV `public/duo_cards_en_export.csv` + progress in localStorage | `GET /api/cards` + `/api/activity` |
| Word `id` | `englishTerm` (renaming migrates progress/mySentence keys) | synthetic UUID (stable across renames) |
| add/edit/delete | write-through: rewrites whole CSV via dev server; only works under `npm run dev` (probe `/api/csv-editable` must return **exactly 204**) | write-through, awaited |
| progress / activity / mySentence | localStorage | **optimistic fire-and-forget** PATCH/POST (never block the study session) |

Never persist the word list in localStorage — only progress (`vocabulary_progress`) and prefs. Legacy keys `vocabulary_learned`/`vocabulary_words` are migrated on read in `src/data/words.ts`.

### Routing between welcome / app
`AuthProvider` sets `backendAvailable=true` only when `GET /api/auth/me` returns a clean JSON 401 with `code:"unauthorized"`. 404, SPA HTML fallback or network error ⇒ static build ⇒ local mode, account UI hidden. With backend and no session → `WelcomeScreen`; in dev it offers "continue without account" when `/api/csv-editable` is 204.

### Leitner + session
`src/data/words.ts`: boxes 0–5, `INTERVAL_DAYS=[0,1,3,7,14,21]` (days granted on *entering* a box), `promote` = box+1, `demote` = always box 1 due today, `learned` ≡ `box===5`. `dueWords = words with due <= today`. `StudySession.tsx`: `buildSession` puts reviews (box>0) before fresh cards before the size cap; exactly one Leitner transition per word per session (`failedOnce` guard); `history` snapshots power real undo (`undoReview` reverts box/due and the activity log).

**StrictMode rule**: side effects (persist, activity log) run in callback bodies, never inside `setState` updaters — StrictMode double-invokes updaters and would double-count. Same reason `logActivity` fires on "Continuar"/answer, not on submit.

### `api/` (Vercel Functions)
- Web-standard `Request → Response`. One `withHandler("route", fn)` per file, branching on `req.method`, re-exported under each allowed method (`export const GET = handler; export const POST = handler`).
- **Intra-`api/` imports must use `.js` extensions** (`../_lib/db.js`) even though files are `.ts` — Vercel transpiles without bundling.
- `_lib/http.ts`: `HttpError(status, code)` → `{error: code}`; `readJsonBody` requires `application/json` (this is the CSRF belt alongside SameSite=Lax cookies) and caps at 64 KB. `_lib/session.ts`: cookie `ej_session`, DB stores only sha256(token); `requireUser` throws 401. Every card query is scoped `WHERE user_id`; foreign ids → 404, never 403.
- **Adding a route**: also register it in `resolveApiRoute()` in `vite.config.ts`, or it will not exist under `npm run dev`. Dynamic params (`[id]`, `[action]`) arrive as query params (`pathParam`).
- Schema is applied only by `npm run db:migrate`, never at cold start. Future schema changes: numbered `db/migrations/NNN_*.sql` (convention stated in `db/schema.sql`; `scripts/migrate.mjs` currently applies only `schema.sql`).

### TTS
- All UI audio goes through `speakEnglish()` in `src/services/tts.ts`: server voice → `GET /api/tts?text=` with a client-side LRU of object URLs → browser voice fallback (with a 60 s backoff after 5xx/429). The probe requires `content-type: audio/*` because the SPA fallback answers 200 with HTML.
- `/api/tts` synthesizes in the function itself: Piper `en_US-lessac-medium` via `sherpa-onnx-node` (native addon) + MP3 via `wasm-media-encoders` (`api/_lib/tts-engine.ts`), once per text, cached as a BLOB in Turso `tts_cache` and shared by all users; per-user daily char quota in `tts_usage`. Voice and speed are part of the cache key: changing them invalidates without a migration. `encode()`/`finalize()` return views into WASM memory: copy before the next call.
- The model lives in `api/_models/` (gitignored, downloaded by `scripts/download-voice.mjs` at build) and is bundled into the function by `includeFiles` in `vercel.json`. Keep the function under Vercel's 250 MB limit (model ~80 MB + sherpa ~32 MB).
- The server voice needs a session, so it is only offered when the store is remote (`ttsAvailable`). Client-side Piper was removed on purpose (AGENTS.md §27 explains why it could not be made fast). Do not reintroduce a browser-side model.

### Assets / build
- `server.watch.ignored` excludes the CSV so saving an edit does not full-reload.
- Tailwind v4: tokens live in `@theme` in `src/index.css`; there is no `tailwind.config.js`.
