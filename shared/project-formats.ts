export const projectTypes = ['movie', 'reel', 'drama'] as const

export type ProjectType = typeof projectTypes[number]

export const projectFormats: Record<ProjectType, { label: string; description: string; runtimeLabel: string }> = {
  movie: { label: 'Movie', description: 'Feature-length storyboard', runtimeLabel: '120 min' },
  reel: { label: 'Reel', description: 'Short-form storyboard', runtimeLabel: '2 min' },
  drama: { label: 'Drama series', description: 'A separate 60-minute storyboard for each episode', runtimeLabel: '60 min / ep' },
}

export const projectFormatOptions = projectTypes.flatMap((projectType) => [false, true].map((aiVideo) => ({
  projectType,
  aiVideo,
  label: `${projectType === 'drama' ? 'Drama' : projectFormats[projectType].label}${aiVideo ? ' (AI)' : ''}`,
  description: aiVideo ? 'AI video planning with a visual blueprint' : projectFormats[projectType].description,
  runtimeLabel: projectFormats[projectType].runtimeLabel,
})))

export function projectFormatLabel(projectType: ProjectType, aiVideo: boolean) {
  if (!aiVideo) return projectFormats[projectType].label
  return `${projectType === 'drama' ? 'Drama' : projectFormats[projectType].label} (AI)`
}

export function projectFormatValue(format: { projectType: ProjectType; aiVideo: boolean }) {
  return `${format.projectType}${format.aiVideo ? '-ai' : ''}`
}

export function projectFormatFromValue(value: string) {
  return projectFormatOptions.find((option) => projectFormatValue(option) === value)
}
