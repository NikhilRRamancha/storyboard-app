import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  previsPrimitiveCenterY, previsShapeCategories, previsShapeKinds, previsShapeWriteSchema,
  type PrevisShapeCategory, type PrevisShapeDefinition, type PrevisShapeDraft, type PrevisShapeKind, type PrevisShapePart, type PrevisShapeWrite,
} from '../../../shared/previs-shapes'
import {
  previsAiShapeEditRequestSchema, previsAiShapeEditResultSchema,
  type PrevisAiShapeEditRequest, type PrevisAiShapeEditResult, type Vector3,
} from '../../../shared/previs'
import { ShapeBuilderWorld, shapeDragType, type PrevisTool } from './World'
import { keyboardShapePartTransform } from './keyboard-transform'

const categoryLabels: Record<PrevisShapeCategory, string> = {
  starship: 'Starship',
  vehicle: 'Vehicle',
  building: 'Building',
  furniture: 'Furniture',
  prop: 'Prop',
}
const colors = ['#dbb878', '#79a8bd', '#b296c7', '#81b99d', '#d68f85', '#8ea0d4']
type ShapeChatMessage = PrevisAiShapeEditRequest['history'][number] & { id: string }

function createPart(index: number, kind: PrevisShapeKind = 'box', position: Vector3 = [0, 0, 0]): PrevisShapePart {
  return {
    id: crypto.randomUUID(),
    name: `Part ${index + 1}`,
    kind,
    position: [position[0], position[1] + previsPrimitiveCenterY[kind] * 0.8, position[2]],
    rotation: 0,
    scale: [0.8, 0.8, 0.8],
    color: colors[index % colors.length],
  }
}

function createDraft(shape?: PrevisShapeDefinition): PrevisShapeDraft {
  return shape
    ? { name: shape.name, category: shape.category, parts: shape.parts.map((part) => ({ ...part, position: [...part.position], scale: [...part.scale] })) }
    : { name: '', category: 'prop', parts: [createPart(0)] }
}

export function ShapeBuilder({
  initialShape, embedded, onCancel, onSave, onAiEdit, onBusyChange,
}: {
  initialShape?: PrevisShapeDefinition
  embedded: boolean
  onCancel: () => void
  onSave: (shape: PrevisShapeWrite) => Promise<PrevisShapeDefinition>
  onAiEdit?: (operation: PrevisAiShapeEditRequest, signal: AbortSignal) => Promise<PrevisAiShapeEditResult>
  onBusyChange?: (busy: boolean) => void
}) {
  const [draft, setDraft] = useState(() => createDraft(initialShape))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [selectedId, setSelectedId] = useState(draft.parts[0].id)
  const [tool, setTool] = useState<PrevisTool>('select')
  const [generating, setGenerating] = useState(false)
  const [chatInput, setChatInput] = useState('')
  const [messages, setMessages] = useState<ShapeChatMessage[]>([])
  const [chatStatus, setChatStatus] = useState('')
  const [undoDraft, setUndoDraft] = useState<PrevisShapeDraft | null>(null)
  const pendingRef = useRef<AbortController | null>(null)
  const chatLogRef = useRef<HTMLDivElement | null>(null)
  const locked = saving || generating
  const aiAvailable = embedded && Boolean(onAiEdit)

  useEffect(() => () => { pendingRef.current?.abort() }, [])
  useEffect(() => {
    onBusyChange?.(generating)
    return () => onBusyChange?.(false)
  }, [generating, onBusyChange])
  useEffect(() => {
    const log = chatLogRef.current
    if (log) log.scrollTop = log.scrollHeight
  }, [messages])

  const changeDraft = (update: (current: PrevisShapeDraft) => PrevisShapeDraft) => {
    setUndoDraft(null)
    setDraft(update)
  }

  const addPart = (kind: PrevisShapeKind, position?: Vector3) => {
    if (draft.parts.length >= 48) { setError('A shape can contain at most 48 parts.'); return }
    const part = createPart(draft.parts.length, kind, position)
    changeDraft((current) => ({ ...current, parts: [...current.parts, part] }))
    setSelectedId(part.id)
    setError('')
  }
  const updatePart = (id: string, patch: Partial<PrevisShapePart>) => {
    changeDraft((current) => ({ ...current, parts: current.parts.map((part) => part.id === id ? { ...part, ...patch } : part) }))
  }
  const removePart = (id: string) => {
    if (draft.parts.length <= 1) { setError('A shape needs at least one part. Add another part before removing this one.'); return }
    const parts = draft.parts.filter((part) => part.id !== id)
    changeDraft((current) => ({ ...current, parts }))
    if (selectedId === id) setSelectedId(parts[0].id)
  }
  const updateVector = (part: PrevisShapePart, field: 'position' | 'scale', index: number, value: number) => {
    const min = field === 'scale' ? 0.1 : -100
    if (!Number.isFinite(value)) return
    const vector: Vector3 = [...part[field]]
    vector[index] = Math.max(min, Math.min(100, value))
    updatePart(part.id, { [field]: vector })
  }
  const save = async () => {
    const parsed = previsShapeWriteSchema.safeParse({
      ...draft,
      ...(initialShape ? { id: initialShape.id } : {}),
    })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Review the shape details and try again.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onSave(parsed.data)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'The shape could not be saved.')
      setSaving(false)
    }
  }
  const sendAiEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (locked || !embedded || !onAiEdit) return
    const parsed = previsAiShapeEditRequestSchema.safeParse({
      action: 'ai-shape-edit', draft, prompt: chatInput,
      history: messages.slice(-12).map(({ role, content }) => ({ role, content })),
    })
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Review the shape and request, then retry.'); return }
    const controller = new AbortController()
    pendingRef.current = controller
    setGenerating(true)
    setError('')
    setChatStatus('AI is building your shape...')
    setMessages((current) => [...current.slice(-23), { id: crypto.randomUUID(), role: 'user', content: parsed.data.prompt }])
    try {
      const response = await onAiEdit(parsed.data, controller.signal)
      if (controller.signal.aborted || pendingRef.current !== controller) return
      const validated = previsAiShapeEditResultSchema.safeParse(response)
      if (!validated.success) throw new Error('The AI returned an invalid shape. Your draft was not changed; retry the request.')
      const result = validated.data
      setUndoDraft(draft)
      setDraft(result.shape)
      setSelectedId((id) => result.shape.parts.some((part) => part.id === id) ? id : result.shape.parts[0].id)
      setMessages((current) => [...current.slice(-23), { id: crypto.randomUUID(), role: 'assistant', content: result.reply }])
      setChatInput('')
      setChatStatus('Draft updated. Review the parts, then save to your library.')
    } catch (editError) {
      if (!controller.signal.aborted) {
        setError(editError instanceof Error ? editError.message : 'The AI could not build this shape.')
        setChatStatus('Your shape was not changed. You can retry the request.')
      }
    } finally {
      if (pendingRef.current === controller) { pendingRef.current = null; setGenerating(false) }
    }
  }
  const cancelAiEdit = () => {
    pendingRef.current?.abort()
    pendingRef.current = null
    setGenerating(false)
    setChatStatus('AI generation canceled. Your shape was not changed.')
  }
  return <main className="shape-builder" onKeyDown={(event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing || locked) return
    const target = event.target
    if (target instanceof HTMLElement && (target.isContentEditable
      || target.closest('input, textarea, select, [role="textbox"], [role="slider"], [role="spinbutton"]'))) return
    const part = draft.parts.find((item) => item.id === selectedId)
    if (!part) return
    if (event.key === 'Delete') {
      event.preventDefault()
      if (!event.repeat) removePart(part.id)
      return
    }
    const next = keyboardShapePartTransform(part, tool, event.key)
    if (!next) return
    event.preventDefault()
    updatePart(part.id, next)
  }}>
    <header className="shape-builder-header">
      <div>
        <p className="eyebrow">PREVIS SHAPE LIBRARY</p>
        <h1>{initialShape ? 'Edit shape' : 'Build a shape'}</h1>
        <p>Combine and position simple parts to make a reusable scene object.</p>
      </div>
      <div className="shape-builder-actions">
        <button type="button" onClick={() => {
          if (generating && !window.confirm('AI generation is running. Close the shape builder and request cancellation? Unsaved shape changes will be discarded, and the provider may still charge for work already started.')) return
          onCancel()
        }} disabled={saving}>Cancel</button>
        <button type="button" className="primary" onClick={() => void save()} disabled={!embedded || locked}>
          {saving ? 'Saving...' : initialShape ? 'Save changes' : 'Save to library'}
        </button>
      </div>
    </header>
    {!embedded && <p className="previs-error" role="status">Open this preview from Storyboard Studio to save shapes to your account.</p>}
    {error && <p className="previs-error" role="alert">{error}</p>}
    <div className="shape-builder-layout">
      <section className={`shape-builder-preview ${tool}-tool`} aria-label="Shape preview" tabIndex={0}
        onPointerDown={(event) => {
          if (event.target instanceof HTMLCanvasElement) event.currentTarget.focus({ preventScroll: true })
        }}>
        <ShapeBuilderWorld parts={draft.parts} selectedId={selectedId} tool={tool} disabled={locked}
          onSelect={setSelectedId} onChange={updatePart} onAdd={addPart} onError={setError} />
        <div className="previs-tool-dock shape-builder-tool-dock" role="group" aria-label="Shape builder tools">
          <div className="previs-tool-panel">
            <span className="tool-panel-title">Tool selection</span>
            <div className="tool-options">{(['select', 'drag'] as const).map((option) => <button key={option}
              type="button" aria-pressed={tool === option} disabled={locked} onClick={() => setTool(option)}>
              {option === 'select' ? 'Select' : 'Drag'}
            </button>)}</div>
            <span className="tool-panel-title">Shapes</span>
            <div className="tool-options">{previsShapeKinds.map((kind) => <button key={kind} type="button"
              disabled={locked || draft.parts.length >= 48} draggable={!locked && draft.parts.length < 48}
              aria-label={`Add ${kind}`} onClick={() => addPart(kind)}
              onDragStart={(event) => {
                event.dataTransfer.setData(shapeDragType, kind)
                event.dataTransfer.effectAllowed = 'copy'
              }}>
              <span className={`shape-swatch shape-swatch-${kind}`} aria-hidden="true" />
              <span>{kind}</span>
            </button>)}</div>
            <p className="tool-hint">Drag onto the grid or click to add.</p>
          </div>
        </div>
        <p>{tool === 'select'
          ? 'Select: arrows turn 10 degrees around green Y, or drag the green ring. Drag empty space to orbit.'
          : 'Drag: arrows move X/Y by 0.1 m; W +Z, S -Z. Use axis handles or drag parts. Drag empty space to orbit.'}</p>
      </section>
      <aside className="shape-builder-sidebar">
      <fieldset className="shape-builder-controls" aria-label="Shape settings" disabled={locked}>
        <label className="field-label">Shape name
          <input value={draft.name} maxLength={120} onChange={(event) => changeDraft((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. Cargo shuttle" />
        </label>
        <label className="field-label">Category
          <select value={draft.category} onChange={(event) => {
            const category = previsShapeCategories.find((option) => option === event.target.value)
            if (category) changeDraft((current) => ({ ...current, category }))
          }}>
            {previsShapeCategories.map((category) => <option key={category} value={category}>{categoryLabels[category]}</option>)}
          </select>
        </label>
        <div className="shape-parts-heading">
          <h2>Parts <span>{draft.parts.length}/48</span></h2>
          <button type="button" disabled={draft.parts.length >= 48} onClick={() => addPart('box')}>+ Add part</button>
        </div>
        <div className="shape-part-list">{draft.parts.map((part, index) => <details className="shape-part" key={part.id}
          open={selectedId === part.id} onToggle={(event) => { if (event.currentTarget.open) setSelectedId(part.id) }}>
          <summary aria-current={selectedId === part.id ? 'true' : undefined}><span className={`shape-swatch shape-swatch-${part.kind}`} aria-hidden="true" />{part.name || `Part ${index + 1}`}</summary>
          <div className="shape-part-fields">
            <label className="field-label">Part name
              <input value={part.name} maxLength={100} onChange={(event) => updatePart(part.id, { name: event.target.value })} />
            </label>
            <label className="field-label">Primitive
              <select value={part.kind} onChange={(event) => {
                const kind = previsShapeKinds.find((option) => option === event.target.value)
                if (kind) updatePart(part.id, { kind })
              }}>
                {previsShapeKinds.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
              </select>
            </label>
            <fieldset className="vector-fields"><legend>Position</legend>{(['X', 'Y', 'Z'] as const).map((axis, axisIndex) => <label key={axis}> {axis}
              <input type="number" step="0.1" min={-100} max={100} value={Number(part.position[axisIndex].toFixed(2))}
                onChange={(event) => updateVector(part, 'position', axisIndex, event.currentTarget.valueAsNumber)} />
            </label>)}</fieldset>
            <label className="field-label">Rotation (degrees)
              <input type="number" step="5" min={-360} max={360} value={Math.round((part.rotationY ?? 0) * 180 / Math.PI)}
                onChange={(event) => {
                  const value = event.currentTarget.valueAsNumber
                  if (Number.isFinite(value)) updatePart(part.id, { rotationY: Math.max(-2 * Math.PI, Math.min(2 * Math.PI, value * Math.PI / 180)) })
                }} />
            </label>
            <label className="field-label">Tilt around Z (degrees)
              <input type="number" step="1" min={-360} max={360} value={Math.round(part.rotation * 180 / Math.PI)}
                onChange={(event) => {
                  const value = event.currentTarget.valueAsNumber
                  if (Number.isFinite(value)) updatePart(part.id, { rotation: Math.max(-2 * Math.PI, Math.min(2 * Math.PI, value * Math.PI / 180)) })
                }} />
            </label>
            <fieldset className="vector-fields"><legend>Scale</legend>{(['X', 'Y', 'Z'] as const).map((axis, axisIndex) => <label key={axis}> {axis}
              <input type="number" step="0.1" min={0.1} max={100} value={Number(part.scale[axisIndex].toFixed(2))}
                onChange={(event) => updateVector(part, 'scale', axisIndex, event.currentTarget.valueAsNumber)} />
            </label>)}</fieldset>
            <label className="field-label part-color-field">Color
              <input type="color" value={part.color} onChange={(event) => updatePart(part.id, { color: event.target.value })} />
            </label>
            <button type="button" className="danger remove-part-button" disabled={draft.parts.length <= 1} onClick={() => removePart(part.id)}>Remove part</button>
          </div>
        </details>)}</div>
        <p className="shape-builder-note">Click the scene to use shortcuts. Delete removes the selected part; keep at least one. Rotation uses the green Y axis, just like Previs. Z tilt preserves existing part orientations.</p>
      </fieldset>
      <section className="ai-assistant shape-builder-assistant" aria-label="AI shape assistant" onKeyDown={(event) => event.stopPropagation()}>
        <div className="panel-heading">
          <h2>AI shape assistant</h2>
          <button type="button" disabled={!undoDraft || locked} onClick={() => {
            if (!undoDraft) return
            setDraft(undoDraft)
            setSelectedId((id) => undoDraft.parts.some((part) => part.id === id) ? id : undoDraft.parts[0].id)
            setUndoDraft(null)
            setChatStatus('Previous draft restored.')
          }}>Undo AI change</button>
        </div>
        <p className="ai-assistant-help">Describe an object or a change. AI assembles editable primitive parts using your Settings provider. Provider charges may apply.</p>
        <div className="ai-chat-log" role="log" aria-label="Shape conversation" ref={chatLogRef}>
          {messages.length ? messages.map((message) => <div className={`ai-chat-message ai-chat-message-${message.role}`} key={message.id}>
            <strong>{message.role === 'user' ? 'You' : 'Shape assistant'}</strong>
            <p>{message.content}</p>
          </div>) : <p className="ai-chat-empty">Try "Make me a coconut tree", then "Make the trunk taller".</p>}
        </div>
        <form className="ai-chat-form" onSubmit={(event) => void sendAiEdit(event)}>
          <textarea aria-label="Message the shape AI assistant" maxLength={3000} rows={2}
            value={chatInput} onChange={(event) => setChatInput(event.target.value)} disabled={!aiAvailable || locked}
            placeholder={aiAvailable ? 'Make me a coconut tree...' : 'Open Shape Builder from Storyboard Studio to use AI'} />
          <div className="ai-chat-actions">
            <button type="submit" className="primary" disabled={!aiAvailable || locked || !chatInput.trim()}>
              {generating ? 'Building...' : 'Build with AI'}
            </button>
            {generating && <button type="button" onClick={cancelAiEdit}>Cancel AI</button>}
          </div>
        </form>
        <p className="ai-chat-note" role="status">{chatStatus || 'AI changes update this draft only. Save to library when ready.'}</p>
      </section>
      </aside>
    </div>
  </main>
}
