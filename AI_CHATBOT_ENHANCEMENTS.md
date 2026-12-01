# AI Chatbot Enhancements Implementation Plan

## Overview
This document outlines the implementation strategy for five key enhancements to the Storyboard AI Assistant:
1. **Memory/Persistence** - Enhanced chat history and context preservation
2. **Dialogue Quality** - Advanced dialogue generation with character voices
3. **Extended Writing** - Long-form content generation
4. **Style Control** - User-defined writing styles and preferences
5. **Analytics** - Usage tracking and insights

---

## 1. Memory/Persistence Enhancement

### Objective
Improve chat history persistence, context retention across sessions, and smart context summarization to maintain coherence in long conversations.

### Database Schema Changes

#### New Table: `chat_sessions`
```sql
CREATE TABLE chat_sessions (
  id UUID PRIMARY KEY,
  userId UUID NOT NULL,
  scriptId UUID NOT NULL,
  projectName TEXT NOT NULL,
  createdAt TIMESTAMP DEFAULT NOW(),
  updatedAt TIMESTAMP DEFAULT NOW(),
  archived BOOLEAN DEFAULT FALSE,
  FOREIGN KEY (userId) REFERENCES auth_user(id),
  FOREIGN KEY (scriptId) REFERENCES scripts(id)
);
```

#### New Table: `chat_messages_extended`
```sql
CREATE TABLE chat_messages_extended (
  id UUID PRIMARY KEY,
  chatSessionId UUID NOT NULL,
  role ENUM('user', 'assistant') NOT NULL,
  content TEXT NOT NULL,
  tokens INT,
  metadata JSONB, -- Stores intent, suggestions, generated content IDs
  createdAt TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (chatSessionId) REFERENCES chat_sessions(id)
);
```

#### New Table: `chat_context_snapshots`
```sql
CREATE TABLE chat_context_snapshots (
  id UUID PRIMARY KEY,
  chatSessionId UUID NOT NULL,
  snapshotAt TIMESTAMP,
  projectContext JSONB, -- Complete project state at this point
  summarizedHistory TEXT, -- Compressed conversation summary for context window
  createdAt TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (chatSessionId) REFERENCES chat_sessions(id)
);
```

### Implementation Tasks

#### Task 1.1: Session Management API
**File**: `api/chat-sessions.ts`
- Create session when user starts chat on a project
- List all sessions for a project
- Archive/delete sessions
- Retrieve full session history with pagination

#### Task 1.2: Context Summarization System
**File**: `api/_lib/context-summarizer.ts`
- Implement sliding window context strategy
- Create LLM-based conversation summarization (every 15 messages)
- Store snapshots with metadata
- Retrieve and inject summarized context into new requests

#### Task 1.3: Enhanced Chat Endpoint
**Modify**: `api/chat.ts`
- Load full session history
- Inject context snapshots when history exceeds token limit
- Track token usage per message
- Store extended metadata (intent, generated entity IDs, suggestions)

#### Task 1.4: Chat History UI Component
**File**: `src/components/ChatHistory.tsx`
- Display message history with timestamps
- Show session information
- Allow filtering by intent type
- Quick-search message archive
- Session export functionality

---

## 2. Dialogue Quality Enhancement

### Objective
Generate screenplay-ready dialogue with distinct character voices, regional dialects, emotional beats, and contextual relevance.

### Core Strategies

#### Dialogue Character Profile System
**File**: `api/_lib/dialogue-voice-profiles.ts`

Create character voice profiles that persist across the project:
```typescript
interface DialogueVoiceProfile {
  characterId: string;
  vocabulary: string[]; // Words this character uses
  speechPatterns: string[]; // Dialects, contractions, filler words
  emotionalMarkers: string[]; // How they express emotions
  archetypeRoles: string[]; // Hero, Mentor, Trickster, etc.
  dialect?: string; // Regional or accent info
  age?: number;
  education?: 'elementary' | 'high_school' | 'college' | 'graduate';
  socioeconomicClass?: string;
  trainingNotes?: string; // Character-specific notes from user
}
```

#### Task 2.1: Character Voice Analysis
**File**: `api/_lib/analyze-character-voice.ts`
- Analyze existing dialogue for each character
- Extract speech patterns, vocabulary, emotional beats
- Build voice profile from previous dialogue samples
- Use as system prompt context for future dialogue generation

#### Task 2.2: Advanced Dialogue Generation
**File**: `api/ai-dialogue-enhanced.ts`
- Generate dialogue with specific character voices
- Multiple dialogue options with emotional variants
- Include subtext/delivery notes
- Generate multi-character scene dialogue
- Handle interruptions, overlaps, silence beats

#### Task 2.3: Dialogue Refinement Endpoint
**File**: `api/ai-dialogue-refine.ts`
- Regenerate specific dialogue lines
- Adjust emotional intensity
- Change pacing/rhythm
- Apply character-specific voice corrections
- Get alternatives with reasoning

#### Task 2.4: Dialect & Accent Support
**File**: `api/_lib/dialect-processor.ts`
- Support common dialects (Southern US, British, Irish, etc.)
- Apply phonetic variations to dialogue
- Maintain script readability
- Provide phonetic guide for pronunciation

#### Task 2.5: Dialogue UI Component
**File**: `src/components/DialogueGenerator.tsx`
- Character selection dropdown
- Emotional intensity slider
- Dialogue history
- Voice preview option
- Accept/reject/regenerate buttons

---

## 3. Extended Writing Enhancement

### Objective
Generate longer-form content: full scenes, act breakdowns, full screenplay pages, with coherent narrative flow.

### Implementation Strategy

#### Task 3.1: Scene Expansion Engine
**File**: `api/ai-scene-expansion.ts`
- Take scene outline and expand to full screenplay page
- Include action lines, sluglines, parentheticals
- Generate multiple beat variations
- Maintain pacing and emotional arcs

#### Task 3.2: Act/Sequence Generation
**File**: `api/ai-act-generation.ts`
- Generate full acts with proper structure
- Multiple scenes with scene-to-scene flow
- Pacing analysis and recommendations
- Plot point placement

#### Task 3.3: Full Screenplay Generation
**File**: `api/ai-screenplay-full.ts`
- Generate complete screenplay from outline
- Respect three-act structure
- Maintain character consistency
- Proper formatting (industry standard)
- Quality assurance on structure

#### Task 3.4: Content Chunking & Streaming
**Modify**: API responses to support streaming
- Stream long-form content as it's generated
- Prevent timeout on large requests
- Real-time UI updates

#### Task 3.5: Extended Writing UI
**File**: `src/components/ExtendedWritingPanel.tsx`
- Scene expansion dialog
- Act breakdown view
- Full screenplay generator
- Progress indicator for long generations
- Export options (PDF, fountain, plain text)

---

## 4. Style Control Enhancement

### Objective
Let users define and control writing style, tone, pacing, and narrative voice across all AI generations.

### Database Schema Changes

#### New Table: `writing_style_presets`
```sql
CREATE TABLE writing_style_presets (
  id UUID PRIMARY KEY,
  userId UUID NOT NULL,
  scriptId UUID,
  name TEXT NOT NULL,
  description TEXT,
  tonePreferences JSONB,
  pacingPreferences JSONB,
  narrativeVoice JSONB,
  characterVoiceDefaults JSONB,
  isPublic BOOLEAN DEFAULT FALSE,
  createdAt TIMESTAMP DEFAULT NOW(),
  updatedAt TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (userId) REFERENCES auth_user(id)
);
```

#### Tone Preferences Structure
```json
{
  "formal": 0.0, // 0-1 scale, 0 = casual, 1 = formal
  "emotional": 0.5,
  "comedic": 0.0,
  "philosophical": 0.0,
  "violent": 0.0,
  "romantic": 0.5,
  "descriptive": 0.5, // vs sparse
  "humor_type": "none" // dark, witty, slapstick, etc.
}
```

#### Pacing Preferences Structure
```json
{
  "scene_length": "medium", // short, medium, long
  "dialogue_ratio": 0.4, // 0-1
  "action_density": 0.5,
  "description_detail": 0.6,
  "beat_frequency": "varied" // fast, medium, slow, varied
}
```

### Implementation Tasks

#### Task 4.1: Style Profile System
**File**: `api/_lib/style-preferences.ts`
- Create default style presets (Nolan-style, Marvel, Indie, etc.)
- Allow users to create custom presets
- Clone and modify existing presets
- Apply presets globally or per-scene

#### Task 4.2: Style Preference API
**File**: `api/writing-styles.ts`
- CRUD operations for style presets
- Apply style to chat context
- Get available style templates
- Share/import styles

#### Task 4.3: Style Injection System
**Modify**: `api/_lib/ai-config.ts`
- Build system prompt with style parameters
- Create style-aware prompts for all generation types
- Include style guidelines in context

#### Task 4.4: Style Control UI
**File**: `src/components/StylePreferences.tsx`
- Visual style builder (sliders)
- Preset selector
- Preview comparisons
- Save and manage custom styles
- Apply to current project/session

#### Task 4.5: Per-Scene Style Overrides
**Modify**: Scene editing UI
- Allow style override per scene
- Visual indicator of custom style
- Reset to project default
- Style inheritance rules

---

## 5. Analytics Enhancement

### Objective
Track AI usage patterns, measure improvement, generate insights, and optimize user experience.

### Database Schema Changes

#### New Table: `ai_usage_events`
```sql
CREATE TABLE ai_usage_events (
  id UUID PRIMARY KEY,
  userId UUID NOT NULL,
  scriptId UUID,
  eventType VARCHAR(50), -- 'generate_dialogue', 'generate_scene', etc.
  model VARCHAR(100),
  inputTokens INT,
  outputTokens INT,
  duration INT, -- milliseconds
  success BOOLEAN,
  contentLength INT, -- length of generated content
  userFeedback INT, -- 1-5 rating if provided
  createdAt TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (userId) REFERENCES auth_user(id)
);
```

#### New Table: `feature_adoption`
```sql
CREATE TABLE feature_adoption (
  id UUID PRIMARY KEY,
  userId UUID NOT NULL,
  scriptId UUID,
  feature VARCHAR(100), -- 'dialogue_generation', 'style_control', etc.
  adoptionDate TIMESTAMP,
  usageCount INT,
  lastUsedAt TIMESTAMP,
  FOREIGN KEY (userId) REFERENCES auth_user(id)
);
```

#### New Table: `user_feedback`
```sql
CREATE TABLE user_feedback (
  id UUID PRIMARY KEY,
  userId UUID NOT NULL,
  eventId UUID, -- References ai_usage_events
  rating INT, -- 1-5
  comment TEXT,
  feedbackType VARCHAR(50), -- 'quality', 'relevance', 'style', etc.
  createdAt TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (userId) REFERENCES auth_user(id)
);
```

### Implementation Tasks

#### Task 5.1: Event Tracking System
**File**: `api/_lib/analytics-tracker.ts`
- Track all AI generation events
- Record input/output tokens
- Measure execution time
- Capture success/failure
- Non-intrusive tracking

#### Task 5.2: Analytics API Endpoint
**File**: `api/analytics.ts`
- Get usage statistics
- Get feature adoption metrics
- Get performance metrics
- Filter by date range, feature, event type
- Export analytics data

#### Task 5.3: User Feedback System
**File**: `api/feedback.ts`
- Collect ratings on generated content
- Collect qualitative feedback
- Link feedback to specific events
- Track feedback trends

#### Task 5.4: Analytics Dashboard
**File**: `src/pages/AnalyticsDashboard.tsx`
- Usage over time (line chart)
- Feature adoption breakdown (pie chart)
- Generation success rate
- Average token usage
- Top generation types
- User feedback summary
- Performance metrics

#### Task 5.5: User Preference Learning
**File**: `api/_lib/preference-learning.ts`
- Analyze user feedback patterns
- Identify preferred generation styles
- Recommend feature optimizations
- Personalize future suggestions

---

## Implementation Roadmap

### Phase 1: Foundation (Weeks 1-2)
- [ ] Database schema migrations
- [ ] Session management (1.1-1.3)
- [ ] Basic analytics tracking (5.1-5.2)

### Phase 2: Dialogue Enhancement (Weeks 3-4)
- [ ] Character voice profiles (2.1-2.2)
- [ ] Dialogue generation API (2.3-2.4)
- [ ] Dialogue UI (2.5)

### Phase 3: Style Control (Weeks 5-6)
- [ ] Style preference system (4.1-4.2)
- [ ] Style injection (4.3)
- [ ] Style UI (4.4-4.5)

### Phase 4: Extended Writing (Weeks 7-8)
- [ ] Scene/act/screenplay expansion (3.1-3.3)
- [ ] Streaming support (3.4)
- [ ] Extended writing UI (3.5)

### Phase 5: Analytics Dashboard & Polish (Weeks 9-10)
- [ ] Analytics dashboard (5.4)
- [ ] Preference learning (5.5)
- [ ] Testing and refinement
- [ ] Documentation

---

## Technical Considerations

### Context Window Management
- Implement aggressive context summarization for long conversations
- Use token counting to stay within model limits
- Create efficient caching for frequently accessed contexts

### Performance
- Use database indexes on common queries
- Implement caching for style presets
- Stream long-form generations to prevent timeouts
- Batch analytics events

### Quality Assurance
- Validate generated dialogue against character profiles
- Check screenplay formatting compliance
- Test style consistency across generations
- Verify analytics data accuracy

### Security & Privacy
- Encrypt style preferences if sensitive
- Audit analytics data access
- Implement user consent for feedback collection
- Secure storage of chat history

---

## Dependencies & Integration Points

### External APIs
- LLM APIs (OpenAI, Anthropic, Groq, etc.) - Already configured
- Text summarization LLM for context compression

### UI Framework
- React 19.3.1
- React Router for dashboard pages
- Zustand for state management

### Database
- Drizzle ORM - For type-safe queries
- PostgreSQL via Neon - For data persistence

### Authentication
- Better Auth - Already configured

---

## Deliverables

1. **Database migrations** - Drizzle migration files
2. **API endpoints** - 10+ new Vercel serverless functions
3. **React components** - 6+ new UI components
4. **Library functions** - Shared utilities for processing
5. **Documentation** - API docs, component stories
6. **Tests** - Integration tests for core features

---

## Success Metrics

- Chat coherence over 20+ message conversations ✅
- Dialogue distinctiveness per character (measured by user feedback)
- 50%+ reduction in manual dialogue rewrites
- Style application consistency across all features
- 95%+ successful generation completion
- Analytics data accuracy and completeness
- User feature adoption rates

