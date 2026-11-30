import { useEffect, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { aiSettingsKey } from '../hooks/queries'
import { apiRequest } from '../lib/api'
import { FormInput, FormSelect } from './FormControls'

type Connection = {
  id: string
  provider: string
  baseUrl: string
  model: string
  chatModel: string
  hasKey: boolean
  keyHint: string
  verified: boolean
  updatedAt: string
}

type Summary = {
  connections: Connection[]
  configured: boolean
  verified: boolean
}

type Form = { provider: string; baseUrl: string; model: string; chatModel: string; apiKey: string }

const presets: Record<string, { label: string; baseUrl: string; model: string }> = {
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  anthropic: { label: 'Anthropic (Claude)', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-3-5-haiku-latest' },
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  groq: { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  ollama: { label: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' },
  custom: { label: 'Custom (OpenAI-compatible)', baseUrl: '', model: '' },
}

const emptyForm: Form = { provider: 'openai', baseUrl: presets.openai.baseUrl, model: presets.openai.model, chatModel: '', apiKey: '' }

export function AiSettings() {
  const queryClient = useQueryClient()
  const [summary, setSummary] = useState<Summary | null>(null)
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // null = closed, 'new' = adding, otherwise the id being edited.
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState<Form>(emptyForm)
  const [modalError, setModalError] = useState('')

  const store = (next: Summary) => {
    setSummary(next)
    queryClient.setQueryData(aiSettingsKey, next)
  }

  useEffect(() => {
    apiRequest<Summary>('/api/ai-settings').then(store).catch((error: Error) => setStatus({ kind: 'error', text: error.message }))
  }, [])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setStatus(null)
    try {
      await action()
    } catch (error) {
      setStatus({ kind: 'error', text: error instanceof Error ? error.message : 'Something went wrong.' })
    } finally {
      setBusy(false)
    }
  }

  const connections = summary?.connections ?? []
  const label = (provider: string) => presets[provider]?.label ?? provider

  const openNew = () => {
    setForm(emptyForm)
    setModalError('')
    setEditing('new')
  }

  const openEdit = (connection: Connection) => {
    setForm({ provider: connection.provider, baseUrl: connection.baseUrl, model: connection.model, chatModel: connection.chatModel, apiKey: '' })
    setModalError('')
    setEditing(connection.id)
  }

  const closeModal = () => {
    if (!busy) setEditing(null)
  }

  const choose = (provider: string) => setForm((current) => ({
    ...current,
    provider,
    baseUrl: presets[provider].baseUrl,
    model: presets[provider].model,
  }))

  const payload = (connection: Pick<Connection, 'provider' | 'baseUrl' | 'model' | 'chatModel'>, apiKey?: string) =>
    JSON.stringify({ provider: connection.provider, baseUrl: connection.baseUrl, model: connection.model, chatModel: connection.chatModel, apiKey: apiKey || undefined })

  const testSaved = (connection: Connection) => apiRequest<Summary>(`/api/ai-settings?action=test&id=${connection.id}`, {
    method: 'POST',
    body: payload(connection),
  })

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setModalError('')
    try {
      const isNew = editing === 'new'
      const saved = await apiRequest<Summary & { id?: string }>(isNew ? '/api/ai-settings' : `/api/ai-settings?id=${editing}`, {
        method: isNew ? 'POST' : 'PUT',
        body: payload(form, form.apiKey),
      })
      store(saved)
      setEditing(null)
      const connection = saved.connections.find((item) => item.id === (isNew ? saved.id : editing))
      if (!connection) return
      try {
        store(await testSaved(connection))
        setStatus({ kind: 'ok', text: 'Saved. Connection works.' })
      } catch (error) {
        setStatus({ kind: 'error', text: `Saved, but the connection test failed: ${error instanceof Error ? error.message : 'unknown error'}` })
      }
    } catch (error) {
      setModalError(error instanceof Error ? error.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const testForm = async () => {
    setBusy(true)
    setModalError('')
    try {
      const id = editing && editing !== 'new' ? `&id=${editing}` : ''
      await apiRequest(`/api/ai-settings?action=test${id}`, { method: 'POST', body: payload(form, form.apiKey) })
      setModalError('')
      setStatus({ kind: 'ok', text: 'Connection works. Save to use it.' })
    } catch (error) {
      setModalError(error instanceof Error ? error.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const test = (connection: Connection) => void run(async () => {
    store(await testSaved(connection))
    setStatus({ kind: 'ok', text: 'Connection works.' })
  })

  const remove = (connection: Connection) => void run(async () => {
    store(await apiRequest<Summary>(`/api/ai-settings?id=${connection.id}`, { method: 'DELETE' }))
    setStatus({ kind: 'ok', text: 'Connection removed.' })
  })

  const move = (index: number, direction: -1 | 1) => void run(async () => {
    const ids = connections.map((connection) => connection.id)
    ;[ids[index], ids[index + direction]] = [ids[index + direction], ids[index]]
    store(await apiRequest<Summary>('/api/ai-settings?action=reorder', { method: 'POST', body: JSON.stringify({ ids }) }))
  })

  return (
    <section className="ai-settings">
      <div className="ai-settings-header">
        <div>
          <h2>AI connections</h2>
          <p className="ai-settings-help">
            Bring your own provider. Keys are stored encrypted. The primary connection (#1) is used first; the others are
            used as fallbacks if it fails, for example when credit runs out.
          </p>
        </div>
        <button className="button button-primary" type="button" onClick={openNew} disabled={busy}>Add AI connection</button>
      </div>
      {status && <p className={status.kind === 'ok' ? 'ai-settings-ok' : 'ai-settings-error'} role="status">{status.text}</p>}
      {connections.length > 0 && (
        <table className="ai-settings-table">
          <thead>
            <tr>
              <th>Priority</th><th>Provider</th><th>Base URL</th><th>Model</th><th>Chat model</th><th>API key</th><th>Connection</th><th />
            </tr>
          </thead>
          <tbody>
            {connections.map((connection, index) => (
              <tr key={connection.id}>
                <td>{index === 0 ? '#1 Primary' : `#${index + 1}`}</td>
                <td>{label(connection.provider)}</td>
                <td>{connection.baseUrl}</td>
                <td>{connection.model}</td>
                <td>{connection.chatModel || connection.model}</td>
                <td>{connection.hasKey ? `••••${connection.keyHint}` : 'None'}</td>
                <td>{connection.verified ? 'Tested' : 'Not tested'}</td>
                <td className="ai-settings-row-actions">
                  <button className="button button-outline" type="button" aria-label="Move up" title="Higher priority" onClick={() => move(index, -1)} disabled={busy || index === 0}>↑</button>
                  <button className="button button-outline" type="button" aria-label="Move down" title="Lower priority" onClick={() => move(index, 1)} disabled={busy || index === connections.length - 1}>↓</button>
                  {!connection.verified && <button className="button button-outline" type="button" onClick={() => test(connection)} disabled={busy}>Test connection</button>}
                  <button className="button button-outline" type="button" onClick={() => openEdit(connection)} disabled={busy}>Edit</button>
                  <button className="button button-outline" type="button" onClick={() => remove(connection)} disabled={busy}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {connections.length === 0 && summary && <p className="ai-settings-help">No connections yet. Add one to enable the Assistant and AI script parsing.</p>}
      {editing && (
        <div className="project-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal() }}>
          <section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="ai-connection-title">
            <div className="project-modal-heading">
              <div>
                <span className="project-modal-kicker">AI PROVIDER</span>
                <h2 id="ai-connection-title">{editing === 'new' ? 'Add AI connection' : 'Edit AI connection'}</h2>
              </div>
              <button type="button" className="project-modal-close" aria-label="Close dialog" disabled={busy} onClick={closeModal}>×</button>
            </div>
            <form onSubmit={(event) => void save(event)} className="ai-settings-form">
              <label>Provider
                <FormSelect value={form.provider} onChange={(event) => choose(event.target.value)}>
                  {Object.entries(presets).map(([value, preset]) => <option key={value} value={value}>{preset.label}</option>)}
                </FormSelect>
              </label>
              <label>Base URL
                <FormInput value={form.baseUrl} onChange={(event) => setForm({ ...form, baseUrl: event.target.value })} required />
              </label>
              <label>Model (script parsing)
                <FormInput value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} required />
              </label>
              <label>Chat model (optional, defaults to the model above)
                <FormInput value={form.chatModel} onChange={(event) => setForm({ ...form, chatModel: event.target.value })} />
              </label>
              <label>API key
                <FormInput
                  type="password"
                  autoComplete="off"
                  value={form.apiKey}
                  placeholder={editing !== 'new' ? 'Leave blank to keep the saved key' : 'Paste your API key'}
                  onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
                />
              </label>
              {modalError && <p className="ai-settings-error" role="alert">{modalError}</p>}
              <div className="ai-settings-actions">
                <button className="button button-primary" type="submit" disabled={busy}>Save</button>
                <button className="button button-outline" type="button" onClick={() => void testForm()} disabled={busy}>Test connection</button>
                <button className="button button-outline" type="button" onClick={closeModal} disabled={busy}>Cancel</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}
