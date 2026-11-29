# The Perfect Prison — Storyboard Studio

A React, Vite, and TypeScript storyboard app with a Node.js API designed for Vercel. Its project files and deployable app are contained in this folder.

## Architecture

- **Frontend:** React + Vite. The application provides its own email/password sign-up and sign-in screens.
- **Client state:** TanStack React Query caches project, episode, and character data per signed-in workspace. Zustand holds shared UI selection and filters. Editable storyboard drafts remain in the query cache until saved; expiring asset URLs are refreshed without replacing those drafts.
- **Authentication:** Self-hosted Better Auth. User profiles, password hashes, sessions, and verification records live in the app's PostgreSQL database; sessions use secure HTTP-only cookies. No hosted identity provider is used.
- **API:** Vercel Node.js functions under `api/`, protected by Better Auth database-backed sessions.
- **Database:** PostgreSQL via Drizzle ORM and Postgres.js. Use a local PostgreSQL database for development and a separate Neon PostgreSQL database for production; both use the same schema and migrations.
- **Ownership:** Every script belongs to the registered app user who created it. API reads and writes are scoped to that owner.
- **Data model:** Scripts contain ordered acts, acts contain ordered scenes, and scenes contain ordered dialogue cues and character assignments. Dialogue cues can be linked to a character and include delivery notes and an optional MP3 sample. Drama characters can be shared at project level or scoped to one episode.
- **Assets:** Character portraits, voice samples, and dialogue MP3 files are stored privately in Neon Object Storage; scene reference images remain URL-based.

The database holds project format (movie, reel, or drama), script titles, loglines, runtime, acts, scene order and timing, locations and notes, story beats, props, shot/tone details, image URLs, and dialogue text/delivery notes. Movie projects start with a 120-minute timeline, reels with a 2-minute timeline, and drama projects organize 60-minute episode storyboards—with a subtitle and their own acts and scenes—under one drama board. Projects and individual episodes can be deleted from their respective lists.
New acts and scenes are numbered automatically by position: acts use Roman numerals (for example, `Act I`) and scenes use zero-padded numbers (for example, `Scene 01`).
Adding a scene opens a form to edit its title and choose the act it belongs to.
Changing a scene's start time or duration shifts the start times of all following scenes in act/scene order, including the first scene of each later act.
Character boards are available on movie/reel projects, drama boards, and individual drama episodes. Drama episodes show shared project characters alongside episode-only characters. Characters are grouped as main, supporting, or background, and their category can be changed from the character board. Character records can include multiple alias names, gender, age, descriptions, photos, and voice samples. The storyboard summary row shows a clickable character count beside Prop Ideas; it opens the scoped character list and lets you select characters for the current scene.
Scenes follow screenplay structure: scene number, INT./EXT. setting, location, time of day, transitions in/out, Action, subheaders/shots/intercuts, and dialogue with extensions (V.O., O.S., CONT'D) and parentheticals. Use **Import script** to paste or upload Fountain/plain screenplay text (PDF is not supported); scenes are added in a new act.

The Conversation timeline lets you add and edit dialogue in a form, select a character, write the line and delivery tone, optionally upload an MP3 (4 MB max), and drag dialogue bubbles to reorder them within a scene. Select adjacent bubbles and group them as an overlapping argument; each later bubble shows the preceding speaker's words up to the interruption point above the new line. Click the preceding line to set or adjust each cut-in, and ungroup it to return to regular dialogue.

## Local development

Requirements: Node.js 20.9+, npm, and PostgreSQL 19. Docker Desktop is only needed if you choose the optional container.

1. In PowerShell, open this folder. Create `.env.local` only if it does not already exist:

   ```powershell
   Copy-Item .env.example .env.local
   ```

   If `.env.local` already exists, keep its `DATABASE_URL` and add or update the authentication settings below without replacing the file.

2. Use either your installed PostgreSQL 19 server or the optional Docker container:

   ```powershell
   # Optional: only if you prefer the project's containerized database
   docker compose up -d postgres
   ```

   If you installed PostgreSQL locally, make sure its service is running and create a database (for example, `storyboard`) using pgAdmin or `createdb`. You do not need to run Docker.

3. Configure `.env.local`:
   - Set `DATABASE_URL` to your local database, for example `postgresql://<user>:<password>@localhost:5432/storyboard`. The example credentials in `.env.example` match the optional Docker container; replace them if your local PostgreSQL uses different credentials.
   - Set `BETTER_AUTH_SECRET` to at least 32 random characters. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Keep it private and do not commit it.
   - Set `BETTER_AUTH_URL=http://localhost:3000` and `BETTER_AUTH_TRUSTED_ORIGINS=http://localhost:3000`.
   - Set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, and `AWS_REGION` for the Neon branch that owns the private `storyboard-character-assets` bucket. Run `neon env pull --file .env.storage.local` to retrieve branch values, then copy only the `AWS_*` values into `.env.local` so the local `DATABASE_URL` is preserved. Keep these credentials server-only.
   - `SEED_OWNER_EMAIL` is only needed when importing the starter script; register that email in the app first.

   `.env.local` is ignored by Git. Passwords are hashed by Better Auth; the application does not store raw passwords.

4. Install packages, apply the checked-in migrations, and start Vercel's local frontend/API runner:

   ```powershell
   npm ci
   npm run db:migrate
   npm run dev:vercel
   ```

   Open `http://localhost:3000` and create an account. To import the starter film for that account, set `SEED_OWNER_EMAIL` to its registered email in `.env.local`, then run `npm run db:seed`.

`npm run dev` runs only the Vite frontend; it does not provide the API functions. Use `npm run dev:vercel` for the local Vercel frontend and API runtime without linking a Vercel project. This command loads `.env.local` into the local runtime. Email verification and password-reset emails are not enabled because no external mail service is configured. `npm run db:generate` creates a migration after a schema change. Review and commit the generated SQL, then use `npm run db:migrate` to apply it.

## Vercel deployment

1. Create a Vercel project with the project root set to `storyboard-app` (this folder). The included `vercel.json` configures the Vite build and output.
2. Create a separate Neon PostgreSQL database for production. Do not reuse the local database URL.
3. Add these environment variables in Vercel for each required environment:
   - `DATABASE_URL`: pooled production Neon connection string for the app.
   - `DATABASE_URL_UNPOOLED`: direct (non-pooled) production Neon connection string, scoped to Production. Vercel uses this only to apply migrations.
   - `BETTER_AUTH_SECRET`: at least 32 random characters, stored only as a server environment variable.
   - `BETTER_AUTH_URL`: the deployed app's canonical HTTPS origin.
   - `BETTER_AUTH_TRUSTED_ORIGINS`: comma-separated HTTPS origins for production/preview deployments that should accept sign-in requests.
   - `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, and `AWS_REGION`: private Neon Object Storage credentials for the deployed branch. Keep these server-only.
4. The Vercel production build runs `npm run db:migrate` before building the app. Preview deployments skip migrations. Ensure `DATABASE_URL_UNPOOLED` is set to the direct Neon URL (its hostname must not contain `-pooler`) before the first production deployment. The build fails rather than silently skipping migrations if this variable is missing or pooled.

5. Deploy through the linked Vercel project or its Git integration. Keep development, preview, and production database environment variables separate.

## API overview

- `GET/POST /api/scripts` — list owned scripts and create a script.
- `ALL /api/auth/*` — Better Auth email/password registration, sign-in, session, and sign-out.
- `GET/PATCH/DELETE /api/scripts/:scriptId` — read, edit, or remove an owned script; add `?episodeId=...` to read a drama episode's acts and scenes.
- `GET/POST /api/episodes?scriptId=...` — list or add episodes to a drama; new episodes require a subtitle.
- `DELETE /api/episodes/:episodeId` — remove an episode and its acts, scenes, and dialogue.
- `GET/POST /api/characters` — list visible characters for a script or create a project-/episode-scoped character.
- `PUT /api/characters/:characterId/assets?type=photo|voice` — upload a private character portrait or voice sample (4 MB max per file).
- `PUT /api/scene-characters?sceneId=...` — replace the character assignments for an owned scene.
- `GET/POST /api/acts?scriptId=...` — list or add acts; drama acts also require `episodeId`.
- `PATCH/DELETE /api/acts/:actId` — rename or remove an act.
- `GET/POST /api/scenes?actId=...` — list or add scenes.
- `PATCH/DELETE /api/scenes/:sceneId` — update or remove a scene.
- `GET/PUT /api/dialogue?sceneId=...` — read or replace a scene's dialogue cues.
- `PUT /api/scene-elements?sceneId=...` — replace a scene's subheaders, shots and intercuts.
- `POST /api/script-import` — import parsed screenplay scenes (heading, action, elements, dialogue, transitions, action notes between dialogue) into a new act, creating missing characters.
- `POST /api/script-parse` — AI parse of raw script text into the same scene structure. Uses the signed-in user's AI connections (Settings → AI); there is no server-wide key. The import modal falls back to the built-in parser on failure.
  Best input format is Fountain-style: blank lines between blocks, `INT. PLACE - TIME` headings, an ALL-CAPS character name on its own line, an optional `(parenthetical)`, then dialogue, and transitions like `CUT TO:`.
- `/api/ai-settings` — per-user AI connections (provider, base URL, models, key encrypted with AES-256-GCM, never returned). `GET` lists, `POST` adds, `PUT ?id=` edits, `DELETE ?id=` removes, `POST ?action=test[&id=]` tests, `POST ?action=reorder` sets priority. The primary connection is used first and the next ones are fallbacks on failure (bad key, no credit). Only tested connections are used and the Assistant button needs one. Production requires https and rejects private hosts, so Ollama is local-dev only.
- `PUT /api/dialogue/:cueId/audio` — upload or replace a dialogue cue's private MP3 sample (4 MB max).

Projects open at `/:projectId`; drama episodes open at `/:projectId/:episodeId`. Character boards have dedicated routes at `/:projectId/characters` and `/:projectId/:episodeId/characters`. Refreshing any of these routes opens the corresponding project, episode, or character board.

## Useful commands

```powershell
npm run build
npm run lint
node --import tsx --test tests\client-state.test.ts
npm run db:generate
npm run db:migrate
npm run db:seed
```

AI-assisted writing is a future addition. Character images and voice samples use private Neon Object Storage; no AI provider or hosted identity provider is connected.
