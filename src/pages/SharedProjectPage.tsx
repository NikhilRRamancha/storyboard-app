import { Link } from 'react-router-dom'
import { useCharacters, useScript } from '../hooks/queries'
import { characterBoardPath, dialogsPath, projectPath, wardrobePath, type ProjectRoute } from '../lib/routes'

export function SharedProjectPage({ route }: { route: ProjectRoute }) {
  const script = useScript(route.projectId, route.episodeId, () => undefined)
  const characters = useCharacters(route.projectId, route.episodeId)
  const data = script.data
  return (
    <main className="auth-page wardrobe-route">
      <section className="auth-card wardrobe-route-card">
        <Link className="breadcrumb-link" to="/">All projects</Link>
        {script.isPending && <p role="status">Loading project…</p>}
        {script.error && <p className="auth-error" role="alert">{script.error.message}</p>}
        {data && <>
          <h1>{data.title}</h1>
          <p className="auth-description">Shared project · Read-only script and characters</p>
          <nav className="shared-project-nav" aria-label="Project views">
            <Link to={projectPath(route.projectId, route.episodeId || undefined)}>Script</Link>
            <Link to={characterBoardPath(route.projectId, route.episodeId || undefined)}>Characters</Link>
            <Link to={dialogsPath(route.projectId, route.episodeId || undefined)}>Dialogue</Link>
            <Link to={wardrobePath(route.projectId)}>Wardrobe</Link>
          </nav>
          {data.logline && <p>{data.logline}</p>}
          {data.projectType === 'drama' && <nav aria-label="Episodes"><h2>Episodes</h2>
            {data.episodes.length === 0 && <p>No episodes yet.</p>}
            <ul>{data.episodes.map((episode) => <li key={episode.id}><Link to={projectPath(route.projectId, episode.id)}>{episode.title}{episode.subtitle && ` — ${episode.subtitle}`}</Link></li>)}</ul>
          </nav>}
          {route.page === 'characters' ? <>
            <h2>Characters</h2>
            {characters.isPending && <p role="status">Loading characters…</p>}
            {characters.error && <p className="auth-error" role="alert">{characters.error.message}</p>}
            {characters.data?.length === 0 && <p>No characters yet.</p>}
            {characters.data?.map((character) => <article key={character.id}>
              <h3>{character.name}</h3>
              {character.photoUrl && <img className="shared-character-photo" src={character.photoUrl} alt={`Portrait of ${character.name}`} />}
              {character.aliases.length > 0 && <p>Aliases: {character.aliases.join(', ')}</p>}
              <p>Category: {character.category}</p>
              {character.description && <p>{character.description}</p>}
              {([['Gender', character.gender], ['Age', character.age], ['Height', character.height], ['Build', character.build], ['Mannerisms', character.mannerisms]] as const).map(([label, value]) => value && <p key={label}>{label}: {value}</p>)}
              {character.voiceUrl && <audio controls src={character.voiceUrl}>Voice sample</audio>}
            </article>)}
          </> : <>
            {data.acts.length === 0 && <p>{data.projectType === 'drama' && !route.episodeId ? 'Select an episode to read its script.' : 'No scenes yet.'}</p>}
            {data.acts.map((act) => <section key={act.id}><h2>{act.title}</h2>
              {act.scenes.map((scene) => <article key={scene.id}>
                <h3>{scene.title}</h3>
                {[scene.sceneNumber, scene.setting, scene.timeOfDay].filter(Boolean).length > 0 && <p>{[scene.sceneNumber, scene.setting, scene.timeOfDay].filter(Boolean).join(' · ')}</p>}
                {scene.location && <p>{scene.location}</p>}
                {scene.locationDescription && <p>{scene.locationDescription}</p>}
                {scene.transitionIn && <p>{scene.transitionIn}</p>}
                {scene.action && <p>{scene.action}</p>}
                {scene.elements?.map((element, index) => <p key={element.id ?? index}>{element.text}</p>)}
                {scene.actions?.filter((action) => !action.afterCueId).map((action, index) => <p key={action.id ?? index}>{action.text}</p>)}
                {scene.dialogueCues.map((cue) => <div key={cue.id}>
                  <p><strong>{cue.speaker}{cue.extension && ` (${cue.extension})`}</strong>{cue.delivery && ` (${cue.delivery})`}: {cue.line}</p>
                  {cue.audioUrl && <audio controls src={cue.audioUrl}>Dialogue audio</audio>}
                  {scene.actions?.filter((action) => action.afterCueId === cue.id).map((action, index) => <p key={action.id ?? index}>{action.text}</p>)}
                </div>)}
                {scene.transitionOut && <p>{scene.transitionOut}</p>}
                {scene.props.length > 0 && <p>Props: {scene.props.join(', ')}</p>}
                {scene.imageUrl && <img className="shared-scene-image" src={scene.imageUrl} alt={`Reference for ${scene.title}`} />}
              </article>)}
            </section>)}
          </>}
        </>}
      </section>
    </main>
  )
}
