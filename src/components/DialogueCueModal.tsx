import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { apiRequest } from '../lib/api'
import { useCharacters, useRefreshCharacters } from '../hooks/queries'
import type { CharacterRecord, DialogueCueRecord, SceneView } from '../types/script'

type DialogueCueModalProps = {
  scene: SceneView
  scriptId: string
  episodeId?: string
  cue?: DialogueCueRecord
  onClose: () => void
  onCharacterCreated: (scene: SceneView, character: CharacterRecord) => Promise<boolean>
  onSave: (scene: SceneView, cue: DialogueCueRecord) => Promise<DialogueCueRecord>
  onAudioUploaded: (sceneId: string, cue: DialogueCueRecord) => void
}

const audioSizeLimit = 4 * 1024 * 1024

export function DialogueCueModal({
  scene,
  scriptId,
  episodeId,
  cue,
  onClose,
  onCharacterCreated,
  onSave,
  onAudioUploaded,
}: DialogueCueModalProps) {
  const charactersQuery = useCharacters(scriptId, episodeId)
  const characters = charactersQuery.data ?? []
  const refreshCharacters = useRefreshCharacters(scriptId)
  const [cueId, setCueId] = useState(() => cue?.id ?? crypto.randomUUID())
  const [savedCue, setSavedCue] = useState(cue)
  const [characterId, setCharacterId] = useState(cue?.characterId ?? (cue ? '__legacy' : ''))
  const [characterQuery, setCharacterQuery] = useState(() => cue?.speaker ?? '')
  const [isCharacterListOpen, setIsCharacterListOpen] = useState(false)
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1)
  const [characterCreateError, setCharacterCreateError] = useState('')
  const [isCreatingCharacter, setIsCreatingCharacter] = useState(false)
  const [line, setLine] = useState(cue?.line ?? '')
  const [delivery, setDelivery] = useState(cue?.delivery ?? '')
  const [extension, setExtension] = useState(cue?.extension ?? '')
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const selectedCharacter = characters.find((character) => character.id === characterId)
  const canKeepLegacySpeaker = Boolean(savedCue && !savedCue.characterId && characterId === '__legacy' && characterQuery === savedCue.speaker)
  const normalizedCharacterQuery = characterQuery.trim().toLocaleLowerCase()
  const matchingCharacters = normalizedCharacterQuery
    ? characters.filter((character) => character.name.toLocaleLowerCase().includes(normalizedCharacterQuery)
      || character.aliases.some((alias) => alias.toLocaleLowerCase().includes(normalizedCharacterQuery)))
    : characters
  const exactCharacterExists = normalizedCharacterQuery.length > 0 && characters.some((character) =>
    character.name.toLocaleLowerCase() === normalizedCharacterQuery
    || character.aliases.some((alias) => alias.toLocaleLowerCase() === normalizedCharacterQuery),
  )
  const canAddCharacter = Boolean(normalizedCharacterQuery && !exactCharacterExists)
  const suggestionCount = matchingCharacters.length + (canAddCharacter ? 1 : 0)

  const createCharacter = async (name: string) => {
    const trimmedName = name.trim()
    if (!trimmedName || isCreatingCharacter) return
    setIsCreatingCharacter(true)
    setCharacterCreateError('')
    try {
      const created = await apiRequest<CharacterRecord>('/api/characters', {
        method: 'POST',
        body: JSON.stringify({
          scriptId,
          ...(episodeId ? { episodeId } : {}),
          name: trimmedName,
          category: 'background',
        }),
      })
      await refreshCharacters()
      setCharacterId(created.id)
      setCharacterQuery(created.name)
      setIsCharacterListOpen(false)
      setActiveSuggestionIndex(-1)
      if (!await onCharacterCreated(scene, created)) {
        setCharacterCreateError('Character created, but could not be added to the scene. Use the character board to assign them.')
      }
    } catch (createError) {
      setCharacterCreateError(createError instanceof Error ? createError.message : 'Character could not be added.')
    } finally {
      setIsCreatingCharacter(false)
    }
  }

  const selectCharacter = (character: CharacterRecord) => {
    const enteredName = characterQuery.trim()
    const isExactAlias = character.aliases.some((alias) =>
      alias.toLocaleLowerCase() === enteredName.toLocaleLowerCase(),
    )
    setCharacterId(character.id)
    setCharacterQuery(isExactAlias ? enteredName : character.name)
    setIsCharacterListOpen(false)
    setActiveSuggestionIndex(-1)
    setCharacterCreateError('')
    setError('')
  }

  const handleCharacterKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && suggestionCount > 0) {
      event.preventDefault()
      setIsCharacterListOpen(true)
      setActiveSuggestionIndex((current) => (current + 1) % suggestionCount)
    } else if (event.key === 'ArrowUp' && suggestionCount > 0) {
      event.preventDefault()
      setIsCharacterListOpen(true)
      setActiveSuggestionIndex((current) => (current <= 0 ? suggestionCount - 1 : current - 1))
    } else if (event.key === 'Enter' && isCharacterListOpen && suggestionCount > 0) {
      event.preventDefault()
      const selectedIndex = activeSuggestionIndex < 0 ? 0 : activeSuggestionIndex
      if (selectedIndex < matchingCharacters.length) selectCharacter(matchingCharacters[selectedIndex])
      else void createCharacter(characterQuery)
    } else if (event.key === 'Escape' && isCharacterListOpen) {
      event.preventDefault()
      event.stopPropagation()
      setIsCharacterListOpen(false)
      setActiveSuggestionIndex(-1)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSaving || isCreatingCharacter) return
    if (!selectedCharacter && !canKeepLegacySpeaker) {
      setError('Choose a character from the list or add the name as a new character.')
      return
    }
    if (audioFile && audioFile.type !== 'audio/mpeg') {
      setError('Choose an MP3 audio file.')
      return
    }
    if (audioFile && audioFile.size > audioSizeLimit) {
      setError('The MP3 file must be smaller than 4 MB.')
      return
    }

    const nextCue: DialogueCueRecord = {
      id: cueId,
      sceneId: scene.id,
      characterId: selectedCharacter?.id ?? (canKeepLegacySpeaker ? null : savedCue?.characterId ?? null),
      position: savedCue?.position ?? scene.dialogueCues.length,
      timecode: savedCue?.timecode ?? '00:00',
      seconds: savedCue?.seconds ?? scene.startSeconds,
      speaker: selectedCharacter ? characterQuery.trim() : savedCue?.speaker ?? '',
      line: line.trim(),
      delivery: delivery.trim(),
      extension,
      audioUrl: savedCue?.audioUrl ?? null,
      overlapGroupId: savedCue?.overlapGroupId ?? null,
      overlapStart: savedCue?.overlapStart ?? null,
    }

    setIsSaving(true)
    setError('')
    try {
      const saved = await onSave(scene, nextCue)
      setCueId(saved.id)
      setSavedCue(saved)
      if (audioFile) {
        const uploaded = await apiRequest<DialogueCueRecord>(`/api/dialogue/${saved.id}/audio`, {
          method: 'PUT',
          headers: { 'Content-Type': audioFile.type },
          body: audioFile,
        })
        setSavedCue(uploaded)
        setAudioFile(null)
        onAudioUploaded(scene.id, uploaded)
      }
      onClose()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Dialogue could not be saved.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div
      className="project-modal-backdrop"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !isSaving && !isCreatingCharacter) onClose()
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving && !isCreatingCharacter) onClose()
      }}
    >
      <section
        className="project-modal dialogue-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialogue-modal-title"
      >
        <div className="project-modal-heading">
          <div>
            <span className="project-modal-kicker">SCENE {String(scene.position + 1).padStart(2, '0')} · {scene.act}</span>
            <h2 id="dialogue-modal-title">{savedCue ? 'Edit dialogue' : 'Add dialogue'}</h2>
            <p className="character-modal-subtitle">{scene.title}</p>
          </div>
          <button type="button" className="project-modal-close" aria-label="Close dialogue form" onClick={onClose} disabled={isSaving || isCreatingCharacter}>
            ×
          </button>
        </div>
        <form className="dialogue-form" onSubmit={(event) => void submit(event)}>
          {charactersQuery.error && <p className="project-modal-error" role="alert">{charactersQuery.error.message}</p>}
          <div
            className="dialogue-character-autocomplete"
            onBlur={(event) => {
              const nextFocus = event.relatedTarget
              if (!(nextFocus instanceof Node) || !event.currentTarget.contains(nextFocus)) {
                setIsCharacterListOpen(false)
                setActiveSuggestionIndex(-1)
              }
            }}
          >
            <label className="project-modal-name" htmlFor="dialogue-character-input">
              CHARACTER
              <input
                id="dialogue-character-input"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={isCharacterListOpen}
                aria-controls="dialogue-character-options"
                aria-activedescendant={isCharacterListOpen && activeSuggestionIndex >= 0
                  ? `dialogue-character-option-${activeSuggestionIndex}`
                  : undefined}
                autoComplete="off"
                maxLength={120}
                required
                disabled={isCreatingCharacter}
                value={characterQuery}
                placeholder="Search or add a character"
                onFocus={() => setIsCharacterListOpen(true)}
                onChange={(event) => {
                  setCharacterQuery(event.target.value)
                  setCharacterId('')
                  setActiveSuggestionIndex(-1)
                  setCharacterCreateError('')
                  setError('')
                  setIsCharacterListOpen(true)
                }}
                onKeyDown={handleCharacterKeyDown}
              />
            </label>
            {isCharacterListOpen && (
              <div className="dialogue-character-options" id="dialogue-character-options" role="listbox" aria-label="Character suggestions">
                {matchingCharacters.map((character, index) => (
                  <button
                    type="button"
                    id={`dialogue-character-option-${index}`}
                    className={index === activeSuggestionIndex ? 'dialogue-character-option-active' : ''}
                    role="option"
                    aria-selected={character.id === characterId}
                    key={character.id}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectCharacter(character)}
                  >
                    <strong>{character.name}</strong>
                    {character.aliases.length > 0 && <small>{character.aliases.join(', ')}</small>}
                  </button>
                ))}
                {canAddCharacter && (
                  <button
                    type="button"
                    id={`dialogue-character-option-${matchingCharacters.length}`}
                    className={activeSuggestionIndex === matchingCharacters.length ? 'dialogue-character-option-active dialogue-character-option-add' : 'dialogue-character-option-add'}
                    role="option"
                    aria-selected={activeSuggestionIndex === matchingCharacters.length}
                    disabled={isCreatingCharacter}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => void createCharacter(characterQuery)}
                  >
                    {isCreatingCharacter ? 'Adding character…' : `Add "${characterQuery.trim()}" as a background character`}
                  </button>
                )}
                {matchingCharacters.length === 0 && !canAddCharacter && (
                  <p className="dialogue-character-no-results">No matching characters.</p>
                )}
              </div>
            )}
            {characterCreateError && <p className="project-modal-error" role="alert">{characterCreateError}</p>}
          </div>
          {characters.length === 0 && !savedCue && (
            <p className="dialogue-form-hint">Create a background character here or add one on the character board.</p>
          )}
          <label className="project-modal-name">
            SPOKEN DIALOGUE
            <textarea required rows={4} maxLength={10000} value={line} onChange={(event) => setLine(event.target.value)} placeholder="Enter what the character says..." />
          </label>
          <label className="project-modal-name">
            EXTENSION
            <select value={extension} onChange={(event) => setExtension(event.target.value)}>
              <option value="">None</option>
              {['V.O.', 'O.S.', 'O.C.', "CONT'D", 'FILTERED'].map((option) => <option key={option} value={option}>{option}</option>)}
              {extension && !['V.O.', 'O.S.', 'O.C.', "CONT'D", 'FILTERED'].includes(extension) && <option value={extension}>{extension}</option>}
            </select>
          </label>
          <label className="project-modal-name">
            PARENTHETICAL
            <textarea rows={2} maxLength={10000} value={delivery} onChange={(event) => setDelivery(event.target.value)} placeholder="e.g. whispering, into phone" />
          </label>
          <label className="project-modal-name dialogue-audio-input">
            MP3 AUDIO
            <input
              type="file"
              accept="audio/mpeg,.mp3"
              onChange={(event) => {
                setAudioFile(event.currentTarget.files?.[0] ?? null)
                setError('')
              }}
            />
            <small>Optional · MP3 · up to 4 MB</small>
          </label>
          {savedCue?.audioUrl && (
            <div className="dialogue-audio-preview">
              <span>UPLOADED SAMPLE</span>
              <audio controls preload="none" src={savedCue.audioUrl}>Audio playback is not supported.</audio>
            </div>
          )}
          {error && <p className="project-modal-error" role="alert">{error}</p>}
          <div className="project-modal-actions">
            <button type="submit" className="button button-primary" disabled={isSaving || isCreatingCharacter || !line.trim() || (!selectedCharacter && !canKeepLegacySpeaker)}>
              {isSaving ? 'Saving…' : savedCue ? 'Save dialogue' : 'Add dialogue'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
