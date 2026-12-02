import { z } from 'zod'

export const visualBlueprintFields = [
  { key: 'environment', label: 'Environment', placeholder: 'Visible surroundings, materials and details' },
  { key: 'weather', label: 'Weather', placeholder: 'Rain, fog, wind or clear skies' },
  { key: 'architecture', label: 'Architectural style', placeholder: 'Buildings and structural details' },
  { key: 'atmosphere', label: 'Atmosphere', placeholder: 'Mood and environmental feeling' },
  { key: 'lighting', label: 'Lighting', placeholder: 'Light sources, direction, shadows and reflections' },
  { key: 'colorPalette', label: 'Color palette', placeholder: 'Dominant colors and contrast' },
  { key: 'visualStyle', label: 'Visual style', placeholder: 'Cinematic, animation, photorealistic...' },
  { key: 'shotType', label: 'Shot type', placeholder: 'Wide, close-up, establishing...' },
  { key: 'cameraAngle', label: 'Camera angle', placeholder: 'Eye level, low angle, overhead...' },
  { key: 'cameraMovement', label: 'Camera movement', placeholder: 'Static, push-in, tracking...' },
  { key: 'lens', label: 'Lens', placeholder: '24mm, 35mm, 50mm...' },
  { key: 'pov', label: 'Point of view', placeholder: 'Character, observer, drone...' },
  { key: 'placement', label: 'Character placement', placeholder: 'Position each character and their distance from camera' },
  { key: 'orientation', label: 'Character orientation', placeholder: 'Which direction each character faces' },
  { key: 'movement', label: 'Character movement', placeholder: 'How each character moves' },
  { key: 'interaction', label: 'Environment interactions', placeholder: 'How characters interact with surroundings and props' },
  { key: 'distances', label: 'Relative distances', placeholder: 'Distances between characters and important objects' },
  { key: 'shotBreakdown', label: 'Shot breakdown', placeholder: 'Describe the sequence of shots for this scene' },
  { key: 'aiVideoPrompt', label: 'AI video prompt notes', placeholder: 'Optional prompt or instructions for a video model' },
] as const

export const visualBlueprintSchema = z.object({
  environment: z.string().max(2000).default(''),
  weather: z.string().max(2000).default(''),
  architecture: z.string().max(2000).default(''),
  atmosphere: z.string().max(2000).default(''),
  lighting: z.string().max(2000).default(''),
  colorPalette: z.string().max(2000).default(''),
  visualStyle: z.string().max(2000).default(''),
  shotType: z.string().max(2000).default(''),
  cameraAngle: z.string().max(2000).default(''),
  cameraMovement: z.string().max(2000).default(''),
  lens: z.string().max(2000).default(''),
  pov: z.string().max(2000).default(''),
  placement: z.string().max(2000).default(''),
  orientation: z.string().max(2000).default(''),
  movement: z.string().max(2000).default(''),
  interaction: z.string().max(2000).default(''),
  distances: z.string().max(2000).default(''),
  shotBreakdown: z.string().max(10000).default(''),
  aiVideoPrompt: z.string().max(10000).default(''),
}).strict()

export type VisualBlueprint = z.infer<typeof visualBlueprintSchema>
export const emptyVisualBlueprint = (): VisualBlueprint => visualBlueprintSchema.parse({})

export function formatVisualBlueprint(blueprint: VisualBlueprint) {
  return visualBlueprintFields.flatMap(({ key, label }) => {
    const value = blueprint[key].trim()
    return value ? [`${label}: ${value.slice(0, 1000)}`] : []
  }).join('\n')
}
