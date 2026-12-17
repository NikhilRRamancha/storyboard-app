# Product Feature Roadmap

## 1. Create projects by format

- [x] Open a new-project dialog when the user selects **New Project**.
- [x] Ask for a storyboard name and project format: **Movie**, **Reel**, or **Drama**.
- [x] Create movie projects with a 120-minute timeline.
- [x] Create reel projects with a 2-minute timeline.
- [x] Create drama projects in a dedicated drama board using the same core workspace as other projects.
- [x] Let users add and manage episodes in a drama board; each episode is its own storyboard with a 60-minute timeline.

## 2. Visualize and plan a scene

- [ ] Add a scene workspace where writers can see the scene, its dialogue, visual plan, and generated clips together.
- [x] Show the scene on a timeline, with an editable target runtime of about four minutes.
- [x] Let writers describe what happens visually in a scene, including setting, action, and transitions.
- [x] Place scene cast and basic prop stand-ins in Previs, with character traversal defined by waypoints that face the direction of travel, including AI-directed climbs on placed custom staircases with synchronized low rear-follow shots.
- [ ] Let writers attach props to a scene and describe how characters handle them.
- [ ] Place action and prop interactions at specific points on the scene timeline.

## 3. Break the scene into clips

- [ ] Let writers divide a completed scene into short clips, each 10–30 seconds long.
- [ ] Provide suggested clip boundaries based on dialogue and action, while letting writers adjust them.
- [ ] Show each clip's time range, dialogue, action, props, and visual description.
- [ ] Let writers edit clip descriptions and reorder or combine clips before generation.

## 4. Design and review shots

- [x] Add multiple named cameras per scene, select the active camera for preview/export, and apply built-in camera movement presets.
  - [x] Assign cameras and framing notes to a continuous Previs shot track, edit cut times, and follow the shots during playback/export; limit camera presets to an editable time interval.
- [x] Let writers directly drag scene objects, shape-builder parts, and camera positions in the 3D workspace, with a directional camera path guide. Keep Select/Drag rotation, movement, and keyboard controls consistent between Previs and the shape builder. Camera aim-point markers and magnetic target controls were intentionally replaced by camera rotation settings.
  - [x] Set camera pitch/yaw/roll, focus distance, and aperture independently; show live focus and near/far depth-of-field guides while preserving saved camera directions. Render lens-based depth-of-field blur in camera previews, Camera view, and MP4 exports while keeping the editing viewport sharp.
- [ ] Let writers describe camera framing, movement, and transitions for each clip.
- [x] Provide a visual shot preview or storyboard so writers can review camera plans.
- [ ] Let writers revise and approve each clip's visual plan before generating assets.

## 5. Generate scene assets

- [ ] Generate a Blender script for each approved clip from its action, props, timing, and camera plan.
- [ ] Generate dialogue audio as MP3 files for each clip.
- [ ] Preview generated scripts and audio alongside the clip, then regenerate or replace individual assets.
- [ ] Generate a low-resolution animatic from the approved clips for an early scene preview.

## 6. Generate and assemble the video

- [ ] Let writers choose and connect a supported third-party video-generation provider.
- [ ] Send approved clip descriptions and required assets to the selected provider.
- [ ] Show generation progress and results for each clip, with retry and replacement controls.
- [ ] Combine the generated video clips and dialogue audio into one continuous scene.
- [ ] Preview the assembled scene, adjust clip order or timing, and export the final video.

## 7. AI writing assistance

- [x] Add an optional writing assistant within the script and scene editor.
- [x] Offer context-aware suggestions when a writer is stuck, based on the current script, act, characters, and scene.
- [x] Let writers request ideas for dialogue, action, conflict, pacing, or scene transitions.
- [x] Keep suggestions separate from the script until the writer chooses to insert or adapt them.

## 8. Break down scripts for planning and generation

- [ ] Import and analyze a completed script into scene-level production elements, including cast, props, locations, wardrobe, vehicles, special effects, visual effects, sound, and stunts.
- [ ] Let writers review, approve, edit, merge, or reject every AI-suggested breakdown element.
- [ ] Link extracted elements to their source scene, dialogue cue, or action text so each item can be traced back to the screenplay.
- [ ] Maintain one canonical record for repeated cast, prop, wardrobe, location, and visual-effect elements across scenes and episodes.
- [ ] Show a scene breakdown summary with counts and categories for cast, props, locations, wardrobe, effects, and production concerns.
- [ ] Detect script changes and suggest updates to existing breakdown items instead of silently creating duplicate records.
- [ ] Preserve script revision history and support a visual comparison of scene, character, dialogue, and breakdown changes between revisions.
- [ ] Mark breakdown items as story-critical, physical continuity-critical, or generation-critical so they receive the appropriate attention in later asset planning.

## 9. Plan locations, props, wardrobe, and continuity

- [ ] Create reusable location records with setting details, reference images, access notes, practical limitations, and scene usage.
- [ ] Create reusable prop records with descriptions, reference images, ownership, source notes, and scene appearances.
- [ ] Track prop states and interactions across scenes, including present, damaged, missing, transformed, and in-character-hand states.
- [ ] Create character wardrobe records with outfit names, garments, accessories, colors, materials, reference images, and continuity notes.
- [x] Track wardrobe changes, outfit variants, and character appearance across scenes and episodes.
- [ ] Detect and flag likely continuity conflicts involving character injuries, clothing, props, location changes, time of day, and elapsed story time.
- [ ] Attach approved locations, props, and wardrobe to scenes and include their visual descriptions in generated shot prompts.
- [ ] Generate packing lists, prop lists, wardrobe checklists, and location checklists grouped by scene or shoot day.

## 10. Generate shot lists and production plans

- [ ] Generate a first-pass shot list from approved scene action, dialogue, shot descriptions, and character/prop/wardrobe assignments.
  - The selected-scene crew-skill directing workflow, review/approval UI and deterministic proxy-Previs compiler are implemented. Database migration and live workflow/visual validation remain pending; this does not complete the broader production shot-list requirement.
- [ ] Automatically suggest shot size, lens, angle, movement, camera position, subject, and transitions for each shot.
- [ ] Let writers pin essential shots and mark optional coverage, inserts, close-ups, wide shots, and establishing shots.
- [ ] Reconcile dialogue and action timing with the shot list so that cuts, pauses, and interruptions remain editable.
- [ ] Link each shot to a source beat, dialogue cue, action item, prop, wardrobe item, or continuity note.
- [ ] Generate scheduling groups for locations, cast, props, wardrobe, effects, and setup requirements.
- [ ] Add an estimated scene and shot duration, with manual overrides and warnings when the plan exceeds the target runtime.
- [ ] Export approved shot lists and breakdown summaries for use in scheduling or handoff tools.

## 11. Improve generated assets with production context

- [ ] Include approved cast appearance, character outfit, location, prop, lighting, weather, time-of-day, and camera notes in asset prompts.
- [ ] Generate consistency reference sheets for characters, locations, props, and major wardrobe outfits.
- [ ] Generate positive and negative prompt guidance for each shot without hiding the underlying prompt from the writer.
- [ ] Reuse approved visual references across multiple shots and scenes while preserving scene-specific changes.
- [ ] Generate insert shots and prop-closeup prompts from dialogue and action beats.
- [ ] Generate alternative coverage and pose variations for approved shots before full video generation.
- [ ] Validate a planned clip against required breakdown elements before asset generation begins.
- [ ] Stop or warn about generation when key wardrobe, prop, location, character, or continuity references are missing or unresolved.
