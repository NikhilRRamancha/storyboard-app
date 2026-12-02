# AI Video Storyboard Platform - Evolution Specification

## Product Shift

The application is no longer a traditional screenplay writing tool.

The application is now an AI Video Pre-Production Platform.

Target outputs:

- Veo
- Sora
- Runway
- Kling
- Hailuo
- Pika
- Future AI Video Models

The goal is not merely writing story scripts.

The goal is generating enough visual information that AI can consistently create accurate video scenes.

---

# Current Problem

Current scene structure:

Title
Location
Action

Example:

"Aerial drone shots reveal Neo-Vista's holographic utopia."

This works for human screenwriters.

It does NOT provide enough information for AI video generation.

Missing information:

- Character placement
- Camera framing
- Shot composition
- Camera movement
- Lighting
- Environment detail
- Atmosphere
- Props
- Character orientation
- Character movement
- Visual style

As a result, AI video models hallucinate details.

---

# New Design Goal

Every scene should produce:

Narrative Layer
+
Visual Blueprint Layer

The Visual Blueprint becomes the source of truth for:

- Storyboards
- AI Images
- AI Videos
- Shot Lists
- Prompt Generation

---

# New Workflow

Story Idea
↓
Logline
↓
Characters
↓
Scenes
↓
Visual Blueprint
↓
Shot Breakdown
↓
Storyboard
↓
AI Video Prompt
↓
Video Generation

---

# Scene Redesign

Current:

Scene
{
 title
 location
 action
}

Future:

Scene
{
 title

 narrative

 environment

 atmosphere

 lighting

 visualStyle

 camera

 characterBlocking

 props

 wardrobe

 shotBreakdown

 aiVideoPrompt
}

---

# New Scene Components

## Narrative

Purpose:

Human-readable story content.

Example:

Kai notices a surveillance drone tracking him.

---

## Environment

Purpose:

Describe everything visible.

Example:

Neo-Vista lower district.

Cracked concrete roads.

Weathered apartment buildings.

Neon holographic overlays.

Light fog drifting through alleyways.

Floating advertisements.

Wet pavement reflecting blue holograms.

---

## Atmosphere

Purpose:

Emotional feel of environment.

Example:

Uneasy optimism.
Artificial perfection concealing decay.

---

## Lighting

Purpose:

AI video lighting reference.

Example:

Morning sunlight.

Volumetric haze.

Blue holographic reflections.

Soft shadows.

---

## Visual Style

Purpose:

Global rendering language.

Examples:

Cyberpunk

Blade Runner Inspired

Anime

Photorealistic

Cinematic

Dark Sci-Fi

---

# Character Blocking

## Problem

Current scripts say:

"Kai sketches a building."

AI does not know:

Where Kai is.

How Kai is positioned.

Which direction Kai is facing.

Proximity to camera.

Relationship to environment.

---

## Solution

Store explicit blocking.

Example:

Kai sits cross-legged on a cracked concrete barrier.

Sketchbook resting on knees.

Facing north toward city skyline.

Drone flying five meters overhead.

Kai glances upward.

Left hand grips sketchbook page.

---

# Camera System

Introduce dedicated camera configuration.

Camera Setup:

{
 shotType,
 angle,
 lens,
 movement,
 pov
}

---

## Shot Types

Wide

Medium Wide

Medium

Close Up

Extreme Close Up

Establishing

Over Shoulder

Tracking

Master Shot

---

## Angles

Eye Level

Low Angle

High Angle

Dutch Angle

Birds Eye

Worm Eye

---

## Camera Movement

Static

Push In

Pull Out

Tracking

Orbit

Crane

Drone

Handheld

---

## Lens

24mm

35mm

50mm

85mm

135mm

---

## POV

Third Person

Character POV

Observer POV

Drone POV

First Person

---

# Props System

Every scene must support props.

Example:

Sketchbook

Broken Drone

Hologram Advertisement

Flickering Street Light

Discarded Electronics

Props should be reusable entities.

---

# Wardrobe System

Wardrobe should not be embedded inside action text.

Example:

Kai

{
 black oversized hoodie,
 ripped jeans,
 worn sneakers
}

AI references wardrobe automatically.

---

# AI Assistant Evolution

Current Assistant:

Generate Scene

Future Assistant:

Generate Visual Blueprint

---

# New Assistant Recommendations

When Scene Created

Offer:

- Describe Environment
- Define Character Placement
- Create Camera Setup
- Generate Lighting Setup
- Generate Props
- Generate Shot List

---

# Environment Generation

Generate:

Environment Description

Atmosphere

Weather

Architectural Style

Visual Palette

---

# Character Placement Generation

Generate:

Position

Orientation

Movement

Interaction With Environment

Relative Character Distances

---

# Camera Generation

Generate:

Shot Type

Camera Angle

Camera Movement

Lens Selection

POV

---

# Shot List Generation

Every scene can be broken into shots.

Example:

Shot 1

Establishing Shot

Drone shot over Neo-Vista skyline.

---

Shot 2

Medium Wide

Kai seated on broken barrier.

---

Shot 3

Close Up

Sketchbook reveals hidden reality.

---

Shot 4

Drone POV

Red scanning light focuses on sketchbook.

---

# Visual Blueprint

Introduce new entity:

Visual Blueprint

Structure:

{
 environment

 atmosphere

 lighting

 colorPalette

 characterBlocking

 cameraSetup

 props

 wardrobe

 visualStyle
}

Every scene owns one blueprint.

Blueprint becomes source of truth.

---

# Automatic AI Prompt Builder

Generate final AI prompts from blueprint.

Example:

Create a cinematic cyberpunk city street at sunrise.

Cracked concrete roads concealed beneath holographic advertisements.

An 8-year-old child wearing an oversized black hoodie sits cross-legged on a concrete barrier sketching the hidden reality beneath the holograms.

Medium-wide shot.

35mm lens.

Slow push-in camera movement.

Blue holographic reflections.

Volumetric fog.

Photorealistic cinematic style.

---

# Database Changes

Add:

SceneEnvironment

SceneLighting

SceneAtmosphere

SceneCamera

SceneBlocking

SceneProp

SceneWardrobe

SceneVisualBlueprint

SceneShot

---

# Context Sent To AI

Every AI request should receive:

{
 page,

 project,

 currentScene,

 currentCharacters,

 currentLocation,

 visualBlueprint,

 availableActions
}

---

# Assistant Goal

The assistant should stop thinking like a screenplay writer.

The assistant should think like:

Director
+
Cinematographer
+
Storyboard Artist
+
Prompt Engineer

Every suggestion should help transform story information into visual information.

Success Metric:

A generated scene should contain enough information that an AI video model can recreate the scene consistently without making major visual assumptions.