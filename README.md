# The Perfect Prison — Storyboard Studio

A React, Vite, and TypeScript storyboard app with a Node.js API designed for Vercel. Its project files and deployable app are contained in this folder.

## Architecture

- **Frontend:** React + Vite with React Router for project, episode, character, profile, and settings URLs. The application provides its own email/password sign-up and sign-in screens.
- **Page layout:** Route-specific pages live in `src/pages`; the shared workspace layout keeps editing state and dialogs mounted as users navigate between them.
- **Client state:** TanStack React Query caches project, episode, and character data per signed-in workspace. Zustand holds shared UI selection, filters, and assistant context and conversation input. Editable storyboard drafts remain in the query cache until saved; expiring asset URLs are refreshed without replacing those drafts.
- **Authentication:** Self-hosted Better Auth. User profiles, password hashes, sessions, and verification records live in the app's PostgreSQL database; sessions use secure HTTP-only cookies. No hosted identity provider is used.
- **API:** Vercel Node.js functions under `api/`, protected by Better Auth database-backed sessions.
- **Database:** PostgreSQL via Drizzle ORM and Postgres.js. Use a local PostgreSQL database for development and a separate Neon PostgreSQL database for production; both use the same schema and migrations.
- **Workspaces and collaboration:** Projects belong to a workspace and retain their individual owner. Each registered account gets a personal workspace; users can create additional workspaces or accept in-app invitations from their administrators. Workspace admins edit shared role permissions in Settings → Roles. Project owners, project admins, and workspace admins manage project membership and assign one or more roles per user in project settings. Permissions combine across a user's roles and changes to a role apply throughout its workspace. Settings → Users lists only project owners and members in the selected workspace, without project roles. Individual permission overrides are no longer applied; existing override data remains in the database but must be reviewed before migration because access can change. Project owners retain full access. Project-user management is reserved for project admins and workspace admins regardless of editable role permissions.
- **Access limitations:** Assigned project members can view scripts, characters, and wardrobe. Shared script and character editing is not yet implemented, even when a role grants those edit permissions; wardrobe editing follows the assigned roles. Workspace admins who are not project members can manage project settings but cannot view project content. Workspace invitations are in-app only, require an existing account, and do not send or verify email. Route guards alone do not secure APIs.
- **Project users:** In project settings, use **Add workspace member** to assign an existing workspace member and select their roles. Use the edit icon in the users table to change roles or remove a member from the project.
- **Data model:** Scripts contain ordered acts, acts contain ordered scenes, and scenes contain ordered dialogue cues and character assignments. Dialogue cues can be linked to a character and include delivery notes and an optional MP3 sample. Drama characters can be shared at project level or scoped to one episode.
- **Assets:** Character portraits, voice samples, and dialogue MP3 files are stored privately in Neon Object Storage; scene reference images remain URL-based.

The database holds project format (movie, reel, or drama), script titles, loglines, runtime, acts, scene order and timing, locations and notes, story beats, props, shot/tone details, image URLs, and dialogue text/delivery notes. Movie projects start with a 120-minute timeline, reels with a 2-minute timeline, and drama projects organize 60-minute episode storyboards—with a subtitle and their own acts and scenes—under one drama board. Projects and individual episodes can be deleted from their respective lists.
Each format also has an AI option: Movie (AI), Reel (AI), or Drama (AI). These retain the corresponding runtime and episode structure. In an AI project's scene inspector, expand **AI video visual blueprint** to record environment, lighting, style, camera, character blocking, shot breakdown, and optional prompt notes; save with the existing scene save control. Props and clothing use the existing scene props and wardrobe features. These fields are planning notes, not an automatic prompt builder or video generator.
New acts and scenes are numbered automatically by position: acts use Roman numerals (for example, `Act I`) and scenes use zero-padded numbers (for example, `Scene 01`).
Adding a scene opens a form to edit its title and choose the act it belongs to.
Changing a scene's start time or duration shifts the start times of all following scenes in act/scene order, including the first scene of each later act.
Character boards are available on movie/reel projects, drama boards, and individual drama episodes. Drama episodes show shared project characters alongside episode-only characters. Characters are grouped as main, supporting, or background, and their category can be changed from the character board. Character records can include multiple alias names, gender, age, descriptions, photos, and voice samples. The storyboard summary row shows a clickable character count beside Prop Ideas; it opens the scoped character list and lets you select characters for the current scene.
Scenes follow screenplay structure: scene number, INT./EXT. setting, location, time of day, transitions in/out, Action, subheaders/shots/intercuts, and dialogue with extensions (V.O., O.S., CONT'D) and parentheticals. Use **Import script** to upload a PDF, Fountain, SPMD, or plain-text screenplay; scenes are added in a new act. PDFs are limited to 3 MB and text is extracted by the server without storing the PDF. OCR is not supported: pages without extractable text, including blank pages, are rejected, and image content on pages that contain text is not read. Selecting a file does not start AI analysis. Clicking import queues the extracted text in PostgreSQL and shows a temporary project or episode card. An import worker processes imports one at a time, sending each scene to the user's configured AI provider, including scenes without dialogue, to suggest character appearances. Provider charges may apply. AI imports support up to 200 scenes and 400,000 characters per scene; imports without AI support up to 300 scenes. Both support up to 3,000,000 characters of extracted text.

Queued imports survive browser closure and worker restarts, but processing pauses while the worker or its computer is off. Completed scenes are checkpointed; after restart the worker continues from the next scene. The dashboard shows progress, failures, retries, and completed imports until their resulting project or episode appears; it then clears the completed job automatically. A failed import can be retried without AI, using the built-in parser, which identifies speakers but not silent characters. Dismissing a failed or queued job removes its stored text; successful jobs clear their text and intermediate results automatically. To review AI suggestions before queuing, use **AI parse** in the dialog; this optional preview runs in the browser and stops if the dialog closes. AI can miss characters or confuse names; assignments can be adjusted after import. Dialogue speakers are also assigned, including off-screen speakers.

The Conversation timeline lets you add and edit dialogue in a form, select a character, write the line and delivery tone, optionally upload an MP3 (4 MB max), and drag dialogue bubbles to reorder them within a scene. Select adjacent bubbles and group them as an overlapping argument; each later bubble shows the preceding speaker's words up to the interruption point above the new line. Click the preceding line to set or adjust each cut-in, and ungroup it to return to regular dialogue.

The scene board uses a list layout. Use the board navigation to open the Conversation timeline or Call sheet. Their URLs are `/<project-id>/dialogs` and `/<project-id>/call-sheet`, with an episode ID inserted after the project ID for drama episodes.

Each project and each drama episode has one call sheet. Select the scenes to shoot, set their schedule, and enter shoot details, cast and crew call times, production notes, parking, and emergency information. All assigned project members can view it; edits require the **Edit call sheet** role permission. Project owners can always edit. Existing saved role permissions do not gain this new permission automatically; a workspace administrator can grant it in Settings → Roles. Unsaved drafts survive navigation within the app, and conflicting saves require reloading the latest sheet.

Drag a voice from **Voices in the story** onto a scene, or use the scene's **Add voice** menu. Scene voice tags are saved as character assignments; a character with dialogue in the scene cannot be removed until their dialogue is removed. Removing a character also removes their scene wardrobe assignments. Creating a character in the dialogue form or saving dialogue assigns that character to the scene.

Scenes start unselected when opening a project or episode. Select a scene to show its details; select it again to close the details and expand the board. The same selection is shared by the scene navigation, board, and timeline.

Choose a project camera, lens, and picture dimensions (resolution and aspect ratio) in the current-project sidebar or on the drama board. A scene can override the project camera in Scene details or inherit it; the lens and picture dimensions remain project-wide. These are planning settings and do not validate camera/lens compatibility or configure video generation. Use **Save changes** to persist them.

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

`npm run dev` runs only the Vite frontend; it does not provide the API functions or import worker. Use `npm run dev:vercel` for the local Vercel frontend, API runtime, and import worker without linking a Vercel project. This command loads `.env.local` into the local runtime. Email verification and password-reset emails are not enabled because no external mail service is configured. `npm run db:generate` creates a migration after a schema change. Review and commit the generated SQL, then use `npm run db:migrate` to apply it. The pre-existing `0027`–`0029` assistant scaffold SQL files are not in the Drizzle journal or snapshot; reconcile that separate migration history before generating or applying scaffold migrations. Test migrations on an isolated database branch with a direct connection before production.

### Local import worker

After applying migrations, `npm run dev:vercel` starts the import worker automatically and stops the worker it started when the development command stops. If another worker is already running, it is left alone. To run a worker independently, use `npm run import:worker` in a separate terminal. Worker startup or runtime errors are reported in the development terminal; queued imports wait until a worker is available. The worker reads `.env.local`, uses the same database and AI encryption secret as the app, and requires a **direct**, non-pooled PostgreSQL connection. Set `IMPORT_WORKER_DATABASE_URL` if the app's `DATABASE_URL` is pooled; otherwise `DATABASE_URL_UNPOOLED` or `DATABASE_URL` is used. Keep these credentials private. The worker has access to queued screenplay text and all users' AI settings, so run it only on a trusted administrator-controlled computer.

To allow this worker to call a local Ollama instance, explicitly set `IMPORT_WORKER_TRUSTED_LOCAL_AI_URL` to the exact loopback URL configured in AI Settings, for example `http://localhost:11434/v1`. Set it in `.env.local`, or in the worker-only, Git-ignored `.env.import-worker.local` file. Other private/local provider URLs remain blocked in the worker. A local Ollama instance is reachable only from the computer on which the worker runs. The worker processes one job at a time across users; a PostgreSQL advisory lock prevents another worker from running against the same database. No RabbitMQ is required. If the worker stops, queued work waits; restart it to resume. PDF extraction happens before a job is queued, so keep the dialog open until the upload finishes and the dashboard card appears.

## Vercel deployment

1. Create a Vercel project with the project root set to `storyboard-app` (this folder). The included `vercel.json` configures the Vite build, output, and SPA deep-link fallback without rewriting API requests.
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

- `GET/POST/PATCH /api/workspaces` — list workspaces and pending invitations, create a workspace, or accept/decline an invitation for the signed-in user.
- `GET/POST /api/workspace-team?workspaceId=...` — workspace administrator only; view workspace members and pending invitations or invite an existing account by email.
- `GET/PATCH /api/production-users?workspaceId=...` — workspace administrator only; list distinct project owners and members in that workspace, or set a workspace member's administrator access. Administrators cannot remove their own administrator access. For paginated GET results, pass `page` (1–1,000,000, default 1) and/or `pageSize` (1–100, default 20); the response is `{ items, page, pageSize, total, totalPages }`, with out-of-range pages clamped to the last page. GET without either pagination parameter returns an array.
- `GET/POST/PUT /api/workspace-roles?workspaceId=...` — workspace administrator only; list, create, or edit roles and their permissions.
- `GET/PUT/DELETE /api/project-team?projectId=...` — project owner, project admin, or workspace admin only; list workspace members and assign or remove project members with one or more roles.
- `GET /api/project-access?scriptId=...` — return the signed-in user's effective permissions, project-management access, and basic project information.
- `GET/POST/DELETE /api/wardrobe` — read or manage wardrobe according to project membership and wardrobe view/edit permissions. Reads include scene and character names for wardrobe assignments.
- `PUT /api/wardrobe/:wardrobeId/image`, `PUT /api/scene-wardrobe`, and `POST/DELETE /api/wardrobe-outfits` — require wardrobe edit permission for the associated project.
- `GET/POST /api/scripts` — list owned or assigned projects and create a script; supply `workspaceId` to scope the list or select the new project's workspace. Administrators who are not project members see management-only summaries.
- `ALL /api/auth/*` — Better Auth email/password registration, sign-in, session, and sign-out.
- `GET/PATCH/DELETE /api/scripts/:scriptId` — members can read scripts; only owners can edit or remove them. Add `?episodeId=...` to read a drama episode's acts and scenes.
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
- `POST /api/script-import` — import parsed screenplay scenes (heading, action, elements, dialogue, transitions, action notes between dialogue) into a new act, creating missing speakers and scene characters and linking them to their scenes.
- `POST /api/script-pdf` — extract text from a base64-encoded PDF in a JSON body (maximum 3 MB decoded) without storing the file; pages without extractable text are rejected.
- `POST /api/script-parse` — AI parse of raw script text into the same scene structure, including detected character appearances. Uses the signed-in user's AI connections (Settings → AI); there is no server-wide key. The import modal reports failures and falls back to the built-in parser.
- `GET/POST/PATCH/DELETE /api/import-jobs` — list and queue the signed-in user's imports, retry failed jobs, or dismiss queued/failed/completed jobs. Source text and intermediate scenes are never returned by the listing.
  Best input format is Fountain-style: blank lines between blocks, `INT. PLACE - TIME` headings, an ALL-CAPS character name on its own line, an optional `(parenthetical)`, then dialogue, and transitions like `CUT TO:`.
- `/api/ai-settings` — per-user AI connections (provider, base URL, models, key encrypted with AES-256-GCM, never returned). `GET` lists, `POST` adds, `PUT ?id=` edits, `DELETE ?id=` removes, `POST ?action=test[&id=]` tests, `POST ?action=reorder` sets priority. The primary connection is used first and the next ones are fallbacks on failure (bad key, no credit). Only tested connections are used and the Assistant button needs one. Production requires https and rejects private hosts, so Ollama is local-dev only.
- `GET/POST/PATCH/DELETE /api/ai-drafts` — persists a signed-in writer's in-progress screenplay development state, including logline/title choices, story foundation, acts, scene goals, and chat. `?scriptId=` resumes a project-linked draft; `PATCH ?id=` links a draft to a created project or archives it.
- `POST /api/ai-workflow` — validated local-LLM workflow tasks for title options, story foundation, act/scene outlines, and scene expansion. Responses are normalized and retried against strict JSON schemas.
- `POST /api/ai-followups` — generates validated follow-up prompts from the current screen, question, and answer using the configured chat model.
- `POST /api/ai-project-plan` — generates a basic starter outline when a writer chooses to create a project without first developing a draft outline.
- `PUT /api/dialogue/:cueId/audio` — upload or replace a dialogue cue's private MP3 sample (4 MB max).

Projects open at `/:projectId`; drama episodes open at `/:projectId/:episodeId`. Character boards have dedicated routes at `/:projectId/characters` and `/:projectId/:episodeId/characters`. Refreshing any of these routes opens the corresponding project, episode, or character board.

Assigned project members can open the same workspace and view scripts, characters, and wardrobe. Wardrobe edits require wardrobe edit access. Script and character edits remain owner-only, even when a member's role grants those edit permissions; shared editing is still under development. The separate wardrobe workspace at `/:projectId/wardrobe` shows scene and character names without exposing their full details. Project owners retain full access.

## Useful commands

```powershell
npm run build
npm run lint
node --import tsx --test tests\client-state.test.ts tests\ai-workflow.test.ts
npm run db:generate
npm run db:migrate
npm run db:seed
```

AI-assisted writing uses the signed-in writer's configured provider, including Ollama in local development. The Assistant persists pre-project screenplay drafts and can turn a selected logline and title into a project at any point, optionally with approved acts and scene goals. After choosing **Create project**, select Movie, Reel, Drama, or an AI variant before confirming. Prompted continuity and project context are the primary customization layer; RAG and fine-tuning are intentionally deferred until project-scale retrieval or measured prompt limitations justify them. Character images and voice samples use private Neon Object Storage; no hosted identity provider is connected.

The Assistant tracks the current page, project, episode, characters, and selected scene in its Zustand store as the writer navigates. Chat requests use the authorized project data on the server, overlaid with the current editable project title, logline, and selected scene details and dialogue (which may not yet be saved). Episode context includes the episode's scenes and shared or episode-specific characters. For AI projects, selected-scene context also includes the visual blueprint (including unsaved edits), camera, and bounded saved scene wardrobe, character assignments, and outfits. Wardrobe remains unavailable in chat context for traditional projects. Starter prompts appear only before the first message; the writer can ask follow-up questions directly.

Inside a project the Assistant also builds the project from chat. Replies can contain a **scene** block (title, act, location, setting, time of day, action, emotion, shot, props, voices and dialogue), a **dialogue** block (`SPEAKER (delivery): line`), or single **shot**, **location**, **emotion**, **props** and **voices** blocks. Each appears as a preview with a one-click button (Create scene, Add to scene dialogue, Set scene shot, Add props, Add voices). Creating a scene selects it, saves it, and stores its id on the chat message (`chat_messages.created_scene_id`, migration `0026`), so follow-ups such as "add Maya and Bob and write their dialogue" target that scene. Dialogue buttons link the speakers as scene voices and create missing characters; scene creation reuses characters it just added as voices when linking dialogue. Every chat request includes a scene-by-scene story so far (action, voices, dialogue; detailed near the selected scene, condensed elsewhere within a size budget). An **Ask AI** button on each `/dialogs` scene box and in the scene inspector opens the Assistant with that scene selected.

Generated suggestions appear as read-only text with actions to select, copy, or insert them. Title requests and refinements in the project-development chat produce selectable titles. After selecting an idea or title, a button above the chat input creates a project from the selected title and logline and any developed outline; both title and logline are required. The development draft, including its story foundation, is linked to the new project.
