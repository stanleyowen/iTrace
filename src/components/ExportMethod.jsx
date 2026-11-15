import { useRef, useState } from 'react'
import Icon from './Icon'
import Step from './Step'
import ResultsView from './ResultsView'
import { readExportFiles } from '../lib/exportReader'
import { formatNumber } from '../lib/format'

function ListStatus({ label, count, waitingFor }) {
  const ready = count > 0
  return (
    <li className={`list-status ${ready ? 'ready' : ''}`}>
      <span className="dot" aria-hidden="true">
        {ready && <Icon name="check" size={12} />}
      </span>
      <span className="ls-label">{label}</span>
      <span className="ls-value">{ready ? `${formatNumber(count)} accounts` : `Waiting for ${waitingFor}`}</span>
    </li>
  )
}

export default function ExportMethod() {
  const [lists, setLists] = useState(null)
  const [sources, setSources] = useState([])
  const [problems, setProblems] = useState([])
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef(null)

  async function addFiles(fileList) {
    const files = [...(fileList || [])]
    if (!files.length) return
    setBusy(true)
    try {
      const result = await readExportFiles(files, lists ?? undefined)
      setLists(result.lists)
      setSources((prev) => [...prev, ...result.sources])
      setProblems(result.problems)
    } catch (error) {
      setProblems([error.message || 'Something went wrong reading those files.'])
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function reset() {
    setLists(null)
    setSources([])
    setProblems([])
  }

  const followingCount = lists?.following.size ?? 0
  const followersCount = lists?.followers.size ?? 0
  const ready = followingCount > 0 && followersCount > 0

  return (
    <>
      <section className="card flow" aria-label="Check from your data export">
        <ol className="steps">
          <Step n={1} title="Request your export from Instagram">
            <details className="disclosure" open={!sources.length}>
              <summary>
                How to request it <Icon name="chevron" size={14} />
              </summary>
              <ol className="substeps">
                <li>
                  Open{' '}
                  <a href="https://accountscenter.instagram.com/info_and_permissions/" target="_blank" rel="noreferrer">
                    Accounts Center → Your information and permissions
                  </a>
                  .
                </li>
                <li>
                  Choose <strong>Export your information</strong>, then <strong>Create export</strong>.
                </li>
                <li>Pick your Instagram account and choose <strong>Export to device</strong>.</li>
                <li>
                  Under <strong>Customize information</strong>, select only{' '}
                  <strong>Followers and following</strong>. A smaller export arrives faster.
                </li>
                <li>
                  Set <strong>Date range</strong> to <strong>All time</strong> and <strong>Format</strong> to{' '}
                  <strong>JSON</strong>.
                </li>
                <li>Start the export. Instagram notifies you when the download is ready.</li>
              </ol>
            </details>
          </Step>

          <Step n={2} title="Add the export here">
            <label
              className={`dropzone ${dragging ? 'is-dragging' : ''} ${busy ? 'is-busy' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragging(false)
                addFiles(e.dataTransfer.files)
              }}
            >
              <input
                ref={inputRef}
                className="sr-only"
                type="file"
                multiple
                accept=".zip,.json,application/zip,application/json"
                onChange={(e) => addFiles(e.target.files)}
              />
              <span className="dz-icon">
                <Icon name={busy ? 'refresh' : 'upload'} size={20} className={busy ? 'spin' : ''} />
              </span>
              <strong>{busy ? 'Reading files…' : 'Drop the .zip here, or click to browse'}</strong>
              <span>
                No need to unzip it. You can also add the JSON files from{' '}
                <code>connections/followers_and_following</code>: <code>following.json</code> and every{' '}
                <code>followers_N.json</code>.
              </span>
            </label>

            {(sources.length > 0 || problems.length > 0) && (
              <div className="file-status">
                <ul className="list-statuses">
                  <ListStatus label="Following" count={followingCount} waitingFor="following.json" />
                  <ListStatus label="Followers" count={followersCount} waitingFor="followers_1.json" />
                </ul>
                {sources.length > 0 && (
                  <p className="sources">
                    <Icon name="file" size={14} />
                    {sources.map((s) => s.name).join(', ')}
                  </p>
                )}
                {problems.map((problem) => (
                  <p key={problem} className="problem" role="alert">
                    {problem}
                  </p>
                ))}
                {sources.length > 0 && (
                  <button type="button" className="btn ghost sm" onClick={reset}>
                    Start over
                  </button>
                )}
              </div>
            )}

            <p className="hint">
              <Icon name="shield" size={14} />
              <span>Files are read on your device. Nothing is uploaded.</span>
            </p>
          </Step>
        </ol>
      </section>

      {ready && <ResultsView lists={lists} />}
    </>
  )
}
