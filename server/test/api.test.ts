import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Fresh throwaway database file per run (in-memory databases don't survive libsql transactions).
const tmp = mkdtempSync(join(tmpdir(), 'nadedeck-test-'))
process.env.NODE_ENV = 'test'
process.env.TURSO_DATABASE_URL = ''
process.env.DATABASE_PATH = join(tmp, 'test.db')
process.env.STATIC_DIR = ''
process.env.ADMIN_USERNAME = 'admin'
process.env.ADMIN_PASSWORD = 'admin-password'
process.env.RESEND_API_KEY = ''
process.env.SMTP_USER = ''
process.env.SMTP_PASS = ''
// Each test client gets its own IP so the auth rate limit (per IP) doesn't trip across tests.
process.env.TRUST_PROXY = 'true'

// Imported after env is set so config picks it up.
const { app } = await import('../src/api.ts')
const { db, loadMigrations, migrate, one } = await import('../src/db.ts')
const { outbox } = await import('../src/mailer.ts')
const { ensureAdmin, syncMapPool } = await import('../src/seed.ts')
const { config } = await import('../src/config.ts')

const ORIGIN = 'http://localhost:5173'

let nextIp = 1

/** Tiny client that keeps a session cookie between calls. */
function client() {
  let cookie = ''
  const ip = `10.0.0.${nextIp++}`
  return async (method: string, path: string, body?: unknown) => {
    const headers: Record<string, string> = { Origin: ORIGIN, 'X-Real-IP': ip }
    if (cookie) headers.Cookie = cookie
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]!
    const text = await res.text()
    return { status: res.status, json: text ? JSON.parse(text) : null }
  }
}

const newLineup = {
  map: 'mirage',
  title: 'Short smoke',
  type: 'smoke',
  side: 'T',
  throw: 'Standing',
  click: 'Left',
  from: 'Underpass',
  to: 'Short',
  difficulty: 1,
  steps: ['Stand here', 'Aim there', 'Throw'],
  origin: { x: 40, y: 40 },
  landing: { x: 30, y: 30 },
}

before(async () => {
  await migrate()
  await syncMapPool()
  await ensureAdmin()
})

describe('public API', () => {
  const api = client()

  it('lists maps with counts', async () => {
    const { status, json } = await api('GET', '/api/maps')
    assert.equal(status, 200)
    assert.equal(json.maps[0].id, 'mirage')
    assert.ok(json.maps[0].lineupCount > 0)
  })

  it('filters lineups', async () => {
    const { json } = await api('GET', '/api/lineups?map=dust2&type=smoke')
    assert.ok(json.lineups.length > 0)
    assert.ok(json.lineups.every((l: { map: string; type: string }) => l.map === 'dust2' && l.type === 'smoke'))
  })

  it('searches lineups', async () => {
    const { json } = await api('GET', '/api/lineups?q=window')
    assert.ok(json.lineups.some((l: { id: string }) => l.id === 'mirage-window-smoke'))
  })

  it('rejects bad filters', async () => {
    const { status } = await api('GET', '/api/lineups?type=decoy')
    assert.equal(status, 400)
  })

  it('returns 404 for unknown lineups', async () => {
    const { status } = await api('GET', '/api/lineups/nope')
    assert.equal(status, 404)
  })

  it('requires sign-in for the saved deck', async () => {
    const { status } = await api('GET', '/api/me/saved')
    assert.equal(status, 401)
  })
})

describe('accounts, deck and submissions', () => {
  const user = client()
  const admin = client()
  let submittedId = ''

  const codeFromOutbox = () => outbox.at(-1)!.text.match(/\b\d{6}\b/)![0]
  const notCode = (code: string) => (code === '123456' ? '654321' : '123456')

  it('registers with an emailed code', async () => {
    const signup = { username: 'player1', email: 'Player1@Example.com', password: 'hunter2hunter2' }
    assert.equal((await user('POST', '/api/auth/register', { ...signup, code: '000000' })).status, 400, 'no code sent yet')

    assert.equal((await user('POST', '/api/auth/register/code', signup)).status, 204)
    assert.equal(outbox.at(-1)!.to, 'player1@example.com')
    const code = codeFromOutbox()

    assert.equal((await user('POST', '/api/auth/register/code', signup)).status, 429, 'resend cooldown')
    assert.equal((await user('POST', '/api/auth/register', { ...signup, code: notCode(code) })).status, 400)

    const ok = await user('POST', '/api/auth/register', { ...signup, code })
    assert.equal(ok.status, 201)
    assert.equal(ok.json.user.username, 'player1')
    assert.equal((await user('GET', '/api/auth/me')).json.user.username, 'player1')

    const again = await client()('POST', '/api/auth/register', { ...signup, username: 'player1b', code })
    assert.equal(again.status, 400, 'a code works only once')
  })

  it('rejects taken usernames and emails before sending a code', async () => {
    const sent = outbox.length
    const send = (body: object) => client()('POST', '/api/auth/register/code', { password: 'whatever123', ...body })
    assert.equal((await send({ username: 'PLAYER1', email: 'new@example.com' })).status, 409)
    assert.equal((await send({ username: 'player2', email: 'player1@EXAMPLE.com' })).status, 409)
    assert.equal((await send({ username: 'player2', email: 'not-an-email' })).status, 400)
    assert.equal(outbox.length, sent)
  })

  it('locks a code after too many wrong guesses', async () => {
    const api = client()
    const signup = { username: 'guesser', email: 'guesser@example.com', password: 'hunter2hunter2' }
    assert.equal((await api('POST', '/api/auth/register/code', signup)).status, 204)
    const code = codeFromOutbox()
    for (let i = 0; i < 5; i++) await client()('POST', '/api/auth/register', { ...signup, code: notCode(code) })
    const { status, json } = await api('POST', '/api/auth/register', { ...signup, code })
    assert.equal(status, 400)
    assert.match(json.error, /Too many/)
  })

  it('rejects a wrong password', async () => {
    const { status } = await client()('POST', '/api/auth/login', { username: 'player1', password: 'nope-nope-nope' })
    assert.equal(status, 401)
  })

  it('merges and toggles saved lineups', async () => {
    const merged = await user('POST', '/api/me/saved', { ids: ['mirage-window-smoke', 'does-not-exist'] })
    assert.deepEqual(merged.json.ids, ['mirage-window-smoke'])
    assert.equal((await user('PUT', '/api/me/saved/dust2-xbox-smoke')).status, 204)
    assert.equal((await user('PUT', '/api/me/saved/does-not-exist')).status, 404)
    assert.equal((await user('DELETE', '/api/me/saved/mirage-window-smoke')).status, 204)
    const { json } = await user('GET', '/api/me/saved')
    assert.deepEqual(json.ids, ['dust2-xbox-smoke'])
  })

  it('validates submissions', async () => {
    const { status, json } = await user('POST', '/api/lineups', { ...newLineup, difficulty: 7 })
    assert.equal(status, 400)
    assert.equal(json.issues[0].path, 'difficulty')
  })

  it('queues user submissions as pending (hidden from public)', async () => {
    const { status, json } = await user('POST', '/api/lineups', newLineup)
    assert.equal(status, 201)
    assert.equal(json.lineup.status, 'pending')
    submittedId = json.lineup.id
    assert.equal((await client()('GET', `/api/lineups/${submittedId}`)).status, 404)
    assert.equal((await user('GET', `/api/lineups/${submittedId}`)).status, 200)
  })

  it('blocks non-admins from admin routes', async () => {
    assert.equal((await user('GET', '/api/admin/lineups')).status, 403)
  })

  it('lets an admin approve a submission', async () => {
    assert.equal((await admin('POST', '/api/auth/login', { username: 'admin', password: 'admin-password' })).status, 200)
    const queue = await admin('GET', '/api/admin/lineups?status=pending')
    assert.ok(queue.json.lineups.some((l: { id: string }) => l.id === submittedId))
    const { json } = await admin('POST', `/api/admin/lineups/${submittedId}/status`, { status: 'published' })
    assert.equal(json.lineup.status, 'published')
    assert.equal((await client()('GET', `/api/lineups/${submittedId}`)).status, 200)
  })

  it('stops authors editing once published', async () => {
    assert.equal((await user('PATCH', `/api/lineups/${submittedId}`, { title: 'Hacked' })).status, 403)
  })

  it('lets an admin create, edit, unpublish and delete lineups (admin page flow)', async () => {
    const created = await admin('POST', '/api/lineups', { ...newLineup, title: 'Admin smoke' })
    assert.equal(created.status, 201)
    assert.equal(created.json.lineup.status, 'published')
    const id = created.json.lineup.id

    const all = await admin('GET', '/api/admin/lineups?limit=500')
    assert.ok(all.json.lineups.some((l: { id: string }) => l.id === id))

    const edited = await admin('PATCH', `/api/lineups/${id}`, { ...newLineup, title: 'Admin smoke v2', steps: ['One'] })
    assert.equal(edited.json.lineup.title, 'Admin smoke v2')
    assert.equal(edited.json.lineup.status, 'published', 'editing keeps the status')

    const pos = 'setpos 1422.898315 36.407211 -104.000000;setang -13.803675 -162.740936 0.000000'
    const withPos = await admin('PATCH', `/api/lineups/${id}`, { setpos: `  ${pos.replace(';', ' ; ')}  ` })
    assert.equal(withPos.json.lineup.setpos, pos, 'normalised to the console form')
    assert.equal((await client()('GET', `/api/lineups/${id}`)).json.lineup.setpos, pos, 'public lineups include it')
    assert.equal((await admin('PATCH', `/api/lineups/${id}`, { setpos: 'setpos 1 2' })).status, 400)
    assert.equal((await admin('PATCH', `/api/lineups/${id}`, { setpos: null })).json.lineup.setpos, null)

    await admin('POST', `/api/admin/lineups/${id}/status`, { status: 'pending' })
    assert.equal((await client()('GET', `/api/lineups/${id}`)).status, 404, 'unpublished is hidden')

    assert.equal((await admin('DELETE', `/api/lineups/${id}`)).status, 204)
    assert.equal((await admin('GET', `/api/lineups/${id}`)).status, 404)
  })

  it('logs out', async () => {
    assert.equal((await user('POST', '/api/auth/logout')).status, 204)
    assert.equal((await user('GET', '/api/me/saved')).status, 401)
  })
})

describe('map pool', () => {
  const api = client()

  it('has Cache and not Train', async () => {
    const ids = (await api('GET', '/api/maps')).json.maps.map((m: { id: string }) => m.id)
    assert.ok(ids.includes('cache'))
    assert.ok(!ids.includes('train'))
  })

  it('hides maps (and their lineups) that leave the pool', async () => {
    await db.execute("INSERT INTO maps (id, name, code, accent, bg) VALUES ('oldmap', 'Old', 'de_old', '#fff', '#000')")
    await db.execute(
      `INSERT INTO lineups (id, map_id, title, type, side, throw_type, click, from_spot, to_spot, difficulty, steps,
         origin_x, origin_y, landing_x, landing_y) VALUES ('oldmap-smoke', 'oldmap', 'Old smoke', 'smoke', 'T',
         'Standing', 'Left', 'A', 'B', 1, '["x"]', 1, 1, 2, 2)`,
    )
    assert.equal((await api('GET', '/api/lineups/oldmap-smoke')).status, 200)

    await syncMapPool()

    const ids = (await api('GET', '/api/maps')).json.maps.map((m: { id: string }) => m.id)
    assert.ok(!ids.includes('oldmap'))
    assert.equal((await api('GET', '/api/lineups/oldmap-smoke')).status, 404)
    const all = (await api('GET', '/api/lineups')).json.lineups.map((l: { id: string }) => l.id)
    assert.ok(!all.includes('oldmap-smoke'))
  })
})

describe('admin from settings', () => {
  const login = (username: string, password: string) =>
    client()('POST', '/api/auth/login', { username, password })

  it('resets the admin password when ADMIN_PASSWORD changes', async () => {
    config.adminPassword = 'new-admin-password'
    await ensureAdmin()
    assert.equal((await login('admin', 'new-admin-password')).status, 200)
    assert.equal((await login('admin', 'admin-password')).status, 401)
  })

  it('ignores stray spaces around the settings', async () => {
    config.adminUsername = '  admin  '
    config.adminPassword = 'new-admin-password'
    await ensureAdmin()
    const users = await one("SELECT COUNT(*) AS n FROM users WHERE username LIKE '%admin%'")
    assert.equal(Number(users?.n), 1, 'no second admin with spaces in its name')
  })

  it('skips settings that break the sign-in rules', async () => {
    config.adminUsername = 'admin'
    config.adminPassword = 'short'
    await ensureAdmin()
    assert.equal((await login('admin', 'new-admin-password')).status, 200, 'password unchanged')
    config.adminPassword = 'admin-password'
    await ensureAdmin()
  })

  it('sends errors as JSON', async () => {
    const res = await app.request('/api/lineups/nope')
    assert.equal(res.status, 404)
    assert.match(res.headers.get('content-type') ?? '', /application\/json/)
  })
})

describe('migrations', () => {
  it('records applied migrations in schema_migrations', async () => {
    const row = await one('SELECT MAX(version) AS v FROM schema_migrations')
    assert.equal(Number(row?.v), loadMigrations().length)
  })

  it('is a no-op when run again', async () => {
    await migrate()
    const row = await one('SELECT COUNT(*) AS n FROM schema_migrations')
    assert.equal(Number(row?.n), loadMigrations().length)
  })
})

describe('security', () => {
  it('blocks cross-site form posts', async () => {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'username=a&password=b',
    })
    assert.equal(res.status, 403)
  })
})

after(() => {
  db.close()
  try {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch {
    // Windows can keep the file locked briefly after close; the OS temp folder gets cleaned anyway.
  }
})
