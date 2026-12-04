import { z } from 'zod'

const time = z.union([z.literal(''), z.iso.time({ precision: -1 })])
const shortText = z.string().max(300)
const notes = z.string().max(10000)

export const callSheetDataSchema = z.object({
  shootDate: z.union([z.literal(''), z.iso.date()]),
  generalCallTime: time,
  location: shortText,
  parking: shortText,
  hospital: shortText,
  productionNotes: notes,
  emergencyNotes: notes,
  schedule: z.array(z.object({
    sceneId: z.string().uuid(),
    startTime: time,
    endTime: time,
    description: z.string().max(2000),
    location: shortText,
  }).strict()).max(500).refine((items) => new Set(items.map((item) => item.sceneId)).size === items.length, 'A scene can only appear once.'),
  people: z.array(z.object({
    name: z.string().max(200),
    department: z.string().max(200),
    callTime: time,
  }).strict()).max(500),
}).strict()

export type CallSheetData = z.infer<typeof callSheetDataSchema>
export type CallSheetRecord = { revision: number; data: CallSheetData }

export function emptyCallSheet(): CallSheetData {
  return {
    shootDate: '', generalCallTime: '', location: '', parking: '', hospital: '',
    productionNotes: '', emergencyNotes: '', schedule: [], people: [],
  }
}
