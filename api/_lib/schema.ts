import { relations } from 'drizzle-orm'
import {
  boolean,
  integer,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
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

export const scripts = pgTable('scripts', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: text('owner_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 200 }).notNull(),
  logline: text('logline').notNull().default(''),
  projectType: varchar('project_type', { length: 20 }).notNull().default('movie'),
  runtimeSeconds: integer('runtime_seconds').notNull().default(7200),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('scripts_owner_updated_idx').on(table.ownerUserId, table.updatedAt),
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
  emotion: varchar('emotion', { length: 200 }).notNull().default(''),
  shot: varchar('shot', { length: 200 }).notNull().default(''),
  props: jsonb('props').$type<string[]>().notNull().default([]),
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
  audioKey: text('audio_key').notNull().default(''),
  overlapGroupId: uuid('overlap_group_id'),
  overlapStart: integer('overlap_start'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('dialogue_scene_time_idx').on(table.sceneId, table.seconds, table.position),
])

export const usersRelations = relations(users, ({ many }) => ({
  scripts: many(scripts),
  sessions: many(sessions),
  accounts: many(accounts),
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
  charactersRelations,
  sceneCharactersRelations,
  dialogueCuesRelations,
}
