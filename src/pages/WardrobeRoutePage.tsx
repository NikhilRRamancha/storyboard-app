import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useProjectAccess, useRefreshWardrobe, useWardrobe } from '../hooks/queries'
import { apiRequest } from '../lib/api'
import type { WardrobeItem } from '../types/script'

export function WardrobeRoutePage() {
  const { projectId = '' } = useParams()
  const { data: access } = useProjectAccess(projectId, false)
  const wardrobe = useWardrobe(projectId)
  const refresh = useRefreshWardrobe(projectId)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [sceneId, setSceneId] = useState('')
  const [characterId, setCharacterId] = useState('')
  const [selected, setSelected] = useState<string[] | null>(null)
  const [outfitName, setOutfitName] = useState('')
  const [outfitItems, setOutfitItems] = useState<string[]>([])
  const [image, setImage] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const data = wardrobe.data
  const canEdit = Boolean(access?.permissions.editWardrobe)
  const assigned = (data?.assignments ?? [])
    .filter((item) => item.sceneId === sceneId && item.characterId === characterId)
    .map((item) => item.wardrobeId)
  const checked = selected ?? assigned

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      await refresh()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Wardrobe could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  function createItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    void run(async () => {
      const created = await apiRequest<WardrobeItem>('/api/wardrobe', {
        method: 'POST',
        body: JSON.stringify({ scriptId: projectId, name, description }),
      })
      setName('')
      setDescription('')
      setImage(null)
      form.reset()
      if (image) {
        try {
          await apiRequest(`/api/wardrobe/${encodeURIComponent(created.id)}/image`, {
            method: 'PUT', headers: { 'Content-Type': image.type }, body: image,
          })
        } catch (uploadError) {
          await refresh()
          throw new Error(`Wardrobe was created, but its image could not be uploaded: ${uploadError instanceof Error ? uploadError.message : 'Unknown error.'}`)
        }
      }
    })
  }

  function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      await apiRequest(`/api/scene-wardrobe?sceneId=${encodeURIComponent(sceneId)}&characterId=${encodeURIComponent(characterId)}`, {
        method: 'PUT', body: JSON.stringify({ wardrobeIds: checked }),
      })
      setSelected(null)
    })
  }

  function createOutfit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      await apiRequest('/api/wardrobe-outfits', {
        method: 'POST', body: JSON.stringify({ sceneId, name: outfitName, wardrobeIds: outfitItems }),
      })
      setOutfitName('')
      setOutfitItems([])
    })
  }

  return (
    <main className="auth-page wardrobe-route">
      <section className="auth-card wardrobe-route-card">
        <Link className="breadcrumb-link" to="/">All projects</Link>
        <h1>Wardrobe</h1>
        <p className="auth-description">{access?.project.title}</p>
        {wardrobe.isPending && <p role="status">Loading wardrobe…</p>}
        {wardrobe.error && <p className="auth-error" role="alert">{wardrobe.error.message}</p>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        {data && (
          <>
            <h2>Items</h2>
            {data.items.length === 0 ? <p>No wardrobe items yet.</p> : (
              <ul className="wardrobe-route-list">
                {data.items.map((item) => (
                  <li key={item.id}>
                    {item.imageUrl && <img src={item.imageUrl} alt={`Reference for ${item.name}`} />}
                    <strong>{item.name}</strong>{item.description && <span> — {item.description}</span>}
                    {canEdit && <button type="button" className="button button-outline" disabled={busy} onClick={() => {
                      if (window.confirm(`Delete ${item.name} from this project?`)) {
                        void run(() => apiRequest(`/api/wardrobe?id=${encodeURIComponent(item.id)}`, { method: 'DELETE' }))
                      }
                    }}>Delete</button>}
                  </li>
                ))}
              </ul>
            )}
            {canEdit && (
              <form className="auth-form" onSubmit={createItem}>
                <h2>Add wardrobe</h2>
                <label>Name<input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} /></label>
                <label>Description<input value={description} onChange={(event) => setDescription(event.target.value)} /></label>
                <label>Reference image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setImage(event.target.files?.[0] ?? null)} /></label>
                <button className="auth-submit" disabled={busy || !name.trim()} type="submit">Add wardrobe</button>
              </form>
            )}
            <h2>Scene wardrobe</h2>
            <label className="wardrobe-route-label">Scene
              <select value={sceneId} onChange={(event) => { setSceneId(event.target.value); setSelected(null); setOutfitItems([]) }}>
                <option value="">Select a scene</option>
                {data.sceneReferences.map((scene) => <option key={scene.id} value={scene.id}>{scene.name}</option>)}
              </select>
            </label>
            {sceneId && (
              <>
                <label className="wardrobe-route-label">Character
                  <select value={characterId} onChange={(event) => { setCharacterId(event.target.value); setSelected(null) }}>
                    <option value="">Select a character</option>
                    {data.characterReferences.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
                  </select>
                </label>
                {characterId && (
                  <form onSubmit={saveAssignment}>
                    <fieldset disabled={!canEdit || busy}>
                      <legend>Assigned items</legend>
                      {data.items.map((item) => (
                        <label className="wardrobe-route-option" key={item.id}>
                          <input type="checkbox" checked={checked.includes(item.id)} onChange={() => setSelected(
                            checked.includes(item.id) ? checked.filter((id) => id !== item.id) : [...checked, item.id],
                          )} /> {item.name}
                        </label>
                      ))}
                      {canEdit && <button type="submit" className="button button-outline">Save assignment</button>}
                    </fieldset>
                  </form>
                )}
                <h3>Outfits</h3>
                {data.outfits.filter((outfit) => outfit.sceneId === sceneId).map((outfit) => (
                  <div key={outfit.id}>
                    <strong>{outfit.name}</strong>: {outfit.wardrobeIds.map((id) => data.items.find((item) => item.id === id)?.name ?? 'Unknown item').join(', ')}
                    {canEdit && <button type="button" className="button button-outline" disabled={busy} onClick={() => void run(
                      () => apiRequest(`/api/wardrobe-outfits?id=${encodeURIComponent(outfit.id)}`, { method: 'DELETE' }),
                    )}>Ungroup</button>}
                  </div>
                ))}
                {canEdit && (
                  <form className="auth-form" onSubmit={createOutfit}>
                    <label>Outfit name<input required maxLength={200} value={outfitName} onChange={(event) => setOutfitName(event.target.value)} /></label>
                    <fieldset disabled={busy}><legend>Outfit items</legend>
                      {data.items.map((item) => (
                        <label className="wardrobe-route-option" key={item.id}>
                          <input type="checkbox" checked={outfitItems.includes(item.id)} onChange={() => setOutfitItems(
                            outfitItems.includes(item.id) ? outfitItems.filter((id) => id !== item.id) : [...outfitItems, item.id],
                          )} /> {item.name}
                        </label>
                      ))}
                    </fieldset>
                    <button className="auth-submit" type="submit" disabled={busy || !outfitName.trim() || outfitItems.length < 2}>Create outfit</button>
                  </form>
                )}
              </>
            )}
          </>
        )}
      </section>
    </main>
  )
}
