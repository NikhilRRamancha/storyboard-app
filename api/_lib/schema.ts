import { relations, sql } from 'drizzle-orm'
import type { AssistantScreen } from '../../shared/assistant-context.js'
import type { VisualBlueprint } from '../../shared/visual-blueprint.js'
import type { PermissionOverrides, ProductionPermissions, ProductionRole } from '../../shared/production-permissions.js'
import type { CallSheetData } from '../../shared/call-sheet.js'
import type { AiAgentPreferences } from '../../shared/ai-agents.js'
import type { PrevisShapeCategory, PrevisShapePart } from '../../shared/previs-shapes.js'
import type { DirectionPlan } from '../../shared/scene-direction.js'
import type { DirectionCrew, DirectionJob } from '../../shared/direction-workflow.js'
import type { PrevisScene } from '../../shared/previs.js'
import {
  boolean,
  foreignKey,
  integer,
  index,
  jsonb,
  pgTable,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core'

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
}, (table) => [
  index('sessions_user_id_idx').on(table.userId),
])

export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('accounts_user_id_idx').on(table.userId),
])

export const verifications = pgTable('verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('verifications_identifier_idx').on(table.identifier),
])

export const workspaces = pgTable('workspaces', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 200 }).notNull(),
  personalOwnerId: text('personal_owner_id').unique().references(() => users.id, { onDelete: 'restrict' }),
  createdByUserId: text('created_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const workspaceMembers = pgTable('workspace_members', {
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  isAdmin: boolean('is_admin').notNull().default(false),
  role: varchar('role', { length: 40 }).$type<ProductionRole>().notNull().default('viewer'),
  overrides: jsonb('overrides').$type<PermissionOverrides>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.workspaceId, table.userId] }),
  index('workspace_members_user_idx').on(table.userId),
])

export const workspaceInvitations = pgTable('workspace_invitations', {
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  invitedByUserId: text('invited_by_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.workspaceId, table.userId] }),
  index('workspace_invitations_user_idx').on(table.userId),
])

export const scripts = pgTable('scripts', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  ownerUserId: text('owner_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 200 }).notNull(),
  logline: text('logline').notNull().default(''),
  projectType: varchar('project_type', { length: 20 }).notNull().default('movie'),
  aiVideo: boolean('ai_video').notNull().default(false),
  runtimeSeconds: integer('runtime_seconds').notNull().default(7200),
  camera: varchar('camera', { length: 120 }).notNull().default(''),
  lens: varchar('lens', { length: 120 }).notNull().default(''),
  pictureFormat: varchar('picture_format', { length: 120 }).notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('scripts_owner_updated_idx').on(table.ownerUserId, table.updatedAt),
])

export const productionUserAccess = pgTable('production_user_access', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  role: varchar('role', { length: 40 }).$type<ProductionRole>().notNull().default('viewer'),
  overrides: jsonb('overrides').$type<PermissionOverrides>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const projectMembers = pgTable('project_members', {
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.scriptId, table.userId] }),
  index('project_members_user_idx').on(table.userId),
])

export const projectMemberRoles = pgTable('project_member_roles', {
  scriptId: uuid('script_id').notNull(),
  userId: text('user_id').notNull(),
  role: varchar('role', { length: 40 }).$type<ProductionRole>().notNull(),
}, (table) => [
  primaryKey({ columns: [table.scriptId, table.userId, table.role] }),
  foreignKey({ name: 'project_member_roles_member_fk', columns: [table.scriptId, table.userId], foreignColumns: [projectMembers.scriptId, projectMembers.userId] }).onDelete('cascade'),
])

export const workspaceRolePermissions = pgTable('workspace_role_permissions', {
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  role: varchar('role', { length: 40 }).$type<ProductionRole>().notNull(),
  name: varchar('name', { length: 100 }),
  permissions: jsonb('permissions').$type<ProductionPermissions>().notNull(),
}, (table) => [
  primaryKey({ columns: [table.workspaceId, table.role] }),
  uniqueIndex('workspace_role_permissions_workspace_name_unique').on(table.workspaceId, sql`lower(${table.name})`).where(sql`${table.name} IS NOT NULL`),
])

export const projectInvitations = pgTable('project_invitations', {
  id: uuid('id').defaultRandom().primaryKey(),
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  createdByUserId: text('created_by_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('project_invitations_script_idx').on(table.scriptId),
])

export const episodes = pgTable('episodes', {
  id: uuid('id').defaultRandom().primaryKey(),
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 120 }).notNull(),
  subtitle: varchar('subtitle', { length: 200 }).notNull().default(''),
  position: integer('position').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('episodes_script_position_idx').on(table.scriptId, table.position),
])

export const callSheets = pgTable('call_sheets', {
  id: uuid('id').defaultRandom().primaryKey(),
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  episodeId: uuid('episode_id').references(() => episodes.id, { onDelete: 'cascade' }),
  data: jsonb('data').$type<CallSheetData>().notNull(),
  revision: integer('revision').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('call_sheets_project_unique').on(table.scriptId).where(sql`${table.episodeId} IS NULL`),
  uniqueIndex('call_sheets_episode_unique').on(table.episodeId).where(sql`${table.episodeId} IS NOT NULL`),
])

export const acts = pgTable('acts', {
  id: uuid('id').defaultRandom().primaryKey(),
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  episodeId: uuid('episode_id').references(() => episodes.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 120 }).notNull(),
  position: integer('position').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('acts_script_position_idx').on(table.scriptId, table.position),
])

export const scenes = pgTable('scenes', {
  id: uuid('id').defaultRandom().primaryKey(),
  actId: uuid('act_id').notNull().references(() => acts.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  startSeconds: integer('start_seconds').notNull().default(0),
  durationSeconds: integer('duration_seconds').notNull().default(120),
  title: varchar('title', { length: 200 }).notNull(),
  location: varchar('location', { length: 300 }).notNull().default(''),
  locationDescription: text('location_description').notNull().default(''),
  action: text('action').notNull().default(''),
  sceneNumber: varchar('scene_number', { length: 20 }).notNull().default(''),
  setting: varchar('setting', { length: 20 }).notNull().default(''),
  timeOfDay: varchar('time_of_day', { length: 60 }).notNull().default(''),
  transitionIn: varchar('transition_in', { length: 60 }).notNull().default(''),
  transitionOut: varchar('transition_out', { length: 60 }).notNull().default(''),
  emotion: varchar('emotion', { length: 200 }).notNull().default(''),
  shot: varchar('shot', { length: 200 }).notNull().default(''),
  camera: varchar('camera', { length: 120 }).notNull().default(''),
  props: jsonb('props').$type<string[]>().notNull().default([]),
  visualBlueprint: jsonb('visual_blueprint').$type<Partial<VisualBlueprint>>().notNull().default({}),
  imageUrl: text('image_url').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('scenes_act_position_idx').on(table.actId, table.position),
])

export const characters = pgTable('characters', {
  id: uuid('id').defaultRandom().primaryKey(),
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  episodeId: uuid('episode_id').references(() => episodes.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  name: varchar('name', { length: 120 }).notNull(),
  category: varchar('category', { length: 20 }).notNull().default('supporting'),
  aliases: text('aliases').array().notNull().default([]),
  gender: varchar('gender', { length: 120 }).notNull().default(''),
  age: varchar('age', { length: 120 }).notNull().default(''),
  description: text('description').notNull().default(''),
  height: varchar('height', { length: 120 }).notNull().default(''),
  build: varchar('build', { length: 120 }).notNull().default(''),
  mannerisms: text('mannerisms').notNull().default(''),
  photoKey: text('photo_key').notNull().default(''),
  voiceKey: text('voice_key').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('characters_script_scope_position_idx').on(table.scriptId, table.episodeId, table.position),
])

export const sceneCharacters = pgTable('scene_characters', {
  sceneId: uuid('scene_id').notNull().references(() => scenes.id, { onDelete: 'cascade' }),
  characterId: uuid('character_id').notNull().references(() => characters.id, { onDelete: 'cascade' }),
}, (table) => [
  primaryKey({ columns: [table.sceneId, table.characterId] }),
  index('scene_characters_character_idx').on(table.characterId),
])

export const wardrobeItems = pgTable('wardrobe_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 200 }).notNull(),
  description: text('description').notNull().default(''),
  imageKey: text('image_key').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('wardrobe_items_script_idx').on(table.scriptId),
])

export const sceneWardrobe = pgTable('scene_wardrobe', {
  sceneId: uuid('scene_id').notNull().references(() => scenes.id, { onDelete: 'cascade' }),
  characterId: uuid('character_id').notNull().references(() => characters.id, { onDelete: 'cascade' }),
  wardrobeId: uuid('wardrobe_id').notNull().references(() => wardrobeItems.id, { onDelete: 'cascade' }),
}, (table) => [
  primaryKey({ columns: [table.sceneId, table.characterId, table.wardrobeId] }),
  index('scene_wardrobe_wardrobe_idx').on(table.wardrobeId),
])

export const sceneWardrobeItems = pgTable('scene_wardrobe_items', {
  sceneId: uuid('scene_id').notNull().references(() => scenes.id, { onDelete: 'cascade' }),
  wardrobeId: uuid('wardrobe_id').notNull().references(() => wardrobeItems.id, { onDelete: 'cascade' }),
}, (table) => [
  primaryKey({ columns: [table.sceneId, table.wardrobeId] }),
  index('scene_wardrobe_items_wardrobe_idx').on(table.wardrobeId),
])

export const wardrobeOutfits = pgTable('wardrobe_outfits', {
  id: uuid('id').defaultRandom().primaryKey(),
  sceneId: uuid('scene_id').notNull().references(() => scenes.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 200 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('wardrobe_outfits_scene_idx').on(table.sceneId),
])

export const wardrobeOutfitItems = pgTable('wardrobe_outfit_items', {
  outfitId: uuid('outfit_id').notNull().references(() => wardrobeOutfits.id, { onDelete: 'cascade' }),
  wardrobeId: uuid('wardrobe_id').notNull().references(() => wardrobeItems.id, { onDelete: 'cascade' }),
}, (table) => [
  primaryKey({ columns: [table.outfitId, table.wardrobeId] }),
  index('wardrobe_outfit_items_wardrobe_idx').on(table.wardrobeId),
])

export const dialogueCues = pgTable('dialogue_cues', {
  id: uuid('id').defaultRandom().primaryKey(),
  sceneId: uuid('scene_id').notNull().references(() => scenes.id, { onDelete: 'cascade' }),
  characterId: uuid('character_id').references(() => characters.id, { onDelete: 'set null' }),
  position: integer('position').notNull(),
  timecode: varchar('timecode', { length: 16 }).notNull(),
  seconds: integer('seconds').notNull(),
  speaker: varchar('speaker', { length: 120 }).notNull(),
  line: text('line').notNull(),
  delivery: text('delivery').notNull().default(''),
  extension: varchar('extension', { length: 40 }).notNull().default(''),
  audioKey: text('audio_key').notNull().default(''),
  overlapGroupId: uuid('overlap_group_id'),
  overlapStart: integer('overlap_start'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('dialogue_scene_time_idx').on(table.sceneId, table.seconds, table.position),
])

export const sceneElements = pgTable('scene_elements', {
  id: uuid('id').defaultRandom().primaryKey(),
  sceneId: uuid('scene_id').notNull().references(() => scenes.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  type: varchar('type', { length: 20 }).notNull(),
  text: varchar('text', { length: 300 }).notNull(),
}, (table) => [
  index('scene_elements_scene_position_idx').on(table.sceneId, table.position),
])

export const sceneActions = pgTable('scene_actions', {
  id: uuid('id').defaultRandom().primaryKey(),
  sceneId: uuid('scene_id').notNull().references(() => scenes.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  // Deliberately not a foreign key: dialogue is replaced wholesale on save and would null this out.
  afterCueId: uuid('after_cue_id'),
  text: text('text').notNull(),
}, (table) => [
  index('scene_actions_scene_position_idx').on(table.sceneId, table.position),
])

export const chatMessages = pgTable('chat_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  role: varchar('role', { length: 12 }).notNull(),
  content: text('content').notNull(),
  createdSceneId: uuid('created_scene_id').references(() => scenes.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('chat_messages_script_created_idx').on(table.scriptId, table.createdAt),
])

// Suggestions the user edited before using them; fed back into prompts as style examples.
export const aiCorrections = pgTable('ai_corrections', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: varchar('kind', { length: 20 }).notNull(),
  original: text('original').notNull(),
  final: text('final').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('ai_corrections_user_created_idx').on(table.userId, table.createdAt),
])

export type AiDraftState = {
  stage: 'idea' | 'foundation' | 'outline' | 'scenes'
  originalPrompt: string
  projectType: 'movie' | 'reel' | 'drama'
  genre: string
  tone: string
  loglines: string[]
  selectedLogline: string
  titles: string[]
  selectedTitle: string
  awaitingTitleSelection?: boolean
  protagonist: string
  goal: string
  opposition: string
  stakes: string
  themes: string[]
  acts: {
    id: string
    title: string
    scenes: { id: string; title: string; goal: string; action: string; durationSeconds?: number }[]
  }[]
  messages: { role: 'user' | 'assistant'; content: string }[]
  nextSteps: { label: string; prompt: string }[]
  chatFollowups?: {
    answerId: string
    screen: AssistantScreen
    episodeId?: string
    sceneId?: string
    steps: { label: string; prompt: string }[]
  } | null
}

export const aiDrafts = pgTable('ai_drafts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  scriptId: uuid('script_id').references(() => scripts.id, { onDelete: 'set null' }),
  state: jsonb('state').$type<AiDraftState>().notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('ai_drafts_user_updated_idx').on(table.userId, table.updatedAt),
  index('ai_drafts_script_idx').on(table.scriptId),
])

export const userAiSettings = pgTable('user_ai_settings', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  // Lower numbers are tried first; the primary connection is 0.
  priority: integer('priority').notNull().default(0),
  provider: varchar('provider', { length: 30 }).notNull(),
  baseUrl: text('base_url').notNull(),
  model: varchar('model', { length: 120 }).notNull(),
  chatModel: varchar('chat_model', { length: 120 }).notNull().default(''),
  // AES-256-GCM encrypted; never returned to the client.
  apiKeyEncrypted: text('api_key_encrypted').notNull().default(''),
  keyHint: varchar('key_hint', { length: 8 }).notNull().default(''),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('user_ai_settings_user_idx').on(table.userId)])

export const previsShapes = pgTable('previs_shapes', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 120 }).notNull(),
  category: varchar('category', { length: 20 }).$type<PrevisShapeCategory>().notNull(),
  parts: jsonb('parts').$type<PrevisShapePart[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('previs_shapes_user_updated_idx').on(table.userId, table.updatedAt)])

export const sceneDirectionJobs = pgTable('scene_direction_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  sceneId: uuid('scene_id').notNull().references(() => scenes.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  sourceFingerprint: varchar('source_fingerprint', { length: 64 }).notNull(),
  source: jsonb('source').$type<PrevisScene>().notNull(),
  crew: jsonb('crew').$type<DirectionCrew[]>().notNull(),
  plan: jsonb('plan').$type<DirectionPlan>(),
  work: jsonb('work').$type<Partial<DirectionPlan>>().notNull().default({}),
  status: varchar('status', { length: 20 }).$type<DirectionJob['status']>().notNull().default('pending'),
  stage: integer('stage').notNull().default(0),
  attempts: integer('attempts').notNull().default(0),
  version: integer('version').notNull().default(1),
  error: text('error').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('scene_direction_jobs_scene_updated_idx').on(table.sceneId, table.updatedAt)])

export const sceneDirectionStates = pgTable('scene_direction_states', {
  sceneId: uuid('scene_id').primaryKey().references(() => scenes.id, { onDelete: 'cascade' }),
  approvedId: uuid('approved_id').references(() => sceneDirectionJobs.id, { onDelete: 'set null' }),
  revision: integer('revision').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

const storyboardAiSchema = pgSchema('storyboard_ai')

export const aiAgents = storyboardAiSchema.table('agents', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerUserId: text('owner_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 100 }).notNull(),
  role: varchar('role', { length: 80 }).notNull(),
  description: text('description').notNull().default(''),
  instructions: text('instructions').notNull().default(''),
  skills: jsonb('skills').$type<string[]>().notNull().default([]),
  skillIds: jsonb('skill_ids').$type<string[]>().notNull().default([]),
  preferences: jsonb('preferences').$type<AiAgentPreferences>().notNull().default({
    cameraPosition: '',
    lens: '',
    framing: '',
    cameraMovement: '',
    lighting: '',
    composition: '',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('storyboard_ai_agents_owner_updated_idx').on(table.ownerUserId, table.updatedAt),
])

export const projectAiAgentAssignments = storyboardAiSchema.table('project_agent_assignments', {
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  agentId: uuid('agent_id').notNull().references(() => aiAgents.id, { onDelete: 'cascade' }),
  assignedByUserId: text('assigned_by_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.scriptId, table.agentId] }),
  index('storyboard_ai_project_agents_agent_idx').on(table.agentId),
])

export const aiSkills = storyboardAiSchema.table('skills', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerUserId: text('owner_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 100 }).notNull(),
  role: varchar('role', { length: 80 }).notNull(),
  description: text('description').notNull().default(''),
  instructions: text('instructions').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('storyboard_ai_skills_owner_role_idx').on(table.ownerUserId, table.role),
])

export const scriptImportJobs = pgTable('script_import_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  targetScriptId: uuid('target_script_id').references(() => scripts.id, { onDelete: 'cascade' }),
  projectTitle: varchar('project_title', { length: 200 }).notNull(),
  projectType: varchar('project_type', { length: 20 }).notNull(),
  aiVideo: boolean('ai_video').notNull().default(false),
  episodeSubtitle: varchar('episode_subtitle', { length: 200 }).notNull().default(''),
  sourceText: text('source_text').notNull(),
  parsedScenes: jsonb('parsed_scenes').$type<unknown[]>().notNull().default([]),
  useAi: boolean('use_ai').notNull().default(true),
  status: varchar('status', { length: 20 }).notNull().default('queued'),
  totalScenes: integer('total_scenes').notNull(),
  completedScenes: integer('completed_scenes').notNull().default(0),
  error: text('error').notNull().default(''),
  resultScriptId: uuid('result_script_id').references(() => scripts.id, { onDelete: 'set null' }),
  resultEpisodeId: uuid('result_episode_id').references(() => episodes.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('script_import_jobs_queue_idx').on(table.status, table.createdAt),
  index('script_import_jobs_user_idx').on(table.userId, table.createdAt),
])

// Chat session management for persistent conversation history
export const chatSessions = pgTable('chat_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  scriptId: uuid('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  projectName: varchar('project_name', { length: 200 }).notNull(),
  archived: boolean('archived').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('chat_sessions_user_script_idx').on(table.userId, table.scriptId),
  index('chat_sessions_user_updated_idx').on(table.userId, table.updatedAt),
])

// Extended chat message history with metadata
export const chatMessagesExtended = pgTable('chat_messages_extended', {
  id: uuid('id').defaultRandom().primaryKey(),
  chatSessionId: uuid('chat_session_id').notNull().references(() => chatSessions.id, { onDelete: 'cascade' }),
  role: varchar('role', { length: 12 }).notNull(),
  content: text('content').notNull(),
  tokens: integer('tokens'),
  metadata: jsonb('metadata').$type<{
    intent?: string
    suggestions?: string[]
    generatedEntityIds?: string[]
    intentConfidence?: number
  }>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('chat_messages_extended_session_idx').on(table.chatSessionId),
  index('chat_messages_extended_created_idx').on(table.chatSessionId, table.createdAt),
])

// Compressed conversation snapshots for context window management
export const chatContextSnapshots = pgTable('chat_context_snapshots', {
  id: uuid('id').defaultRandom().primaryKey(),
  chatSessionId: uuid('chat_session_id').notNull().references(() => chatSessions.id, { onDelete: 'cascade' }),
  snapshotAt: timestamp('snapshot_at', { withTimezone: true }).notNull(),
  projectContext: jsonb('project_context').$type<{
    title: string
    logline: string
    genre: string
    characters?: Record<string, unknown>
  }>().notNull(),
  summarizedHistory: text('summarized_history').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('chat_context_snapshots_session_idx').on(table.chatSessionId),
])

// Writing style preferences for user customization
export const writingStylePresets = pgTable('writing_style_presets', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  scriptId: uuid('script_id').references(() => scripts.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 120 }).notNull(),
  description: text('description').notNull().default(''),
  tonePreferences: jsonb('tone_preferences').$type<{
    formal: number
    emotional: number
    comedic: number
    philosophical: number
    violent: number
    romantic: number
    descriptive: number
    humor_type?: string
  }>().notNull(),
  pacingPreferences: jsonb('pacing_preferences').$type<{
    scene_length: 'short' | 'medium' | 'long'
    dialogue_ratio: number
    action_density: number
    description_detail: number
    beat_frequency: 'fast' | 'medium' | 'slow' | 'varied'
  }>().notNull(),
  narrativeVoice: jsonb('narrative_voice').$type<{
    perspective: string
    focusCharacter?: string
    thirdPerson?: boolean
  }>().notNull().default({}),
  characterVoiceDefaults: jsonb('character_voice_defaults').$type<Record<string, unknown>>().notNull().default({}),
  isPublic: boolean('is_public').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('writing_style_presets_user_idx').on(table.userId),
  index('writing_style_presets_script_idx').on(table.scriptId),
])

// Character dialogue voice profiles for consistent character speech
export const dialogueVoiceProfiles = pgTable('dialogue_voice_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  characterId: uuid('character_id').notNull().references(() => characters.id, { onDelete: 'cascade' }),
  vocabulary: text('vocabulary').array().notNull().default([]),
  speechPatterns: text('speech_patterns').array().notNull().default([]),
  emotionalMarkers: text('emotional_markers').array().notNull().default([]),
  archetypeRoles: text('archetype_roles').array().notNull().default([]),
  dialect: varchar('dialect', { length: 100 }).notNull().default(''),
  age: integer('age'),
  education: varchar('education', { length: 50 }),
  socioeconomicClass: varchar('socioeconomic_class', { length: 100 }),
  trainingNotes: text('training_notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('dialogue_voice_profiles_character_idx').on(table.characterId),
])

// AI usage analytics and performance tracking
export const aiUsageEvents = pgTable('ai_usage_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  scriptId: uuid('script_id').references(() => scripts.id, { onDelete: 'set null' }),
  eventType: varchar('event_type', { length: 50 }).notNull(),
  model: varchar('model', { length: 100 }).notNull(),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  duration: integer('duration'),
  success: boolean('success').notNull().default(true),
  contentLength: integer('content_length'),
  userFeedback: integer('user_feedback'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('ai_usage_events_user_idx').on(table.userId),
  index('ai_usage_events_script_idx').on(table.scriptId),
  index('ai_usage_events_created_idx').on(table.createdAt),
])

// Feature adoption tracking
export const featureAdoption = pgTable('feature_adoption', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  scriptId: uuid('script_id').references(() => scripts.id, { onDelete: 'set null' }),
  feature: varchar('feature', { length: 100 }).notNull(),
  adoptionDate: timestamp('adoption_date', { withTimezone: true }).notNull().defaultNow(),
  usageCount: integer('usage_count').notNull().default(1),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('feature_adoption_user_idx').on(table.userId),
  index('feature_adoption_feature_idx').on(table.feature),
])

// User feedback on AI-generated content
export const userFeedback = pgTable('user_feedback', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  eventId: uuid('event_id').references(() => aiUsageEvents.id, { onDelete: 'set null' }),
  rating: integer('rating').notNull(),
  comment: text('comment').notNull().default(''),
  feedbackType: varchar('feedback_type', { length: 50 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('user_feedback_user_idx').on(table.userId),
  index('user_feedback_event_idx').on(table.eventId),
])

export const usersRelations = relations(users, ({ many }) => ({
  scripts: many(scripts),
  sessions: many(sessions),
  accounts: many(accounts),
  chatSessions: many(chatSessions),
  stylePresets: many(writingStylePresets),
  usageEvents: many(aiUsageEvents),
  feedback: many(userFeedback),
  aiAgents: many(aiAgents),
}))

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}))

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}))

export const scriptsRelations = relations(scripts, ({ one, many }) => ({
  owner: one(users, { fields: [scripts.ownerUserId], references: [users.id] }),
  acts: many(acts),
  episodes: many(episodes),
  characters: many(characters),
  aiAgentAssignments: many(projectAiAgentAssignments),
}))

export const aiAgentsRelations = relations(aiAgents, ({ one, many }) => ({
  owner: one(users, { fields: [aiAgents.ownerUserId], references: [users.id] }),
  assignments: many(projectAiAgentAssignments),
}))

export const projectAiAgentAssignmentsRelations = relations(projectAiAgentAssignments, ({ one }) => ({
  script: one(scripts, { fields: [projectAiAgentAssignments.scriptId], references: [scripts.id] }),
  agent: one(aiAgents, { fields: [projectAiAgentAssignments.agentId], references: [aiAgents.id] }),
  assignedBy: one(users, { fields: [projectAiAgentAssignments.assignedByUserId], references: [users.id] }),
}))

export const episodesRelations = relations(episodes, ({ one, many }) => ({
  script: one(scripts, { fields: [episodes.scriptId], references: [scripts.id] }),
  acts: many(acts),
  characters: many(characters),
}))

export const actsRelations = relations(acts, ({ one, many }) => ({
  script: one(scripts, { fields: [acts.scriptId], references: [scripts.id] }),
  episode: one(episodes, { fields: [acts.episodeId], references: [episodes.id] }),
  scenes: many(scenes),
}))

export const scenesRelations = relations(scenes, ({ one, many }) => ({
  act: one(acts, { fields: [scenes.actId], references: [acts.id] }),
  characters: many(sceneCharacters),
  dialogueCues: many(dialogueCues),
}))

export const charactersRelations = relations(characters, ({ one, many }) => ({
  script: one(scripts, { fields: [characters.scriptId], references: [scripts.id] }),
  episode: one(episodes, { fields: [characters.episodeId], references: [episodes.id] }),
  scenes: many(sceneCharacters),
}))

export const sceneCharactersRelations = relations(sceneCharacters, ({ one }) => ({
  scene: one(scenes, { fields: [sceneCharacters.sceneId], references: [scenes.id] }),
  character: one(characters, { fields: [sceneCharacters.characterId], references: [characters.id] }),
}))

export const dialogueCuesRelations = relations(dialogueCues, ({ one }) => ({
  scene: one(scenes, { fields: [dialogueCues.sceneId], references: [scenes.id] }),
}))

export const schema = {
  workspaces,
  workspaceMembers,
  workspaceInvitations,
  users,
  sessions,
  accounts,
  verifications,
  scripts,
  episodes,
  acts,
  scenes,
  dialogueCues,
  usersRelations,
  sessionsRelations,
  accountsRelations,
  scriptsRelations,
  episodesRelations,
  actsRelations,
  scenesRelations,
  characters,
  sceneCharacters,
  wardrobeItems,
  sceneWardrobe,
  sceneWardrobeItems,
  wardrobeOutfits,
  wardrobeOutfitItems,
  sceneElements,
  sceneCharactersRelations,
  dialogueCuesRelations,
  scriptImportJobs,
  chatSessions,
  chatMessagesExtended,
  chatContextSnapshots,
  writingStylePresets,
  dialogueVoiceProfiles,
  aiUsageEvents,
  featureAdoption,
  userFeedback,
  previsShapes,
  sceneDirectionJobs,
  sceneDirectionStates,
  aiAgents,
  aiSkills,
  projectAiAgentAssignments,
  aiAgentsRelations,
  projectAiAgentAssignmentsRelations,
}
