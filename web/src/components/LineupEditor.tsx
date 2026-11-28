import { useEffect, useState } from 'react'
import type { FormEvent, MouseEvent } from 'react'
import { api } from '../api'
import type { CsMap, LineupInput, LineupWithMeta, Point, Side, UtilityType } from '../types'
import { CLICKS, THROWS, UTILITY_META } from '../types'

interface Props {
  /** The lineup to edit, or null to create a new one. */
  lineup: LineupWithMeta | null
  maps: CsMap[]
  defaultMap: string
  onClose: () => void
  onSaved: (lineup: LineupWithMeta) => void
}

const blank = (map: string): LineupInput => ({
  map,
  title: '',
  type: 'smoke',
  side: 'T',
  throw: 'Standing',
  click: 'Left',
  from: '',
  to: '',
  difficulty: 1,
  steps: [],
  origin: { x: 50, y: 60 },
  landing: { x: 50, y: 40 },
  tickrateSafe: true,
  mediaUrl: null,
  setpos: null,
})

function toInput(l: LineupWithMeta): LineupInput {
  const { id: _id, status: _s, author: _a, createdAt: _c, updatedAt: _u, ...input } = l
  return input
}

const round1 = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 10) / 10

export function LineupEditor({ lineup, maps, defaultMap, onClose, onSaved }: Props) {
  const [draft, setDraft] = useState<LineupInput>(() => (lineup ? toInput(lineup) : blank(defaultMap)))
  // Steps are edited as one textarea, one step per line.
  const [stepsText, setStepsText] = useState(() => draft.steps.join('\n'))
  const [placing, setPlacing] = useState<'origin' | 'landing'>('origin')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  const set = <K extends keyof LineupInput>(key: K, value: LineupInput[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const setCoord = (which: 'origin' | 'landing', axis: keyof Point, value: number) =>
    setDraft((d) => ({ ...d, [which]: { ...d[which], [axis]: round1(value) } }))

  const pick = (e: MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const point = { x: round1(((e.clientX - r.left) / r.width) * 100), y: round1(((e.clientY - r.top) / r.height) * 100) }
    set(placing, point)
    if (placing === 'origin') setPlacing('landing')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const steps = stepsText.split('\n').map((s) => s.trim()).filter(Boolean)
    if (steps.length === 0) return setError('Add at least one step.')
    if (steps.length > 10) return setError('Use at most 10 steps.')
    const input: LineupInput = {
      ...draft,
      steps,
      mediaUrl: draft.mediaUrl?.trim() || null,
      setpos: draft.setpos?.trim() || null,
    }

    setBusy(true)
    setError(null)
    try {
      onSaved(lineup ? await api.admin.update(lineup.id, input) : await api.admin.create(input))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  const color = UTILITY_META[draft.type].color
  const mapMissing = !maps.some((m) => m.id === draft.map)
  const { origin, landing } = draft
  const mx = (origin.x + landing.x) / 2
  const my = (origin.y + landing.y) / 2 - 8

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="editor" role="dialog" aria-modal="true" aria-labelledby="editor-title" onSubmit={submit}>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        <h2 id="editor-title">{lineup ? 'Edit lineup' : 'New lineup'}</h2>
        {!lineup && <p className="muted">Lineups you add as an admin are published straight away.</p>}

        <div className="editor-grid">
          <div className="editor-fields">
            <label className="field">
              <span>Title</span>
              <input autoFocus value={draft.title} onChange={(e) => set('title', e.target.value)} minLength={3} maxLength={80} required />
            </label>

            <div className="field-row">
              <label className="field">
                <span>Map</span>
                <select value={draft.map} onChange={(e) => set('map', e.target.value)}>
                  {mapMissing && <option value={draft.map}>{draft.map} (not in pool)</option>}
                  {maps.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Utility</span>
                <select value={draft.type} onChange={(e) => set('type', e.target.value as UtilityType)}>
                  {(Object.keys(UTILITY_META) as UtilityType[]).map((t) => <option key={t} value={t}>{UTILITY_META[t].label}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Side</span>
                <select value={draft.side} onChange={(e) => set('side', e.target.value as Side)}>
                  <option value="T">T</option>
                  <option value="CT">CT</option>
                </select>
              </label>
            </div>

            <div className="field-row">
              <label className="field">
                <span>From</span>
                <input value={draft.from} onChange={(e) => set('from', e.target.value)} maxLength={60} placeholder="e.g. T spawn" required />
              </label>
              <label className="field">
                <span>To</span>
                <input value={draft.to} onChange={(e) => set('to', e.target.value)} maxLength={60} placeholder="e.g. Window" required />
              </label>
            </div>

            <div className="field-row">
              <label className="field">
                <span>Throw</span>
                <select value={draft.throw} onChange={(e) => set('throw', e.target.value as LineupInput['throw'])}>
                  {THROWS.map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Click</span>
                <select value={draft.click} onChange={(e) => set('click', e.target.value as LineupInput['click'])}>
                  {CLICKS.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Difficulty</span>
                <select value={draft.difficulty} onChange={(e) => set('difficulty', Number(e.target.value) as LineupInput['difficulty'])}>
                  <option value={1}>1 · Easy</option>
                  <option value={2}>2 · Medium</option>
                  <option value={3}>3 · Hard</option>
                </select>
              </label>
            </div>

            <label className="field">
              <span>Steps</span>
              <textarea
                rows={5}
                value={stepsText}
                onChange={(e) => setStepsText(e.target.value)}
                placeholder={'One step per line, e.g.\nStand in the corner by the boxes\nAim at the antenna tip\nLeft-click jump throw'}
                required
              />
              <small>One step per line, up to 10.</small>
            </label>

            <label className="field">
              <span>Image or video URL</span>
              <input
                type="url"
                value={draft.mediaUrl ?? ''}
                onChange={(e) => set('mediaUrl', e.target.value)}
                maxLength={500}
                placeholder="https://… (optional; .mp4 / .webm play as video)"
                pattern="https://.*"
              />
            </label>

            <label className="field">
              <span>setpos / setang</span>
              <input
                className="mono"
                value={draft.setpos ?? ''}
                onChange={(e) => set('setpos', e.target.value)}
                maxLength={200}
                spellCheck={false}
                placeholder="setpos 1422.89 36.40 -104.00;setang -13.80 -162.74 0.00"
              />
              <small>Optional. In game, type getpos in the console on the throw spot and paste the result here.</small>
            </label>

            <label className="toggle">
              <input type="checkbox" checked={!draft.tickrateSafe} onChange={(e) => set('tickrateSafe', !e.target.checked)} />
              <span className="toggle-track"><span /></span>
              Timing-sensitive (shows a warning)
            </label>
          </div>

          <div className="editor-radar">
            <div className="segmented">
              <button type="button" className={placing === 'origin' ? 'on' : ''} onClick={() => setPlacing('origin')}>Place throw spot</button>
              <button type="button" className={placing === 'landing' ? 'on' : ''} onClick={() => setPlacing('landing')}>Place landing</button>
            </div>
            <svg viewBox="0 0 100 100" className="radar-svg picker" onClick={pick} role="img" aria-label="Click to place the selected point">
              <defs>
                <pattern id="picker-grid" width="10" height="10" patternUnits="userSpaceOnUse">
                  <path d="M10 0H0V10" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="0.3" />
                </pattern>
              </defs>
              <rect width="100" height="100" fill="url(#picker-grid)" />
              <path d={`M${origin.x} ${origin.y} Q${mx} ${my} ${landing.x} ${landing.y}`} fill="none" stroke={color} strokeWidth="0.5" strokeDasharray="1.2 1" />
              <circle cx={origin.x} cy={origin.y} r={placing === 'origin' ? 2 : 1.4} fill="#0b0d10" stroke={color} strokeWidth="0.6" />
              <circle cx={landing.x} cy={landing.y} r={placing === 'landing' ? 4.5 : 3.4} fill={color} fillOpacity="0.25" stroke={color} strokeWidth="0.6" />
              <circle cx={landing.x} cy={landing.y} r="0.9" fill={color} />
            </svg>
            <div className="coords">
              {(['origin', 'landing'] as const).map((which) => (
                <div key={which}>
                  <span>{which === 'origin' ? 'Throw' : 'Landing'}</span>
                  {(['x', 'y'] as const).map((axis) => (
                    <label key={axis}>
                      {axis}
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.1}
                        value={draft[which][axis]}
                        onChange={(e) => setCoord(which, axis, Number(e.target.value))}
                      />
                    </label>
                  ))}
                </div>
              ))}
            </div>
            <small className="muted">Radar positions run from 0 to 100 across and down.</small>
          </div>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="editor-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : lineup ? 'Save changes' : 'Publish lineup'}
          </button>
        </div>
      </form>
    </div>
  )
}
