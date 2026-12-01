# AI Chatbot Enhancements - Implementation Guide

This guide provides step-by-step instructions for integrating the five major enhancements into your Storyboard AI Assistant.

## Project Structure Overview

New files created:
- **Database Migrations**: `drizzle/0027_*.sql`, `drizzle/0028_*.sql`, `drizzle/0029_*.sql`
- **Utility Libraries**: `api/_lib/analytics-tracker.ts`, `api/_lib/context-summarizer.ts`, `api/_lib/dialogue-voice-profiles.ts`, `api/_lib/style-preferences.ts`
- **API Endpoints**: `api/analytics.ts`, `api/writing-styles.ts`, `api/chat-sessions.ts`
- **Updated Schema**: `api/_lib/schema.ts` (new tables added)

## Implementation Steps

### Step 1: Run Database Migrations

Before running any code, apply the new migrations:

```bash
npm run db:generate  # Generates types from schema
npm run db:migrate   # Applies migrations to your database
```

This creates the following tables:
- `chat_sessions` - User chat session management
- `chat_messages_extended` - Enhanced message history with metadata
- `chat_context_snapshots` - Compressed conversation snapshots
- `writing_style_presets` - User-defined writing styles
- `dialogue_voice_profiles` - Character voice profiles
- `ai_usage_events` - AI usage analytics
- `feature_adoption` - Feature usage tracking
- `user_feedback` - User feedback on AI-generated content

### Step 2: Integrate Analytics Tracking

Integrate `analytics-tracker.ts` into your existing API endpoints to track usage:

#### In `api/chat.ts`:
```typescript
import { trackAiUsage, trackFeatureAdoption } from './_lib/analytics-tracker.js'

// After generating a response:
await trackAiUsage(userId, scriptId, {
  eventType: 'generate_dialogue',
  model: selectedModel,
  inputTokens: inputTokenCount,
  outputTokens: outputTokenCount,
  duration: executionTimeMs,
  contentLength: generatedContent.length,
})

await trackFeatureAdoption(userId, 'dialogue_generation', scriptId)
```

#### In `api/ai-drafts.ts`, `api/ai-corrections.ts`, etc.:
```typescript
// Add similar tracking to all AI generation endpoints
```

### Step 3: Implement Context Summarization

Modify `api/chat.ts` to use context snapshots for long conversations:

```typescript
import {
  getRecentChatHistory,
  storeChatMessage,
  buildContextInjection,
  getLatestContextSnapshot,
  createContextSnapshot,
  shouldCreateSnapshot,
} from './_lib/context-summarizer.js'

// In POST handler after user message:
const chatSessionId = getOrCreateChatSession(userId, scriptId)

// Store user message
await storeChatMessage(chatSessionId, 'user', message, {
  intent: classifiedIntent,
})

// Check if context needs summarization
const messageCount = await getMessageCount(chatSessionId)
if (shouldCreateSnapshot(messageCount)) {
  const history = await getRecentChatHistory(chatSessionId, 20)
  await createContextSnapshot(chatSessionId, history, projectContext, summarizeFn)
}

// Inject context if needed
let systemPrompt = buildSystemPrompt()
const snapshot = await getLatestContextSnapshot(chatSessionId)
if (snapshot) {
  systemPrompt += buildContextInjection(snapshot)
}

// Get response from LLM...

// Store assistant response
await storeChatMessage(chatSessionId, 'assistant', response, {
  suggestions: suggestions.map(s => s.id),
})
```

### Step 4: Set Up Dialogue Voice Profiles

Initialize voice profiles for characters:

```typescript
import {
  analyzeCharacterDialogue,
  createOrUpdateVoiceProfile,
  getVoiceProfile,
  buildVoicePrompt,
} from './_lib/dialogue-voice-profiles.js'

// When editing a character or generating dialogue:
const voiceProfile = await getVoiceProfile(characterId)

// If no profile exists, analyze existing dialogue:
if (!voiceProfile && existingDialogue.length > 0) {
  const analysis = await analyzeCharacterDialogue(characterId, existingDialogue)
  await createOrUpdateVoiceProfile(characterId, analysis)
}

// Use voice profile in dialogue generation:
const voicePrompt = buildVoicePrompt(voiceProfile)
const dialogueSystemPrompt = `${baseSystemPrompt}\n\n${voicePrompt}`
```

### Step 5: Add Writing Style Control

Integrate style preferences into AI generation:

```typescript
import {
  listUserStylePresets,
  getStylePreset,
  buildStylePrompt,
  BUILT_IN_STYLES,
} from './_lib/style-preferences.js'

// In your chat/generation endpoint:
const presetId = req.body.stylePresetId // From client
let stylePreset = presetId ? await getStylePreset(presetId, userId) : null

// Fall back to default or user preference
if (!stylePreset) {
  const userPresets = await listUserStylePresets(userId)
  stylePreset = userPresets[0] ?? DEFAULT_STYLE
}

const stylePrompt = buildStylePrompt(stylePreset)
const finalSystemPrompt = `${baseSystemPrompt}\n\n${stylePrompt}`
```

### Step 6: Create UI Components (React)

#### `src/components/ChatSessionPanel.tsx`:
```typescript
import { useState, useEffect } from 'react'

interface ChatSession {
  id: string
  projectName: string
  archived: boolean
  updatedAt: Date
}

export function ChatSessionPanel({ scriptId }: { scriptId: string }) {
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [activeSession, setActiveSession] = useState<string | null>(null)

  useEffect(() => {
    // Load sessions for script
    fetch(`/api/chat-sessions?scriptId=${scriptId}`)
      .then(r => r.json())
      .then(setSessions)
  }, [scriptId])

  const createNewSession = async () => {
    const response = await fetch('/api/chat-sessions', {
      method: 'POST',
      body: JSON.stringify({ scriptId }),
    })
    const newSession = await response.json()
    setSessions([newSession, ...sessions])
    setActiveSession(newSession.id)
  }

  return (
    <div className="chat-sessions">
      <button onClick={createNewSession}>New Chat</button>
      <div className="sessions-list">
        {sessions.map(session => (
          <div
            key={session.id}
            className={`session ${activeSession === session.id ? 'active' : ''}`}
            onClick={() => setActiveSession(session.id)}
          >
            {session.projectName}
            {session.archived && <span className="archived-badge">Archived</span>}
          </div>
        ))}
      </div>
    </div>
  )
}
```

#### `src/components/StyleControls.tsx`:
```typescript
import { useEffect, useState } from 'react'
import type { WritingStylePreset } from '../api/_lib/style-preferences'

export function StyleControls({ scriptId }: { scriptId: string }) {
  const [presets, setPresets] = useState<WritingStylePreset[]>([])
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/writing-styles?action=list&scriptId=${scriptId}`)
      .then(r => r.json())
      .then(setPresets)
  }, [scriptId])

  const handlePresetChange = (presetId: string) => {
    setSelectedPreset(presetId)
    // Trigger re-generation with new style
  }

  return (
    <div className="style-controls">
      <label>Writing Style</label>
      <select value={selectedPreset ?? ''} onChange={e => handlePresetChange(e.target.value)}>
        <option value="">Default</option>
        {presets.map(preset => (
          <option key={preset.id} value={preset.id}>{preset.name}</option>
        ))}
      </select>
    </div>
  )
}
```

#### `src/pages/AnalyticsDashboard.tsx`:
```typescript
import { useEffect, useState } from 'react'
import { LineChart, Line, XAxis, YAxis } from 'recharts'

interface Analytics {
  totalEvents: number
  successRate: number
  averageDuration: number
  eventsByType: Record<string, number>
  averageRating: number | null
}

export function AnalyticsDashboard() {
  const [analytics, setAnalytics] = useState<Analytics | null>(null)
  const [dateRange, setDateRange] = useState('30') // days

  useEffect(() => {
    const startDate = new Date(Date.now() - parseInt(dateRange) * 24 * 60 * 60 * 1000)
    fetch(`/api/analytics?action=usage&startDate=${startDate.toISOString()}`)
      .then(r => r.json())
      .then(setAnalytics)
  }, [dateRange])

  if (!analytics) return <div>Loading...</div>

  return (
    <div className="analytics-dashboard">
      <h1>AI Usage Analytics</h1>

      <div className="stats-grid">
        <div className="stat">
          <div className="label">Total Generations</div>
          <div className="value">{analytics.totalEvents}</div>
        </div>
        <div className="stat">
          <div className="label">Success Rate</div>
          <div className="value">{(analytics.successRate * 100).toFixed(1)}%</div>
        </div>
        <div className="stat">
          <div className="label">Avg Duration</div>
          <div className="value">{analytics.averageDuration.toFixed(0)}ms</div>
        </div>
        {analytics.averageRating && (
          <div className="stat">
            <div className="label">User Rating</div>
            <div className="value">{analytics.averageRating.toFixed(1)}/5.0</div>
          </div>
        )}
      </div>

      <div className="generation-types">
        <h2>Generations by Type</h2>
        {Object.entries(analytics.eventsByType).map(([type, count]) => (
          <div key={type} className="type-row">
            <span>{type}</span>
            <span>{count}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
```

### Step 7: Modify Existing Endpoints

Update `api/chat.ts` to fully integrate all features:

```typescript
// At top of file:
import { storeChatMessage, getRecentChatHistory, getLatestContextSnapshot, buildContextInjection } from './_lib/context-summarizer.js'
import { trackAiUsage, trackFeatureAdoption } from './_lib/analytics-tracker.js'
import { getVoiceProfile, buildVoicePrompt } from './_lib/dialogue-voice-profiles.js'
import { getStylePreset, buildStylePrompt } from './_lib/style-preferences.js'

// In POST handler:
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // ... existing validation ...

  const startTime = Date.now()

  // Get or create chat session
  let chatSessionId = req.body.chatSessionId
  if (!chatSessionId) {
    const result = await db.insert(chatSessions).values({
      id: uuidv4(),
      userId,
      scriptId,
      projectName: scriptTitle,
    }).returning()
    chatSessionId = result[0].id
  }

  // Build system prompt with all enhancements
  let systemPrompt = buildScreenwritingSystemPrompt(screen, liveContext)

  // Add voice profile if available
  if (scene && scene.dialogue?.length > 0) {
    const voiceProfile = await getVoiceProfile(currentCharacterId)
    if (voiceProfile) {
      systemPrompt += '\n\n' + buildVoicePrompt(voiceProfile)
    }
  }

  // Add writing style
  if (req.body.stylePresetId) {
    const style = await getStylePreset(req.body.stylePresetId, userId)
    if (style) {
      systemPrompt += '\n\n' + buildStylePrompt(style)
    }
  }

  // Add context injection for long conversations
  const snapshot = await getLatestContextSnapshot(chatSessionId)
  if (snapshot) {
    systemPrompt = buildContextInjection(snapshot) + systemPrompt
  }

  // Get LLM response
  const response = await chatCompletion(systemPrompt, messageHistory)

  // Track usage
  const duration = Date.now() - startTime
  await trackAiUsage(userId, scriptId, {
    eventType: 'generate_' + (screen || 'general'),
    model: selectedModel,
    inputTokens: inputTokens,
    outputTokens: outputTokens,
    duration,
    contentLength: response.length,
  })

  // Track feature adoption
  await trackFeatureAdoption(userId, `generation_${screen}`, scriptId)

  // Store messages
  await storeChatMessage(chatSessionId, 'user', message, {
    intent: classifiedIntent,
  })

  await storeChatMessage(chatSessionId, 'assistant', response.message, {
    suggestions: response.suggestions?.map(s => s.id),
  })

  // Return response with session info
  return res.status(200).json({
    message: response.message,
    suggestions: response.suggestions,
    chatSessionId,
  })
}
```

## Testing the Implementation

### Test Analytics Tracking:
```bash
# After generating content
curl http://localhost:3000/api/analytics?action=usage

# Should show recorded events
```

### Test Style Preferences:
```bash
# Create a style preset
curl -X POST http://localhost:3000/api/writing-styles \
  -H "Content-Type: application/json" \
  -d '{
    "name": "My Style",
    "tonePreferences": { "formal": 0.5, ... },
    "pacingPreferences": { "scene_length": "medium", ... }
  }'

# List presets
curl http://localhost:3000/api/writing-styles?action=list
```

### Test Chat Sessions:
```bash
# Create a session
curl -X POST http://localhost:3000/api/chat-sessions \
  -H "Content-Type: application/json" \
  -d '{"scriptId": "your-script-id"}'

# List sessions
curl http://localhost:3000/api/chat-sessions?scriptId=your-script-id
```

## Performance Considerations

1. **Context Snapshots**: Created every 15 messages to manage token usage
2. **Indexing**: All queries use proper database indexes for performance
3. **Lazy Loading**: Voice profiles and styles loaded on-demand
4. **Async Tracking**: Analytics don't block user operations
5. **Batch Operations**: Consider batching analytics writes for high-volume scenarios

## Security Notes

- All endpoints require user authentication
- Users can only access their own data
- Style presets can be marked public for sharing (future feature)
- Feedback and analytics don't expose content, only metrics
- Context summaries don't store sensitive information

## Next Steps

1. Apply migrations and test database changes
2. Update existing endpoints with analytics and context tracking
3. Build UI components for style and analytics
4. Test with real users and collect feedback
5. Implement preference learning based on feedback
6. Add batch operations for analytics export

## Support & Troubleshooting

### "Table already exists" error:
Your migrations may have already been applied. Check the `drizzle/meta/_journal.json` to verify.

### "Column not found" error:
Ensure migrations ran successfully and schema was regenerated:
```bash
npm run db:generate
npm run db:migrate
```

### Context not injecting:
Verify `shouldCreateSnapshot()` is triggering correctly and snapshots are being created.

### Style not applying:
Check that the LLM receives the style prompt in the system message and that style preferences are being loaded correctly.

