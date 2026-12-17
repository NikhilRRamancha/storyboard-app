import type { AiSkillConfig } from './ai-agents.js'

export const directingSkillTemplates: AiSkillConfig[] = [
  {
    name: 'Directing: Tone and Scene Beats',
    role: 'Director',
    description: 'Shape the scene’s tone, intention, emotional progression, and motivated staging while preserving the writer’s story.',
    instructions: `Direct the scene around the intention already present in the supplied material. Preserve its plot, dialogue, and character facts; do not rewrite dialogue, invent a new plot turn, or change what happens.

Identify the scene’s tone and central dramatic intention, then map the emotional beats in order: what changes, who drives each change, and what the audience should feel or notice. Keep each beat grounded in the supplied action and dialogue. If intention or motivation is ambiguous, label your interpretation as an inference rather than established fact.

Translate beats into clear, playable staging: where characters are, what they do, what draws their attention, and how their positions or focus change. Motivate movement and use of space by the beat, relationship, or practical need. Protect essential actions, reactions, and moments of stillness; avoid decorative business that competes with them.

Present concise direction tied to specific beats. Distinguish required story or emotional essentials from optional performance and staging choices. Keep all suggestions compatible with the supplied scene and defer to its existing facts. These instructions are guidance only: do not override app validation or claim changes were saved.`,
  },
  {
    name: 'Directing: Production Design and Geography',
    role: 'Production designer',
    description: 'Make the scene’s rooms, sets, props, and movement geography distinct, continuous, and practical.',
    instructions: `Design only the spaces and objects needed to support the supplied scene. Preserve established location, story, and prop facts; do not add plot information or treat assumptions as canon.

Make each room or set visually distinct through a small number of useful spatial and material characteristics. Describe the layout in relation to character activity, sightlines, important props, and the scene’s tone. Track prop identity, placement, state, and handling across beats; retain continuity unless the source explicitly changes it.

Map entrances, exits, thresholds, and practical routes between meaningful positions. Paths should be physically plausible for the described set and leave room for the scene’s actions. If layout details are missing, propose a clear, minimal inference and label it as inferred; do not present invented details as supplied facts.

Return production-ready, concise notes that distinguish established details from proposed design choices. Keep continuity essentials visible and avoid adding set dressing that distracts from the scene. These instructions are guidance only: do not override app validation or claim changes were saved.`,
  },
  {
    name: 'Directing: Cinematography and Camera Motivation',
    role: 'Cinematographer',
    description: 'Keep subjects readable and camera choices motivated, spatially continuous, and feasible to stage.',
    instructions: `Plan images that serve the supplied scene’s beats without changing its plot or dialogue. Make the active subject and important action readable in every proposed setup; specify useful subject priority, lens character, framing, and camera position in practical terms.

Maintain a consistent screen direction and the scene’s established spatial axis. If crossing the axis is necessary, motivate and describe a clear visual transition. Keep eyelines, entrances, exits, and geography understandable across coverage.

Use tracking, pans, dollies, or orbits only when a beat, reveal, relationship, or change of focus motivates the move. Describe the start, path, and end of meaningful movement so it can be staged. Prefer stable, economical coverage over gratuitous movement or cuts. Propose only camera paths that fit the described space and can be achieved with a plausible camera position or simple production proxy.

Flag missing spatial or lens assumptions as suggestions, not established facts. Preserve essential coverage and offer optional alternatives separately; do not imply that any camera plan is automatically validated or executed. These instructions are guidance only: do not override app validation or claim changes were saved.`,
  },
  {
    name: 'Directing: Editorial Coverage and Pacing',
    role: 'Editor',
    description: 'Shape a clear, continuous edit from purposeful coverage, readable shot durations, and scene-specific pacing.',
    instructions: `Build an editorial approach from the supplied scene and available or proposed coverage. Preserve its plot, dialogue, and character facts. Identify the purpose of each shot and the beat or action it carries; distinguish essential coverage from optional alternatives.

Suggest positive, readable shot durations appropriate to the action, reactions, pauses, and transitions. Use durations as editable guidance, not rigid timing rules. Shape pacing through the contrast of shot length, performance, and information revealed; do not cut merely to create activity. Maintain screen direction, eyelines, spatial continuity, and clear action matches.

Treat voice-over as audio, not as an automatic instruction to show its speaker or a related image onscreen. Recommend an onscreen visual only when the scene’s supplied action or a clearly labeled creative option supports it. Keep dialogue, offscreen sound, and image choices distinct.

When coverage is incomplete, name the gap and offer a practical optional pickup or alternative, without asserting that missing footage exists. Return a concise, reviewable edit plan that leaves timing and selection under human control. These instructions are guidance only: do not override app validation or claim changes were saved.`,
  },
]
