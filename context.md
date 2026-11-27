# Storyboard Studio — Project Context

This file is a handoff for future contributors and coding assistants. It summarizes the current implementation and the main conventions to preserve.

## Project overview

- **Product:** The Perfect Prison — Storyboard Studio.
- **Workspace:** `D:\storyboard-app`.
- **Frontend:** React 19, TypeScript, Vite.
- **Backend:** Vercel Node.js functions in `api/`.
- **Database:** PostgreSQL accessed with Drizzle ORM and Postgres.js.
- **Authentication:** Self-hosted Better Auth with email/password, database-backed sessions, and HTTP-only cookies. Every script and related API read/write is scoped to its owner.
- **File storage:** Private Neon Object Storage bucket `storyboard-character-assets` for character photos, voice samples, and dialogue MP3s. Scene reference images remain URL-based.

The main UI currently lives in `src/App.tsx` with styles in `src/App.css`. Reusable character and dialogue forms are in `src/components/`.

## Implemented product behavior

### Projects and storyboards

- The initial page is the projects list.
- Creating a project opens a form for its name and format:
  - **Movie:** 120-minute timeline.
  - **Reel:** 2-minute timeline.
  - **Drama:** drama board containing episodes.
- Projects open at `/:projectId`.
- Drama episodes are individual storyboards with subtitles and 60-minute runtimes. They open at `/:projectId/:episodeId`.
- Projects and episodes can be deleted.
- New acts use Roman numerals (`Act I`, etc.). Scenes use zero-padded numbers (`Scene 01`, etc.).
- Creating a scene opens a form to enter its title and select its act.
- Updating a scene's duration or start time shifts following scenes in act/scene order.

### Character boards

- Movie/reel projects have a project character board. Dramas have shared drama-wide characters and episode-specific characters.
- Character board routes:
  - `/:projectId/characters`
  - `/:projectId/:episodeId/characters`
- Characters are categorized as **Main**, **Supporting**, or **Background**. Existing rows default to Supporting through the database migration; newly created board characters also default to Supporting.
- Character categories can be changed on the character cards.
- Character records include aliases, gender, age, description, height, build, mannerisms, photo, and voice sample.
- Scene character assignments are saved independently of the character's category.

### Dialogue and conversation timeline

- Dialogue can be added/edited in a modal with a character, spoken line, tone/delivery note, and optional MP3 upload (maximum 4 MB).
- The character field is a searchable autocomplete matching character names and aliases. An unmatched name can be added directly from the dialogue modal; that new character is persisted to the current project/episode character board and defaults to Background.
- Selecting an exact alias preserves the alias as the dialogue speaker label while keeping the cue linked to the canonical character record.
- Individual dialogue timecodes are not shown or requested. Legacy `timecode` and `seconds` database fields remain for compatibility.
- Dialogue bubbles can be dragged:
  - Drop onto another bubble to create or extend an overlapping argument group.
  - Drop in the gap between bubbles to reorder without grouping.
- An argument group is shown in a shared box. Each cue after the first has a split bubble: the upper portion shows the preceding speaker's words up to the interruption point; the lower portion shows the new speaker's line.
- Cut-in points are set/adjusted by clicking the preceding line in the overlap editor. Groups can be adjusted or ungrouped.
- MP3s use private object storage and signed playback URLs. Required server-side storage variables are `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, and `AWS_REGION`; never put their values in this file or client code.

## Data model and persistence notes

Drizzle schema: `api/_lib/schema.ts`. Validation: `api/_lib/validation.ts`. Shared client types: `src/types/script.ts`.

Core relationships:

- `scripts` → ordered `acts` → ordered `scenes` → ordered `dialogue_cues`.
- Drama `episodes` belong to a script; acts and characters can be episode-scoped.
- Characters belong to a script and optionally an episode.
- `scene_characters` links characters to scenes.
- Dialogue cues optionally link to a character and store speaker label, line, delivery, audio key, and overlap group/cut-in metadata.

Dialogue overlap fields:

- `overlap_group_id`: identifies a contiguous argument group within one scene.
- `overlap_start`: character offset into the immediately preceding cue's line where this cue starts.
- `api/dialogue.ts` validates and replaces a scene's cue list transactionally, normalizing positions and retaining audio keys by cue ID.

Character category values are `main`, `supporting`, and `background`. The API validates category changes and updates the owning script's `updatedAt`.

## API route map

Most APIs require a valid Better Auth session and validate ownership.

- `GET/POST /api/scripts` — list owned projects / create one.
- `GET/PATCH/DELETE /api/scripts/:scriptId` — read, update, or delete a project; `episodeId` query scopes drama script reads to an episode.
- `GET/POST /api/episodes?scriptId=...` and `DELETE /api/episodes/:episodeId` — manage drama episodes.
- `GET/POST /api/acts?scriptId=...` and `PATCH/DELETE /api/acts/:actId` — manage acts.
- `GET/POST /api/scenes?actId=...` and `PATCH/DELETE /api/scenes/:sceneId` — manage scenes.
- `GET/POST /api/characters` — list visible characters / create a project- or episode-scoped character.
- `PATCH /api/characters/:characterId` — update character category.
- `PUT /api/characters/:characterId/assets?type=photo|voice` — upload character assets.
- `PUT /api/scene-characters?sceneId=...` — replace scene character assignments.
- `GET/PUT /api/dialogue?sceneId=...` — read or replace ordered dialogue cues.
- `PUT /api/dialogue/:cueId/audio` — upload/replace a cue's private MP3.
- `api/auth/` — Better Auth sign-up, sign-in, session, and sign-out routes.

## Migrations

Migrations live in `drizzle/`; use Drizzle Kit rather than ad-hoc SQL for schema changes. The current migration sequence ends at `0011_curved_arachne.sql`.

- `0000` — core scripts, acts, scenes, and dialogue tables.
- `0001` — core query indexes.
- `0002` — Better Auth tables and script ownership.
- `0003` — project format.
- `0004` — drama episodes and episode-scoped acts.
- `0005` — episode subtitles.
- `0006` — characters and scene-character links.
- `0007` — character aliases.
- `0008` — character gender and age.
- `0009` — dialogue character links and audio keys.
- `0010` — dialogue overlap group and cut-in fields.
- `0011` — character categories, defaulting existing/new rows to Supporting.

Migrations `0010` and `0011` were applied successfully to the configured local database during development. Production migration execution is configured separately.

## Development and validation

Requirements: Node.js `>=20.9.0`, npm, and PostgreSQL. Read `.env.local` locally; do not overwrite existing values or commit it.

```powershell
npm ci
npm run db:migrate
npm run dev:vercel
```

`npm run dev` starts only Vite; it does not serve the API functions. `npm run dev:vercel` is the local frontend/API runner. `npm run db:generate` creates a migration; review the SQL before applying it with `npm run db:migrate`.

Useful checks:

```powershell
npm run build
npm run lint
npm run typecheck:api
```

There is no dedicated test script in `package.json`. Recent builds have passed. Lint currently reports two existing `react(only-export-components)` warnings in `src/main.tsx` (around lines 7 and 100).

Production uses a separate Neon database. Application traffic uses the pooled `DATABASE_URL`; production migrations use direct `DATABASE_URL_UNPOOLED`. The Vercel production build runs migrations; preview builds skip them. Keep database and object-storage credentials server-side and out of source control.

## Further project notes

- `README.md` contains the user-facing setup, deployment, and API overview.
- `TODO.md` is a product roadmap but its first section (project format and episodes) is stale: it remains unchecked even though those features are implemented. The later scene-clip, shot-design, asset-generation, video-assembly, and AI-writing sections are future work.
- `scripts/seed.ts` imports the starter script for the account named by `SEED_OWNER_EMAIL`; register that account first.
- Keep changes surgical, preserve the existing React/Drizzle/Vercel patterns, and add migrations for database schema changes.
