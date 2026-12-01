export type SuggestionKind = 'title' | 'logline' | 'action' | 'dialogue' | 'outline'
export type Segment = { type: 'text'; text: string } | { type: 'suggestion'; kind: SuggestionKind; text: string }

export function isTitleRequest(message: string) {
  return /\b(title|titles|(?:project|movie|film|story)\s+names?)\b/i.test(message)
    && !/\b(loglines?|premises?)\b/i.test(message)
    && /\b(suggest|give|create|generate|brainstorm|want|make|change|refine|rewrite|shorten|revise|alternative|alternatives)\b/i.test(message)
}

export function splitAssistantMessage(content: string, request = ''): Segment[] {
  const visibleContent = content.includes('</think>')
    ? content.slice(content.indexOf('</think>') + '</think>'.length).trim()
    : content
  const segments: Segment[] = []
  const fence = /```(title|logline|action|dialogue|outline)\s*\n([\s\S]*?)```/g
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
