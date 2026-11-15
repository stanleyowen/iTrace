import { useEffect, useMemo, useState } from 'react'
import Icon from './Icon'
import Step from './Step'
import { usePersistentState } from '../hooks/usePersistentState'
import { DEFAULT_PRESET, SPEED_PRESETS, buildScript, estimateUnfollowMs, resolveConfig } from '../lib/script'
import { consoleShortcut, formatDuration } from '../lib/format'

const FIELDS = [
  { key: 'delayMs', label: 'Delay', unit: 'ms', step: 100 },
  { key: 'jitterMs', label: 'Random extra', unit: 'ms', step: 100 },
  { key: 'pauseEvery', label: 'Break every', unit: 'requests', step: 1 },
  { key: 'pauseMs', label: 'Break length', unit: 'ms', step: 500 },
]

const GROUPS = [
  { key: 'fetch', title: 'Loading lists', hint: 'Read-only requests.' },
  { key: 'unfollow', title: 'Unfollowing', hint: 'Keep the delay above 2,500 ms.' },
]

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
          {GROUPS.map((group) => (
            <fieldset key={group.key}>
              <legend>
                {group.title} <span>{group.hint}</span>
              </legend>
              {FIELDS.map((field) => (
                <label key={field.key} className="num-field">
                  <span>{field.label}</span>
                  <span className="num-input">
                    <input
                      type="number"
                      min="0"
                      step={field.step}
                      inputMode="numeric"
                      value={custom[group.key]?.[field.key] ?? ''}
                      onChange={(e) => updateField(group.key, field.key, e.target.value)}
                    />
                    <em>{field.unit}</em>
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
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
              Chrome may ask you to type <code>allow pasting</code> before it accepts pasted code.
              That’s a standard browser safeguard. Only paste code you trust; you can read this script in full.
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
