export const assistantScreens = ['projects', 'drama', 'storyboard', 'scene', 'timeline', 'characters', 'wardrobe'] as const
export type AssistantScreen = typeof assistantScreens[number]

export function getAssistantScreen(options: {
  hasProject: boolean
  isDramaBoard: boolean
  view: 'grid' | 'list' | 'timeline' | 'characters' | 'wardrobe'
  hasScene: boolean
}): AssistantScreen {
  if (!options.hasProject) return 'projects'
  if (options.view === 'characters') return 'characters'
  if (options.isDramaBoard) return 'drama'
  if (options.view === 'wardrobe') return 'wardrobe'
  if (options.view === 'timeline') return 'timeline'
  return options.hasScene ? 'scene' : 'storyboard'
}

export const assistantScreenDetails: Record<AssistantScreen, { label: string; instruction: string; starters: string[] }> = {
  projects: {
    label: 'All projects',
    instruction: 'The writer is on the all-projects page.',
    starters: ['Pitch 5 new movie ideas with loglines', 'Suggest a drama series premise', 'Give me a logline for a heist'],
  },
  drama: {
    label: 'Drama board',
    instruction: 'The writer is on the drama board, looking at the project and its episodes.',
    starters: ['Suggest an arc for the next episode', 'How could this drama develop across episodes?', 'Suggest a conflict for a new episode'],
  },
  storyboard: {
    label: 'Scene board',
    instruction: 'The writer is on the scene board with no scene selected.',
    starters: ['Suggest an opening scene for this story', 'Outline a three-act structure for this script', 'What scene could move this story forward?'],
  },
  scene: {
    label: 'Scene board',
    instruction: 'The writer is on the scene board with a scene selected.',
    starters: ['Create the next scene for this story', 'Write dialogue for the selected scene', 'What could happen in the next scene?'],
  },
  timeline: {
    label: 'Conversation timeline',
    instruction: 'The writer is viewing the conversation timeline. The full story so far, including every scene\'s voices and dialogue, is in the context.',
    starters: ['Write a dialogue between the voices in this scene', 'Continue the conversation from the previous scene', 'Suggest a compelling exchange for this scene'],
  },
  characters: {
    label: 'Characters',
    instruction: 'The writer is viewing the character board.',
    starters: ["Suggest ways to deepen the characters' motivations", 'What conflicts could develop between these characters?', "How can I make the characters' voices distinct?"],
  },
  wardrobe: {
    label: 'Wardrobe',
    instruction: 'The writer is viewing the wardrobe page. Wardrobe records are not included in the context; do not claim to know existing outfits.',
    starters: ['Suggest wardrobe ideas for these characters', 'How could clothing reveal character?', 'What wardrobe continuity should I consider?'],
  },
}
