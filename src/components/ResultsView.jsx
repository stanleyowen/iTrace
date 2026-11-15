import { useDeferredValue, useMemo, useState } from 'react'
import Icon from './Icon'
import { usePersistentState } from '../hooks/usePersistentState'
import { compareLists } from '../lib/exportReader'
import { downloadCsv, formatMonth, formatNumber } from '../lib/format'

const PAGE = 200

const TABS = [
  { key: 'notBack', label: 'Not following back', blurb: 'You follow them. They don’t follow you.', since: 'You followed' },
  { key: 'fans', label: 'Fans', blurb: 'They follow you. You don’t follow them.', since: 'Followed you' },
  { key: 'mutual', label: 'Mutual', blurb: 'You follow each other.', since: 'You followed' },
]

const SORTS = {
  recent: { label: 'Newest first', fn: (a, b) => b.ts - a.ts },
  oldest: { label: 'Oldest first', fn: (a, b) => a.ts - b.ts },
  az: { label: 'A–Z', fn: (a, b) => a.username.localeCompare(b.username) },
}

const profileUrl = (username) => `https://www.instagram.com/${encodeURIComponent(username)}/`

export default function ResultsView({ lists }) {
  const groups = useMemo(() => compareLists(lists), [lists])
  const [tab, setTab] = useState('notBack')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const [hideReviewed, setHideReviewed] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const [copied, setCopied] = useState(false)
  // Same key as earlier versions so "reviewed" marks carry over.
  const [reviewed, setReviewed] = usePersistentState('ig-tracker-visited-usernames', [])
  const reviewedSet = useMemo(() => new Set(reviewed), [reviewed])
  const deferredQuery = useDeferredValue(query)

  const activeTab = TABS.find((t) => t.key === tab)

  const items = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase().replace(/^@/, '')
    let list = groups[tab]
    if (q) list = list.filter((u) => u.username.includes(q))
    if (hideReviewed) list = list.filter((u) => !reviewedSet.has(u.username))
    return [...list].sort(SORTS[sort].fn)
  }, [groups, tab, deferredQuery, hideReviewed, reviewedSet, sort])

  const shown = items.slice(0, limit)

  function toggleReviewed(username, force) {
    setReviewed((prev) => {
      const has = prev.includes(username)
      const next = force ?? !has
      if (next === has) return prev
      return next ? [...prev, username] : prev.filter((u) => u !== username)
    })
  }

  function changeTab(key) {
    setTab(key)
    setLimit(PAGE)
  }

  async function copyList() {
    try {
      await navigator.clipboard.writeText(items.map((u) => u.username).join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      /* clipboard blocked; CSV export is the fallback */
    }
  }

  function exportCsv() {
    downloadCsv(
      `itrace-${tab}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['username', 'profile_url', 'since', 'reviewed'],
      items.map((u) => [
        u.username,
        profileUrl(u.username),
        u.ts ? new Date(u.ts * 1000).toISOString().slice(0, 10) : '',
        reviewedSet.has(u.username),
      ]),
    )
  }

  const stats = [
    { label: 'Following', value: lists.following.size },
    { label: 'Followers', value: lists.followers.size },
    { label: 'Don’t follow back', value: groups.notBack.length, highlight: true },
    { label: 'Fans', value: groups.fans.length },
  ]

  return (
    <section className="card results" aria-labelledby="results-title">
      <header className="results-head">
        <div>
          <h2 id="results-title">Results</h2>
          <p>From your export. To unfollow in bulk, use the live method.</p>
        </div>
      </header>

      <dl className="stat-grid">
        {stats.map((s) => (
          <div key={s.label} className={s.highlight ? 'hl' : ''}>
            <dt>{s.label}</dt>
            <dd>{formatNumber(s.value)}</dd>
          </div>
        ))}
      </dl>

      <div className="tabs" role="tablist" aria-label="Relationship">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className="tab"
            onClick={() => changeTab(t.key)}
          >
            {t.label}
            <span className="count">{formatNumber(groups[t.key].length)}</span>
          </button>
        ))}
      </div>

      <div className="toolbar">
        <label className="search">
          <Icon name="search" />
          <input
            type="search"
            placeholder="Search username"
            aria-label="Search username"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(PAGE)
            }}
          />
        </label>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          {Object.entries(SORTS).map(([key, s]) => (
            <option key={key} value={key}>
              {s.label}
            </option>
          ))}
        </select>
        <label className="toggle">
          <input type="checkbox" checked={hideReviewed} onChange={(e) => setHideReviewed(e.target.checked)} />
          <span>Hide reviewed</span>
        </label>
        <div className="toolbar-end">
          <button type="button" className="btn ghost sm" onClick={copyList} disabled={!items.length}>
            <Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="btn ghost sm" onClick={exportCsv} disabled={!items.length}>
            <Icon name="download" size={14} /> CSV
          </button>
        </div>
      </div>

      <p className="tab-blurb">
        {activeTab.blurb}
        {items.length !== groups[tab].length && ` Showing ${formatNumber(items.length)} of ${formatNumber(groups[tab].length)}.`}
      </p>

      {shown.length ? (
        <ul className="user-list">
          {shown.map((u) => {
            const isReviewed = reviewedSet.has(u.username)
            return (
              <li key={u.username} className={isReviewed ? 'reviewed' : ''}>
                <span className="avatar" aria-hidden="true">
                  {u.username.charAt(0)}
                </span>
                <a
                  className="who"
                  href={profileUrl(u.username)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => toggleReviewed(u.username, true)}
                >
                  <span className="handle">{u.username}</span>
                  {u.ts > 0 && (
                    <span className="since">
                      {activeTab.since} · {formatMonth(u.ts)}
                    </span>
                  )}
                </a>
                <button
                  type="button"
                  className={`review ${isReviewed ? 'on' : ''}`}
                  aria-pressed={isReviewed}
                  onClick={() => toggleReviewed(u.username)}
                  title={isReviewed ? 'Reviewed. Click to unmark.' : 'Mark as reviewed'}
                >
                  <Icon name="check" size={14} />
                  <span>{isReviewed ? 'Reviewed' : 'Mark reviewed'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="empty">
          {query || hideReviewed
            ? 'No accounts match.'
            : tab === 'notBack'
              ? 'Everyone you follow follows you back.'
              : 'Nothing here.'}
        </p>
      )}

      {items.length > shown.length && (
        <button type="button" className="btn secondary show-more" onClick={() => setLimit((l) => l + PAGE)}>
          Show more ({formatNumber(items.length - shown.length)} left)
        </button>
      )}
    </section>
  )
}
