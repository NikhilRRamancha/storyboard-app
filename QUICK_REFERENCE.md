# Quick Reference Guide - AI Chatbot Features

## At a Glance

### Feature 1: Memory/Persistence 💾
**Problem**: Long conversations lose context, chats aren't persistent
**Solution**: Auto-save sessions, compress context every 15 messages
**Key Function**: `storeChatMessage()`, `getLatestContextSnapshot()`
**Main File**: `api/_lib/context-summarizer.ts`

```typescript
// Store message
await storeChatMessage(sessionId, 'user', 'What about act 2?')

// Get compressed context for LLM
const snapshot = await getLatestContextSnapshot(sessionId)
```

---

### Feature 2: Dialogue Quality 🎭
**Problem**: Generated dialogue doesn't sound character-specific
**Solution**: Extract voice profiles from existing dialogue
**Key Function**: `analyzeCharacterDialogue()`, `buildVoicePrompt()`
**Main File**: `api/_lib/dialogue-voice-profiles.ts`

```typescript
// Get character's voice profile
const voice = await getVoiceProfile(characterId)

// Use in LLM system prompt
const prompt = buildVoicePrompt(voice)
```

---

### Feature 3: Style Control 🎨
**Problem**: Can't control tone/pacing of generated content
**Solution**: User-defined styles with built-in templates
**Key Function**: `getStylePreset()`, `buildStylePrompt()`
**Main File**: `api/_lib/style-preferences.ts`

```typescript
// Get user's chosen style
const style = await getStylePreset(presetId, userId)

// Apply to LLM system prompt
const stylePrompt = buildStylePrompt(style)
```

**Built-in Styles:**
- 🎬 Nolan - Complex, visual, philosophical
- 🦸 Marvel - Fast, witty, action-heavy
- 🎥 Indie - Character-driven, emotional
- 👻 Horror - Atmospheric, visceral
- 💕 Rom-Com - Light, witty, romantic

---

### Feature 4: Extended Writing 📖
**Problem**: Can only generate snippets, not full content
**Solution**: Architecture for scene/act/screenplay generation
**Key File**: `api/_lib/` (ready for endpoint implementation)
**Status**: 🔄 Planned - ready for LLM integration

Future endpoints:
- `api/ai-scene-expansion.ts` - Outline → Full scene
- `api/ai-act-generation.ts` - Story beats → Full act
- `api/ai-screenplay-generation.ts` - Outline → Full script

---

### Feature 5: Analytics 📊
**Problem**: No visibility into AI usage or quality
**Solution**: Track all generations, collect user feedback
**Key Function**: `trackAiUsage()`, `getUsageAnalytics()`
**Main File**: `api/_lib/analytics-tracker.ts`

```typescript
// Track a generation
await trackAiUsage(userId, scriptId, {
  eventType: 'generate_dialogue',
  model: 'gpt-4',
  inputTokens: 150,
  outputTokens: 200,
  duration: 1200,
})

// Get analytics
const stats = await getUsageAnalytics(userId, startDate, endDate)
```

---

## API Quick Reference

### Endpoints

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/chat-sessions` | POST | Create new chat session |
| `/api/chat-sessions?scriptId=...` | GET | List sessions for script |
| `/api/chat-sessions?sessionId=...` | GET | Get specific session |
| `/api/writing-styles?action=templates` | GET | List built-in styles |
| `/api/writing-styles?action=list` | GET | List user styles |
| `/api/writing-styles` | POST | Create custom style |
| `/api/writing-styles?id=...` | PUT | Update style |
| `/api/analytics?action=usage` | GET | Get usage analytics |
| `/api/analytics` | POST | Submit user feedback |

---

## Database Tables Quick View

```
📊 Analytics & Tracking
├─ ai_usage_events (all generations tracked)
├─ feature_adoption (which features users use)
└─ user_feedback (1-5 ratings + comments)

💬 Chat Management
├─ chat_sessions (user sessions)
├─ chat_messages_extended (message history with metadata)
└─ chat_context_snapshots (compressed conversation summaries)

🎨 Customization
├─ writing_style_presets (user styles)
└─ dialogue_voice_profiles (character voices)
```

---

## Integration Checklist

```
Phase 1: Database ✅
├─ [X] Review migrations
├─[ ] Run db:generate
└─[ ] Run db:migrate

Phase 2: Tracking ⏳
├─[ ] Import analytics-tracker.ts
├─[ ] Add trackAiUsage() calls
└─[ ] Add trackFeatureAdoption() calls

Phase 3: Context ⏳
├─[ ] Import context-summarizer.ts
├─[ ] Add storeChatMessage() calls
└─[ ] Inject snapshot context into prompts

Phase 4: Styles ⏳
├─[ ] Import style-preferences.ts
├─[ ] Load style presets
└─[ ] Add buildStylePrompt() to system message

Phase 5: Voices ⏳
├─[ ] Import dialogue-voice-profiles.ts
├─[ ] Load character profiles
└─[ ] Add buildVoicePrompt() to system message

Phase 6: UI 📅
├─[ ] Create ChatSessionPanel component
├─[ ] Create StyleControls component
└─[ ] Create AnalyticsDashboard component
```

---

## Most Important Functions

### analytics-tracker.ts
```typescript
trackAiUsage(userId, scriptId, event)
  → Records every AI generation with metrics

trackFeatureAdoption(userId, feature, scriptId)
  → Tracks which features users are using

submitUserFeedback(userId, rating, feedbackType)
  → Collects 1-5 ratings on generations

getUsageAnalytics(userId, startDate, endDate)
  → Aggregates usage data for dashboard
```

### context-summarizer.ts
```typescript
storeChatMessage(sessionId, role, content, metadata)
  → Saves user/assistant messages with intent

getLatestContextSnapshot(sessionId)
  → Returns compressed conversation + project context

buildContextInjection(snapshot)
  → Formats context for LLM system prompt

shouldCreateSnapshot(messageCount)
  → Returns true every 15 messages (tune as needed)
```

### dialogue-voice-profiles.ts
```typescript
analyzeCharacterDialogue(characterId, dialogue)
  → Extracts vocabulary, patterns, emotions

createOrUpdateVoiceProfile(characterId, profile)
  → Saves character voice to database

getVoiceProfile(characterId)
  → Retrieves character's voice profile

buildVoicePrompt(profile)
  → Formats voice for LLM system prompt
```

### style-preferences.ts
```typescript
createStylePreset(userId, preset)
  → Saves custom writing style

listUserStylePresets(userId, scriptId)
  → Gets all styles for user/script

getStylePreset(presetId, userId)
  → Retrieves specific style

buildStylePrompt(preset)
  → Formats style for LLM system prompt

getBuiltInStyle(styleName)
  → Loads a template (Nolan, Marvel, etc.)
```

---

## Example: Adding Analytics to chat.ts

```typescript
// 1. Import at top
import { trackAiUsage } from './_lib/analytics-tracker.js'

// 2. In POST handler, track the generation
const startTime = Date.now()

// ... generate response ...

const duration = Date.now() - startTime
await trackAiUsage(userId, scriptId, {
  eventType: 'generate_dialogue',
  model: selectedModel,
  inputTokens: tokens.input,
  outputTokens: tokens.output,
  duration,
  contentLength: response.length,
  success: true,
})

// 3. Done! Now you're tracking all generations
```

---

## Example: Using Voice Profiles

```typescript
// 1. Import at top
import { getVoiceProfile, buildVoicePrompt } from './_lib/dialogue-voice-profiles.js'

// 2. Build system prompt with voice
let systemPrompt = buildScreenwritingPrompt()

if (currentCharacterId) {
  const voice = await getVoiceProfile(currentCharacterId)
  if (voice) {
    systemPrompt += '\n\n' + buildVoicePrompt(voice)
  }
}

// 3. Send systemPrompt to LLM
const response = await chatCompletion(systemPrompt, messages)

// 4. Done! Dialogue now respects character voice
```

---

## Example: Applying Writing Style

```typescript
// 1. Import at top
import { getStylePreset, buildStylePrompt } from './_lib/style-preferences.js'

// 2. Get the user's chosen style (or use default)
let systemPrompt = buildScreenwritingPrompt()

if (stylePresetId) {
  const preset = await getStylePreset(stylePresetId, userId)
  if (preset) {
    systemPrompt += '\n\n' + buildStylePrompt(preset)
  }
}

// 3. Send systemPrompt to LLM
const response = await chatCompletion(systemPrompt, messages)

// 4. Done! All content now matches user's style
```

---

## Troubleshooting Quick Fixes

| Issue | Fix |
|-------|-----|
| "Table doesn't exist" | Run `npm run db:migrate` |
| "Column not found" | Run `npm run db:generate` then migrate |
| Analytics not tracking | Add `trackAiUsage()` after LLM call |
| Context not injecting | Check `shouldCreateSnapshot()` logic |
| Voice profile empty | Run `analyzeCharacterDialogue()` first |
| Style not applying | Verify `buildStylePrompt()` in system message |

---

## Performance Tips

1. **Context Window**: Snapshots every 15 messages keeps token usage low
2. **Indexing**: All tables have optimized indexes
3. **Lazy Loading**: Voice/style only loaded when needed
4. **Async Tracking**: Analytics don't block user operations
5. **Batch Analytics**: Consider batch writes in high-volume scenarios

---

## Security Checklist

- ✅ All endpoints require user authentication
- ✅ Users only see their own data
- ✅ Analytics don't expose content
- ✅ No secrets in comments
- ✅ Database has cascade deletes
- ✅ Foreign keys enforce data integrity

---

## Migration Order (Recommended)

1. **Week 1**: Analytics (tracking foundation)
2. **Week 2**: Context (conversation persistence)
3. **Week 3**: Styles (user control)
4. **Week 4**: Voices (dialogue quality)
5. **Week 5**: Extended Writing (long-form generation)

Each can run independently, but suggested order creates foundation first.

---

## Testing Quick Commands

```bash
# Test analytics endpoint
curl http://localhost:3000/api/analytics?action=usage

# Test style creation
curl -X POST http://localhost:3000/api/writing-styles \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","tonePreferences":{...}}'

# Test chat sessions
curl -X POST http://localhost:3000/api/chat-sessions \
  -H "Content-Type: application/json" \
  -d '{"scriptId":"your-id"}'
```

---

## File Map

```
📄 Docs
├─ AI_CHATBOT_ENHANCEMENTS.md (specs)
├─ IMPLEMENTATION_GUIDE.md (step-by-step)
├─ CHATBOT_ENHANCEMENT_SUMMARY.md (reference)
└─ DELIVERABLES.md (what you got)

🗄️ Database
├─ drizzle/0027_*.sql (chat tables)
├─ drizzle/0028_*.sql (style & voice)
└─ drizzle/0029_*.sql (analytics)

📚 Utilities
├─ api/_lib/analytics-tracker.ts
├─ api/_lib/context-summarizer.ts
├─ api/_lib/dialogue-voice-profiles.ts
└─ api/_lib/style-preferences.ts

🔌 Endpoints
├─ api/analytics.ts
├─ api/writing-styles.ts
└─ api/chat-sessions.ts
```

---

## Need More Help?

- **Detailed Steps**: See `IMPLEMENTATION_GUIDE.md`
- **Full Specs**: See `AI_CHATBOT_ENHANCEMENTS.md`
- **API Reference**: See `CHATBOT_ENHANCEMENT_SUMMARY.md`
- **Function Docs**: Check comments in each `.ts` file

---

**You've got everything you need to level up your AI chatbot! 🚀**

