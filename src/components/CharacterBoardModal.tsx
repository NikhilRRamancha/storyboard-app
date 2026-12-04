import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apiRequest } from '../lib/api'
import { characterMatchesCue, getSceneCharacters } from '../lib/sceneCharacters'
import { CharacterSceneWardrobe } from './WardrobeViews'
import { Icon } from './StoryboardPrimitives'
import { characterKeys, scriptKeys, useCharacters, useRefreshCharacters, useRefreshWardrobe } from '../hooks/queries'
import { useWorkspaceStore } from '../stores/workspace'
import type { CharacterCategory, CharacterRecord, EpisodeRecord, SceneRecord, ScriptRecord } from '../types/script'

const characterCategories: { value: CharacterCategory; title: string }[] = [
  { value: 'main', title: 'Main characters' },
  { value: 'supporting', title: 'Supporting characters' },
  { value: 'background', title: 'Background characters' },
]

function formatEpisodeLabel(episode: EpisodeRecord) {
  return episode.subtitle ? `${episode.title} — ${episode.subtitle}` : episode.title
}

function getCharacterScopeLabel(script: ScriptRecord, character: CharacterRecord) {
  if (script.projectType !== 'drama') return 'Project character'
  if (!character.episodeId) return 'Linked to drama · All episodes'
  const episode = script.episodes.find((item) => item.id === character.episodeId)
  return episode ? formatEpisodeLabel(episode) : 'Episode character'
}

function buildCharacterGroups(
  script: ScriptRecord,
  characters: CharacterRecord[],
  episodeId?: string,
): { title: string; characters: CharacterRecord[]; emptyText: string }[] {
  if (script.projectType === 'drama' && episodeId) {
    return [
      {
        title: 'SHARED ACROSS EPISODES',
        characters: characters.filter((character) => character.episodeId === null),
        emptyText: 'No drama-wide characters yet.',
      },
      {
        title: 'THIS EPISODE',
        characters: characters.filter((character) => character.episodeId === episodeId),
        emptyText: 'No characters linked only to this episode yet.',
      },
    ]
  }

  if (script.projectType === 'drama') {
    const orderedEpisodes = [...script.episodes].sort((left, right) => left.position - right.position)
    const episodeIds = new Set(orderedEpisodes.map((episode) => episode.id))
    const groups = [
      {
        title: 'LINKED TO DRAMA · ALL EPISODES',
        characters: characters.filter((character) => character.episodeId === null),
        emptyText: 'No drama-wide characters yet.',
      },
      ...orderedEpisodes.map((episode) => ({
        title: `${episode.title.toUpperCase()}${episode.subtitle ? ` · ${episode.subtitle.toUpperCase()}` : ''}`,
        characters: characters.filter((character) => character.episodeId === episode.id),
        emptyText: `No characters linked only to ${episode.title}.`,
      })),
    ]
    const otherEpisodeCharacters = characters.filter(
      (character) => character.episodeId !== null && !episodeIds.has(character.episodeId),
    )
    if (otherEpisodeCharacters.length > 0) {
      groups.push({
        title: 'OTHER EPISODES',
        characters: otherEpisodeCharacters,
        emptyText: 'No characters linked to other episodes.',
      })
    }
    return groups
  }

  return [
    {
      title: 'CHARACTERS',
      characters,
      emptyText: 'No characters yet.',
    },
  ]
}

function CharacterCategorySelect({
  character,
  readOnly = false,
}: {
  character: CharacterRecord
  readOnly?: boolean
}) {
  const refreshCharacters = useRefreshCharacters(character.scriptId)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')

  const updateCategory = async (category: CharacterCategory) => {
    if (category === character.category || isSaving) return
    setIsSaving(true)
    setError('')
    try {
      await apiRequest<CharacterRecord>(`/api/characters/${character.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ category }),
      })
      await refreshCharacters()
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Character category could not be updated.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <label className="character-category-control">
      <span>CATEGORY</span>
      <select
        aria-label={`Category for ${character.name}`}
        value={character.category}
        disabled={isSaving || readOnly}
        onChange={(event) => {
          const category = characterCategories.find((item) => item.value === event.target.value)
          if (category) void updateCategory(category.value)
        }}
      >
        {characterCategories.map((category) => <option value={category.value} key={category.value}>{category.title}</option>)}
      </select>
      {error && <small role="alert">{error}</small>}
    </label>
  )
}

function CharacterDeleteButton({ character, script }: { character: CharacterRecord; script: ScriptRecord }) {
  const queryClient = useQueryClient()
  const [isDeleting, setIsDeleting] = useState(false)
  const [isConfirming, setIsConfirming] = useState(false)
  const [error, setError] = useState('')
  const dialogueCount = script.acts.flatMap((act) => act.scenes)
    .reduce((total, scene) => total + (scene.dialogueCues ?? []).filter((cue) => characterMatchesCue(character, cue)).length, 0)

  const remove = async () => {
    if (isDeleting) return
    setIsDeleting(true)
    setError('')
    try {
      await apiRequest<void>(`/api/characters/${character.id}`, { method: 'DELETE' })
      queryClient.setQueriesData<ScriptRecord>({ queryKey: scriptKeys.details(character.scriptId) }, (current) => current && {
        ...current,
        acts: current.acts.map((act) => ({
          ...act,
          scenes: act.scenes.map((scene) => ({
            ...scene,
            characterIds: scene.characterIds?.filter((id) => id !== character.id),
            dialogueCues: scene.dialogueCues.filter((cue) => !characterMatchesCue(character, cue)),
          })),
        })),
      })
      await queryClient.invalidateQueries({ queryKey: characterKeys.project(character.scriptId) })
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Character could not be deleted.')
      setIsDeleting(false)
    }
  }

  const close = () => { if (!isDeleting) { setIsConfirming(false); setError('') } }

  return (
    <>
      <button
        type="button"
        className="character-delete"
        disabled={isDeleting}
        onClick={() => { if (dialogueCount > 0) setIsConfirming(true); else void remove() }}
        aria-label={`Delete ${character.name}`}
        title="Delete character"
      >
        <Icon name="trash" size={14} />
      </button>
      {error && !isConfirming && <small className="character-delete-error" role="alert">{error}</small>}
      {isConfirming && (
        <div
          className="project-modal-backdrop"
          onKeyDown={(event) => { if (event.key === 'Escape') close() }}
          onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}
        >
          <section className="project-modal confirm-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-delete-title" aria-describedby="confirm-delete-text">
            <div className="project-modal-heading">
              <div>
                <h2 id="confirm-delete-title">Confirm Delete?</h2>
              </div>
              <button type="button" className="project-modal-close" aria-label="Close" onClick={close} disabled={isDeleting}>×</button>
            </div>
            <p id="confirm-delete-text" className="confirm-delete-text">
              {character.name} has {dialogueCount} dialogue {dialogueCount === 1 ? 'line' : 'lines'}. Deleting this character will also delete all of their dialogue.
            </p>
            {error && <p className="project-modal-error" role="alert">{error}</p>}
            <div className="project-modal-actions">
              <button type="button" className="button button-outline" onClick={close} disabled={isDeleting} autoFocus>Cancel</button>
              <button type="button" className="button button-primary" onClick={() => void remove()} disabled={isDeleting}>
                {isDeleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}

function CharacterScopeSelect({
  script,
  episodeId,
  character,
  readOnly = false,
}: {
  script: ScriptRecord
  episodeId?: string
  character: CharacterRecord
  readOnly?: boolean
}) {
  const refreshCharacters = useRefreshCharacters(character.scriptId)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const orderedEpisodes = [...script.episodes].sort((left, right) => left.position - right.position)
  const currentEpisode = episodeId ? orderedEpisodes.find((item) => item.id === episodeId) : undefined
  const scopeOptions = episodeId
    ? [
        { value: '', label: 'Linked to drama (all episodes)' },
        { value: episodeId, label: currentEpisode ? `This episode (${formatEpisodeLabel(currentEpisode)})` : 'This episode' },
      ]
    : [
        { value: '', label: 'Linked to drama (all episodes)' },
        ...orderedEpisodes.map((episode) => ({ value: episode.id, label: formatEpisodeLabel(episode) })),
      ]

  const updateScope = async (nextEpisodeId: string) => {
    const normalizedNext = nextEpisodeId || null
    if (normalizedNext === character.episodeId || isSaving) return
    setIsSaving(true)
    setError('')
    try {
      await apiRequest<CharacterRecord>(`/api/characters/${character.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ episodeId: normalizedNext }),
      })
      await refreshCharacters()
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Character link could not be updated.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <label className="character-category-control">
      <span>LINK TO</span>
      <select
        aria-label={`Scope for ${character.name}`}
        value={character.episodeId ?? ''}
        disabled={isSaving || readOnly}
        onChange={(event) => void updateScope(event.target.value)}
      >
        {scopeOptions.map((option) => (
          <option value={option.value} key={option.value || 'drama'}>
            {option.label}
          </option>
        ))}
      </select>
      {error && <small role="alert">{error}</small>}
    </label>
  )
}

function CharacterCategorySections({
  characters,
  emptyText,
  compactEmpty = false,
  renderCharacter,
}: {
  characters: CharacterRecord[]
  emptyText: string
  compactEmpty?: boolean
  renderCharacter: (character: CharacterRecord) => ReactNode
}) {
  if (compactEmpty && characters.length === 0) {
    return <p className="character-empty">{emptyText}</p>
  }

  const sections = compactEmpty
    ? characterCategories.filter((category) => characters.some((character) => character.category === category.value))
    : characterCategories

  return (
    <div className="character-category-sections">
      {sections.map((category) => {
        const categoryCharacters = characters.filter((character) => character.category === category.value)
        return (
          <section className="character-category-section" key={category.value}>
            <h4>{category.title}<span>{categoryCharacters.length}</span></h4>
            {categoryCharacters.length > 0
              ? <div className="character-grid">{categoryCharacters.map(renderCharacter)}</div>
              : <p className="character-empty">No {category.title.toLowerCase()} yet.</p>}
          </section>
        )
      })}
    </div>
  )
}

type CharacterBoardModalProps = {
  variant?: 'modal' | 'drawer'
  script: ScriptRecord
  episodeId?: string
  scene?: SceneRecord
  readOnly?: boolean
  onClose: () => void
  onSceneCharactersChange: (sceneId: string, characterIds: string[]) => void
}

type AssetType = 'photo' | 'voice'

type CharacterListPageProps = {
  script: ScriptRecord
  episodeId?: string
  onOpenWardrobe: () => void
  readOnly?: boolean
  canEditWardrobe?: boolean
}

export function CharacterListPage({
  script,
  episodeId,
  onOpenWardrobe,
  readOnly = false,
  canEditWardrobe = true,
}: CharacterListPageProps) {
  const charactersQuery = useCharacters(script.id, episodeId)
  const selectedSceneId = useWorkspaceStore((state) => state.selectedId)
  const clearSelectedScene = useWorkspaceStore((state) => state.setSelectedId)
  const selectedScene = script.acts.flatMap((act) => act.scenes).find((scene) => scene.id === selectedSceneId)
  const allCharacters = charactersQuery.data ?? []
  const characters = selectedScene ? getSceneCharacters(selectedScene, allCharacters) : allCharacters
  const isLoading = charactersQuery.isPending
  const loadError = charactersQuery.error?.message ?? ''
  const isDramaEpisode = script.projectType === 'drama' && Boolean(episodeId)
  const isDramaBoard = script.projectType === 'drama' && !episodeId
  const groups = buildCharacterGroups(script, characters, episodeId)

  const renderCharacter = (character: CharacterRecord) => (
    <article className="character-card" key={character.id}>
      <div className="character-card-heading">
        <div className="character-avatar">
          {character.photoUrl
            ? <img src={character.photoUrl} alt={`Portrait of ${character.name}`} />
            : <span>{character.name.slice(0, 1).toUpperCase()}</span>}
        </div>
        <div className="character-card-title">
          <strong>{character.name}</strong>
          <span>{getCharacterScopeLabel(script, character)}</span>
        </div>
      </div>
      <CharacterCategorySelect character={character} readOnly={readOnly} />
      {script.projectType === 'drama' && (
        <CharacterScopeSelect
          script={script}
          episodeId={episodeId}
          character={character}
          readOnly={readOnly}
        />
      )}
      {character.aliases.length > 0 && (
        <div className="character-aliases">
          <span>ALSO CALLED</span>
          <div>{character.aliases.map((alias) => <span className="character-alias-chip" key={alias}>{alias}</span>)}</div>
        </div>
      )}
      {(character.gender || character.age || character.description || character.height || character.build || character.mannerisms) && (
        <dl className="character-details">
          {character.gender && <div><dt>GENDER</dt><dd>{character.gender}</dd></div>}
          {character.age && <div><dt>AGE</dt><dd>{character.age}</dd></div>}
          {character.description && <div><dt>ABOUT</dt><dd>{character.description}</dd></div>}
          {character.height && <div><dt>HEIGHT</dt><dd>{character.height}</dd></div>}
          {character.build && <div><dt>BUILD</dt><dd>{character.build}</dd></div>}
          {character.mannerisms && <div><dt>MANNERISMS</dt><dd>{character.mannerisms}</dd></div>}
        </dl>
      )}
      {selectedScene && (
        <CharacterSceneWardrobe script={script} scene={selectedScene} character={character} onOpenWardrobe={onOpenWardrobe} canEdit={canEditWardrobe} />
      )}
      {character.voiceUrl && (
        <div className="character-voice">
          <span>SAMPLE VOICE</span>
          <audio controls preload="none" src={character.voiceUrl}>Audio playback is not supported.</audio>
        </div>
      )}
      {!readOnly && <CharacterDeleteButton character={character} script={script} />}
    </article>
  )

  return (
    <section className="character-page" aria-labelledby="character-page-title">
      <header className="character-page-heading">
        <div>
          <span className="project-modal-kicker">{script.projectType === 'drama' ? 'DRAMA BOARD' : script.projectType.toUpperCase()}</span>
          <h2 id="character-page-title">{isDramaEpisode ? 'Episode characters' : script.projectType === 'drama' ? 'Drama characters' : 'Characters'}</h2>
          <p>{isDramaEpisode
            ? 'Shared drama characters and characters created for this episode.'
            : script.projectType === 'drama' ? 'Characters linked to the drama or individual episodes.' : `Characters in ${script.title}.`}</p>
          {selectedScene && (
            <p className="character-modal-subtitle">
              Showing characters in {selectedScene.title}.{' '}
              <button type="button" className="breadcrumb-link" onClick={() => clearSelectedScene('')}>Show all characters</button>
            </p>
          )}
        </div>
      </header>
      {loadError && <p className="project-modal-error" role="alert">{loadError}</p>}
      {isLoading ? <p className="character-empty">Loading characters…</p> : characters.length === 0 ? (
        <div className="character-page-empty">
          <strong>{selectedScene ? 'No characters in this scene' : 'No characters yet'}</strong>
          <span>
            {selectedScene
              ? 'Link characters to this scene or add dialogue for them.'
              : 'Use Add character to create the first character for this board.'}
          </span>
        </div>
      ) : (
        <div className="character-groups">
          {groups.map((group) => (
            <section className="character-group" key={group.title}>
              <div className="character-group-heading">
                <h3>{group.title}</h3>
                <span>{group.characters.length}</span>
              </div>
              <CharacterCategorySections
                characters={group.characters}
                emptyText={group.emptyText}
                compactEmpty={isDramaBoard}
                renderCharacter={renderCharacter}
              />
            </section>
          ))}
        </div>
      )}
    </section>
  )
}

export function CharacterBoardModal({
  variant = 'modal',
  script,
  episodeId,
  scene,
  readOnly = false,
  onClose,
  onSceneCharactersChange,
}: CharacterBoardModalProps) {
  const charactersQuery = useCharacters(script.id, episodeId)
  const characters = charactersQuery.data ?? []
  const isLoading = charactersQuery.isPending
  const loadError = charactersQuery.error?.message ?? ''
  const refreshCharacters = useRefreshCharacters(script.id)
  const refreshWardrobe = useRefreshWardrobe(script.id)
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>(scene?.characterIds ?? [])
  const [name, setName] = useState('')
  const [category, setCategory] = useState<CharacterCategory>('supporting')
  const [targetEpisodeId, setTargetEpisodeId] = useState(episodeId ?? '')
  const [isCreateFormOpen, setIsCreateFormOpen] = useState(true)
  const [aliases, setAliases] = useState<string[]>([])
  const [aliasDraft, setAliasDraft] = useState('')
  const [description, setDescription] = useState('')
  const [gender, setGender] = useState('')
  const [age, setAge] = useState('')
  const [height, setHeight] = useState('')
  const [build, setBuild] = useState('')
  const [mannerisms, setMannerisms] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [voice, setVoice] = useState<File | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [isSavingSelection, setIsSavingSelection] = useState(false)
  const [uploading, setUploading] = useState<Set<string>>(new Set())
  const [createError, setCreateError] = useState('')
  const [selectionError, setSelectionError] = useState('')
  const createForm = useRef<HTMLFormElement>(null)

  const uploadAsset = async (characterId: string, type: AssetType, file: File) => {
    const uploadKey = `${characterId}:${type}`
    setUploading((current) => new Set(current).add(uploadKey))
    try {
      await apiRequest<CharacterRecord>(
        `/api/characters/${characterId}/assets?type=${type}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': file.type },
          body: file,
        },
      )
      await refreshCharacters()
    } finally {
      setUploading((current) => {
        const next = new Set(current)
        next.delete(uploadKey)
        return next
      })
    }
  }

  const createCharacter = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim() || isCreating) return
    const pendingAlias = aliasDraft.trim()
    const submittedAliases = pendingAlias ? [...aliases, pendingAlias] : aliases
    if (submittedAliases.length > 50) {
      setCreateError('You can add up to 50 alias names.')
      return
    }
    if (new Set(submittedAliases.map((alias) => alias.toLocaleLowerCase())).size !== submittedAliases.length) {
      setCreateError('Alias names must be unique.')
      return
    }
    setIsCreating(true)
    setCreateError('')
    try {
      const created = await apiRequest<CharacterRecord>('/api/characters', {
        method: 'POST',
        body: JSON.stringify({
          scriptId: script.id,
          ...(targetEpisodeId ? { episodeId: targetEpisodeId } : {}),
          name: name.trim(),
          category,
          aliases: submittedAliases,
          gender: gender.trim(),
          age: age.trim(),
          description: description.trim(),
          height: height.trim(),
          build: build.trim(),
          mannerisms: mannerisms.trim(),
        }),
      })
      await refreshCharacters()
      setName('')
      setCategory('supporting')
      setTargetEpisodeId(episodeId ?? '')
      setAliases([])
      setAliasDraft('')
      setDescription('')
      setGender('')
      setAge('')
      setHeight('')
      setBuild('')
      setMannerisms('')
      const uploads: [AssetType, File | null][] = [['photo', photo], ['voice', voice]]
      setPhoto(null)
      setVoice(null)
      createForm.current?.reset()
      const uploadErrors: string[] = []
      for (const [type, file] of uploads) {
        if (!file) continue
        try {
          await uploadAsset(created.id, type, file)
        } catch (error) {
          uploadErrors.push(`${type}: ${error instanceof Error ? error.message : 'upload failed'}`)
        }
      }
      if (uploadErrors.length > 0) {
        setCreateError(`Character added, but ${uploadErrors.join(' and ')}.`)
      }
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Character could not be added.')
    } finally {
      setIsCreating(false)
    }
  }

  const chooseAsset = (characterId: string, type: AssetType, file: File | undefined) => {
    if (!file) return
    setSelectionError('')
    void uploadAsset(characterId, type, file).catch((error: unknown) => {
      setSelectionError(error instanceof Error ? error.message : `The ${type} file could not be uploaded.`)
    })
  }

  const addAlias = () => {
    const alias = aliasDraft.trim()
    if (!alias) return
    if (aliases.some((existing) => existing.toLocaleLowerCase() === alias.toLocaleLowerCase())) {
      setCreateError('Alias names must be unique.')
      return
    }
    if (aliases.length >= 50) {
      setCreateError('You can add up to 50 alias names.')
      return
    }
    setAliases((current) => [...current, alias])
    setAliasDraft('')
    setCreateError('')
  }

  const toggleSceneCharacter = async (characterId: string) => {
    if (!scene || isSavingSelection) return
    const previousIds = selectedCharacterIds
    const nextIds = previousIds.includes(characterId)
      ? previousIds.filter((id) => id !== characterId)
      : [...previousIds, characterId]
    setSelectedCharacterIds(nextIds)
    setSelectionError('')
    setIsSavingSelection(true)
    onSceneCharactersChange(scene.id, nextIds)
    try {
      const saved = await apiRequest<{ sceneId: string; characterIds: string[] }>(
        `/api/scene-characters?sceneId=${encodeURIComponent(scene.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ characterIds: nextIds }),
        },
      )
      setSelectedCharacterIds(saved.characterIds)
      void refreshWardrobe()
      onSceneCharactersChange(scene.id, saved.characterIds)
    } catch (error) {
      setSelectedCharacterIds(previousIds)
      onSceneCharactersChange(scene.id, previousIds)
      setSelectionError(error instanceof Error ? error.message : 'Scene characters could not be saved.')
    } finally {
      setIsSavingSelection(false)
    }
  }

  const isDrama = script.projectType === 'drama'
  const isDramaEpisode = isDrama && Boolean(episodeId)
  const isDramaBoard = isDrama && !episodeId
  const orderedEpisodes = [...script.episodes].sort((left, right) => left.position - right.position)
  const currentEpisode = episodeId ? orderedEpisodes.find((item) => item.id === episodeId) : undefined
  const selectedScopeEpisode = targetEpisodeId
    ? orderedEpisodes.find((item) => item.id === targetEpisodeId)
    : undefined
  const scopeSelectOptions = isDramaEpisode
    ? [
        {
          value: episodeId ?? '',
          label: currentEpisode ? `This episode (${formatEpisodeLabel(currentEpisode)})` : 'This episode',
        },
        { value: '', label: 'Linked to drama (all episodes)' },
      ]
    : [
        { value: '', label: 'Linked to drama (all episodes)' },
        ...orderedEpisodes.map((episode) => ({ value: episode.id, label: formatEpisodeLabel(episode) })),
      ]
  const title = isDramaEpisode ? 'Episode characters' : isDrama ? 'Drama characters' : 'Character board'
  const groups = buildCharacterGroups(script, characters, episodeId)

  const renderCharacter = (character: CharacterRecord) => (
    <article className="character-card" key={character.id}>
      <div className="character-card-heading">
        <div className="character-avatar">
          {character.photoUrl
            ? <img src={character.photoUrl} alt={`Portrait of ${character.name}`} />
            : <span>{character.name.slice(0, 1).toUpperCase()}</span>}
        </div>
        <div className="character-card-title">
          <strong>{character.name}</strong>
          <span>{getCharacterScopeLabel(script, character)}</span>
        </div>
        {scene && (
          <label className="character-select-toggle" title={`Include ${character.name} in this scene`}>
            <input
              type="checkbox"
              checked={selectedCharacterIds.includes(character.id)}
              disabled={isSavingSelection || readOnly}
              onChange={() => void toggleSceneCharacter(character.id)}
            />
            <span>In scene</span>
          </label>
        )}
      </div>
      <CharacterCategorySelect character={character} readOnly={readOnly} />
      {isDrama && (
        <CharacterScopeSelect
          script={script}
          episodeId={episodeId}
          character={character}
          readOnly={readOnly}
        />
      )}
      {(character.gender || character.age || character.description || character.height || character.build || character.mannerisms) && (
        <dl className="character-details">
          {character.gender && <div><dt>GENDER</dt><dd>{character.gender}</dd></div>}
          {character.age && <div><dt>AGE</dt><dd>{character.age}</dd></div>}
          {character.description && <div><dt>ABOUT</dt><dd>{character.description}</dd></div>}
          {character.height && <div><dt>HEIGHT</dt><dd>{character.height}</dd></div>}
          {character.build && <div><dt>BUILD</dt><dd>{character.build}</dd></div>}
          {character.mannerisms && <div><dt>MANNERISMS</dt><dd>{character.mannerisms}</dd></div>}
        </dl>
      )}
      {character.aliases.length > 0 && (
        <div className="character-aliases">
          <span>ALSO CALLED</span>
          <div>{character.aliases.map((alias) => <span className="character-alias-chip" key={alias}>{alias}</span>)}</div>
        </div>
      )}
      {character.voiceUrl && (
        <div className="character-voice">
          <span>SAMPLE VOICE</span>
          <audio controls preload="none" src={character.voiceUrl}>Audio playback is not supported.</audio>
        </div>
      )}
      {!readOnly && <div className="character-asset-controls">
        <label>
          {character.photoUrl ? 'Replace photo' : 'Upload photo'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={uploading.has(`${character.id}:photo`)}
            onChange={(event) => {
              chooseAsset(character.id, 'photo', event.currentTarget.files?.[0])
              event.currentTarget.value = ''
            }}
          />
        </label>
        <label>
          {character.voiceUrl ? 'Replace voice sample' : 'Upload voice sample'}
          <input
            type="file"
            accept="audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,audio/webm"
            disabled={uploading.has(`${character.id}:voice`)}
            onChange={(event) => {
              chooseAsset(character.id, 'voice', event.currentTarget.files?.[0])
              event.currentTarget.value = ''
            }}
          />
        </label>
      </div>}
    </article>
  )

  return (
    <div
      className={`project-modal-backdrop character-modal-backdrop${variant === 'drawer' ? ' character-drawer-backdrop' : ''}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isCreating && !isSavingSelection) onClose()
      }}
    >
      <section
        className={`project-modal character-modal${variant === 'drawer' ? ' character-drawer' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="character-board-title"
      >
        <div className="project-modal-heading">
          <div>
            <span className="project-modal-kicker">{isDrama ? 'DRAMA BOARD' : script.projectType.toUpperCase()}</span>
            <h2 id="character-board-title">{title}</h2>
            {scene ? (
              <p className="character-modal-subtitle">Choose who appears in {scene.title}.</p>
            ) : isDramaBoard ? (
              <p className="character-modal-subtitle">
                Characters linked to the drama across all episodes, plus episode-specific characters.
              </p>
            ) : null}
          </div>
          <button type="button" className="project-modal-close" aria-label="Close character board" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="character-modal-content">
          {!readOnly && <div className="character-create-panel">
            <div className="character-form-heading">
              <div>
                <strong>Add a character</strong>
                <span>
                  {isDrama
                    ? selectedScopeEpisode
                      ? `This character will be linked to ${formatEpisodeLabel(selectedScopeEpisode)}.`
                      : 'This character will be linked to the drama across all episodes.'
                    : 'Add a character to this project.'}
                </span>
              </div>
              {variant === 'drawer' && (
                <button
                  type="button"
                  className="button button-outline character-form-toggle"
                  aria-expanded={isCreateFormOpen}
                  onClick={() => setIsCreateFormOpen((current) => !current)}
                >
                  {isCreateFormOpen ? 'Hide form' : '+ Add character'}
                </button>
              )}
            </div>
            {(variant !== 'drawer' || isCreateFormOpen) && (
              <form ref={createForm} className="character-create-form" onSubmit={(event) => void createCharacter(event)}>
                <label className="project-modal-name">
                  CHARACTER NAME
                  <input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
                </label>
                <div className={isDrama ? 'character-form-row' : undefined}>
                  <label className="project-modal-name">
                    CHARACTER CATEGORY
                    <select value={category} onChange={(event) => {
                      const selectedCategory = characterCategories.find((item) => item.value === event.target.value)
                      if (selectedCategory) setCategory(selectedCategory.value)
                    }}>
                      {characterCategories.map((item) => <option value={item.value} key={item.value}>{item.title}</option>)}
                    </select>
                  </label>
                  {isDrama && (
                    <label className="project-modal-name">
                      LINK TO
                      <select
                        value={targetEpisodeId}
                        onChange={(event) => setTargetEpisodeId(event.target.value)}
                      >
                        {scopeSelectOptions.map((option) => (
                          <option value={option.value} key={option.value || 'drama'}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <div className="project-modal-name character-alias-field">
                  <label htmlFor="character-alias-input">ALIAS NAMES</label>
                  <div className="character-alias-input-row">
                    <input
                      id="character-alias-input"
                      maxLength={120}
                      value={aliasDraft}
                      placeholder="e.g. Alex, The Specter"
                      onChange={(event) => setAliasDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          addAlias()
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="button button-outline character-alias-add"
                      disabled={!aliasDraft.trim()}
                      onClick={addAlias}
                    >
                      Add alias
                    </button>
                  </div>
                  {aliases.length > 0 && (
                    <div className="character-alias-chip-list" aria-label="Added alias names">
                      {aliases.map((alias) => (
                        <span className="character-alias-chip" key={alias}>
                          {alias}
                          <button
                            type="button"
                            aria-label={`Remove alias ${alias}`}
                            onClick={() => setAliases((current) => current.filter((existing) => existing !== alias))}
                          >×</button>
                        </span>
                      ))}
                    </div>
                  )}
                  <small>Press Enter or Add alias to add another name. You can add up to 50.</small>
                </div>
                <label className="project-modal-name">
                  DESCRIPTION
                  <textarea rows={2} maxLength={10000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Who they are and their role in the story" />
                </label>
                <div className="character-form-row">
                  <label className="project-modal-name">
                    GENDER
                    <input maxLength={120} value={gender} onChange={(event) => setGender(event.target.value)} placeholder="e.g. nonbinary" />
                  </label>
                  <label className="project-modal-name">
                    AGE
                    <input maxLength={120} value={age} onChange={(event) => setAge(event.target.value)} placeholder="e.g. 34, mid-30s" />
                  </label>
                </div>
                <div className="character-form-row">
                  <label className="project-modal-name">
                    HEIGHT
                    <input maxLength={120} value={height} onChange={(event) => setHeight(event.target.value)} placeholder="e.g. 5'10&quot;" />
                  </label>
                  <label className="project-modal-name">
                    BUILD
                    <input maxLength={120} value={build} onChange={(event) => setBuild(event.target.value)} placeholder="e.g. lean, broad-shouldered" />
                  </label>
                </div>
                <label className="project-modal-name">
                  MANNERISMS
                  <textarea rows={2} maxLength={10000} value={mannerisms} onChange={(event) => setMannerisms(event.target.value)} placeholder="Gestures, posture, habits, vocal traits..." />
                </label>
                <div className="character-form-row">
                  <label className="project-modal-name character-file-input">
                    CHARACTER PHOTO
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhoto(event.currentTarget.files?.[0] ?? null)} />
                    <small>JPG, PNG, or WebP · up to 4 MB</small>
                  </label>
                  <label className="project-modal-name character-file-input">
                    SAMPLE VOICE
                    <input type="file" accept="audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,audio/webm" onChange={(event) => setVoice(event.currentTarget.files?.[0] ?? null)} />
                    <small>Audio · up to 4 MB</small>
                  </label>
                </div>
                {createError && <p className="project-modal-error" role="alert">{createError}</p>}
                <div className="project-modal-actions">
                  <button className="button button-primary" type="submit" disabled={!name.trim() || isCreating}>
                    {isCreating ? 'Adding…' : 'Add character'}
                  </button>
                </div>
              </form>
            )}
          </div>}

          <div className="character-list-heading">
            <strong>{scene ? 'Select scene characters' : isDramaBoard ? 'All drama & episode characters' : 'Character list'}</strong>
            <span>{scene ? `${selectedCharacterIds.length} selected` : `${characters.length} total`}</span>
          </div>
          {loadError && <p className="project-modal-error" role="alert">{loadError}</p>}
          {selectionError && <p className="project-modal-error" role="alert">{selectionError}</p>}
          {isLoading ? <p className="character-empty">Loading characters…</p> : (
            <div className="character-groups">
              {groups.map((group) => (
                <section className="character-group" key={group.title}>
                  <div className="character-group-heading">
                    <h3>{group.title}</h3>
                    <span>{group.characters.length}</span>
                  </div>
                  <CharacterCategorySections
                    characters={group.characters}
                    emptyText={group.emptyText}
                    compactEmpty={isDramaBoard}
                    renderCharacter={renderCharacter}
                  />
                </section>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
