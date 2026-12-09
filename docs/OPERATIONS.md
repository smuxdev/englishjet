# English Jet operations and new-project playbook

Verified on 2026-12-09. This file is repository documentation and a portable handoff for another coding-agent session. It contains identifiers and procedures, never credentials. Recheck account access before provisioning anything.

## 1. Infrastructure inventory

| Resource | Value | Evidence |
| --- | --- | --- |
| Local source | `/home/samuel/code/englishjet` | Workspace |
| GitHub repository | https://github.com/smuxdev/englishjet | Git remote and GitHub API |
| Git remote | `git@github.com:smuxdev/englishjet.git` | `git remote -v` |
| Repository visibility / default branch | Public / `main` | GitHub API |
| GitHub authenticated account | `smuxdev` (Samuel González Izquierdo) | `gh api user`; repository admin and push permissions verified |
| Production site | https://englishjet.vercel.app | GitHub repository homepage; live GET `/` returned 200 |
| Hosting | Vercel; project `englishjet` | `.vercel/project.json`; live response headers |
| Vercel project ID | `prj_HpBw6pqsFgpFQEre1TBDmZAs9yw6` | Local project link |
| Vercel team ID | `team_ES6hnZjdQYbZuZZkZF5bhujL` | Local project link |
| Vercel authenticated account / scope | `babytruckdriver-5926` / `babytruckdriver-5926s-projects` | Live CLI account, teams and project API |
| Vercel runtime | Node.js `24.x`, Vite framework, Fluid compute, functions in `iad1` | Live project API and deployed function inspection |
| Vercel Git integration | `smuxdev/englishjet`, production branch `main` | Live project API |
| Database service | Turso Cloud, libSQL (SQLite-compatible) | Live Turso Platform API |
| Turso organization | `babytruckdriver` | Live organization list |
| Database name | `englishjet` | Live database list |
| Database ID | `01a03d13-7c01-7a3c-a827-3b090520fe4f` | Live database list |
| Database URL | `libsql://englishjet-babytruckdriver.aws-eu-west-1.turso.io` | Live database hostname |
| Database group / primary region | `default` / `aws-eu-west-1` | Live database list |
| Local development database | `file:.data/dev.db` | `.env.local`; separate from production |

Latest GitHub-recorded production deployment at inspection: commit `6354eb56f4732331dbe8b64836c4862eff271087`, successful on 2026-09-21. Its immutable URL is `https://englishjet-f4gg889ed-babytruckdriver-5926s-projects.vercel.app`; it redirects unauthenticated visitors to Vercel login. Use the public production alias above for end users. Vercel confirms that this is the current production deployment (`dpl_BY8ueYZuNXQLZUmb23Je39EXY8wW`). Additional aliases: `https://englishjet-babytruckdriver-5926s-projects.vercel.app` and `https://englishjet-git-main-babytruckdriver-5926s-projects.vercel.app`. No custom domain appeared in the deployment inspection.

## 2. Access and credentials

Installed on this workstation: GitHub CLI `gh`, Vercel CLI, Turso CLI, Node.js 24 and npm. Authentication belongs to the workstation/account and is independent of the current folder.

```bash
gh api user --jq .login
gh repo view smuxdev/englishjet
vercel whoami
turso auth whoami
```

If needed, authenticate interactively:

```bash
gh auth login
vercel login
turso auth login
```

Access verified after the user refreshed login: GitHub `smuxdev`, Vercel `babytruckdriver-5926`, Turso `babytruckdriver` (personal organization). Vercel project/environment metadata and Turso schema reads succeeded. A pre-existing local credential also allowed read-only Turso Platform API discovery. Platform credentials manage organizations/databases; database tokens authorize SQL access. Do not treat them as interchangeable. Sessions can expire; recheck before the next project.

Secrets live in ignored environment files and Vercel's environment settings. `.env.example` is the tracked template. Never print or commit passwords, invitation codes, tokens, cookies, or downloaded environment files. No secret needs to be copied into this guide or into a new agent prompt.

| Variable | Purpose | Where needed |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | `file:` URL locally; `libsql:` URL remotely | Backend and migration process |
| `TURSO_AUTH_TOKEN` | Token scoped to the target database; unnecessary for local SQLite | Remote backend and migrations |
| `REGISTRATION_CODE` | Invitation code; empty means open registration | Backend registration |
| `TTS_MODEL_DIR` | Optional model-path override | TTS backend only |

Never prefix database credentials with `VITE_`: those variables are exposed to the browser. `VERCEL_OIDC_TOKEN` is a platform-issued temporary credential, not an application secret to reuse.

The cached `.vercel/.env.production.local` contains literal `[SENSITIVE]` placeholders for the database settings. It is not a usable production migration environment. Obtain a valid database token using authorized Turso access. Do not overwrite `.env.local` with production credentials.

## 3. Application structure

- Frontend: React 18, TypeScript, Vite 8, Tailwind 4; `src/`, entry `src/App.tsx`.
- Backend: `api/` Vercel Functions using `Request -> Response` and HTTP method exports. Keep explicit `.js` extensions on backend relative imports for Node ESM.
- Development: `devApi()` in `vite.config.ts` runs the same handlers through Vite's `ssrLoadModule`. Register new API routes in `resolveApiRoute()` as well as creating their function files.
- Database client: `api/_lib/db.ts`, lazy singleton using `@libsql/client`.
- Schema: `db/schema.sql`. Setup script: `scripts/migrate.mjs`.
- Auth: `api/auth/[action].ts`, `api/_lib/session.ts`, `api/_lib/password.ts`; opaque sessions, hashed tokens in DB, httpOnly cookies, scrypt passwords, DB-backed login throttling.
- Request validation and logging: `api/_lib/http.ts`, `api/_lib/log.ts`; wrap new handlers with `withHandler` and constrain queries by authenticated user ID.
- Data-store boundary: `src/services/deckStore.ts`, local/remote implementations; provider remounts on identity changes.
- Production assets are served by Vercel; functions and database remain server-side. Local SQLite is for development; function filesystems are not persistent database storage.

The production backend presents a welcome/login screen to anonymous users. A static-only deployment has no backend and falls back to CSV/localStorage. `npm run preview` serves frontend assets only; it does not validate production functions. Missing DB variables in a deployed backend are a configuration error, not a supported production mode.

## 4. Local development and validation

Use Node.js 24 to match the linked Vercel runtime. From the repository:

```bash
npm ci
# Only if .env.local does not already exist:
cp .env.example .env.local
npm run db:migrate
npm run download:voice
npm run dev
```

The template uses `file:.data/dev.db`, no remote database token, and open local registration. `.data/` is ignored. Avoid overwriting an existing `.env.local`.

Before publishing code:

```bash
npm run lint
npm run build
```

Build runs voice-model download, TypeScript project checks and Vite bundling. There is no committed `npm test` command or automated E2E suite in the current repository; historical checks in `AGENTS.md` are not a checked-in test runner.

Smoke-test backend registration/login/logout, CRUD, cross-user access denial, and persistence after reload against a development/test database. For this application also check TTS with a real authenticated session. Anonymous GET `/api/auth/me` returning JSON `401 unauthorized` confirms the auth route exists, but does not prove a database connection: that path can return before accessing SQL.

## 5. GitHub operations

```bash
git pull --ff-only origin main
git switch -c feat/describe-change
# Implement and validate.
git add <specific-files>
git commit -m "feat: describe change"
git push -u origin feat/describe-change
gh pr create --base main --fill
```

Direct pushes to `main` can publish production through Vercel's Git integration. Inspect the diff and validate before pushing. Documentation changes also trigger deployment if the integration has no ignore-build rule.

Inspect deployment history without Vercel credentials:

```bash
gh api repos/smuxdev/englishjet/deployments
# Use a returned deployment ID:
gh api repos/smuxdev/englishjet/deployments/DEPLOYMENT_ID/statuses
```

## 6. Vercel deployment and inspection

After login, verify the scope and project before mutations:

```bash
vercel teams ls
vercel project inspect englishjet
vercel ls englishjet
vercel env ls
```

The current folder is linked by ignored `.vercel/project.json`. If relinking, select the existing `englishjet` project in the verified scope. Do not create a duplicate project accidentally.

Expected build configuration: Vite, repository root, `npm run build`, output `dist`, Node.js 24.x. `vercel.json` additionally packages `api/_models/**` with `api/tts.ts`, allows 30 seconds for TTS and sets immutable caching on fingerprinted assets.

Verified publishing path: connected GitHub repository `smuxdev/englishjet`, production from `main`; feature branches produce previews through the Git integration. Build/install/output overrides are unset, so Vercel uses Vite defaults. Vercel also supports explicit CLI deployments:

```bash
vercel          # Preview
vercel --prod   # Production
```

Provision database and required environment variables before the first full deployment. Live environment metadata confirms `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, and `REGISTRATION_CODE` are configured as Sensitive in both Production and Preview, with no Development entries. Their values were not extracted; Preview database isolation is not verified. Variables are target-specific: use a separate Preview database; configure Development if using Vercel's local environment download. Environment changes require a new deployment to take effect.

`vercel env pull` downloads variables for application development. `vercel pull --environment=production` downloads project settings and cached variables for `vercel build`; these are different workflows. Sensitive values may be unavailable in downloaded files. Keep local SQLite configuration separate.

After deployment, inspect the returned deployment URL, logs in the Vercel project dashboard, public alias, auth, a real SQL-backed operation and persistence. Deployment rollback restores code, not database changes; keep migrations compatible with the previous app version.

## 7. Database setup, changes and recovery

### Existing production database

After authenticating to the organization:

```bash
turso org list
turso org switch babytruckdriver
turso db list
turso db show englishjet
turso db show englishjet --url
turso db shell englishjet "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

The live table list matches the source schema: `users`, `sessions`, `cards`, `activity`, `login_attempts`, `tts_cache`, and `tts_usage`. Column definitions/indexes were not compared in this audit; verify those before a schema change. Vocabulary is per user; the CSV is example/import content, not the production source of truth. The database is approximately 1.4 MB and delete protection is currently disabled. The database is in `aws-eu-west-1` while functions execute in `iad1`; assess regional alignment for the next application rather than copying this cross-region placement.

### Creating a fresh database

Use a unique project/environment name and the verified organization/group:

```bash
turso db create my-new-project --group default --wait
turso db show my-new-project --url
```

Generate a database-scoped token with `turso db tokens create my-new-project`, capturing stdout directly into an ignored private file or secret store rather than displaying it in agent output. Configure the resulting URL/token in the new project's Production environment. Use a separate database/token for previews. Existing group region is not a universal choice: choose locality for the new app and verify Vercel function region.

For a new database, apply the schema using a private ignored `.env.production.local` containing valid `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`:

```bash
node --env-file=.env.production.local scripts/migrate.mjs
```

For local SQLite, use `npm run db:migrate` (loads `.env.local`). The build does not apply schema automatically. Never run production migration commands merely to inspect the project.

### Changing an existing schema

The existing migration script executes **only `db/schema.sql`**. `CREATE TABLE IF NOT EXISTS` does not add columns or modify existing tables. The schema comment mentions numbered migrations, but `db/migrations/` and its runner do not yet exist.

For the first schema evolution in a new project, implement ordered SQL migrations with a database migration-history table and transactional application where supported. Maintain the fresh-install schema as well. Test both a fresh database and an upgrade from the previous schema. Use additive migrations first, backfill, switch readers/writers, then remove old structures in a later release. Do not paste `ALTER TABLE` into the bootstrap and rerun it indefinitely.

For an explicitly reviewed one-off SQL operation, `turso db shell <database> "<SQL>"` is available. Record schema changes in versioned migrations; do not make untracked production edits.

### Backup and restore

Before a structural production change, export to a private location outside the repository:

```bash
turso db export englishjet --output-file /private/backup/location/englishjet-before-change.db
```

Create the destination directory first. Preserve any companion `.db-wal` or `.db-log` files emitted by the installed CLI with the snapshot. Test restore into a separate database before relying on the backup. For a consolidated SQLite snapshot, `turso db create restore-check --from-file /private/backup/location/snapshot.db --wait` creates an isolated restore target. Do not restore over the running database or assume an app rollback restores data. Backups contain private account data and password hashes.

## 8. Creating another application with this stack

Recommended baseline: React + TypeScript + Vite + Tailwind frontend, Vercel Functions backend, Turso/libSQL persistence, local SQLite development, and GitHub-to-Vercel deployment. Keep domain features out of the infrastructure baseline.

1. Read the new application's specification. Establish project slug, repository visibility, registration/access model, and required integrations. Recheck authenticated accounts, available quotas and target organization/scope.
2. Create the app in its new folder with fresh Git history. Reuse reviewed infrastructure patterns from this repository; do not copy `.git`, `.vercel`, `.env*` secrets, `.data`, `node_modules`, `dist`, account data, or model downloads. Recreate a sanitized `.env.example`.
3. Implement the domain schema and versioned migration runner, API validation/auth/authorization/logging, frontend and error handling. Use user-scoped queries for private data. Reuse the auth implementation only after reviewing its fit for the new product (e.g. recovery/verification requirements).
4. Configure local SQLite and run the complete local workflow. Add appropriate API/integration checks; validate ownership isolation and persistence.
5. Create a new GitHub repository under the verified owner. Example for a **private** new repository (English Jet itself is public):

   ```bash
   git init -b main
   git add <reviewed-source-files>
   git commit -m "feat: initial application"
   gh repo create smuxdev/my-new-project --private --source=. --remote=origin --push
   ```

6. Create independent production and preview databases, issue scoped tokens, apply schema, and capture nonsecret resource IDs/regions in the new project's operations file.
7. Create a new Vercel project, link only the new folder, set Node/framework/build/output, and connect only the new repository. After choosing the verified Vercel scope:

   ```bash
   vercel project add my-new-project --scope VERIFIED_SCOPE
   vercel link --yes --project my-new-project --scope VERIFIED_SCOPE
   vercel git connect https://github.com/smuxdev/my-new-project.git --scope VERIFIED_SCOPE
   ```

8. Configure server-only URL/token/invitation settings for Production and Preview. `vercel env add VARIABLE production` and `vercel env add VARIABLE preview` accept interactive values or stdin. Supply secrets without logging them. Verify Git production branch `main`.
9. Run lint, types, build and relevant tests. Deploy a preview, validate frontend/API/database end to end, then deploy production using the authorization granted for the new project.
10. Deliver the repository URL, public app URL, Vercel project/scope, Turso database/organization/region, environment variable names, migration commands, verification results and any remaining blockers. Record them in the new repository.

English Jet's speech synthesis is optional domain functionality: `scripts/download-voice.mjs`, `sherpa-onnx-node`, `wasm-media-encoders`, `api/_models`, TTS tables and TTS-specific Vercel configuration are unnecessary for apps without speech. CSV editing, Leitner progress, Tatoeba and IPA are also domain-specific. Preserve the deployment and persistence pattern without inheriting these features by default.

## 9. Handoff prompt for a new folder/session

```text
Read /home/samuel/code/englishjet/docs/OPERATIONS.md before starting.
Use English Jet's GitHub + Vercel + Turso operational pattern for this new application.
Work in the current folder and use independent repository, Vercel project and databases.
Recheck account sessions, scope/organization and live provider requirements.
Do not copy English Jet secrets, users, database contents, or Vercel project link.
Implement the following specification, publish to GitHub, provision its database,
deploy it, verify persistence and deliver all resource URLs and operations documentation:
[insert application specification]
```

This explicit path makes the handoff work across conversations; do not assume another session has this chat's history. On another workstation, copy this guide or provide access to the repository.

## 10. Authoritative references

- [Vercel Git deployments](https://vercel.com/docs/git)
- [Vercel CLI deployments](https://vercel.com/docs/cli/deploy)
- [Vercel environment configuration](https://vercel.com/docs/environment-variables)
- [Vercel local project cache](https://vercel.com/docs/cli/pull)
- [Turso database creation](https://docs.turso.tech/cli/db/create)
- [Turso SQL shell](https://docs.turso.tech/cli/db/shell)
- [Turso database tokens](https://docs.turso.tech/cli/db/tokens/create)
- [Turso database export](https://docs.turso.tech/cli/db/export)
