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

On the Conversation timeline (`/dialogs`), project owners can use the bottom-right **Writing mode** button to open a full-screen scene script. Choose a scene, then use the bottom composer to add dialogue with a cast member, extension, and parenthetical, or add action, subheader, shot, or intercut text. **Add to scene** (or Ctrl/Cmd + Enter) saves each entry immediately. Action is appended after the last dialogue cue; subheaders, shots, and intercuts appear before dialogue, matching the existing scene structure. Failed saves keep the entered text. Unfinished composer drafts remain available when switching scenes or closing and reopening the mode on the same page; navigating away or reloading discards those unsaved drafts.

The composer uses native text fields. On a supported iPad, enable **Settings → Apple Pencil → Scribble** and use Safari to write in the bottom text box; iPadOS converts handwriting to editable text. There is no freehand ink or drawing canvas. Apple Pencil hardware behavior must be checked on an actual iPad.

Each scene on `/dialogs` in **AI Movie**, **AI Reel**, and **AI Drama** projects has its own **AI 3D preview** button for project owners. Regular Movie, Reel, and Drama projects do not offer AI 3D preview or Open saved 3D; their screenplay writing mode remains available. The preview generation and storage APIs enforce the same AI-project restriction. Clicking it sends that scene's current action, dialogue, delivery notes, cast, props, screenplay elements, and camera metadata to the owner's configured AI provider in Settings. Provider charges may apply. The AI translates the script into validated character/prop blocking, camera keyframes, and timed shots, then opens the independent 3D editor. Missing AI setup, provider failures, and invalid plans are shown with retry; failed generation does not open a default plan. Closing Previs during scene or shape AI generation asks for confirmation and requests cancellation; closing the browser tab uses the browser's own leave confirmation. Cancellation depends on the network and provider and may not prevent charges or work already started.

Preview generation also uses the scene's visual blueprint, character descriptions, V.O. extensions, anchored action, intercuts and shot descriptions to plan editable proxy sets and camera cuts for distinct locations. A character whose dialogue is all V.O. receives a separate inferred room and named optional camera; that camera is not automatically placed on the shot timeline. Select it in **Camera preview**, then use **Shot timeline** to cut to it or assign it to a shot. The AI may include an explicit scripted appearance using another camera. Review the generated notes and shot track: set details, off-screen framing, and timing are approximate, especially because subheaders and intercuts are not timestamped. Invalid plans receive at most one correction attempt, which may incur an additional provider charge. V.O. dialogue is still silent; no audio is generated.

Generated previews are **unsaved AI drafts**. Review the assumptions, adjust blocking, then choose **Apply and save AI draft** and confirm replacement of the saved editable scene in **Cloudflare R2**. After editing, use **Save scene to R2**. The JSON contains objects, poses, camera keyframes, duration, and AI notes; it is separate from the screenplay and stored in a private, user/project/episode/scene-scoped object. Saved revisions use conditional writes to reject conflicting edits from other windows. **Open saved 3D** on each scene reopens that JSON without another AI request. Unsaved edits are not automatically uploaded; closing asks before discarding them. Earlier browser-local previews remain available through **Open saved preview instead** when generating an AI draft, but must be saved to R2 to work across devices.

The editor uses lightweight mannequins and box/table/chair stand-ins, actor position/rotation/pose keyframes, an orbit workspace, camera-view preview, playback, and scrubbing. **Camera view** enlarges the animated camera framing; **Edit scene** returns to orbit editing. After saving the scene, **Export MP4** records the complete camera animation in real time at 24 fps, up to 1280×720 (or equivalent portrait/square framing), then uploads the video directly to private R2 storage. Keep the tab visible; recording stops explicitly on cancellation, hidden tabs, graphics failure, or the 250 MB limit. MP4 export requires native MP4 MediaRecorder support in a current Chrome, Edge, or Safari; unsupported browsers show an error rather than producing a mislabeled WebM. **Download saved camera-view MP4** uses a private one-hour signed link; reopening refreshes it. Editing the scene invalidates the current video association until you export again. Old exported objects remain in the private bucket for manual cleanup.

Open **Predefined → Build a shape** to assemble reusable objects. The Shape Builder's floating shapes toolbar offers boxes, spheres, cylinders, cones, tables, and chairs. Drag a primitive onto the grid to place it at the drop point, or click its button (also available by keyboard) to add it at the origin. Controls match Previs: **Select** shows a pointer and a green Y-axis rotation ring around the selected part's center; arrow keys turn it by 10 degrees (right/up positive, left/down negative). **Drag** moves individual parts across the ground plane with the mouse, provides X/Y/Z translation handles, and uses arrow keys for X/Y movement in 0.1 m steps and W/S for positive/negative Z. Click the scene to use shortcuts; typing in the inspector does not transform parts. Delete removes the selected part while keeping at least one. The inspector retains precise position, rotation, scale, and color edits; **Tilt around Z** preserves earlier part orientations. Shapes support up to 48 parts and use the existing **Save to library** workflow.

Shape parts store Y-axis turns in optional `rotationY`, alongside the existing Z-axis `rotation`. Older shapes retain their original appearance. Deploy the host/API and microfrontend together so validators preserve the added field; this JSON-field extension needs no database migration.

The Shape Builder's **AI shape assistant** uses your configured Settings provider to turn requests such as "Make me a coconut tree" into editable primitive parts. Choose **Build with AI** to apply the result to the draft, then send follow-ups such as "Make the trunk taller". **Undo AI change** restores the previous draft until you edit it manually. **Cancel AI**, provider failures, and invalid output leave the current shape intact. Invalid output gets at most one correction attempt within the request's time limit; provider charges may apply to both attempts, and canceling stops waiting but may not stop provider billing. AI builds approximate proxy objects, not detailed production assets, and never saves them automatically: review the parts and choose **Save to library**.

Account-library saving requires the `previs_shapes` table introduced by migration `0035_boring_marten_broadcloak.sql`. Without that migration, AI can still build a draft, but loading or saving the library fails. Review and test migrations on an isolated database branch before applying them to the app database.

Use the **Shot timeline** tab beside **Camera preview** in the sidebar to assign cameras and framing/action notes to time ranges. Select a camera, move the playhead, then open **Shot timeline** and choose **Cut to selected camera**. Editing a shot's start moves the shared cut; removing a shot extends its neighbor so there are no gaps or overlaps. The last shot ends at the target scene duration; remove later shots/keyframes before shortening past them. **Play**, scrubbing, and shot-preview buttons follow the shot track. Selecting a camera previews that camera without changing the shots; **Follow shot timeline** returns to the program view. MP4 export always follows the shots, not the camera selected for editing.

The **AI scene assistant** can plan a multi-shot sequence, add cameras (up to 20 total), and adjust the preview duration when requested. A retimed plan must still cover the entire duration with valid cuts and keyframes. This changes the editable preview only, not the screenplay's runtime. Stair-follow instructions apply only to requests mentioning stairs, not ordinary hallway or room blocking carried forward from earlier chat. Breathing, leaning, gripping, badge scanning and chip placement remain approximate shot notes and proxy blocking rather than detailed body/hand animation; review the resulting shots before saving.

If an otherwise valid scene edit leaves only the scene's tail uncovered, the final camera shot is extended to the document duration without changing actor or camera keyframes; the assistant reply explicitly reports this timing adjustment for review. Internal gaps, overlaps and shots extending past the duration are not automatically changed. Other malformed scene-edit output gets at most one AI correction attempt within a shared 110-second budget. Shot-timing feedback identifies mismatched boundaries and the required final duration; invalid output is never silently reordered or applied. A second invalid result leaves the draft unchanged and shows an error. Both attempts may incur provider charges. Explicit modeling refusals and provider failures are not retried by this correction step.

Camera presets run from the playhead to **Movement end (seconds)**, keeping keyframes outside that interval. Position, rotation, lens, aperture, and focus keyframes remain editable. Preview document version 3 stores the shot track alongside camera/object animation. Version 1 and 2 scenes load as a single shot using their previously active camera, preserving existing framing and motion. Deploy the host/API and microfrontend together for version-3 saves; the shot-track change needs no database migration.

The **AI scene assistant** can choreograph an existing character climbing a placed custom staircase: try "Have SOLDIER run up the spiral staircase with a low camera following behind, aimed at his back, from 0 to 6 seconds." Without explicit timing it starts at the playhead and uses up to six seconds. The route follows the actual tread tops, accounting for the staircase's placement, scale, and rotation; editable character and low rear-follow camera keyframes are synchronized, and the shot track uses that camera during the action. Other objects, saved shape definitions, and keyframes outside the interval are retained. The staircase must remain stationary and contain at least three distinct, rising horizontal box treads; unsupported geometry or invalid timing produces an error without replacing the draft. This is proxy choreography with a **Run** pose, not foot IK, collision simulation, or realistic stair-running animation. Review with **Play** or **Camera view**, then explicitly save the scene. The additive `run` pose requires deploying the host/API and microfrontend together, without a database migration.

In **Select**, use the camera's rotation rings or **Camera rotation** fields to set pitch, yaw, and roll. In **Drag**, move the camera without changing its orientation or focus distance. There is no separate aim-point marker or magnetic target control. Existing saved target coordinates remain an internal direction representation so legacy scenes and AI camera motion retain their framing.

Click a face in the viewport's upper-right **view cube** to lock the editor to that exact axis-aligned view. Orbit controls are removed while locked, so viewport dragging cannot rotate the view. Top/Bottom constrain object translation to X/Z, Front/Back to X/Y, and Left/Right to Y/Z. Double-click the active face to unlock and return to the previous perspective. These editor views do not change shot cameras or exports.

The right-side **Camera preview** shows the shooting camera, focal length, aperture, and focus distance. **Focal length (mm)** controls framing, **Focus distance (m)** independently positions the blue focus plane, and **Aperture (f-number)** changes the depth-of-field limits. These settings and roll are keyframed, interpolated during playback, and preserved in JSON/R2 saves and camera presets. New scenes start at f/2.8 and 8 m focus; added cameras copy the selected camera's settings. Legacy frames without these settings retain their existing framing, initially use the old target distance for focus (at least 0.21 m), and use f/2.8 and zero roll. The fields are additive version-3 data; deploy the host/API and editor together to preserve them, without a database migration.

The viewport shows a gold rectangular viewing pyramid, blue focus plane, green near-limit plane, and purple far-limit plane. Near/far limits use thin-lens depth-of-field equations with a 36mm-wide sensor and a 0.03mm circle of confusion. At or beyond the hyperfocal focus distance the far limit is shown as **Infinity**, without a fake finite far plane. Finite far planes beyond 100 m are also omitted for readability, while the actual distance remains in the sidebar. The guides follow camera movement, rotation, optics, playback, and shot cuts and are hidden from camera views/exports.

The sidebar **Camera preview**, full **Camera view**, and exported **MP4s** render the same real-time depth-of-field simulation. Blur depends on each visible surface's distance from the focus plane, focal length, and aperture, using a 36mm-wide sensor: lower f-numbers produce stronger defocus, and objects at the focus distance stay sharp. The editing viewport remains sharp for positioning objects. This is a depth-buffer-based thin-lens approximation, not photorealistic rendering: silhouettes and hidden surfaces have screen-space limitations, the blur radius is capped at 3.5% of frame width, and aperture does not change exposure. Recording remains continuously rendered and starts only after the first composited camera frame is ready.

Dialogue is a text reference with approximate timing when offsets are absent. MP4 exports are silent camera videos, not MP3 audio. There is no physics, realistic character animation, dialogue-audio generation, AI-generated video, or Blender export. Export JSON remains available as a local backup. Standalone demo edits on port 3001 remain browser-local; authenticated cloud saving and MP4 uploads require opening the editor from the host app.

The scene board uses a list layout. Use the board navigation to open the Conversation timeline or Call sheet. Their URLs are `/<project-id>/dialogs` and `/<project-id>/call-sheet`, with an episode ID inserted after the project ID for drama episodes.

Each project and each drama episode has one call sheet. Select the scenes to shoot, set their schedule, and enter shoot details, cast and crew call times, production notes, parking, and emergency information. All assigned project members can view it; edits require the **Edit call sheet** role permission. Project owners can always edit. Existing saved role permissions do not gain this new permission automatically; a workspace administrator can grant it in Settings → Roles. Unsaved drafts survive navigation within the app, and conflicting saves require reloading the latest sheet.

Drag a voice from **Voices in the story** onto a scene, or use the scene's **Add voice** menu. Scene voice tags are saved as character assignments; a character with dialogue in the scene cannot be removed until their dialogue is removed. Removing a character also removes their scene wardrobe assignments. Creating a character in the dialogue form or saving dialogue assigns that character to the scene.

Scenes start unselected when opening a project or episode. Select a scene to show its details; select it again to close the details and expand the board. The same selection is shared by the scene navigation, board, and timeline.

Choose a project camera, lens, and picture dimensions (resolution and aspect ratio) in the current-project sidebar or on the drama board. A scene can override the project camera in Scene details or inherit it; the lens and picture dimensions remain project-wide. These are planning settings and do not validate camera/lens compatibility or configure video generation. Use **Save changes** to persist them.

## Local development

Requirements: Node.js 20.9+, npm, Python 3.10+, and PostgreSQL 19. Docker Desktop is only needed if you choose the optional containers.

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

5. To use Storyboard Playground, set `AI_AGENTS_SERVICE_URL=http://127.0.0.1:8001` and a private, random `AI_AGENTS_SERVICE_TOKEN` in `.env.local`. Start the Python service in a second PowerShell terminal with the same token:

   ```powershell
   python -m venv ai-agents\.venv
   .\ai-agents\.venv\Scripts\Activate.ps1
   python -m pip install -r ai-agents\requirements.txt
   $env:AI_AGENTS_SERVICE_TOKEN = "<same token configured in .env.local>"
   npm run dev:ai-agents
   ```

   For an Ollama/custom local provider, also set `AI_AGENTS_ALLOW_LOCAL_PROVIDERS=true` in the Python service terminal. Do not enable this on a publicly reachable service. The Python service has no database credentials; agent profiles and project assignments live in the `storyboard_ai` PostgreSQL schema in the app database. Apply migrations with `npm run db:migrate` before using the agent screens.

   Alternatively, `docker compose up ai-agents` starts the Python service. Set `AI_AGENTS_SERVICE_TOKEN` in the shell or Compose `.env` file, then use the same token in the API's `.env.local`. If the Python service runs in Docker and Ollama runs on the host, configure the provider with a host-reachable URL such as `host.docker.internal` and enable local providers only for development.

`npm run dev` runs only the Vite frontend; it does not provide the API functions or import worker. Use `npm run dev:vercel` for the local Vercel frontend, API runtime, and import worker without linking a Vercel project. This command loads `.env.local` into the local runtime. Email verification and password-reset emails are not enabled because no external mail service is configured. `npm run db:generate` creates a migration after a schema change. Review and commit the generated SQL, then use `npm run db:migrate` to apply it. The pre-existing `0027`–`0029` assistant scaffold SQL files are not in the Drizzle journal or snapshot; reconcile that separate migration history before generating or applying scaffold migrations. Test migrations on an isolated database branch with a direct connection before production.

### 3D preview micro-frontend

The React/Three.js editor has its own dependencies and builds independently:

```powershell
npm --prefix microfrontends\scene-preview ci
npm run dev:previs
```

Keep the host/API runner on port 3000 and the editor on port 3001. The default iframe URL preserves the host's hostname: a host on `http://localhost:3000` opens `http://localhost:3001`, while a host on `http://127.0.0.1:3000` uses `http://127.0.0.1:3001`. This avoids switching between localhost aliases, which can abort iframe navigation in the integrated browser. The editor also has a standalone demo at those URLs. Build it with `npm run build:previs`; its output is `microfrontends\scene-preview\dist`.

For deployment, host the editor's static output separately over HTTPS. Set `VITE_SCENE_PREVIEW_URL` in the host build to the editor URL and `VITE_STORYBOARD_ORIGINS` in the editor build to a comma-separated list of allowed host origins (exact scheme, hostname, and port). The iframe protocol validates messages, origin, frame source, scene, and session IDs. AI calls remain in the authenticated host API; credentials are not passed to the editor.

Keep `allow-forms` in the host iframe's sandbox permissions: browsers otherwise block both AI chat forms before their submit handlers run. Sandbox-permission changes require reloading the iframe; changing the attribute on an already loaded editor is not enough. Preserve or save any unsaved work before reloading.

#### Cloudflare R2 credentials and CORS

In Cloudflare, create a private R2 bucket. Go to **R2 object storage → Overview → Account Details → API Tokens → Manage**, create an account or user R2 token with **Object Read & Write** scoped to that bucket, and copy its **Access Key ID** and **Secret Access Key**. These are S3 credentials, not a generic Cloudflare bearer token. See [R2 authentication](https://developers.cloudflare.com/r2/api/tokens/).

Add the following to the existing, Git-ignored `.env.local` without replacing its database/authentication settings, then restart `npm run dev:vercel`:

```dotenv
R2_ACCOUNT_ID=<Cloudflare account ID>
R2_ACCESS_KEY_ID=<R2 S3 access key ID>
R2_SECRET_ACCESS_KEY=<R2 S3 secret access key>
R2_BUCKET_NAME=<private bucket name>
```

For production, add these same server-only variables in Vercel project environment settings. Never prefix them with `VITE_`, expose them to the iframe, or commit them. AI provider keys still belong in **Settings → AI**. Existing Neon character/wardrobe/audio storage is unchanged. This setup uses R2's default global S3 endpoint; jurisdiction-specific buckets require a corresponding endpoint configuration before use.

Direct MP4 uploads also require a bucket CORS policy allowing the editor origin. Configure this in the R2 bucket's Settings, replacing development origins with the deployed editor's exact HTTPS origin in production:

```json
[
  {
    "AllowedOrigins": ["http://127.0.0.1:3001", "http://localhost:3001"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type", "If-None-Match"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

Do not enable public bucket access. Editable JSON is read/written through the authenticated host API; MP4 uploads use short-lived, scene-specific signed URLs, followed by server-side size/type/container checks and conditional attachment to the saved scene. No new database migration is needed. Uploaded videos can remain unassociated if final attachment fails; retry export or clean up unused objects in R2. Missing configuration and storage failures are reported without silently falling back to browser-only cloud saves.

### Storyboard Playground

Open **Settings → Storyboard Playground** to create and edit personal crew agents, add skills and visual preferences, and test unsaved changes against the signed-in user's configured AI provider. Project owners, project admins, and workspace admins can assign agents from their own library in project settings. Agent configuration is stored in the separate `storyboard_ai` schema within the existing PostgreSQL database; the Python service handles playground test generations and does not connect to the database.

### Skill-driven scene direction

After saving a screenplay scene in an **AI Movie, AI Reel, or AI Drama**, select **Direct scene** on its timeline row. This is separate from the existing freeform **AI 3D Preview** generator.

1. In the skill library, **Use directing starter** opens an editable template for Director, Production designer, Cinematographer, or Editor. Review and save each desired skill; nothing is automatically saved, assigned, or overwritten.
2. Select applicable saved skills on crew profiles and assign those profiles to the project. In **Direct scene**, explicitly choose one assigned profile with reusable skills for each required role.
3. Confirm provider costs to run Director → Production designer → Cinematographer → Editor. Each stage receives the persisted scene, source references, bounded neighboring scene summaries, prior validated work, and that role's profile/skill snapshot. The TypeScript API uses the existing AI provider settings; directing does not require the Python playground service.
4. Review the original passages alongside the linked directed beats, proposed shots, assumptions and proposed Previs runtime. Edit and pin beats/shots, request a selected-beat revision, then **Approve direction**. An approved version can be copied into an editable draft or restored from recent history. Original action, dialogue and screenplay runtime are never rewritten.
5. **Generate and open approved preview** deterministically compiles the approved plan, without another unconstrained AI generation. It opens an unsaved draft; the separate existing confirmation to apply/save it to R2 still controls replacement of saved Previs. An open preview is never silently replaced.

Source changes invalidate old direction for resume/approval/compilation; reload and create a new draft. Approvals use revision checks and source revalidation. Jobs retain validated stage checkpoints, allow at most three attempts per stage, and use at most one correction per attempt. Cancellation stops waiting and requests provider abort; billing cancellation and immediate cross-instance abort cannot be guaranteed.

In directed Previs, **Limit AI edit to an interval** protects animation and cuts outside the chosen interval, including interpolation across its boundaries. Pinned shots (including coverage of locked beats) are protected against AI edits. Interval edits and pins prevent global object additions/removals, appearance/environment changes and retiming; use an unpinned whole-scene edit for those. Manual changes remain available and visibly mark divergence from approved direction. **Propose direction revision** creates a separate review draft for a current shot linked to one unlocked beat, using its edited camera and an optional writer note; it does not automatically synchronize geometry or approve anything.

This is editable proxy Previs, not automatic production-quality filmmaking. Named rooms, simple props, beat-linked character routes, subject-relative cameras and contiguous hard cuts are supported. A waypoint linked to a beat reaches its target at that beat's final cut; unlinked routes distribute travel evenly. Character detail shots can move focus from feet to waist or approximate head/hand heights. These are stand-in framing targets, not articulated body-part animation. Doors, hand performance, breathing and exact collision-free sets are not synthesized. V.O.-only characters have off-program room proxies and optional cameras, not forced appearance shots. Framing and proxy-intersection diagnostics require human review.

**Database prerequisite:** generated migration `drizzle/0036_scene_direction.sql` adds the directing job/checkpoint and approval-state tables. It has not been applied by this implementation. Review it and the existing migration-history caveat above, test on an isolated database branch, then apply approved migrations before using this workflow. The existing production Vercel build applies pending migrations before building, so do not deploy this migration before that review and isolated test. Mock-provider/API tests and local builds do not verify real-model cinematic quality, a live database migration, or browser interaction.

The Playground is organized by production crew roles (not cast): Director, Cinematographer, Screenwriter, Editor, Production designer, Costume designer, Sound designer, Composer, and VFX supervisor. Existing custom profile roles remain visible. Select a role to see all your saved skills for it, then use **Add skill** to create reusable instructions. Create multiple profiles for different styles and select up to 20 skills per profile. Editing a shared skill affects every profile that selects it; skills cannot change roles. Existing text-only skill notes are preserved separately and are not automatically converted into executable skills. Skills are private database-backed instructions, not user-uploaded Python code or tools.

Apply the `crew_skills` migration before opening the updated Playground, and restart the Python service so it accepts resolved skill instructions. The API validates skill ownership and crew role, then sends the selected instructions to Python for testing. There is no built-in skill catalog yet: each role starts empty until you add skills.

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
- `GET/POST/PUT/DELETE /api/ai-agents` — manage the signed-in user's private crew-agent library. `PUT` and `DELETE` require `?id=`; assigned agents must be unassigned before deletion.
- `GET/POST/PUT /api/ai-skills` — list, create, and edit the signed-in user's reusable crew-role skills. `PUT` requires `?id=`; skills have names, descriptions, and instructions. Profiles reference them through `skillIds`.
- `POST /api/ai-agent-playground` — test a saved or unsaved agent configuration using the signed-in user's configured AI provider. The API forwards the request to the separate Python service; provider credentials are not sent to the browser.
- `GET/PUT /api/project-agents?scriptId=` — project administrators view and update agent assignments. New assignments can only use agents from the acting user's library; agent instructions are not exposed by this endpoint.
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
