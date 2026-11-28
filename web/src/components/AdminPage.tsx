import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import type { CsMap, LineupStatus, LineupWithMeta, UtilityType } from '../types'
import { STATUS_META, UTILITY_META } from '../types'
import { LineupEditor } from './LineupEditor'
import { LineupModal } from './LineupModal'
import { UtilityIcon } from './UtilityIcon'

interface Props {
  maps: CsMap[]
  /** Called after any change so the public lineup list can refresh. */
  onChanged: () => void
  onToast: (message: string) => void
}

type StatusTab = LineupStatus | 'all'
const TABS: StatusTab[] = ['pending', 'published', 'rejected', 'all']

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export function AdminPage({ maps, onChanged, onToast }: Props) {
  const [items, setItems] = useState<LineupWithMeta[]>([])
  const [total, setTotal] = useState(0)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [reloadKey, setReloadKey] = useState(0)

  const [tab, setTab] = useState<StatusTab>('pending')
  const [mapFilter, setMapFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState<UtilityType | 'all'>('all')
  const [query, setQuery] = useState('')

  const [editing, setEditing] = useState<LineupWithMeta | 'new' | null>(null)
  const [preview, setPreview] = useState<LineupWithMeta | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api.admin
      .lineups()
      .then((r) => {
        if (!alive) return
        setItems(r.lineups)
        setTotal(r.total)
        setLoadState('ready')
      })
      .catch(() => alive && setLoadState('error'))
    return () => {
      alive = false
    }
  }, [reloadKey])

  const closeEditor = useCallback(() => setEditing(null), [])
  const closePreview = useCallback(() => setPreview(null), [])

  const mapName = useMemo(() => new Map(maps.map((m) => [m.id, m.name])), [maps])

  const counts = useMemo(() => {
    const c: Record<StatusTab, number> = { pending: 0, published: 0, rejected: 0, all: items.length }
    for (const l of items) c[l.status]++
    return c
  }, [items])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items
      .filter(
        (l) =>
          (tab === 'all' || l.status === tab) &&
          (mapFilter === 'all' || l.map === mapFilter) &&
          (typeFilter === 'all' || l.type === typeFilter) &&
          (!q || `${l.title} ${l.from} ${l.to} ${l.author ?? ''}`.toLowerCase().includes(q)),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }, [items, tab, mapFilter, typeFilter, query])

  const upsert = (lineup: LineupWithMeta) =>
    setItems((prev) => (prev.some((l) => l.id === lineup.id) ? prev.map((l) => (l.id === lineup.id ? lineup : l)) : [lineup, ...prev]))

  const run = async (id: string, action: () => Promise<void>, done: string) => {
    setBusyId(id)
    try {
      await action()
      onToast(done)
      onChanged()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusyId(null)
    }
  }

  const setStatus = (l: LineupWithMeta, status: LineupStatus) =>
    run(l.id, async () => upsert(await api.admin.setStatus(l.id, status)), `"${l.title}" is now ${STATUS_META[status].label.toLowerCase()}`)

  const remove = (l: LineupWithMeta) =>
    run(
      l.id,
      async () => {
        await api.admin.remove(l.id)
        setItems((prev) => prev.filter((x) => x.id !== l.id))
        setTotal((t) => t - 1)
        setConfirmDelete(null)
      },
      `Deleted "${l.title}"`,
    )

  return (
    <section className="wrap section admin">
      <div className="admin-head">
        <div className="section-head">
          <h2>Manage lineups</h2>
          <p>Review submissions, edit, publish and delete lineups.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>+ New lineup</button>
      </div>

      <div className="admin-tabs" role="tablist" aria-label="Status">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'all' ? 'All' : STATUS_META[t].label}
            <span className="badge">{counts[t]}</span>
          </button>
        ))}
      </div>

      <div className="admin-filters">
        <div className="search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
          </svg>
          <input type="search" placeholder="Search title, spot or author" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search lineups" />
        </div>
        <select value={mapFilter} onChange={(e) => setMapFilter(e.target.value)} aria-label="Map">
          <option value="all">All maps</option>
          {maps.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as UtilityType | 'all')} aria-label="Utility">
          <option value="all">All utility</option>
          {(Object.keys(UTILITY_META) as UtilityType[]).map((t) => <option key={t} value={t}>{UTILITY_META[t].label}</option>)}
        </select>
      </div>

      {loadState === 'error' ? (
        <div className="empty">
          <p>Couldn't load lineups.</p>
          <button className="btn btn-ghost" onClick={() => { setLoadState('loading'); setReloadKey((k) => k + 1) }}>Try again</button>
        </div>
      ) : loadState === 'loading' ? (
        <div className="admin-list">
          {Array.from({ length: 5 }, (_, i) => <div key={i} className="admin-row skeleton" />)}
        </div>
      ) : visible.length === 0 ? (
        <div className="empty">
          <p>{tab === 'pending' && counts.pending === 0 ? 'No submissions waiting for review.' : 'No lineups match these filters.'}</p>
        </div>
      ) : (
        <ul className="admin-list">
          {visible.map((l) => {
            const busy = busyId === l.id
            return (
              <li key={l.id} className="admin-row" style={{ ['--util' as string]: UTILITY_META[l.type].color }}>
                <div className="admin-main">
                  <button className="admin-title" onClick={() => setPreview(l)}>
                    <UtilityIcon type={l.type} size={18} />
                    {l.title}
                  </button>
                  <p className="route">{l.from} <span>→</span> {l.to}</p>
                  <p className="admin-meta">
                    {mapName.get(l.map) ?? `${l.map} (not in pool)`}
                    <span className={`side side-${l.side.toLowerCase()}`}>{l.side}</span>
                    {l.throw} · by {l.author ?? 'unknown'} · updated {formatDate(l.updatedAt)}
                  </p>
                </div>
                <span className={`status status-${l.status}`}>{STATUS_META[l.status].label}</span>
                <div className="admin-actions">
                  {confirmDelete === l.id ? (
                    <>
                      <span className="muted">Delete for good?</span>
                      <button className="mini danger" disabled={busy} onClick={() => remove(l)}>Delete</button>
                      <button className="mini" onClick={() => setConfirmDelete(null)}>Keep</button>
                    </>
                  ) : (
                    <>
                      {l.status !== 'published' && (
                        <button className="mini primary" disabled={busy} onClick={() => setStatus(l, 'published')}>Publish</button>
                      )}
                      {l.status === 'pending' && (
                        <button className="mini" disabled={busy} onClick={() => setStatus(l, 'rejected')}>Reject</button>
                      )}
                      {l.status === 'published' && (
                        <button className="mini" disabled={busy} onClick={() => setStatus(l, 'pending')}>Unpublish</button>
                      )}
                      <button className="mini" disabled={busy} onClick={() => setEditing(l)}>Edit</button>
                      <button className="mini danger" disabled={busy} onClick={() => setConfirmDelete(l.id)}>Delete</button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {total > items.length && (
        <p className="hint">Showing the first {items.length} of {total} lineups.</p>
      )}

      {editing && (
        <LineupEditor
          lineup={editing === 'new' ? null : editing}
          maps={maps}
          defaultMap={mapFilter !== 'all' ? mapFilter : (maps[0]?.id ?? 'mirage')}
          onClose={closeEditor}
          onSaved={(l) => {
            const isNew = editing === 'new'
            upsert(l)
            if (isNew) setTotal((t) => t + 1)
            setEditing(null)
            onToast(isNew ? `Published "${l.title}"` : `Saved "${l.title}"`)
            onChanged()
          }}
        />
      )}

      {preview && (
        <LineupModal lineup={preview} map={maps.find((m) => m.id === preview.map)} saved={false} onClose={closePreview} />
      )}
    </section>
  )
}
