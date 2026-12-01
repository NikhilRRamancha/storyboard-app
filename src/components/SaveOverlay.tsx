type Props = {
  isSaving: boolean
  hasPendingChanges: boolean
  onSave: () => void
  floating?: boolean
}

export function SaveOverlay({ isSaving, hasPendingChanges, onSave, floating = false }: Props) {
  return (
    <div className={`save-overlay${floating ? ' save-overlay-floating' : ''}`} role="status">
      <span>{isSaving ? 'Saving your changes…' : 'You have unsaved changes'}</span>
      <button className="button button-primary" type="button" onClick={onSave} disabled={!hasPendingChanges || isSaving}>
        {isSaving ? 'Saving…' : 'Save changes'}
      </button>
    </div>
  )
}
