import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../lib/api'
import { wardrobePath } from '../lib/routes'
import { useCharacters, useRefreshWardrobe, useWardrobe } from '../hooks/queries'
import { useWorkspaceStore } from '../stores/workspace'
import type { CharacterRecord, SceneRecord, ScriptRecord, WardrobeData, WardrobeItem } from '../types/script'

function useSceneWardrobe(scriptId: string, sceneId: string, characterId: string) {
  const wardrobe = useWardrobe(scriptId)
  const ids = (wardrobe.data?.assignments ?? [])
    .filter((assignment) => assignment.sceneId === sceneId && assignment.characterId === characterId)
    .map((assignment) => assignment.wardrobeId)
  const items = (wardrobe.data?.items ?? []).filter((item) => ids.includes(item.id))
  return { ids, items, isLoading: wardrobe.isPending }
}

export function WardrobePickerModal({
  script,
  scene,
  character,
  onClose,
}: {
  script: ScriptRecord
  scene: SceneRecord
  character: CharacterRecord
  onClose: () => void
}) {
  const wardrobe = useWardrobe(script.id)
  const refreshWardrobe = useRefreshWardrobe(script.id)
  const current = useSceneWardrobe(script.id, scene.id, character.id)
  const [selected, setSelected] = useState<string[] | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState('')
  const checkedIds = selected ?? current.ids
  const items = wardrobe.data?.items ?? []

  const [search, setSearch] = useState('')
  const [isListOpen, setIsListOpen] = useState(false)
  const selectedItems = checkedIds.flatMap((id) => items.find((item) => item.id === id) ?? [])
  const suggestions = items.filter((item) =>
    !checkedIds.includes(item.id) && item.name.toLowerCase().includes(search.trim().toLowerCase()))
  const choose = (id: string) => {
    setSelected([...checkedIds, id])
    setSearch('')
  }

  const run = async (action: () => Promise<void>, fallback: string) => {
    setIsBusy(true)
    setError('')
    try {
      await action()
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : fallback)
    } finally {
      setIsBusy(false)
    }
  }

  const uploadImage = async (id: string, file: File) => {
    await apiRequest<WardrobeItem>(`/api/wardrobe/${encodeURIComponent(id)}/image`, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
    })
  }

  const createItem = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    if (!name.trim()) return
    void run(async () => {
      const created = await apiRequest<WardrobeItem>('/api/wardrobe', {
        method: 'POST',
        body: JSON.stringify({ scriptId: script.id, name: name.trim(), description: description.trim() }),
      })
      setSelected([...checkedIds, created.id])
      setName('')
      setDescription('')
      form.reset()
      try {
        if (imageFile) await uploadImage(created.id, imageFile)
      } finally {
        setImageFile(null)
        await refreshWardrobe()
      }
    }, 'Wardrobe could not be created.')
  }

  const save = () =>
    run(async () => {
      await apiRequest(
        `/api/scene-wardrobe?sceneId=${encodeURIComponent(scene.id)}&characterId=${encodeURIComponent(character.id)}`,
        { method: 'PUT', body: JSON.stringify({ wardrobeIds: checkedIds }) },
      )
      await refreshWardrobe()
      onClose()
    }, 'Wardrobe could not be saved.')

  return (
    <div
      className="project-modal-backdrop character-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isBusy) onClose()
      }}
    >
      <section className="project-modal wardrobe-modal" role="dialog" aria-modal="true" aria-labelledby="wardrobe-modal-title">
        <div className="project-modal-heading">
          <div>
            <span className="project-modal-kicker">WARDROBE · {script.title.toUpperCase()}</span>
            <h2 id="wardrobe-modal-title">Wardrobe for {character.name}</h2>
            <p className="character-modal-subtitle">Choose what {character.name} wears in {scene.title}.</p>
          </div>
          <button type="button" className="project-modal-close" aria-label="Close wardrobe" onClick={onClose}>×</button>
        </div>
        <div className="wardrobe-modal-content">
          {error && <p className="project-modal-error" role="alert">{error}</p>}
          {wardrobe.isPending ? <p className="character-empty">Loading wardrobe…</p> : items.length === 0 ? (
            <p className="character-empty">No wardrobe in this project yet. Add the first costume below.</p>
          ) : (
            <div className="wardrobe-autocomplete">
              {selectedItems.length > 0 && (
                <div className="wardrobe-chips">
                  {selectedItems.map((item) => (
                    <span className="wardrobe-chip" key={item.id}>
                      {item.name}
                      <button
                        type="button"
                        className="wardrobe-chip-remove"
                        aria-label={`Remove ${item.name}`}
                        disabled={isBusy}
                        onClick={() => setSelected(checkedIds.filter((id) => id !== item.id))}
                      >×</button>
                    </span>
                  ))}
                </div>
              )}
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setIsListOpen(true)
                }}
                onFocus={() => setIsListOpen(true)}
                onBlur={() => setIsListOpen(false)}
                placeholder="Search and select wardrobe…"
                aria-label="Search wardrobe"
                role="combobox"
                aria-expanded={isListOpen}
                disabled={isBusy}
              />
              {isListOpen && (
                <ul className="wardrobe-suggestions" role="listbox" aria-multiselectable="true">
                  {suggestions.length === 0 ? (
                    <li className="wardrobe-suggestion-empty">No matching wardrobe</li>
                  ) : suggestions.map((item) => (
                    <li
                      key={item.id}
                      role="option"
                      aria-selected={false}
                      onMouseDown={(event) => {
                        event.preventDefault()
                        choose(item.id)
                      }}
                    >
                      <strong>{item.name}</strong>
                      {item.description && <small>{item.description}</small>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <form className="wardrobe-create-form" onSubmit={createItem}>
            <strong>Add new wardrobe</strong>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Name, e.g. Black tactical jacket"
              aria-label="Wardrobe name"
              maxLength={200}
            />
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Description (optional)"
              aria-label="Wardrobe description"
            />
            <label className="wardrobe-file-field">
              <span>Reference image (optional)</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label="Wardrobe reference image"
                onChange={(event) => setImageFile(event.target.files?.[0] ?? null)}
              />
            </label>
            <button type="submit" className="button button-outline" disabled={isBusy || !name.trim()}>Add to project</button>
          </form>
        </div>
        <div className="wardrobe-modal-actions">
          <button type="button" className="button button-outline" onClick={onClose} disabled={isBusy}>Cancel</button>
          <button type="button" className="button button-primary" onClick={() => void save()} disabled={isBusy}>
            Save wardrobe
          </button>
        </div>
      </section>
    </div>
  )
}

function WardrobeChips({ items, onOpen }: { items: WardrobeItem[]; onOpen?: () => void }) {
  return (
    <div className="wardrobe-chips">
      {items.map((item) => (
        onOpen
          ? <button type="button" className="wardrobe-chip wardrobe-chip-link" key={item.id} onClick={onOpen}>{item.name}</button>
          : <span className="wardrobe-chip" key={item.id}>{item.name}</span>
      ))}
    </div>
  )
}

export function CharacterSceneWardrobe({
  script,
  scene,
  character,
  onOpenWardrobe,
  canEdit = true,
}: {
  script: ScriptRecord
  scene: SceneRecord
  character: CharacterRecord
  onOpenWardrobe: () => void
  canEdit?: boolean
}) {
  const { items, isLoading } = useSceneWardrobe(script.id, scene.id, character.id)
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  if (isLoading) return null

  return (
    <div className="character-wardrobe">
      <span>WEARING IN THIS SCENE</span>
      {items.length > 0 ? (
        <>
          <WardrobeChips items={items} onOpen={onOpenWardrobe} />
          {canEdit && <button type="button" className="breadcrumb-link" onClick={() => setIsPickerOpen(true)}>Change wardrobe</button>}
        </>
      ) : (
        canEdit ? <button type="button" className="button button-outline wardrobe-add" onClick={() => setIsPickerOpen(true)}>
          Add wardrobe
        </button> : <span>No wardrobe assigned.</span>
      )}
      {isPickerOpen && (
        <WardrobePickerModal script={script} scene={scene} character={character} onClose={() => setIsPickerOpen(false)} />
      )}
    </div>
  )
}

export function getSceneWardrobeIds(data: WardrobeData | undefined, sceneId: string) {
  return new Set(
    (data?.assignments ?? []).filter((assignment) => assignment.sceneId === sceneId).map((assignment) => assignment.wardrobeId),
  )
}

function AddWardrobeModal({ script, onClose }: { script: ScriptRecord; onClose: () => void }) {
  const refreshWardrobe = useRefreshWardrobe(script.id)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim()) return
    setIsBusy(true)
    setError('')
    try {
      const created = await apiRequest<WardrobeItem>('/api/wardrobe', {
        method: 'POST',
        body: JSON.stringify({
          scriptId: script.id,
          name: name.trim(),
          description: description.trim(),
        }),
      })
      try {
        if (imageFile) {
          await apiRequest<WardrobeItem>(`/api/wardrobe/${encodeURIComponent(created.id)}/image`, {
            method: 'PUT',
            headers: { 'Content-Type': imageFile.type },
            body: imageFile,
          })
        }
      } finally {
        await refreshWardrobe()
      }
      onClose()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Wardrobe could not be created.')
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <div
      className="project-modal-backdrop character-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isBusy) onClose()
      }}
    >
      <section className="project-modal wardrobe-modal" role="dialog" aria-modal="true" aria-labelledby="add-wardrobe-title">
        <div className="project-modal-heading">
          <div>
            <span className="project-modal-kicker">WARDROBE · {script.title.toUpperCase()}</span>
            <h2 id="add-wardrobe-title">Add wardrobe</h2>
            <p className="character-modal-subtitle">Added to the whole project. Assign it to a character to use it in a scene.</p>
          </div>
          <button type="button" className="project-modal-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <form className="wardrobe-create-form wardrobe-modal-content" onSubmit={(event) => void submit(event)}>
          {error && <p className="project-modal-error" role="alert">{error}</p>}
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name, e.g. Black tactical jacket"
            aria-label="Wardrobe name"
            maxLength={200}
            autoFocus
          />
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Description (optional)"
            aria-label="Wardrobe description"
          />
          <label className="wardrobe-file-field">
            <span>Reference image (optional)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Wardrobe reference image"
              onChange={(event) => setImageFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <div className="wardrobe-modal-actions">
            <button type="button" className="button button-outline" onClick={onClose} disabled={isBusy}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={isBusy || !name.trim()}>Add wardrobe</button>
          </div>
        </form>
      </section>
    </div>
  )
}

function GroupWardrobeModal({
  script,
  scene,
  items,
  onClose,
}: {
  script: ScriptRecord
  scene: SceneRecord
  items: WardrobeItem[]
  onClose: () => void
}) {
  const refreshWardrobe = useRefreshWardrobe(script.id)
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setIsBusy(true)
    setError('')
    try {
      await apiRequest('/api/wardrobe-outfits', {
        method: 'POST',
        body: JSON.stringify({ sceneId: scene.id, name: name.trim(), wardrobeIds: selected }),
      })
      await refreshWardrobe()
      onClose()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Outfit could not be created.')
      setIsBusy(false)
    }
  }

  return (
    <div
      className="project-modal-backdrop character-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isBusy) onClose()
      }}
    >
      <section className="project-modal wardrobe-modal" role="dialog" aria-modal="true" aria-labelledby="group-wardrobe-title">
        <div className="project-modal-heading">
          <div>
            <span className="project-modal-kicker">WARDROBE · {script.title.toUpperCase()}</span>
            <h2 id="group-wardrobe-title">Group wardrobe</h2>
            <p className="character-modal-subtitle">Combine items worn together in {scene.title}.</p>
          </div>
          <button type="button" className="project-modal-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <form className="wardrobe-create-form wardrobe-modal-content" onSubmit={(event) => void submit(event)}>
          {error && <p className="project-modal-error" role="alert">{error}</p>}
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Outfit name, e.g. Night patrol"
            aria-label="Outfit name"
            maxLength={200}
            autoFocus
          />
          <ul className="wardrobe-list">
            {items.map((item) => (
              <li key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.includes(item.id)}
                    onChange={() => setSelected(selected.includes(item.id)
                      ? selected.filter((id) => id !== item.id)
                      : [...selected, item.id])}
                  />
                  <span><strong>{item.name}</strong></span>
                </label>
              </li>
            ))}
          </ul>
          <div className="wardrobe-modal-actions">
            <button type="button" className="button button-outline" onClick={onClose} disabled={isBusy}>Cancel</button>
            <button
              type="submit"
              className="button button-primary"
              disabled={isBusy || !name.trim() || selected.length < 2}
            >
              Create outfit
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function WardrobeCard({ item }: { item: WardrobeItem }) {
  return (
    <li className="wardrobe-card">
      {item.imageUrl
        ? <img src={item.imageUrl} alt={`Reference for ${item.name}`} />
        : <div className="wardrobe-card-placeholder">No reference image</div>}
      <strong>{item.name}</strong>
      {item.description && <small>{item.description}</small>}
    </li>
  )
}

export function WardrobePage({ script, readOnly = false }: { script: ScriptRecord; readOnly?: boolean }) {
  const wardrobe = useWardrobe(script.id)
  const refreshWardrobe = useRefreshWardrobe(script.id)
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [isGroupOpen, setIsGroupOpen] = useState(false)
  const selectedSceneId = useWorkspaceStore((state) => state.selectedId)
  const setSelectedId = useWorkspaceStore((state) => state.setSelectedId)
  const selectedScene = script.acts.flatMap((act) => act.scenes).find((scene) => scene.id === selectedSceneId)
  const error = wardrobe.error?.message ?? ''
  const allItems = wardrobe.data?.items ?? []
  const sceneIds = getSceneWardrobeIds(wardrobe.data, selectedSceneId)
  const sceneItems = selectedScene ? allItems.filter((item) => sceneIds.has(item.id)) : allItems
  const outfits = selectedScene
    ? (wardrobe.data?.outfits ?? []).filter((outfit) => outfit.sceneId === selectedScene.id)
    : []
  const groupedIds = new Set(outfits.flatMap((outfit) => outfit.wardrobeIds))
  const itemsById = new Map(allItems.map((item) => [item.id, item]))
  const characters = useCharacters(script.id).data ?? []
  const characterGroups = selectedScene
    ? characters.flatMap((character) => {
      const groupItems = (wardrobe.data?.assignments ?? [])
        .filter((a) => a.sceneId === selectedScene.id && a.characterId === character.id && !groupedIds.has(a.wardrobeId))
        .flatMap((a) => itemsById.get(a.wardrobeId) ?? [])
      return groupItems.length > 0 ? [{ character, items: groupItems }] : []
    })
    : []
  const characterGroupedIds = new Set(characterGroups.flatMap((group) => group.items.map((item) => item.id)))
  const items = sceneItems.filter((item) => !groupedIds.has(item.id) && !characterGroupedIds.has(item.id))
  const groupable = sceneItems.filter((item) => !groupedIds.has(item.id))

  const deleteOutfit = (id: string) => {
    void apiRequest<void>(`/api/wardrobe-outfits?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      .then(refreshWardrobe)
  }

  return (
    <section className="character-page" aria-labelledby="wardrobe-page-title">
      <header className="character-page-heading">
        <div>
          <span className="project-modal-kicker">{script.projectType.toUpperCase()}</span>
          <h2 id="wardrobe-page-title">Wardrobe</h2>
          <p>
            {selectedScene
              ? `Wardrobe for ${selectedScene.title}.`
              : `Wardrobe for ${script.title}.`}
          </p>
          {selectedScene && (
            <p className="character-modal-subtitle">
              Showing wardrobe for {selectedScene.title}.{' '}
              <button type="button" className="breadcrumb-link" onClick={() => setSelectedId('')}>Show all scenes</button>
            </p>
          )}
        </div>
        <div className="wardrobe-header-actions">
          <Link className="button button-outline" to={wardrobePath(script.id)} target="_blank" rel="noopener noreferrer">Open wardrobe workspace in a new tab</Link>
          {!readOnly && selectedScene && (
            <button
              type="button"
              className="button button-outline"
              disabled={groupable.length < 2}
              onClick={() => setIsGroupOpen(true)}
            >
              Group items
            </button>
          )}
          {!readOnly && <button type="button" className="button button-primary" onClick={() => setIsAddOpen(true)}>
            Add wardrobe
          </button>}
        </div>
      </header>
      {!readOnly && isAddOpen && <AddWardrobeModal script={script} onClose={() => setIsAddOpen(false)} />}
      {!readOnly && isGroupOpen && selectedScene && (
        <GroupWardrobeModal script={script} scene={selectedScene} items={groupable} onClose={() => setIsGroupOpen(false)} />
      )}
      {error && <p className="project-modal-error" role="alert">{error}</p>}
      {wardrobe.isPending ? <p className="character-empty">Loading wardrobe…</p> : (
        <section className="wardrobe-scene">
          {outfits.map((outfit) => (
            <div className="wardrobe-outfit" key={outfit.id}>
              <div className="wardrobe-outfit-heading">
                <h3>{outfit.name}</h3>
                {!readOnly && <button type="button" className="breadcrumb-link" onClick={() => deleteOutfit(outfit.id)}>Ungroup</button>}
              </div>
              <ul className="wardrobe-cards">
                {outfit.wardrobeIds.flatMap((id) => itemsById.get(id) ?? []).map((item) => (
                  <WardrobeCard item={item} key={item.id} />
                ))}
              </ul>
            </div>
          ))}
          {characterGroups.map((group) => (
            <div className="wardrobe-outfit" key={group.character.id}>
              <div className="wardrobe-outfit-heading">
                <h3>{group.character.name} wardrobe</h3>
              </div>
              <ul className="wardrobe-cards">
                {group.items.map((item) => <WardrobeCard item={item} key={item.id} />)}
              </ul>
            </div>
          ))}
          {items.length > 0 ? (
            <ul className="wardrobe-cards">
              {items.map((item) => <WardrobeCard item={item} key={item.id} />)}
            </ul>
          ) : outfits.length === 0 && characterGroups.length === 0 && (
            <p className="character-empty">
              {selectedScene
                ? 'No wardrobe is assigned to a character in this scene yet.'
                : readOnly ? 'No wardrobe yet.' : 'No wardrobe yet. Use Add wardrobe to create one.'}
            </p>
          )}
        </section>
      )}
    </section>
  )
}
