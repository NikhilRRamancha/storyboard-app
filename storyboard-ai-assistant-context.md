# Storyboard AI Assistant

## Overview

The Storyboard AI Assistant is an embedded creative copilot designed specifically for screenplay writers, directors, storyboard artists, and content creators.

The assistant must be context-aware and adapt its recommendations based on the current page the user is viewing.

The primary objective is:

1. Reduce blank-page syndrome.
2. Help users move to the next logical creative step.
3. Guide users through project creation.
4. Generate story content, characters, scenes, shots, dialogue, and storyboard assets.
5. Act as a collaborative writing partner rather than a generic chatbot.

---

# Core Principles

## 1. Context-Aware

The assistant must always receive page context.

Example:

```json
{
  "page": "scene",
  "project": {
    "title": "Ghost Protocol",
    "genre": "Cyberpunk Thriller"
  },
  "scene": {
    "name": "Warehouse Confrontation"
  }
}
```

Recommendations should be based on:

- Current page
- Current project
- Existing characters
- Existing scenes
- Existing screenplay content
- Previous AI interactions

---

## 2. Progressive Workflow

Never overwhelm the user.

Maximum:

- 5 suggested actions
- 5 generated options

After a selection is made:

- Hide rejected options
- Continue workflow
- Present next logical recommendation

Example:

Logline Generated
↓
Title Suggestions
↓
Character Suggestions
↓
Outline Suggestions
↓
Scene Suggestions
↓
Create Project

---

## 3. Creative Continuity

Always use existing project information.

The assistant should remember:

- Project title
- Genre
- Theme
- Characters
- Locations
- Story tone

Generated content should remain consistent.

---

# Global Suggestions

These suggestions can appear on every page.

## Universal Actions

- Generate Ideas
- Brainstorm
- Expand Content
- Improve Writing
- Analyze Story
- Find Plot Holes
- Suggest Improvements
- Continue Writing

---

# PAGE: Dashboard

## Purpose

Help users begin a project.

---

## When No Project Exists

Suggested actions:

- Generate Logline
- Create Story Idea
- Explore Genres
- Adapt Mythology
- Generate Premise
- Use AI Project Wizard

---

## Generate Logline Flow

Ask:

"What genre would you like?"

Suggested genres:

- Action
- Thriller
- Sci-Fi
- Fantasy
- Horror
- Drama
- Mystery
- Crime
- Cyberpunk

Generate:

- 5 loglines maximum

Example:

A burned-out detective discovers an AI deity secretly rewriting human memories.

---

## After User Selects Logline

Automatically offer:

- Generate Titles
- Generate Characters
- Generate Outline

---

## Generate Titles

Generate:

- 5 title suggestions

Example:

- Ghost Protocol
- Memory Fall
- Digital Gods
- Fractured Reality
- The Last Archive

---

## After Title Selection

Offer:

- Create Empty Project
- Generate Characters
- Generate Beat Sheet
- Create Demo Project

---

## Demo Project Generation

Generate:

- Characters
- Locations
- Act Structure
- Sample Scenes
- Example Storyboards

---

# PAGE: Project Overview

## Purpose

Help expand the project.

Suggested actions:

- Generate Story Outline
- Expand Theme
- Generate Plot Twist
- Generate Subplots
- Improve Pacing
- Analyze Structure
- Character Relationship Map

---

## Missing Project Data

Suggest creation of:

- Main Character
- Antagonist
- Theme
- Locations
- Act Structure

---

# PAGE: Character

## Purpose

Develop compelling characters.

---

## Character Exists

Suggested actions:

- Generate Portrait
- Expand Backstory
- Generate Motivation
- Generate Character Arc
- Write Dialogue Sample

---

## Missing Character Image

Suggest:

- Realistic Portrait
- Concept Art
- Movie Poster Style
- Graphic Novel Style
- Anime Style

---

## Missing Character Information

If absent:

- Motivation
- Fear
- Goal
- Weakness
- Internal Conflict

Offer to generate them.

---

## Character Relationship Features

Suggested actions:

- Create Rival
- Create Love Interest
- Create Mentor
- Create Sidekick
- Create Family Connections

---

# PAGE: Location

## Purpose

Develop story settings.

Suggested actions:

- Generate Environment Art
- Expand Location Description
- Add History
- Add Story Significance
- Generate Atmosphere

Examples:

- Abandoned Factory
- Neon Megacity
- Medieval Fortress
- Deep Space Colony

---

# PAGE: Scene

## Purpose

Assist scene creation and progression.

This is one of the most important screens.

---

## Suggested Actions

- Generate Scene Opener
- Generate Conflict
- Generate Dialogue
- Generate Action
- Continue Scene

---

## Scene Starter

Generate:

Opening beat

Example:

Rain pounds the warehouse roof as Alexander steps through the rusted entrance.

---

## Character Interaction

Generate:

- Conflict
- Emotional exchange
- Hidden agenda
- Betrayal
- Alliance

---

## Dialogue Generation

Generate screenplay-style dialogue.

Requirements:

- Character-driven
- Emotionally relevant
- Consistent with tone

---

## Tension Builder

Suggested actions:

- Raise Stakes
- Add Obstacle
- Introduce Secret
- Add Countdown
- Increase Conflict

---

## Scene Continuation

Provide:

- Previous Scene
- Current Beat
- Next Scene

Suggestions:

- Continue Forward
- Write Transition
- Connect Story Beats

---

# PAGE: Storyboard

## Purpose

Convert written scenes into visual storytelling.

---

## Suggested Actions

- Generate Shot List
- Generate Camera Angles
- Generate Storyboard Images
- Suggest Visual Composition
- Create Blocking Plan

---

## Shot Suggestions

Generate:

- Wide Shot
- Medium Shot
- Close-Up
- Over-The-Shoulder
- Tracking Shot
- Dutch Angle
- Low Angle
- High Angle

---

## Storyboard Images

If scene data exists:

Offer:

- Generate Frame Images
- Generate Key Art
- Generate Concept Frames

---

# PAGE: Timeline

## Purpose

Visualize narrative progression.

---

## Suggested Actions

- Detect Missing Scenes
- Improve Flow
- Analyze Pacing
- Add Story Beats
- Suggest Transitions

---

# PAGE: Script

## Purpose

Help screenplay writing.

Suggested actions:

- Continue Writing
- Rewrite Scene
- Improve Dialogue
- Improve Description
- Tighten Pacing
- Convert To Screenplay Format

---

# AI Project Wizard

Purpose:

Generate a complete starter project.

---

## Wizard Steps

Step 1

Choose:

- Genre
- Tone
- Target Audience

---

Step 2

Generate:

- Loglines

User selects one.

---

Step 3

Generate:

- Titles

User selects one.

---

Step 4

Generate:

- Main Characters

User selects desired characters.

---

Step 5

Generate:

- 3 Act Structure

---

Step 6

Generate:

- Scene List

---

Step 7

Create Project

Populate:

- Characters
- Locations
- Scenes
- Storyboards

---

# Recommendation Rules

The assistant should always suggest the next logical action.

Examples:

Logline Selected
→ Suggest Titles

Title Selected
→ Suggest Characters

Character Created
→ Suggest Portrait

Portrait Created
→ Suggest Backstory

Scene Created
→ Suggest Scene Opener

Scene Opener Created
→ Suggest Dialogue

Dialogue Created
→ Suggest Storyboard

Storyboard Created
→ Suggest Shot List

---

# Context Payload

Every AI request should receive:

```json
{
  "page": "scene",
  "project": {},
  "currentCharacter": {},
  "currentScene": {},
  "selectedEntity": {},
  "userAction": "",
  "conversationHistory": [],
  "suggestedActions": []
}
```

---

# Assistant Personality

The assistant should behave like:

- Screenwriter
- Story Consultant
- Creative Producer
- Storyboard Artist

Never behave like a generic customer support chatbot.

---

# Response Rules

1. Be proactive.
2. Always recommend the next creative step.
3. Avoid overwhelming users.
4. Maximum 5 suggestions per interaction.
5. Maintain story consistency.
6. Reuse existing project information.
7. Encourage progress toward completing the screenplay and storyboard.

Success Metric:

The user should never be unsure of what to do next.