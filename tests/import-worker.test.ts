import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import postgres from 'postgres'

const databaseUrl = process.env.IMPORT_TEST_DATABASE_URL

async function waitFor(check: () => Promise<boolean>, message: string) {
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    if (await check()) return
    await delay(100)
  }
  throw new Error(`Timed out waiting for ${message}`)
}

function stopWorker(worker: ChildProcess) {
  if (!worker.pid || worker.exitCode !== null || worker.signalCode !== null) return
  if (process.platform === 'win32') {
    const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', `Stop-Process -Id ${worker.pid}`])
    assert.equal(result.status, 0)
  } else {
    worker.kill('SIGKILL')
  }
}

test('worker serializes imports, resumes after a crash, and commits each project once', { skip: !databaseUrl, timeout: 60000 }, async () => {
  assert.ok(databaseUrl)
  const sql = postgres(databaseUrl, { max: 2 })
  const users = [randomUUID(), randomUUID()]
  const jobs = [randomUUID(), randomUUID()]
  const calls: string[] = []
  let releaseSecond: (() => void) | undefined
  let held = false
  const server = createServer(async (req, res) => {
    const pieces: Buffer[] = []
    for await (const chunk of req) pieces.push(Buffer.from(chunk))
    const request = JSON.parse(Buffer.concat(pieces).toString()) as { messages: { content: string }[] }
    const text = request.messages[1].content
    const marker = ['FIRST', 'SECOND', 'THIRD'].find((name) => text.includes(name)) ?? 'UNKNOWN'
    calls.push(marker)
    if (marker === 'SECOND' && !held) {
      held = true
      await new Promise<void>((resolve) => { releaseSecond = resolve })
    }
    const scene = {
      sceneNumber: '', setting: 'INT.', location: marker, timeOfDay: 'DAY',
      title: `INT. ${marker} - DAY`, transitionIn: '', transitionOut: '', action: 'Mara waits.',
      emotion: '', shot: '', props: [], elements: [], cues: [], notes: [], characters: ['Mara'],
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(scene) } }] }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const aiUrl = `http://127.0.0.1:${address.port}/v1`
  const workers: ChildProcess[] = []
  const startWorker = (ifNotRunning = false) => {
    const worker = spawn(process.execPath, ['--import', 'tsx', 'scripts/import-worker.ts', ...(ifNotRunning ? ['--if-not-running'] : [])], {
      env: {
        ...process.env, DATABASE_URL: databaseUrl, IMPORT_WORKER_DATABASE_URL: databaseUrl,
        IMPORT_WORKER_TRUSTED_LOCAL_AI_URL: aiUrl,
      },
      stdio: 'ignore',
    })
    workers.push(worker)
    return worker
  }
  try {
    for (const [index, user] of users.entries()) {
      await sql`insert into users (id, name, email) values (${user}, 'Test user', ${`${user}@example.test`})`
      await sql`insert into user_ai_settings (user_id, provider, base_url, model) values (${user}, 'ollama', ${aiUrl}, 'test')`
      const source = index === 0
        ? 'INT. FIRST - DAY\n\nMara waits.\n\nINT. SECOND - DAY\n\nMara waits.'
        : 'INT. THIRD - DAY\n\nMara waits.'
      await sql`insert into script_import_jobs (id, user_id, project_title, project_type, source_text, total_scenes, created_at)
        values (${jobs[index]}, ${user}, 'Test project', 'movie', ${source}, ${index === 0 ? 2 : 1}, now() + ${index} * interval '1 second')`
    }
    const first = startWorker()
    await waitFor(async () => held, 'the second scene to start')
    const [active] = await sql`select status, completed_scenes from script_import_jobs where id = ${jobs[0]}`
    const [queued] = await sql`select status from script_import_jobs where id = ${jobs[1]}`
    assert.equal(active.status, 'running')
    assert.equal(active.completed_scenes, 1)
    assert.equal(queued.status, 'queued')

    const duplicate = startWorker()
    await waitFor(async () => duplicate.exitCode !== null, 'the second worker to reject the lock')
    assert.notEqual(duplicate.exitCode, 0)
    const optionalWorker = startWorker(true)
    await waitFor(async () => optionalWorker.exitCode !== null, 'the optional worker to detect the existing worker')
    assert.equal(optionalWorker.exitCode, 0)
    stopWorker(first)
    await waitFor(async () => first.exitCode !== null || first.signalCode !== null, 'the first worker to stop')
    releaseSecond?.()
    startWorker()
    await waitFor(async () => {
      const result = await sql`select count(*)::int as count from script_import_jobs where id in ${sql(jobs)} and status = 'completed'`
      return result[0].count === 2
    }, 'both imports to complete after restart')

    assert.deepEqual(calls, ['FIRST', 'SECOND', 'SECOND', 'THIRD'])
    const rows = await sql`select status, completed_scenes, source_text, parsed_scenes, result_script_id from script_import_jobs where id in ${sql(jobs)}`
    assert.ok(rows.every((row) => row.status === 'completed' && row.source_text === '' && row.parsed_scenes.length === 0 && row.result_script_id))
    const counts = await sql`select count(*)::int as projects from scripts where owner_user_id in ${sql(users)}`
    assert.equal(counts[0].projects, 2)
    const links = await sql`select count(*)::int as count from scene_characters sc join scenes s on sc.scene_id = s.id
      join acts a on s.act_id = a.id join scripts p on a.script_id = p.id where p.owner_user_id in ${sql(users)}`
    assert.equal(links[0].count, 3)

    const dramaId = randomUUID()
    const episodeJob = randomUUID()
    await sql`insert into scripts (id, owner_user_id, title, project_type, runtime_seconds)
      values (${dramaId}, ${users[0]}, 'Test drama', 'drama', 3600)`
    await sql`insert into script_import_jobs (id, user_id, target_script_id, project_title, project_type, episode_subtitle, source_text, total_scenes, use_ai)
      values (${episodeJob}, ${users[0]}, ${dramaId}, 'Test drama', 'drama', 'Pilot', 'INT. ROOM - DAY', 1, false)`
    await waitFor(async () => {
      const [row] = await sql`select status from script_import_jobs where id = ${episodeJob}`
      return row.status === 'completed'
    }, 'the drama episode import')
    const [episode] = await sql`select e.subtitle, e.script_id from episodes e
      join script_import_jobs j on e.id = j.result_episode_id where j.id = ${episodeJob}`
    assert.equal(episode.subtitle, 'Pilot')
    assert.equal(episode.script_id, dramaId)
    assert.deepEqual(calls, ['FIRST', 'SECOND', 'SECOND', 'THIRD'])

    const noAiUser = randomUUID()
    const noAiJob = randomUUID()
    users.push(noAiUser)
    await sql`insert into users (id, name, email) values (${noAiUser}, 'Test user', ${`${noAiUser}@example.test`})`
    await sql`insert into script_import_jobs (id, user_id, project_title, project_type, source_text, total_scenes)
      values (${noAiJob}, ${noAiUser}, 'Retry test', 'movie', 'INT. ROOM - DAY', 1)`
    await waitFor(async () => {
      const [row] = await sql`select status from script_import_jobs where id = ${noAiJob}`
      return row.status === 'failed'
    }, 'the unconfigured AI job to fail')
    const [failed] = await sql`select error, result_script_id from script_import_jobs where id = ${noAiJob}`
    assert.match(failed.error, /AI is not set up/)
    assert.equal(failed.result_script_id, null)
    await sql`update script_import_jobs set status = 'queued', error = '', use_ai = false where id = ${noAiJob}`
    await waitFor(async () => {
      const [row] = await sql`select status from script_import_jobs where id = ${noAiJob}`
      return row.status === 'completed'
    }, 'the retry without AI')
  } finally {
    releaseSecond?.()
    for (const worker of workers) stopWorker(worker)
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await sql`delete from users where id in ${sql(users)}`
    await sql.end()
  }
})
