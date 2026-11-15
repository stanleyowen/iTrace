import { useEffect, useMemo, useState } from 'react'
import Icon from './Icon'
import Step from './Step'
import { usePersistentState } from '../hooks/usePersistentState'
import { DEFAULT_PRESET, MIN, SPEED_PRESETS, buildScript, estimateUnfollowMs, resolveConfig } from '../lib/script'
import { consoleShortcut, formatDuration } from '../lib/format'

// Values are stored in ms / counts (what the script uses) but edited in seconds.
// Unfollowing comes first: it's the pacing Instagram actually enforces.
const GROUPS = [
  {
    key: 'unfollow',
    title: 'Unfollowing',
    hint: 'Instagram watches this closely.',
    countUnit: 'unfollows',
    waitLabel: 'Wait between',
  },
  {
    key: 'fetch',
    title: 'Loading lists',
    hint: 'Read-only, so lower risk.',
    countUnit: 'pages',
    waitLabel: 'Wait between',
  },
]

const fieldsFor = (group) => [
  { key: 'delayMs', label: group.waitLabel, unit: 's', scale: 1000 },
  { key: 'jitterMs', label: 'Random extra, up to', unit: 's', scale: 1000 },
  { key: 'pauseEvery', label: 'Break every', unit: group.countUnit, scale: 1 },
  { key: 'pauseMs', label: 'Break length', unit: 's', scale: 1000 },
]

const RISKY_UNFOLLOW_MS = 2000

const toText = (value, scale) =>
  value === '' || value === null || value === undefined || !Number.isFinite(Number(value))
    ? ''
    : String(Number(value) / scale)

/** '' means "fall back to the default"; null means "not a number yet, don't commit". */
function fromText(text, scale) {
  if (text.trim() === '') return ''
  const n = Number(text)
  return Number.isFinite(n) ? Math.round(n * scale) : null
}

/** Text input so "1." and "0.5" can be typed freely; commits ms/counts upward. */
function NumberField({ id, label, unit, scale, value, onChange }) {
  const [draft, setDraft] = useState(() => toText(value, scale))
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    if (fromText(draft, scale) !== value) setDraft(toText(value, scale))
  }

  function handleChange(event) {
    const pattern = scale === 1 ? /[^0-9]/g : /[^0-9.]/g
    const text = event.target.value.replace(pattern, '').replace(/(\..*)\./g, '$1')
    setDraft(text)
    const next = fromText(text, scale)
    if (next !== null) onChange(next)
  }

  return (
    <div className="num-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="num-input"
        type="text"
        inputMode={scale === 1 ? 'numeric' : 'decimal'}
        autoComplete="off"
        value={draft}
        onChange={handleChange}
      />
      <span className="num-unit">{unit}</span>
    </div>
  )
}

function SpeedSettings({ preset, setPreset, custom, setCustom, config }) {
  const options = [...Object.entries(SPEED_PRESETS), ['custom', { label: 'Custom', hint: 'Set your own pacing.' }]]
  const current = options.find(([key]) => key === preset)?.[1] ?? SPEED_PRESETS[DEFAULT_PRESET]
  const fiftyIn = formatDuration(estimateUnfollowMs(50, config.unfollow))

  function choose(key) {
    if (key === 'custom' && !custom) setCustom(resolveConfig(preset))
    setPreset(key)
  }

  function updateField(group, field, value) {
    setCustom((prev) => ({ ...prev, [group]: { ...prev?.[group], [field]: value } }))
  }

  return (
    <div className="speed">
      <div className="speed-head">
        <span className="label">Speed</span>
        <div className="segmented" role="radiogroup" aria-label="Speed">
          {options.map(([key, option]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={preset === key}
              className={preset === key ? 'on' : ''}
              onClick={() => choose(key)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <p className="speed-summary">
        {current.hint} Unfollowing 50 accounts takes about <strong>{fiftyIn}</strong>.
      </p>

      {preset === 'custom' && custom && (
        <div className="custom-grid">
          {GROUPS.map((group) => {
            const headingId = `pace-${group.key}`
            const rawDelay = Number(custom[group.key]?.delayMs)
            const minDelay = MIN[group.key].delayMs
            const clamped = Number.isFinite(rawDelay) && custom[group.key]?.delayMs !== '' && rawDelay < minDelay
            const risky = group.key === 'unfollow' && config.unfollow.delayMs < RISKY_UNFOLLOW_MS
            return (
              <div key={group.key} className="pace-group" role="group" aria-labelledby={headingId}>
                <div className="pace-head">
                  <h4 id={headingId}>{group.title}</h4>
                  <p>{group.hint}</p>
                </div>
                {fieldsFor(group).map((field) => (
                  <NumberField
                    key={field.key}
                    id={`${group.key}-${field.key}`}
                    label={field.label}
                    unit={field.unit}
                    scale={field.scale}
                    value={custom[group.key]?.[field.key] ?? ''}
                    onChange={(v) => updateField(group.key, field.key, v)}
                  />
                ))}
                {(risky || clamped) && (
                  <p className="pace-warn" role="status">
                    <Icon name="info" size={14} />
                    <span>
                      {clamped && `The shortest wait iTrace allows is ${minDelay / 1000} s, so it will use that. `}
                      {risky && `Under ${RISKY_UNFOLLOW_MS / 1000} s between unfollows, a temporary block is much more likely.`}
                    </span>
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function LiveMethod() {
  const [preset, setPreset] = usePersistentState('itrace:speed', DEFAULT_PRESET)
  const [custom, setCustom] = usePersistentState('itrace:custom-speed', null)
  const [showCode, setShowCode] = useState(false)
  const [copyState, setCopyState] = useState('idle') // idle | copied | failed

  const config = useMemo(() => resolveConfig(preset, custom), [preset, custom])
  const script = useMemo(() => buildScript(config), [config])
  const [shortcut] = useState(consoleShortcut)
  const sizeKb = Math.round(script.length / 1024)

  useEffect(() => {
    if (copyState !== 'copied') return
    const timer = setTimeout(() => setCopyState('idle'), 2000)
    return () => clearTimeout(timer)
  }, [copyState])

  async function copy() {
    try {
      await navigator.clipboard.writeText(script)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
      setShowCode(true)
    }
  }

  return (
    <section className="card flow" aria-label="Check live on Instagram">
      <ol className="steps">
        <Step n={1} title="Open Instagram and log in">
          <p>
            Use a desktop browser. The script uses the session you’re already logged in with,
            so it never sees your password.
          </p>
          <a className="btn secondary" href="https://www.instagram.com/" target="_blank" rel="noreferrer">
            Open instagram.com <Icon name="arrowUpRight" size={14} />
          </a>
        </Step>

        <Step n={2} title="Open the console">
          <p>
            On the Instagram tab, press{' '}
            <span className="keys">
              {shortcut.keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </span>{' '}
            in {shortcut.browser}. Or right-click the page, choose <strong>Inspect</strong>, then open
            the <strong>Console</strong> tab.
          </p>
          {shortcut.note && <p className="hint">{shortcut.note}</p>}
        </Step>

        <Step n={3} title="Copy the script, paste it in, and press Enter">
          <SpeedSettings
            preset={preset}
            setPreset={setPreset}
            custom={custom}
            setCustom={setCustom}
            config={config}
          />
          <div className="copy-row">
            <button type="button" className="btn primary lg" onClick={copy}>
              <Icon name={copyState === 'copied' ? 'check' : 'copy'} />
              {copyState === 'copied' ? 'Copied to clipboard' : 'Copy script'}
            </button>
            <button
              type="button"
              className="btn ghost"
              aria-expanded={showCode}
              onClick={() => setShowCode((v) => !v)}
            >
              {showCode ? 'Hide script' : 'View script'}
            </button>
            <span className="meta">{sizeKb} KB, readable source</span>
          </div>
          {copyState === 'failed' && (
            <p className="hint error-text">Couldn’t copy automatically. Select the script below and copy it.</p>
          )}
          <p className="hint">
            <Icon name="info" size={14} />
            <span>
              {shortcut.asksAllowPasting && (
                <>
                  {shortcut.browser} may ask you to type <code>allow pasting</code> before it accepts pasted code.
                  That’s a standard browser safeguard.{' '}
                </>
              )}
              Only paste code you trust; you can read this script in full.
            </span>
          </p>
          {showCode && (
            <pre className="code" tabIndex={0}>
              {script}
            </pre>
          )}
        </Step>

        <Step n={4} title="Review and unfollow in the panel">
          <p>
            A panel opens on top of Instagram. Star the accounts you want to keep, select the rest, and
            unfollow. Results are cached for 24 hours, so running the script again opens instantly.
          </p>
        </Step>
      </ol>

      <aside className="callout">
        <Icon name="shield" size={18} />
        <div>
          <strong>Stay under Instagram’s limits.</strong> Instagram restricts accounts that unfollow too many
          people too fast, usually somewhere around 150 a day. If Instagram pushes back, iTrace stops
          on its own. Wait a day before you continue.
        </div>
      </aside>
    </section>
  )
}
