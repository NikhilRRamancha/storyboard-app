# The Perfect Prison — Storyboard Studio

A React, Vite, and TypeScript storyboard app with a Node.js API designed for Vercel. Its project files and deployable app are contained in this folder.

## Architecture

- **Frontend:** React + Vite. The application provides its own email/password sign-up and sign-in screens.
- **Authentication:** Self-hosted Better Auth. User profiles, password hashes, sessions, and verification records live in the app's PostgreSQL database; sessions use secure HTTP-only cookies. No hosted identity provider is used.
- **API:** Vercel Node.js functions under `api/`, protected by Better Auth database-backed sessions.
- **Database:** PostgreSQL via Drizzle ORM and Postgres.js. Use a local PostgreSQL database for development and a separate Neon PostgreSQL database for production; both use the same schema and migrations.
- **Ownership:** Every script belongs to the registered app user who created it. API reads and writes are scoped to that owner.
- **Data model:** Scripts contain ordered acts, acts contain ordered scenes, and scenes contain timecoded dialogue cues. Deleting a parent cascades to its children.
- **Images:** Scene references currently store image URLs. Binary photo uploads are not implemented.

The database holds script titles, loglines, runtime, acts, scene order and timing, locations and notes, story beats, props, shot/tone details, image URLs, and dialogue text/delivery notes.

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
4. The Vercel production build runs `npm run db:migrate` before building the app. Preview deployments skip migrations. Ensure `DATABASE_URL_UNPOOLED` is set to the direct Neon URL (its hostname must not contain `-pooler`) before the first production deployment. The build fails rather than silently skipping migrations if this variable is missing or pooled.

5. Deploy through the linked Vercel project or its Git integration. Keep development, preview, and production database environment variables separate.

## API overview

- `GET/POST /api/scripts` — list owned scripts and create a script.
- `ALL /api/auth/*` — Better Auth email/password registration, sign-in, session, and sign-out.
- `GET/PATCH/DELETE /api/scripts/:scriptId` — read, edit, or remove an owned script.
- `GET/POST /api/acts?scriptId=...` — list or add acts.
- `PATCH/DELETE /api/acts/:actId` — rename or remove an act.
- `GET/POST /api/scenes?actId=...` — list or add scenes.
- `PATCH/DELETE /api/scenes/:sceneId` — update or remove a scene.
- `GET/PUT /api/dialogue?sceneId=...` — read or replace a scene's dialogue cues.

## Useful commands

```powershell
npm run build
npm run lint
npm run db:generate
npm run db:migrate
npm run db:seed
```

AI-assisted writing and file uploads are future additions; no AI provider, hosted identity provider, or media-storage service is currently connected.
