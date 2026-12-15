import { z } from 'zod'

const vectorSchema = z.tuple([
  z.number().min(-100).max(100),
  z.number().min(-100).max(100),
  z.number().min(-100).max(100),
])
const scaleSchema = z.tuple([
  z.number().min(0.1).max(100),
  z.number().min(0.1).max(100),
  z.number().min(0.1).max(100),
])

export const previsShapeKinds = ['box', 'sphere', 'cylinder', 'cone', 'table', 'chair'] as const
export const previsShapeKindSchema = z.enum(previsShapeKinds)
export const previsShapeCategories = ['starship', 'vehicle', 'building', 'furniture', 'prop'] as const
export const previsShapeCategorySchema = z.enum(previsShapeCategories)
export const previsShapePartSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  kind: previsShapeKindSchema,
  position: vectorSchema,
  rotation: z.number().min(-100 * Math.PI).max(100 * Math.PI),
  rotationY: z.number().min(-100 * Math.PI).max(100 * Math.PI).optional(),
  scale: scaleSchema,
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
})
const shapeDefinitionBaseSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  category: previsShapeCategorySchema,
  parts: z.array(previsShapePartSchema).min(1).max(48),
})
const shapeDraftBaseSchema = shapeDefinitionBaseSchema.omit({ id: true })
const uniquePartIds = (shape: { parts: { id: string }[] }) =>
  new Set(shape.parts.map((part) => part.id)).size === shape.parts.length
export const previsShapeDefinitionSchema = shapeDefinitionBaseSchema
  .refine(uniquePartIds, 'Shape part IDs must be unique.')
export const previsShapeDraftSchema = shapeDraftBaseSchema
  .refine(uniquePartIds, 'Shape part IDs must be unique.')
export const previsShapeWriteSchema = shapeDraftBaseSchema.extend({ id: z.string().uuid().optional() })
  .refine(uniquePartIds, 'Shape part IDs must be unique.')

export type PrevisShapeKind = z.infer<typeof previsShapeKindSchema>
export type PrevisShapeCategory = z.infer<typeof previsShapeCategorySchema>
export type PrevisShapePart = z.infer<typeof previsShapePartSchema>
export type PrevisShapeDefinition = z.infer<typeof previsShapeDefinitionSchema>
export type PrevisShapeDraft = z.infer<typeof previsShapeDraftSchema>
export type PrevisShapeWrite = z.infer<typeof previsShapeWriteSchema>

export const previsPrimitiveCenterY: Record<PrevisShapeKind, number> = {
  box: 0.4,
  sphere: 0.5,
  cylinder: 0.5,
  cone: 0.5,
  table: 0.455,
  chair: 0.5875,
}

export const builtInPrevisShapes: PrevisShapeDefinition[] = [
  {
    id: 'builtin-starship',
    name: 'Starship',
    category: 'starship',
    parts: [
      { id: 'hull', name: 'Hull', kind: 'box', position: [0, 0, 0], rotation: 0, scale: [0.7, 0.45, 2.4], color: '#91a5bd' },
      { id: 'wings', name: 'Wings', kind: 'box', position: [0, -0.02, -0.1], rotation: 0, scale: [3.1, 0.12, 0.85], color: '#bdc7d4' },
      { id: 'cockpit', name: 'Cockpit', kind: 'sphere', position: [0, 0.3, 0.35], rotation: 0, scale: [0.42, 0.28, 0.62], color: '#67aabb' },
      { id: 'left-engine', name: 'Left engine', kind: 'cylinder', position: [-0.52, -0.08, -1.12], rotation: Math.PI / 2, scale: [0.3, 0.48, 0.3], color: '#dbb878' },
      { id: 'right-engine', name: 'Right engine', kind: 'cylinder', position: [0.52, -0.08, -1.12], rotation: Math.PI / 2, scale: [0.3, 0.48, 0.3], color: '#dbb878' },
    ],
  },
  {
    id: 'builtin-car',
    name: 'Car',
    category: 'vehicle',
    parts: [
      { id: 'body', name: 'Body', kind: 'box', position: [0, 0, 0], rotation: 0, scale: [1.65, 0.38, 2.25], color: '#d68f85' },
      { id: 'cabin', name: 'Cabin', kind: 'box', position: [0, 0.37, -0.12], rotation: 0, scale: [1.12, 0.42, 1.1], color: '#92aeb7' },
      ...[-1, 1].flatMap((side) => [-1, 1].map((end) => ({
        id: `wheel-${side}-${end}`, name: 'Wheel', kind: 'cylinder' as const,
        position: [side * 0.78, -0.16, end * 0.68] as [number, number, number], rotation: Math.PI / 2,
        scale: [0.32, 0.42, 0.42] as [number, number, number], color: '#252933',
      }))),
    ],
  },
  {
    id: 'builtin-house',
    name: 'House',
    category: 'building',
    parts: [
      { id: 'walls', name: 'Walls', kind: 'box', position: [0, 0, 0], rotation: 0, scale: [2, 1.65, 1.8], color: '#d8c6a4' },
      { id: 'roof', name: 'Roof', kind: 'cone', position: [0, 1.05, 0], rotation: 0, scale: [1.6, 0.75, 1.55], color: '#9e6257' },
      { id: 'door', name: 'Door', kind: 'box', position: [0, -0.42, 0.92], rotation: 0, scale: [0.44, 0.84, 0.1], color: '#765432' },
      { id: 'left-window', name: 'Left window', kind: 'box', position: [-0.62, 0.17, 0.92], rotation: 0, scale: [0.42, 0.42, 0.12], color: '#77aabe' },
      { id: 'right-window', name: 'Right window', kind: 'box', position: [0.62, 0.17, 0.92], rotation: 0, scale: [0.42, 0.42, 0.12], color: '#77aabe' },
    ],
  },
]
