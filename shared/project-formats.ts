export const projectTypes = ['movie', 'reel', 'drama'] as const

export type ProjectType = typeof projectTypes[number]

export const projectFormats: Record<ProjectType, { label: string; description: string; runtimeLabel: string }> = {
  movie: { label: 'Movie', description: 'Feature-length storyboard', runtimeLabel: '120 min' },
  reel: { label: 'Reel', description: 'Short-form storyboard', runtimeLabel: '2 min' },
  drama: { label: 'Drama series', description: 'A separate 60-minute storyboard for each episode', runtimeLabel: '60 min / ep' },
}
