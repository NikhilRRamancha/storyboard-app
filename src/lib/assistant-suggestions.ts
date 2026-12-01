export type SuggestionKind = 'title' | 'logline' | 'action' | 'dialogue' | 'outline' | 'scene' | 'shot' | 'location' | 'emotion' | 'props' | 'voices'
export type Segment = { type: 'text'; text: string } | { type: 'suggestion'; kind: SuggestionKind; text: string }

export function isTitleRequest(message: string) {
  return /\b(title|titles|(?:project|movie|film|story)\s+names?)\b/i.test(message)
    && !/\b(loglines?|premises?)\b/i.test(message)
    && /\b(suggest|give|create|generate|brainstorm|want|make|change|refine|rewrite|shorten|revise|alternative|alternatives)\b/i.test(message)
}

export function removeTitleSuggestions<T extends { role: string; content: string }>(messages: T[]): T[] {
  let request = ''
  return messages.flatMap((message) => {
    if (message.role === 'user') {
      request = message.content
      return [message]
    }
    if (message.role !== 'assistant') return [message]
    const content = message.content.replace(/```(title|logline)\s*\n[\s\S]*?```/g, (block, kind: string) =>
      kind === 'title' || isTitleRequest(request) ? '' : block)
    if (content === message.content) return [message]
    return content.trim() ? [{ ...message, content: content.trim() }] : []
  })
}

export function splitAssistantMessage(content: string, request = ''): Segment[] {
  const visibleContent = content.includes('</think>')
    ? content.slice(content.indexOf('</think>') + '</think>'.length).trim()
    : content
  const segments: Segment[] = []
  const fence = /```(title|logline|action|dialogue|outline|scene|shot|location|emotion|props|voices)\s*\n([\s\S]*?)```/g
  let last = 0
  for (const match of visibleContent.matchAll(fence)) {
    if (match.index > last) segments.push({ type: 'text', text: visibleContent.slice(last, match.index) })
    const kind = match[1] as SuggestionKind
    segments.push({ type: 'suggestion', kind: kind === 'logline' && isTitleRequest(request) ? 'title' : kind, text: match[2].trim() })
    last = match.index + match[0].length
  }
  if (last < visibleContent.length) segments.push({ type: 'text', text: visibleContent.slice(last) })
  return segments.filter((segment) => segment.type === 'suggestion' || segment.text.trim())
}
