import Icon from './components/Icon'
import PanelPreview from './components/PanelPreview'
import LiveMethod from './components/LiveMethod'
import ExportMethod from './components/ExportMethod'
import { usePersistentState } from './hooks/usePersistentState'
import './App.css'

const REPO_URL = 'https://github.com/stanleyowen/iTrace'

const METHODS = [
  {
    key: 'live',
    icon: 'bolt',
    title: 'Live on Instagram',
    badge: 'Recommended',
    text: 'Paste a script into your browser console on instagram.com. You get up-to-date lists with profile photos, and you can unfollow in bulk.',
    meta: ['About a minute', 'Desktop browser'],
  },
  {
    key: 'export',
    icon: 'archive',
    title: 'From your data export',
    text: 'Upload the export Instagram prepares for you. No script and no requests to Instagram, so it’s the most cautious option.',
    meta: ['Export takes minutes to hours', 'Any device'],
  },
]

// The live method needs a desktop browser console; phones start on the export flow.
const DEFAULT_METHOD =
  typeof window !== 'undefined' && window.matchMedia?.('(max-width: 720px) and (pointer: coarse)').matches
    ? 'export'
    : 'live'

export default function App() {
  const [method, setMethod] = usePersistentState('itrace:method', DEFAULT_METHOD)

  return (
    <div className="page">
      <header className="topbar">
        <div className="container topbar-inner">
          <a className="brand" href="./" aria-label="iTrace home">
            <span className="brand-mark" aria-hidden="true">
              i
            </span>
            iTrace
          </a>
          <a className="btn ghost sm" href={REPO_URL} target="_blank" rel="noreferrer">
            <Icon name="github" /> <span className="hide-sm">Star on GitHub</span>
          </a>
        </div>
      </header>

      <main className="container">
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">Instagram follow-back checker</p>
            <h1>See who doesn’t follow you&nbsp;back.</h1>
            <p className="lede">
              Free and open source. iTrace runs entirely in your browser: no sign-up, no password, and no server
              ever sees your data.
            </p>
            <ul className="trust">
              <li>
                <Icon name="shield" size={15} /> Never asks for your password
              </li>
              <li>
                <Icon name="check" size={15} /> Nothing uploaded
              </li>
              <li>
                <Icon name="github" size={15} /> Open source
              </li>
            </ul>
          </div>
          <PanelPreview />
        </section>

        <section className="choose" aria-labelledby="choose-title">
          <h2 id="choose-title" className="section-title">
            Choose how to check
          </h2>
          <div className="methods" role="radiogroup" aria-labelledby="choose-title">
            {METHODS.map((m) => (
              <label key={m.key} className={`method ${method === m.key ? 'on' : ''}`}>
                <input
                  className="sr-only"
                  type="radio"
                  name="method"
                  value={m.key}
                  checked={method === m.key}
                  onChange={() => setMethod(m.key)}
                />
                <span className="method-top">
                  <span className="method-icon">
                    <Icon name={m.icon} size={18} />
                  </span>
                  {m.badge && <span className="badge">{m.badge}</span>}
                  <span className="radio" aria-hidden="true" />
                </span>
                <strong>{m.title}</strong>
                <span className="method-text">{m.text}</span>
                <span className="method-meta">
                  {m.meta.map((x) => (
                    <span key={x}>{x}</span>
                  ))}
                </span>
              </label>
            ))}
          </div>
        </section>

        {method === 'export' ? <ExportMethod /> : <LiveMethod />}
      </main>

      <footer className="container footer">
        <p>
          iTrace isn’t affiliated with Instagram or Meta. Automating actions may go against Instagram’s terms, so use
          it at your own risk.
        </p>
        <a href={REPO_URL} target="_blank" rel="noreferrer">
          <Icon name="github" size={14} /> Source on GitHub
        </a>
      </footer>
    </div>
  )
}
