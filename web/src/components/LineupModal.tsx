import { useEffect, useRef, useState } from 'react'
import type { CsMap, Lineup } from '../types'
import { UTILITY_META } from '../types'
import { UtilityIcon } from './UtilityIcon'
import { Difficulty } from './LineupCard'

interface Props {
  lineup: Lineup
  map: CsMap | undefined
  saved: boolean
  onClose: () => void
  /** Omit to hide the save button (e.g. the admin preview). */
  onToggleSave?: () => void
}

export function LineupModal({ lineup, map, saved, onClose, onToggleSave }: Props) {
  const meta = UTILITY_META[lineup.type]
  const closeRef = useRef<HTMLButtonElement>(null)
  const [step, setStep] = useState(0)
  const [copied, setCopied] = useState(false)
  const [copiedPos, setCopiedPos] = useState(false)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') setStep((s) => Math.min(s + 1, lineup.steps.length - 1))
      if (e.key === 'ArrowLeft') setStep((s) => Math.max(s - 1, 0))
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [lineup, onClose])

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}${location.pathname}#${lineup.id}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }

  const copySetpos = async () => {
    if (!lineup.setpos) return
    try {
      await navigator.clipboard.writeText(lineup.setpos)
      setCopiedPos(true)
      setTimeout(() => setCopiedPos(false), 1500)
    } catch {
      /* clipboard unavailable; the command is still visible to select by hand */
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" style={{ ['--util' as string]: meta.color }}>
        <button ref={closeRef} className="modal-close" onClick={onClose} aria-label="Close">✕</button>

        <div className="modal-media" style={{ background: map?.bg ?? 'var(--panel-2)' }}>
          {lineup.mediaUrl &&
            (/\.(mp4|webm)(\?|$)/i.test(lineup.mediaUrl) ? (
              <video className="media-fill" src={lineup.mediaUrl} autoPlay muted loop playsInline />
            ) : (
              <img className="media-fill" src={lineup.mediaUrl} alt={`${lineup.title} lineup position`} />
            ))}
          <div className="viewfinder">
            <span className="vf-corner tl" /><span className="vf-corner tr" />
            <span className="vf-corner bl" /><span className="vf-corner br" />
            <span className="vf-cross" />
          </div>
          <div className="media-step">
            <span className="media-step-n">Step {step + 1}/{lineup.steps.length}</span>
            <p>{lineup.steps[step]}</p>
          </div>
          <div className="media-nav">
            <button onClick={() => setStep((s) => Math.max(s - 1, 0))} disabled={step === 0} aria-label="Previous step">‹</button>
            <button onClick={() => setStep((s) => Math.min(s + 1, lineup.steps.length - 1))} disabled={step === lineup.steps.length - 1} aria-label="Next step">›</button>
          </div>
        </div>

        <div className="modal-body">
          <div className="modal-kicker">
            <span className="card-type"><UtilityIcon type={lineup.type} size={16} /> {meta.label}</span>
            <span className="dot" />
            <span>{map?.name ?? lineup.map}</span>
            <span className={`side side-${lineup.side.toLowerCase()}`}>{lineup.side}</span>
          </div>
          <h2 id="modal-title">{lineup.title}</h2>
          <p className="route big">{lineup.from} <span>→</span> {lineup.to}</p>

          <dl className="spec">
            <div><dt>Throw</dt><dd>{lineup.throw}</dd></div>
            <div><dt>Click</dt><dd>{lineup.click}</dd></div>
            <div><dt>Difficulty</dt><dd><Difficulty level={lineup.difficulty} /></dd></div>
            <div><dt>Bind needed</dt><dd>{lineup.throw === 'Jump throw' ? 'Jump-throw bind' : 'No'}</dd></div>
          </dl>

          <ol className="steps">
            {lineup.steps.map((s, i) => (
              <li key={i} className={i === step ? 'active' : ''}>
                <button onClick={() => setStep(i)}>
                  <span className="step-n">{String(i + 1).padStart(2, '0')}</span>
                  <span>{s}</span>
                </button>
              </li>
            ))}
          </ol>

          {lineup.setpos && (
            <div className="setpos">
              <div className="setpos-head">
                <span>Console position</span>
                <button className="mini" onClick={copySetpos}>{copiedPos ? 'Copied ✓' : 'Copy'}</button>
              </div>
              <code>{lineup.setpos}</code>
              <small className="muted">Paste into the console on a server with sv_cheats 1 to stand on the spot.</small>
            </div>
          )}

          {!lineup.tickrateSafe && (
            <p className="warn">Timing-sensitive — practice on a local server before using it in a match.</p>
          )}

          <div className="modal-actions">
            {onToggleSave && (
              <button className={`btn ${saved ? 'btn-ghost' : 'btn-primary'}`} onClick={onToggleSave}>
                {saved ? 'Saved to deck ✓' : 'Save to deck'}
              </button>
            )}
            <button className="btn btn-ghost" onClick={copyLink}>{copied ? 'Link copied' : 'Copy link'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
