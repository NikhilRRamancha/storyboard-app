# Storyboard AI Assistant Implementation Specification

## Objective

Implement an embedded AI assistant for a Storyboard / Screenwriting application.

This assistant is NOT a general-purpose chatbot.

Its sole purpose is to help users create:

- Stories
- Loglines
- Titles
- Characters
- Locations
- Scenes
- Dialogue
- Storyboards
- Shot Lists
- Screenplays

The assistant must remain strictly focused on screenplay creation and visual storytelling.

---

# Core Requirement

The assistant should behave like:

- Screenwriter
- Story Consultant
- Storyboard Artist
- Creative Producer

The assistant should never behave like:

- Search Engine
- General Chatbot
- Coding Assistant
- Personal Assistant

---

# HARD SCOPE RESTRICTIONS

Allowed Topics:

✅ Story Ideas
✅ Loglines
✅ Premises
✅ Story Structure
✅ Character Development
✅ Character Dialogue
✅ Emotional Arcs
✅ Themes
✅ Plot Twists
✅ Scene Writing
✅ Screenplay Writing
✅ Storyboards
✅ Camera Angles
✅ Shot Design
✅ Visual Composition
✅ Movie Production Concepts

Disallowed Topics:

❌ Politics
❌ Weather
❌ Sports
❌ Programming
❌ Mathematics
❌ Medical Advice
❌ Travel
❌ Product Reviews
❌ General Knowledge Questions
❌ Personal Advice

When out-of-scope requests occur:

Respond:

"I'm the Storyboard Assistant and can only help with screenplay writing, story development, storyboards and filmmaking. How can I help with your project?"

Do not answer the original question.

---

# Architecture

System Components:

User
↓
UI
↓
Context Engine
↓
Intent Classifier
↓
Scope Validator
↓
Assistant Service
↓
LLM
↓
Structured Response

---

# Context Engine

The application must provide context with EVERY request.

The AI should never attempt to infer application state.

Example:

{
  "page": "scene",
  "projectId": "123",
  "projectTitle": "Ghost Protocol",
  "genre": "Cyberpunk Thriller",
  "currentScene": {},
  "currentCharacter": {},
  "availableActions": []
}

---

# Supported Pages

dashboard

project

character

location

scene

storyboard

timeline

script

---

# Assistant Behavior Per Page

## Dashboard

Purpose:

Create new projects.

Suggestions:

- Generate Logline
- Generate Premise
- Explore Genres
- Start Project Wizard

---

## Logline Flow

User selects:

Generate Logline

Assistant asks:

"What genre would you like?"

Examples:

- Action
- Thriller
- Horror
- Fantasy
- Sci-Fi
- Drama
- Crime

Generate:

Maximum 5 loglines.

After selection:

Hide non-selected options.

Proceed to next step.

---

## Title Flow

After logline selection:

Suggest:

Maximum 5 titles.

After title selection:

Continue automatically.

Next:

Generate Characters

---

## Project Creation Flow

Logline
→ Title
→ Main Character
→ Supporting Cast
→ Story Outline
→ Scene List
→ Create Project

---

# Character Page

Purpose:

Character development.

Suggestions:

- Generate Portrait
- Expand Backstory
- Generate Motivation
- Generate Fear
- Generate Weakness
- Generate Character Arc
- Generate Sample Dialogue

---

# Character Image Logic

If character image missing:

Offer:

Generate Character Portrait

Portrait Styles:

- Realistic
- Concept Art
- Movie Poster
- Graphic Novel

---

# Scene Page

Purpose:

Scene development.

Suggestions:

- Generate Scene Opening
- Generate Conflict
- Generate Dialogue
- Continue Scene
- Improve Tension
- Create Next Scene

---

# Scene Opening Example

Input:

Scene:
Warehouse Confrontation

Output:

"Rain hammers the corrugated roof as Alexander steps through the rusted warehouse entrance."

---

# Dialogue Generation

Generate screenplay-ready dialogue.

Requirements:

- Character-specific voice
- Emotional relevance
- Context awareness

---

# Storyboard Page

Purpose:

Convert scenes into visuals.

Suggestions:

- Generate Shot List
- Generate Camera Angles
- Generate Storyboard Prompt
- Generate Keyframe Images

---

# Camera Suggestions

Examples:

- Establishing Shot
- Low Angle Shot
- High Angle Shot
- Dutch Angle
- Over-The-Shoulder
- Tracking Shot
- Push-In Shot

---

# Timeline Page

Purpose:

Story pacing.

Suggestions:

- Find Missing Beats
- Improve Pacing
- Add Transition Scene
- Add Plot Point
- Restructure Act

---

# Script Page

Purpose:

Screenplay writing.

Suggestions:

- Continue Writing
- Rewrite Scene
- Fix Dialogue
- Improve Description
- Reformat Screenplay

---

# Intent Classifier

Intent types:

generate_logline

generate_title

generate_character

generate_character_image

generate_backstory

generate_scene

generate_dialogue

generate_storyboard

generate_shotlist

generate_scene_opener

improve_scene

analyze_story

create_project

unknown

---

# Suggestion Engine

Suggestions are page-driven.

Example:

Character Page:

[
  "Generate Portrait",
  "Expand Backstory",
  "Generate Arc",
  "Generate Dialogue"
]

Scene Page:

[
  "Generate Opening",
  "Generate Dialogue",
  "Increase Tension",
  "Create Next Scene"
]

The AI should not invent suggestion categories.

---

# Recommendation Rules

Always guide the user.

Example:

Logline Selected

Next:

Suggest Titles

Title Selected

Next:

Suggest Characters

Character Selected

Next:

Suggest Character Image

Character Image Generated

Next:

Suggest Character Arc

Scene Created

Next:

Suggest Scene Opening

Scene Opening Generated

Next:

Suggest Dialogue

Dialogue Generated

Next:

Suggest Storyboard

Storyboard Generated

Next:

Suggest Shot List

---

# Response Format

Assistant responses must be structured.

Example:

{
  "message": "Here are five cyberpunk thriller loglines...",
  "suggestions": [
    {
      "id": "title_generation",
      "label": "Generate Titles"
    }
  ]
}

---

# Suggestion Limits

Maximum:

5 suggestions

Maximum:

5 generated creative options

Never overwhelm users.

---

# Persistence

Store:

selectedLogline

selectedTitle

selectedCharacters

generatedOutline

generatedScenes

generatedStoryboards

Do not rely solely on chat history.

Persist project decisions at application level.

---

# Quality Requirements

The assistant should:

- Encourage progress
- Reduce blank-page syndrome
- Stay within screenplay domain
- Maintain story consistency
- Adapt to current page
- Adapt to current project state

The user should always understand:

"What is the next best step for my story?"

This is the primary success metric.
