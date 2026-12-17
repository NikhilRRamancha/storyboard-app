# Project Completion Status

## Project overview

Storyboard Studio is a full-stack screenplay and storyboard-planning app. The frontend is React, TypeScript, and Vite; backend endpoints are Vercel Node.js functions; data is stored in PostgreSQL through Drizzle ORM. Authentication is self-hosted with Better Auth.

The active app lives at the repository root. There is no dedicated `specs/` directory; the main product specs and roadmap are the root-level `storyboard-ai-implementation-spec.md`, `ai-video-storyboard-evolution-spec.md`, and `TODO.md`.

## Folder map

| Folder | Responsibility |
|---|---|
| `src/` | Frontend application, pages, components, client state, API calls, and types. |
| `src/pages/` | Route-level screens for projects, storyboards, characters, dialogue, wardrobe, settings, and call sheets. |
| `src/components/` | Reusable UI such as forms, assistant panels, navigation, and wardrobe views. |
| `src/hooks/` | React Query data loading and caching. |
| `src/lib/` | Client helpers for API requests, routes, screenplay parsing, and assistant behavior. |
| `src/stores/` | Shared Zustand state, including workspace and assistant state. |
| `api/` | Backend API routes; route subfolders group resource-specific endpoints. |
| `api/_lib/` | Backend shared code for the database, validation, authentication, permissions, AI, and storage. |
| `shared/` | Types, schemas, and domain rules shared between frontend and backend. |
| `drizzle/` | SQL database migrations and Drizzle metadata. |
| `tests/` | Unit, integration, and route tests. |
| `scripts/` | Development/build helpers, screenplay import worker, and seed data. |
| `public/` | Static files served directly by the app. |
| `.github/` | Copilot instructions, project skills, and agent guidance. |

## Current implementation status

- The core product supports projects and drama episodes, acts and scenes, characters, dialogue, wardrobe, call sheets, screenplay import, workspaces, and project access management.
- AI writing and assistant features are present in the API and frontend.
- Storyboard Playground now has a user-owned agent library, an interactive test panel, and project-level agent assignments. Agent data uses a dedicated PostgreSQL schema in the existing database; test generations run through a separate Python service.
- The Playground groups creative profiles by production crew role and lists reusable skills under each role. Users can create and edit skill instructions, select skills per profile, and test the combined instructions. Existing text-only skill notes are preserved.
- The first Storyboard Playground milestone does not yet apply assigned agents to scripts or generate per-scene camera/shot plans.
- AI-video projects support editable, per-scene visual-blueprint notes. These are stored planning data; a complete automatic prompt builder and video-generation workflow are not implemented.
- `TODO.md` is the detailed feature roadmap and should be used for the authoritative item-by-item completion status. The evolution spec describes broader planned production workflows, including clips, shot planning, generated assets, and video assembly.
- The chatbot-enhancement documents are design and integration references. Check the current source before assuming every described enhancement is implemented.

## Where to implement a spec

For a feature involving persisted data, a typical implementation path is:

1. Define shared data contracts and validation in `shared/`.
2. Update the Drizzle schema in `api/_lib/schema.ts` and add a migration in `drizzle/`.
3. Implement or extend endpoints in `api/`, reusing helpers in `api/_lib/`.
4. Connect client types, queries, and API helpers in `src/types/`, `src/hooks/`, and `src/lib/`.
5. Build reusable UI in `src/components/` and integrate it into the relevant page or workspace in `src/pages/` and `src/`.
6. Add focused tests in `tests/` and update `TODO.md` and directly related documentation.

For a UI-only change, the database and API steps may not be needed. Follow the existing patterns in the relevant feature area.

## Useful references

- `README.md` — setup, architecture, deployment, and API overview.
- `context.md` — contributor handoff and implementation conventions.
- `storyboard-ai-implementation-spec.md` — screenplay-focused assistant behavior.
- `ai-video-storyboard-evolution-spec.md` — visual-blueprint and AI-video production direction.
- `TODO.md` — product roadmap and checklist.

Useful project commands include `npm run build`, `npm run lint`, and `npm run typecheck:api`. See `README.md` for local development and database setup.
