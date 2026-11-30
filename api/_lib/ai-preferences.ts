import { desc, eq } from 'drizzle-orm'
import { getDatabase } from './db.js'
import { aiCorrections } from './schema.js'

function compact(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

export async function buildPreferenceContext(userId: string) {
  const rows = await getDatabase().select({
    kind: aiCorrections.kind,
    original: aiCorrections.original,
    final: aiCorrections.final,
  }).from(aiCorrections).where(eq(aiCorrections.userId, userId))
    .orderBy(desc(aiCorrections.createdAt)).limit(15)
  if (rows.length === 0) return ''

  const grouped = new Map<string, typeof rows>()
  for (const row of rows) {
    const examples = grouped.get(row.kind) ?? []
    if (examples.length < 3) grouped.set(row.kind, [...examples, row])
  }
  return [
    '',
    'Writer preference observations from previous edits:',
    'Use these as style guidance only; never copy their story facts into an unrelated project.',
    ...[...grouped].flatMap(([kind, examples]) => [
      `${kind}:`,
      ...examples.map((example) => `- Model draft: ${compact(example.original, 240)}\n  Writer revision: ${compact(example.final, 240)}`),
    ]),
  ].join('\n')
}
