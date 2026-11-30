export type ParsedElement = { type: 'subheader' | 'shot' | 'intercut'; text: string }

export type ParsedCue = {
  speaker: string
  extension: string
  delivery: string
  line: string
}

export type ParsedNote = { afterCue: number; text: string }

export type ParsedScene = {
  sceneNumber: string
  setting: string
  location: string
  timeOfDay: string
  title: string
  transitionIn: string
  transitionOut: string
  action: string
  emotion?: string
  shot?: string
  props?: string[]
  characters?: string[]
  notes: ParsedNote[]
  elements: ParsedElement[]
  cues: ParsedCue[]
}

const SETTING_PATTERN = /^(?:(\d+[A-Z]*)\s+)?(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)\s+(.+)$/i
const TRANSITION_PATTERN = /^(?:[A-Z ]+ TO:|FADE (?:IN|OUT)[:.]?|FADE TO BLACK[:.]?|CUT TO BLACK[:.]?|THE END\.?)$/
const EXTENSION_PATTERN = /\((V\.O\.|O\.S\.|O\.C\.|CONT'D|CONT’D|FILTERED|ON PHONE|PRE-LAP)\)/gi
const SHOT_PATTERN = /\b(POV|ANGLE|CLOSE ON|CLOSE-UP|CLOSEUP|WIDE|INSERT|TRACKING|PAN|ZOOM|SHOT|OVER THE SHOULDER|OTS|AERIAL|ESTABLISHING)\b/
const INTERCUT_PATTERN = /^(INTERCUT|BACK TO|RESUME|END INTERCUT|SPLIT SCREEN)\b/

const isUppercaseLine = (line: string) => /[A-Z]/.test(line) && line === line.toUpperCase()
const endsSentence = (line: string) => /[.!?]["')”]?$|--$|—$|…$/.test(line)
const isParenthetical = (line: string) => /^\(.*\)$/.test(line)

function titleCase(value: string) {
  return value.toLowerCase()
    .replace(/(^|[\s-])([a-z])/g, (_, prefix: string, letter: string) => prefix + letter.toUpperCase())
    .replace(/\b(Pov|Ots|Ecu|Cu|Mcu)\b/g, (word) => word.toUpperCase())
}

function stripMarkup(line: string) {
  return line.replace(/\*+/g, '').replace(/^_+|_+$/g, '').trim()
}

function parseHeading(raw: string) {
  const forced = raw.startsWith('.') && !raw.startsWith('..')
  const text = forced ? raw.slice(1).trim() : raw
  const match = SETTING_PATTERN.exec(text)
  if (!match && !forced) return null
  const sceneNumberMatch = match?.[1] ?? ''
  let sceneNumber = sceneNumberMatch
  const rawSetting = match?.[2].toUpperCase() ?? ''
  let setting = ''
  if (/INT.*EXT|I\/E/.test(rawSetting)) setting = 'INT./EXT.'
  else if (/EXT.*INT/.test(rawSetting)) setting = 'EXT./INT.'
  else if (rawSetting.startsWith('INT')) setting = 'INT.'
  else if (rawSetting.startsWith('EXT')) setting = 'EXT.'
  else if (rawSetting.startsWith('EST')) setting = 'EST.'
  let rest = match ? match[3].trim() : text
  const fountainNumber = /\s+#([\w.-]+)#$/.exec(rest)
  if (fountainNumber) {
    sceneNumber = fountainNumber[1]
    rest = rest.slice(0, fountainNumber.index).trim()
  }
  const trailing = /\s+(\d+[A-Z]*)$/i.exec(rest)
  if (trailing && (trailing[1] === sceneNumber || (!sceneNumber && rest.includes(' - ')))) {
    sceneNumber = sceneNumber || trailing[1]
    rest = rest.slice(0, trailing.index).trim()
  }
  const parts = rest.split(/\s+-\s+/).map((part) => part.trim()).filter(Boolean)
  const timeOfDay = parts.length > 1 ? parts.pop() ?? '' : ''
  const location = parts.join(' - ')
  const title = [setting, [location, timeOfDay].filter(Boolean).join(' - ')].filter(Boolean).join(' ')
  return { sceneNumber, setting, location, timeOfDay, title }
}

function normalizeTransition(raw: string) {
  return raw.replace(/^>\s*/, '').replace(/[.]$/, '').replace(/:$/, '').trim().toUpperCase()
}

type CueHead = { speaker: string; extension: string }

function parseCueHead(line: string): CueHead | null {
  const withoutDual = line.replace(/\s*\^$/, '')
  const extensions = [...withoutDual.matchAll(EXTENSION_PATTERN)].map((match) => match[1].toUpperCase())
  const name = withoutDual.replace(/\([^)]*\)/g, '').trim()
  if (!name || name.length > 60 || !/^[A-Z0-9 .'’#-]+$/.test(name)) return null
  return { speaker: name, extension: extensions.join(' ') }
}

export function parseScreenplay(source: string): ParsedScene[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n').map((line) => stripMarkup(line.trim()))
  const cleaned = lines.filter((line) => !/^\d+\.$/.test(line) && !/^\(?CONTINUED:?\)?$/i.test(line) && !/^\(MORE\)$/i.test(line))
  const hasBlankLines = cleaned.some((line, index) => line === '' && index > 0 && index < cleaned.length - 1)
  const knownNames = new Set<string>()
  for (const line of cleaned) {
    for (const match of line.matchAll(/\b([A-Z][A-Z'’]+(?: [A-Z][A-Z'’]+)*) \((?:\d{1,3}|[A-Z]\.[A-Z]\.|CONT'D)\)/g)) {
      knownNames.add(match[1])
    }
  }

  const scenes: ParsedScene[] = []
  let current: ParsedScene | null = null
  let pendingTransition = ''
  let paragraph: string[] = []
  const actionParagraphs: string[][] = []

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      const active = current as ParsedScene | null
      if (active && active.cues.length > 0) active.notes.push({ afterCue: active.cues.length - 1, text: paragraph.join(' ') })
      else actionParagraphs.push(paragraph)
    }
    paragraph = []
  }
  const finishScene = () => {
    flushParagraph()
    if (current) {
      current.action = actionParagraphs.map((item) => item.join(' ')).join('\n\n')
      scenes.push(current)
    }
    actionParagraphs.length = 0
    current = null
  }

  let index = 0
  while (index < cleaned.length) {
    const line = cleaned[index]
    const next = cleaned[index + 1] ?? ''
    index += 1
    if (!line) {
      flushParagraph()
      continue
    }

    const heading = parseHeading(line)
    if (heading) {
      finishScene()
      current = {
        ...heading,
        transitionIn: pendingTransition,
        transitionOut: '',
        action: '',
        notes: [],
        elements: [],
        cues: [],
      }
      pendingTransition = ''
      continue
    }

    const isTransition = line.startsWith('>') || (isUppercaseLine(line) && TRANSITION_PATTERN.test(line))
    if (isTransition && !/^>.*<$/.test(line)) {
      const transition = normalizeTransition(line)
      const active = current as ParsedScene | null
      if (active && !/^FADE IN/.test(transition)) {
        flushParagraph()
        active.transitionOut = transition
      } else {
        pendingTransition = transition
      }
      continue
    }

    if (!current) continue
    const scene: ParsedScene = current

    if (isUppercaseLine(line) && INTERCUT_PATTERN.test(line)) {
      flushParagraph()
      scene.elements.push({ type: 'intercut', text: titleCase(line) })
      continue
    }

    if (isUppercaseLine(line) || line.startsWith('@')) {
      const head = parseCueHead(line.replace(/^@/, ''))
      const hasDialogueAfter = Boolean(next) && !parseHeading(next)
      const looksLikeCharacter = head && (
        line.startsWith('@')
        || head.extension !== ''
        || isParenthetical(next)
        || knownNames.has(head.speaker)
        || (hasBlankLines && hasDialogueAfter && !SHOT_PATTERN.test(head.speaker))
      )
      if (head && looksLikeCharacter && hasDialogueAfter) {
        flushParagraph()
        const dialogue: string[] = []
        const deliveries: string[] = []
        while (index < cleaned.length && cleaned[index]) {
          const text = cleaned[index]
          if (isParenthetical(text)) {
            const inner = text.slice(1, -1).trim()
            if (/^(V\.O\.|O\.S\.|O\.C\.|CONT'D|CONT’D|FILTERED)$/i.test(inner)) head.extension = [head.extension, inner.toUpperCase()].filter(Boolean).join(' ')
            else deliveries.push(inner)
          } else dialogue.push(text)
          index += 1
          if (!hasBlankLines && dialogue.length > 0 && endsSentence(dialogue[dialogue.length - 1]) && !isParenthetical(cleaned[index] ?? '')) break
        }
        if (dialogue.length > 0) {
          scene.cues.push({
            speaker: titleCase(head.speaker),
            extension: head.extension,
            delivery: deliveries.join(' '),
            line: dialogue.join(' '),
          })
          continue
        }
      }
      const prevBlank = (cleaned[index - 2] ?? '') === ''
      if (line.length <= 80 && (prevBlank || !hasBlankLines)) {
        flushParagraph()
        scene.elements.push({ type: SHOT_PATTERN.test(line) ? 'shot' : 'subheader', text: titleCase(line) })
        continue
      }
    }

    paragraph.push(line)
    if (!hasBlankLines && endsSentence(line)) flushParagraph()
  }
  finishScene()
  return scenes
}
