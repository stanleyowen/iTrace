/**
 * iTrace — Instagram follow-back checker (live overlay)
 * https://github.com/stanleyowen/iTrace
 *
 * Paste into the DevTools console while logged in on https://www.instagram.com.
 * It reads your followers and following with your own session, shows the result
 * in a panel on the page, and can unfollow accounts you pick. Requests only go to
 * instagram.com; results are cached in this browser's localStorage.
 */
;(async (CONFIG) => {
  'use strict'

  const VERSION = '2.1.0'
  const APP_ID = '936619743392459'
  const PAGE_SIZE = 50
  const CACHE_MAX_AGE = 24 * 60 * 60 * 1000
  const RENDER_STEP = 150
  const DAILY_UNFOLLOW_HINT = 150
  const STORE = 'itrace:v2:'

  if (!/(^|\.)instagram\.com$/.test(location.hostname)) {
    window.alert('iTrace: open https://www.instagram.com, log in, then run this script there.')
    return
  }

  // A previous run (if any) stops its loops and removes its panel.
  window.__itrace?.destroy?.()
  let destroyed = false

  /* ------------------------------------------------------------------ utils */

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const jitter = (max) => (max > 0 ? Math.floor(Math.random() * max) : 0)
  const num = new Intl.NumberFormat()

  function getCookie(name) {
    const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'))
    return match ? decodeURIComponent(match[1]) : ''
  }

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(STORE + key)
        return raw ? JSON.parse(raw) : fallback
      } catch {
        return fallback
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(STORE + key, JSON.stringify(value))
        return true
      } catch {
        return false
      }
    },
  }

  function formatDuration(ms) {
    const s = Math.max(1, Math.round(ms / 1000))
    if (s < 60) return s + 's'
    const m = Math.round(s / 60)
    if (m < 60) return m + ' min'
    return Math.floor(m / 60) + ' h ' + (m % 60) + ' min'
  }

  function timeAgo(ts) {
    const s = (Date.now() - ts) / 1000
    if (s < 60) return 'just now'
    if (s < 3600) return Math.floor(s / 60) + ' min ago'
    if (s < 86400) return Math.floor(s / 3600) + ' h ago'
    return Math.floor(s / 86400) + ' d ago'
  }

  /** Waits `ms`, returning false early if the panel is closed or `stop()` is true. */
  async function wait(ms, stop = () => false, onTick) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (destroyed || stop()) return false
      onTick?.(end - Date.now())
      await sleep(Math.min(250, end - Date.now()))
    }
    return !destroyed && !stop()
  }

  /** Delay after the `step`-th request, with a longer break every `pauseEvery` steps. */
  function pace(step, cfg, stop, onTick) {
    let ms = cfg.delayMs + jitter(cfg.jitterMs)
    if (cfg.pauseEvery > 0 && step % cfg.pauseEvery === 0) ms += cfg.pauseMs + jitter(cfg.jitterMs)
    return wait(ms, stop, onTick)
  }

  function estimate(count, cfg) {
    if (count <= 1) return 0
    const gaps = count - 1
    const breaks = cfg.pauseEvery > 0 ? Math.floor(gaps / cfg.pauseEvery) : 0
    return gaps * (cfg.delayMs + cfg.jitterMs / 2) + breaks * (cfg.pauseMs + cfg.jitterMs / 2)
  }

  /* -------------------------------------------------------------------- api */

  class IgError extends Error {
    constructor(kind, message, status) {
      super(message)
      this.kind = kind
      this.status = status
    }
  }

  const RATE_LIMIT_RE = /wait a few minutes|try again later|rate.?limit|feedback_required|spam/i

  /** GET an Instagram web API path with the headers the web client sends. */
  async function ig(path) {
    const headers = { 'x-ig-app-id': APP_ID, 'x-requested-with': 'XMLHttpRequest' }
    try {
      const claim = sessionStorage.getItem('www-claim-v2')
      if (claim) headers['x-ig-www-claim'] = claim
    } catch {
      /* sessionStorage unavailable */
    }
    const init = { headers, credentials: 'include' }

    let res
    try {
      res = await fetch(path, init)
    } catch {
      throw new IgError('network', 'Network error. Check your connection.')
    }
    const data = await res.json().catch(() => null)
    const message = String((data && (data.feedback_message || data.message)) || '')

    if (res.status === 429 || data?.spam || RATE_LIMIT_RE.test(message)) {
      throw new IgError('rate_limit', message || 'Instagram is limiting requests right now.', res.status)
    }
    if (/checkpoint|challenge/i.test(message)) {
      throw new IgError('auth', 'Instagram wants to confirm it’s you. Refresh instagram.com, complete the check, then run iTrace again.', res.status)
    }
    if (res.status === 401 || data?.require_login || /login_required/i.test(message) || (!data && /accounts\/login/.test(res.url))) {
      throw new IgError('auth', 'You appear to be logged out. Log in to Instagram, then run iTrace again.', res.status)
    }
    if (!res.ok || !data || data.status !== 'ok') {
      const kind = res.status === 404 || res.status === 405 ? 'not_found' : 'http'
      throw new IgError(kind, message || 'Instagram returned an unexpected response (HTTP ' + res.status + ').', res.status)
    }
    return data
  }

  // Back-off schedule per error kind; other kinds (auth, not_found) fail immediately.
  const RETRY = {
    rate_limit: [60e3, 180e3, 300e3],
    network: [3e3, 10e3, 30e3],
    http: [3e3, 10e3, 30e3],
  }

  async function withRetry(task, onWait) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await task()
      } catch (error) {
        const plan = RETRY[error.kind]
        if (!plan || attempt >= plan.length) throw error
        const waited = await wait(plan[attempt] + jitter(2000), undefined, (left) => onWait(error, left))
        if (!waited) throw new IgError('cancelled', 'Cancelled.')
      }
    }
  }

  function slimUser(raw) {
    return {
      id: String(raw.pk ?? raw.pk_id ?? raw.id ?? ''),
      username: String(raw.username || ''),
      name: String(raw.full_name || ''),
      pic: String(raw.profile_pic_url || ''),
      verified: Boolean(raw.is_verified),
      private: Boolean(raw.is_private),
    }
  }

  async function fetchViewer(viewerId) {
    try {
      const { user } = await ig('/api/v1/users/' + viewerId + '/info/')
      return {
        id: viewerId,
        username: user.username || '',
        followerCount: Number(user.follower_count) || 0,
        followingCount: Number(user.following_count) || 0,
      }
    } catch (error) {
      if (error.kind === 'auth') throw error
      // Totals only drive the progress bar; carry on without them.
      return { id: viewerId, username: '', followerCount: 0, followingCount: 0 }
    }
  }

  async function fetchList(viewerId, kind, onPage, onWait) {
    const byId = new Map() // dedupes, and keeps Instagram's order
    let cursor = ''
    for (let page = 1; ; page += 1) {
      const params = new URLSearchParams({ count: String(PAGE_SIZE) })
      if (kind === 'followers') params.set('search_surface', 'follow_list_page')
      if (cursor) params.set('max_id', cursor)

      const data = await withRetry(
        () => ig('/api/v1/friendships/' + viewerId + '/' + kind + '/?' + params),
        onWait,
      )
      for (const raw of data.users || []) {
        const user = slimUser(raw)
        if (user.id && user.username) byId.set(user.id, user)
      }
      onPage(byId.size)

      const next = data.next_max_id ? String(data.next_max_id) : ''
      if (!next || next === cursor) break
      cursor = next
      if (!(await pace(page, CONFIG.fetch))) throw new IgError('cancelled', 'Cancelled.')
    }
    return [...byId.values()]
  }

  /*
   * Unfollow uses the same GraphQL mutation as Instagram's own Unfollow button
   * (usePolarisUnfollowMutation). UNFOLLOW_DOC_ID is a persisted-query id that
   * Instagram rotates when it ships a new web build; if unfollows start failing
   * with "outdated", capture the new doc_id from DevTools (Network → filter
   * "graphql" → fb_api_req_friendly_name: usePolarisUnfollowMutation).
   */
  const UNFOLLOW_DOC_ID = '27789106940691111'
  const UNFOLLOW_FRIENDLY_NAME = 'usePolarisUnfollowMutation'
  const ASBD_ID = '359341'

  /** Page tokens Instagram embeds in its HTML (fb_dtsg, lsd, actor id). Read once. */
  let pageTokens = null
  function readPageTokens() {
    if (pageTokens) return pageTokens
    const fromRequire = (name) => {
      try {
        return window.require?.(name)?.token || ''
      } catch {
        return ''
      }
    }
    let dtsg = fromRequire('DTSGInitialData')
    let lsd = fromRequire('LSD')
    let actor = ''
    for (const script of document.scripts) {
      const text = script.textContent
      if (!text) continue
      dtsg ||= text.match(/"DTSGInitialData",\[\],\{"token":"([^"]+)"/)?.[1] || ''
      lsd ||= text.match(/"LSD",\[\],\{"token":"([^"]+)"/)?.[1] || ''
      actor ||= text.match(/"actorID":"(\d+)"/)?.[1] || ''
      if (dtsg && lsd && actor) break
    }
    if (!dtsg || !lsd) return null
    pageTokens = { dtsg, lsd, actor }
    return pageTokens
  }

  /** Instagram's GraphQL responses may be prefixed with "for (;;);" or stream several JSON lines. */
  function parseGraphql(text) {
    const body = text.replace(/^for \(;;\);/, '').trim()
    try {
      return JSON.parse(body)
    } catch {
      try {
        return JSON.parse(body.split('\n')[0])
      } catch {
        return null
      }
    }
  }

  async function unfollowUser(id) {
    const csrfToken = getCookie('csrftoken')
    if (!csrfToken) throw new IgError('auth', 'Missing csrftoken cookie. Refresh Instagram and try again.')
    const tokens = readPageTokens()
    if (!tokens) {
      throw new IgError('auth', 'Couldn’t read Instagram’s page tokens. Refresh instagram.com, then run iTrace again.')
    }

    const form = new URLSearchParams({
      __d: 'www',
      __user: '0',
      __a: '1',
      __comet_req: '7',
      fb_dtsg: tokens.dtsg,
      jazoest: '2' + [...tokens.dtsg].reduce((sum, ch) => sum + ch.charCodeAt(0), 0),
      lsd: tokens.lsd,
      fb_api_caller_class: 'RelayModern',
      fb_api_req_friendly_name: UNFOLLOW_FRIENDLY_NAME,
      server_timestamps: 'true',
      variables: JSON.stringify({ target_user_id: String(id), container_module: 'profile' }),
      doc_id: UNFOLLOW_DOC_ID,
    })
    if (tokens.actor) form.set('av', tokens.actor)

    let res
    try {
      res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'x-csrftoken': csrfToken,
          'x-ig-app-id': APP_ID,
          'x-asbd-id': ASBD_ID,
          'x-fb-lsd': tokens.lsd,
          'x-fb-friendly-name': UNFOLLOW_FRIENDLY_NAME,
        },
        credentials: 'include',
        body: form,
      })
    } catch {
      throw new IgError('network', 'Network error. Check your connection.')
    }
    const data = parseGraphql(await res.text().catch(() => ''))

    // Success only when Instagram confirms we no longer follow them.
    const status = data?.data?.xdt_destroy_friendship?.friendship_status
    if (res.ok && status && status.following === false) return

    // Failed — classify it so a block halts the queue instead of hammering on.
    const errors = Array.isArray(data?.errors) ? data.errors : []
    const message = String(
      data?.feedback_message || data?.message || errors.map((e) => e?.message || e?.summary || '').join(' ') || '',
    )
    if (res.status === 429 || data?.spam || RATE_LIMIT_RE.test(message)) {
      throw new IgError('rate_limit', message || 'Instagram is limiting unfollows right now.', res.status)
    }
    if (res.status === 401 || data?.require_login || /login_required|checkpoint|challenge/i.test(message)) {
      throw new IgError('auth', 'Instagram needs you to log in or confirm it’s you. Refresh instagram.com, then try again.', res.status)
    }
    if (/persisted|doc_?id|document/i.test(message) || (res.ok && data?.data && !('xdt_destroy_friendship' in data.data))) {
      throw new IgError('outdated', 'Instagram changed its unfollow request, so iTrace stopped. Check for an updated iTrace script.', res.status)
    }
    if (status?.following) throw new IgError('http', 'Instagram didn’t unfollow this account.', res.status)
    throw new IgError('http', message || 'Unfollow failed (HTTP ' + res.status + ').', res.status)
  }

  /* ------------------------------------------------------------------- dom */

  const SVG_NS = 'http://www.w3.org/2000/svg'
  const ICONS = {
    refresh: 'M20 11a8 8 0 1 0-2.34 5.66M20 4v7h-7',
    minimize: 'M5 12h14',
    expand: 'M12 5v14M5 12h14',
    close: 'M18 6 6 18M6 6l12 12',
    lock: 'M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9.5h-13z',
    star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z',
    search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8',
    download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
    copy: 'M9 9h10.5v10.5H9zM5 15V4.5h10.5',
    check: 'M20 6 9 17l-5-5',
  }

  function icon(name, filled = false) {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('class', 'ico')
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', ICONS[name])
    if (filled) path.setAttribute('fill', 'currentColor')
    svg.appendChild(path)
    return svg
  }

  function verifiedBadge() {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('class', 'verified')
    svg.setAttribute('aria-label', 'Verified')
    const circle = document.createElementNS(SVG_NS, 'circle')
    circle.setAttribute('cx', '12')
    circle.setAttribute('cy', '12')
    circle.setAttribute('r', '10')
    const tick = document.createElementNS(SVG_NS, 'path')
    tick.setAttribute('d', 'M7.5 12.2l3 3 6-6.2')
    svg.append(circle, tick)
    return svg
  }

  /** replaceChildren that skips false/null/undefined, like h() does. */
  function fill(el, ...children) {
    el.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ''))
  }

  /** Tiny element builder. Strings become text nodes, so nothing is parsed as HTML. */
  function h(tag, props, ...children) {
    const el = document.createElement(tag)
    for (const [key, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || value === false) continue
      if (key === 'class') el.className = value
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value)
      else if (key in el && typeof value !== 'string') el[key] = value
      else el.setAttribute(key, value === true ? '' : value)
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue
      el.append(child instanceof Node ? child : document.createTextNode(String(child)))
    }
    return el
  }

  const STYLES = `
:host{all:initial;position:fixed;top:16px;right:16px;z-index:2147483647}
*{box-sizing:border-box}
.panel{
  --bg:#fff;--surface:#f4f4f3;--surface-2:#e9e9e7;--border:#e3e3e0;--text:#171716;--muted:#686762;--faint:#9b9a95;
  --accent:#2f5bff;--accent-soft:rgba(47,91,255,.1);--danger:#d6311f;--danger-soft:rgba(214,49,31,.09);--ok:#0f7b55;--ok-soft:rgba(15,123,85,.1);
  --star:#d99a00;--shadow:0 1px 2px rgba(0,0,0,.06),0 16px 48px rgba(0,0,0,.16);
  color-scheme:light;width:384px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);display:flex;flex-direction:column;
  background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:16px;box-shadow:var(--shadow);overflow:hidden;
  font:13px/1.4 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;
}
@media (prefers-color-scheme:dark){.panel{
  color-scheme:dark;
  --bg:#141413;--surface:#1e1e1d;--surface-2:#2a2a28;--border:#2e2e2c;--text:#f2f2f0;--muted:#a3a29d;--faint:#75746f;
  --accent:#7a96ff;--accent-soft:rgba(122,150,255,.14);--danger:#ff7a68;--danger-soft:rgba(255,122,104,.12);--ok:#4cc79a;--ok-soft:rgba(76,199,154,.13);
  --star:#f2c14e;--shadow:0 1px 2px rgba(0,0,0,.4),0 16px 48px rgba(0,0,0,.55);
}}
button,input{font:inherit;color:inherit}
button{cursor:pointer;border:0;background:none;padding:0}
button:disabled{cursor:not-allowed;opacity:.45}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:6px}
.ico{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.head{display:flex;align-items:center;gap:10px;padding:12px 10px 12px 14px;border-bottom:1px solid var(--border);cursor:grab;user-select:none}
.head:active{cursor:grabbing}
.mark{width:22px;height:22px;border-radius:7px;background:var(--text);color:var(--bg);display:grid;place-items:center;font-weight:800;font-size:12px;flex:none}
.title{flex:1;min-width:0}
.title b{display:block;font-size:13px;font-weight:650;letter-spacing:-.01em}
.title span{display:block;font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.iconbtn{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;color:var(--muted)}
.iconbtn:hover:not(:disabled){background:var(--surface);color:var(--text)}
.panel.min .body{display:none}
.panel.min .head{border-bottom:0}
.body{display:flex;flex-direction:column;min-height:0;flex:1}
.state{padding:22px 18px 20px}
.state h3{margin:0 0 4px;font-size:15px;font-weight:650;letter-spacing:-.01em}
.state p{margin:0;color:var(--muted)}
.track{height:6px;border-radius:99px;background:var(--surface-2);overflow:hidden;margin:16px 0 10px}
.fill{height:100%;width:0;background:var(--accent);border-radius:99px;transition:width .3s ease}
.track.indeterminate .fill{width:30%;animation:slide 1.1s ease-in-out infinite}
@keyframes slide{0%{transform:translateX(-100%)}100%{transform:translateX(340%)}}
.meta{display:flex;justify-content:space-between;gap:8px;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.note{margin-top:14px;padding:10px 12px;border-radius:10px;background:var(--surface);color:var(--muted);font-size:12px}
.note.warn{background:var(--danger-soft);color:var(--danger)}
.row-actions{display:flex;gap:8px;margin-top:16px}
.btn{height:32px;padding:0 12px;border-radius:9px;font-weight:600;font-size:12.5px;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap}
.btn.primary{background:var(--text);color:var(--bg)}
.btn.secondary{background:var(--surface);color:var(--text)}
.btn.secondary:hover:not(:disabled){background:var(--surface-2)}
.btn.danger{background:var(--danger);color:#fff}
.btn.danger:hover:not(:disabled){filter:brightness(1.07)}
.stats{display:grid;grid-template-columns:repeat(3,1fr);border-bottom:1px solid var(--border)}
.stat{padding:12px 14px}
.stat+.stat{border-left:1px solid var(--border)}
.stat b{display:block;font-size:18px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.stat span{font-size:11.5px;color:var(--muted)}
.stat.hl b{color:var(--danger)}
.tabs{display:flex;gap:2px;padding:8px 10px 0;border-bottom:1px solid var(--border)}
.tab{position:relative;padding:8px 8px 10px;color:var(--muted);font-weight:600;font-size:12.5px;border-radius:8px 8px 0 0}
.tab:hover{color:var(--text)}
.tab[aria-selected=true]{color:var(--text)}
.tab[aria-selected=true]::after{content:"";position:absolute;left:8px;right:8px;bottom:-1px;height:2px;border-radius:2px;background:var(--text)}
.tab small{font-weight:500;color:var(--faint);margin-left:4px;font-variant-numeric:tabular-nums}
.tools{display:flex;flex-direction:column;gap:8px;padding:10px 12px}
.search{display:flex;align-items:center;gap:8px;height:34px;padding:0 10px;border-radius:9px;background:var(--surface);color:var(--muted)}
.search:focus-within{box-shadow:0 0 0 2px var(--accent)}
.search input{flex:1;min-width:0;border:0;outline:0;background:none;color:var(--text);font-size:13px}
.search input::placeholder{color:var(--faint)}
.chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.chip{height:26px;padding:0 10px;border-radius:99px;border:1px solid var(--border);color:var(--muted);font-size:12px;font-weight:550}
.chip:hover{color:var(--text)}
.chip[aria-pressed=true]{background:var(--text);border-color:var(--text);color:var(--bg)}
.sort{margin-left:auto;color:var(--muted);font-size:12px;font-weight:550;padding:4px 6px;border-radius:6px}
.sort:hover{color:var(--text);background:var(--surface)}
.list{flex:1;min-height:120px;overflow:auto;padding:0 6px 6px;overscroll-behavior:contain}
.row{display:flex;align-items:center;gap:10px;padding:7px 8px;border-radius:10px}
.row:hover{background:var(--surface)}
.row.sel{background:var(--accent-soft)}
.row.done{opacity:.55}
.check{width:16px;height:16px;margin:0;accent-color:var(--accent);flex:none;cursor:pointer}
.avatar{width:34px;height:34px;border-radius:50%;flex:none;background:var(--surface-2);object-fit:cover;display:grid;place-items:center;font-weight:650;color:var(--muted);font-size:13px;text-transform:uppercase}
.who{flex:1;min-width:0}
.handle{display:flex;align-items:center;gap:4px;font-weight:600;color:var(--text);text-decoration:none;min-width:0}
.handle span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.handle:hover span{text-decoration:underline}
.verified{width:14px;height:14px;flex:none}
.verified circle{fill:var(--accent)}
.verified path{fill:none;stroke:#fff;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.handle .ico{width:12px;height:12px;color:var(--faint)}
.fullname{color:var(--muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.keep{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;color:var(--faint);flex:none}
.keep:hover{background:var(--surface-2);color:var(--text)}
.keep[aria-pressed=true]{color:var(--star)}
.unf{height:28px;padding:0 10px;border-radius:8px;font-size:12px;font-weight:600;background:var(--surface-2);color:var(--text);flex:none}
.unf:hover:not(:disabled){background:var(--danger-soft);color:var(--danger)}
.unf.confirm{background:var(--danger);color:#fff}
.tag{font-size:11.5px;font-weight:600;padding:3px 8px;border-radius:99px;flex:none}
.tag.ok{background:var(--ok-soft);color:var(--ok)}
.tag.err{background:var(--danger-soft);color:var(--danger)}
.more{display:block;width:100%;padding:10px;color:var(--muted);font-weight:600;font-size:12px;border-radius:10px}
.more:hover{background:var(--surface);color:var(--text)}
.empty{padding:32px 16px;text-align:center;color:var(--muted)}
.bar{border-top:1px solid var(--border);padding:10px 12px;display:flex;flex-direction:column;gap:8px;background:var(--bg)}
.bar-row{display:flex;align-items:center;gap:8px}
.bar-row .grow{flex:1;min-width:0;color:var(--muted);font-size:12px}
.bar-row .grow b{color:var(--text);font-weight:650}
.bar .track{margin:0}
.foot{display:flex;align-items:center;gap:4px;padding:6px 8px;border-top:1px solid var(--border);color:var(--faint);font-size:11px}
.foot .grow{flex:1;padding-left:6px}
.link{display:inline-flex;align-items:center;gap:5px;padding:5px 8px;border-radius:7px;color:var(--muted);font-weight:550;font-size:12px}
.link:hover{background:var(--surface);color:var(--text)}
.link .ico{width:14px;height:14px}
`

  /* ----------------------------------------------------------------- state */

  const viewerId = getCookie('ds_user_id')

  const state = {
    phase: 'loading', // loading | error | ready
    progress: { done: 0, total: 0, label: 'Starting…', waitNote: '' },
    error: null,
    data: null, // { viewer, following, followers, syncedAt }
    tab: 'notBack',
    query: '',
    filter: 'all',
    sort: 'default',
    limit: RENDER_STEP,
    selected: new Set(),
    kept: new Set(store.get('keep:' + viewerId, [])),
    unfollowed: new Set(),
    failed: new Set(),
    confirming: false,
    rowConfirm: '',
    run: null, // { queue, index, ok, failed, stop, current, nextIn, halted }
    summary: null,
  }

  let syncToken = 0

  const derived = {
    lists: { notBack: [], fans: [], mutual: [] },
    build() {
      const { following, followers } = state.data
      const followerIds = new Set(followers.map((u) => u.id))
      const followingIds = new Set(following.map((u) => u.id))
      this.lists = {
        notBack: following.filter((u) => !followerIds.has(u.id)),
        fans: followers.filter((u) => !followingIds.has(u.id)),
        mutual: following.filter((u) => followerIds.has(u.id)),
      }
    },
  }

  const TABS = [
    { key: 'notBack', label: 'Not following back', selectable: true },
    { key: 'fans', label: 'Fans', selectable: false },
    { key: 'mutual', label: 'Mutual', selectable: true },
  ]
  const FILTERS = [
    { key: 'all', label: 'All' },
    { key: 'verified', label: 'Verified' },
    { key: 'private', label: 'Private' },
    { key: 'kept', label: 'Kept' },
  ]

  const isSelectableTab = () => TABS.find((t) => t.key === state.tab).selectable
  const isActionable = (u) => !state.kept.has(u.id) && !state.unfollowed.has(u.id)

  function visibleUsers() {
    const q = state.query.trim().toLowerCase().replace(/^@/, '')
    let list = derived.lists[state.tab]
    if (state.filter === 'verified') list = list.filter((u) => u.verified)
    else if (state.filter === 'private') list = list.filter((u) => u.private)
    else if (state.filter === 'kept') list = list.filter((u) => state.kept.has(u.id))
    if (q) list = list.filter((u) => u.username.includes(q) || u.name.toLowerCase().includes(q))
    if (state.sort === 'az') list = [...list].sort((a, b) => a.username.localeCompare(b.username))
    return list
  }

  function selectedUsers() {
    return derived.lists[state.tab].filter((u) => state.selected.has(u.id) && isActionable(u))
  }

  /* ------------------------------------------------------------------ cache */

  function saveCache() {
    const { data } = state
    if (!data) return
    const payload = { v: 2, ...data }
    if (store.set('data:' + viewerId, payload)) return
    // Over quota: retry without profile picture URLs (the bulk of the size).
    const strip = (list) => list.map((u) => ({ ...u, pic: '' }))
    store.set('data:' + viewerId, { ...payload, following: strip(data.following), followers: strip(data.followers) })
  }

  function loadCache() {
    const cached = store.get('data:' + viewerId, null)
    if (!cached || cached.v !== 2 || Date.now() - cached.syncedAt > CACHE_MAX_AGE) return null
    if (!Array.isArray(cached.following) || !Array.isArray(cached.followers)) return null
    return { viewer: cached.viewer, following: cached.following, followers: cached.followers, syncedAt: cached.syncedAt }
  }

  /* --------------------------------------------------------------- shell UI */

  const host = h('div', { id: 'itrace-host' })
  const shadow = host.attachShadow({ mode: 'open' })
  const styleEl = document.createElement('style')
  styleEl.textContent = STYLES
  const panel = h('section', { class: 'panel', role: 'dialog', 'aria-label': 'iTrace' })
  shadow.append(styleEl, panel)

  const subtitle = h('span', null, 'Follow-back checker')
  const refreshBtn = h('button', { class: 'iconbtn', title: 'Refresh data', 'aria-label': 'Refresh data', onclick: () => sync() }, icon('refresh'))
  const minBtn = h('button', { class: 'iconbtn', title: 'Minimize', 'aria-label': 'Minimize', onclick: toggleMinimize }, icon('minimize'))
  const closeBtn = h('button', { class: 'iconbtn', title: 'Close', 'aria-label': 'Close', onclick: destroy }, icon('close'))
  const head = h('header', { class: 'head' },
    h('div', { class: 'mark', 'aria-hidden': 'true' }, 'i'),
    h('div', { class: 'title' }, h('b', null, 'iTrace'), subtitle),
    refreshBtn, minBtn, closeBtn,
  )
  const body = h('div', { class: 'body' })
  panel.append(head, body)
  document.documentElement.appendChild(host)

  function toggleMinimize() {
    const min = panel.classList.toggle('min')
    minBtn.replaceChildren(icon(min ? 'expand' : 'minimize'))
    minBtn.title = min ? 'Expand' : 'Minimize'
    minBtn.setAttribute('aria-label', minBtn.title)
  }

  // Drag the panel by its header.
  head.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('button')) return
    const rect = host.getBoundingClientRect()
    const dx = event.clientX - rect.left
    const dy = event.clientY - rect.top
    head.setPointerCapture(event.pointerId)
    const move = (e) => {
      const x = Math.min(Math.max(0, e.clientX - dx), window.innerWidth - rect.width)
      const y = Math.min(Math.max(0, e.clientY - dy), window.innerHeight - 48)
      Object.assign(host.style, { left: x + 'px', top: y + 'px', right: 'auto' })
    }
    const up = () => {
      head.removeEventListener('pointermove', move)
      head.removeEventListener('pointerup', up)
    }
    head.addEventListener('pointermove', move)
    head.addEventListener('pointerup', up)
  })

  function destroy() {
    destroyed = true
    host.remove()
    if (window.__itrace?.destroy === destroy) delete window.__itrace
  }
  window.__itrace = { version: VERSION, destroy }

  /* ------------------------------------------------------------ state views */

  function renderLoading() {
    const { done, total, label, waitNote } = state.progress
    const pct = total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0
    const fill = h('div', { class: 'fill' })
    fill.style.width = pct + '%'
    body.replaceChildren(
      h('div', { class: 'state' },
        h('h3', null, label),
        h('p', null, 'Keep this tab open. You can keep browsing in other tabs.'),
        h('div', { class: 'track' + (total ? '' : ' indeterminate') }, fill),
        h('div', { class: 'meta' },
          h('span', null, num.format(done) + (total ? ' of ' + num.format(total) : '') + ' accounts'),
          h('span', null, total ? pct + '%' : ''),
        ),
        waitNote && h('div', { class: 'note warn' }, waitNote),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn secondary', onclick: destroy }, 'Cancel')),
      ),
    )
    subtitle.textContent = 'Syncing…'
    refreshBtn.disabled = true
  }

  function renderError() {
    const error = state.error
    body.replaceChildren(
      h('div', { class: 'state' },
        h('h3', null, error.kind === 'rate_limit' ? 'Instagram asked us to slow down' : 'Couldn’t load your lists'),
        h('p', null, error.kind === 'rate_limit'
          ? 'Wait 15–30 minutes, then try again. Retrying right away can extend the limit.'
          : error.message),
        error.kind === 'rate_limit' && h('div', { class: 'note' }, 'Instagram said: ' + error.message),
        h('div', { class: 'row-actions' },
          error.kind !== 'auth' && h('button', { class: 'btn primary', onclick: () => sync() }, 'Try again'),
          h('button', { class: 'btn secondary', onclick: destroy }, 'Close'),
        ),
      ),
    )
    subtitle.textContent = 'Something went wrong'
    refreshBtn.disabled = false
  }

  /* --------------------------------------------------------- results view */

  const ui = {}

  function buildResults() {
    ui.stats = h('div', { class: 'stats' })
    ui.tabs = h('div', { class: 'tabs', role: 'tablist' })
    ui.searchInput = h('input', {
      type: 'search',
      placeholder: 'Search username or name',
      'aria-label': 'Search',
      value: state.query,
      oninput: (e) => {
        state.query = e.target.value
        state.limit = RENDER_STEP
        renderList()
        renderBar()
      },
    })
    ui.chips = h('div', { class: 'chips' })
    ui.list = h('div', { class: 'list', role: 'list' })
    ui.bar = h('div', { class: 'bar' })
    ui.list.addEventListener('click', onListClick)
    ui.list.addEventListener('change', onListChange)

    body.replaceChildren(
      ui.stats,
      ui.tabs,
      h('div', { class: 'tools' },
        h('label', { class: 'search' }, icon('search'), ui.searchInput),
        ui.chips,
      ),
      ui.list,
      ui.bar,
      h('footer', { class: 'foot' },
        h('span', { class: 'grow' }, 'v' + VERSION),
        h('button', { class: 'link', onclick: copyUsernames }, icon('copy'), 'Copy'),
        h('button', { class: 'link', onclick: exportCsv }, icon('download'), 'CSV'),
      ),
    )
  }

  function renderResults() {
    if (!ui.list || !body.contains(ui.list)) buildResults()
    const { viewer, syncedAt } = state.data
    subtitle.textContent = (viewer.username ? '@' + viewer.username + ' · ' : '') + 'Synced ' + timeAgo(syncedAt)
    refreshBtn.disabled = Boolean(state.run)
    renderStats()
    renderTabs()
    renderChips()
    renderList()
    renderBar()
  }

  function renderStats() {
    const { following, followers } = state.data
    const active = (u) => !state.unfollowed.has(u.id)
    const notBack = derived.lists.notBack.filter(active).length
    ui.stats.replaceChildren(
      h('div', { class: 'stat' }, h('b', null, num.format(following.filter(active).length)), h('span', null, 'Following')),
      h('div', { class: 'stat' }, h('b', null, num.format(followers.length)), h('span', null, 'Followers')),
      h('div', { class: 'stat hl' }, h('b', null, num.format(notBack)), h('span', null, 'Don’t follow back')),
    )
  }

  function renderTabs() {
    ui.tabs.replaceChildren(
      ...TABS.map((tab) =>
        h('button', {
          class: 'tab',
          role: 'tab',
          'aria-selected': String(state.tab === tab.key),
          onclick: () => {
            if (state.tab === tab.key) return
            state.tab = tab.key
            state.limit = RENDER_STEP
            state.confirming = false
            ui.list.scrollTop = 0
            renderTabs()
            renderList()
            renderBar()
          },
        }, tab.label, h('small', null, num.format(derived.lists[tab.key].length))),
      ),
    )
  }

  function renderChips() {
    ui.chips.replaceChildren(
      ...FILTERS.map((f) =>
        h('button', {
          class: 'chip',
          'aria-pressed': String(state.filter === f.key),
          onclick: () => {
            state.filter = f.key
            state.limit = RENDER_STEP
            renderChips()
            renderList()
            renderBar()
          },
        }, f.label),
      ),
      h('button', {
        class: 'sort',
        title: 'Change sort order',
        onclick: () => {
          state.sort = state.sort === 'default' ? 'az' : 'default'
          renderChips()
          renderList()
        },
      }, state.sort === 'az' ? 'A–Z' : 'Recent first'),
    )
  }

  function avatar(user) {
    const fallback = () => h('div', { class: 'avatar', 'aria-hidden': 'true' }, user.username.charAt(0))
    if (!user.pic) return fallback()
    const img = h('img', { class: 'avatar', src: user.pic, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
    img.addEventListener('error', () => img.replaceWith(fallback()), { once: true })
    return img
  }

  function renderRow(user, selectable) {
    const done = state.unfollowed.has(user.id)
    const kept = state.kept.has(user.id)
    const selected = state.selected.has(user.id) && !done && !kept
    const busy = Boolean(state.run)

    let action = null
    if (done) action = h('span', { class: 'tag ok' }, 'Unfollowed')
    else if (state.failed.has(user.id) && !busy) action = h('button', { class: 'unf', 'data-act': 'unfollow' }, 'Retry')
    else if (selectable) {
      const confirming = state.rowConfirm === user.id
      action = h('button', {
        class: 'unf' + (confirming ? ' confirm' : ''),
        'data-act': 'unfollow',
        disabled: busy || kept,
        title: kept ? 'Kept accounts can’t be unfollowed from here' : undefined,
      }, confirming ? 'Confirm' : 'Unfollow')
    }

    return h('div', { class: 'row' + (selected ? ' sel' : '') + (done ? ' done' : ''), role: 'listitem', 'data-id': user.id },
      selectable && h('input', {
        type: 'checkbox',
        class: 'check',
        'aria-label': 'Select @' + user.username,
        checked: selected,
        disabled: done || kept || busy,
      }),
      avatar(user),
      h('div', { class: 'who' },
        h('a', { class: 'handle', href: 'https://www.instagram.com/' + encodeURIComponent(user.username) + '/', target: '_blank', rel: 'noopener' },
          h('span', null, user.username),
          user.verified && verifiedBadge(),
          user.private && icon('lock'),
        ),
        user.name && h('div', { class: 'fullname' }, user.name),
      ),
      h('button', {
        class: 'keep',
        'data-act': 'keep',
        'aria-pressed': String(kept),
        title: kept ? 'Kept — excluded from bulk unfollow. Click to remove.' : 'Keep — exclude from bulk unfollow',
        'aria-label': kept ? 'Remove from kept' : 'Keep this account',
      }, icon('star', kept)),
      action,
    )
  }

  function renderList() {
    const users = visibleUsers()
    const selectable = isSelectableTab()
    const shown = users.slice(0, state.limit)
    const frag = document.createDocumentFragment()
    for (const user of shown) frag.append(renderRow(user, selectable))
    if (users.length > shown.length) {
      frag.append(h('button', { class: 'more', 'data-act': 'more' }, 'Show more (' + num.format(users.length - shown.length) + ' left)'))
    }
    if (!users.length) {
      const empty = state.query || state.filter !== 'all'
        ? 'No accounts match.'
        : state.tab === 'notBack' ? 'Everyone you follow follows you back.' : 'Nothing here.'
      frag.append(h('div', { class: 'empty' }, empty))
    }
    ui.list.replaceChildren(frag)
  }

  function updateRow(id) {
    const old = ui.list.querySelector('[data-id="' + CSS.escape(id) + '"]')
    const user = derived.lists[state.tab].find((u) => u.id === id)
    if (old && user) old.replaceWith(renderRow(user, isSelectableTab()))
  }

  function onListClick(event) {
    const target = event.target.closest('[data-act]')
    if (!target) return
    const act = target.dataset.act
    if (act === 'more') {
      state.limit += RENDER_STEP
      renderList()
      return
    }
    const id = target.closest('.row')?.dataset.id
    if (!id) return
    if (act === 'keep') {
      if (state.kept.has(id)) state.kept.delete(id)
      else {
        state.kept.add(id)
        state.selected.delete(id)
      }
      store.set('keep:' + viewerId, [...state.kept])
      if (state.filter === 'kept') renderList()
      else updateRow(id)
      renderBar()
    } else if (act === 'unfollow') {
      if (state.rowConfirm !== id) {
        const previous = state.rowConfirm
        state.rowConfirm = id
        if (previous) updateRow(previous)
        updateRow(id)
        setTimeout(() => {
          if (state.rowConfirm !== id) return
          state.rowConfirm = ''
          updateRow(id)
        }, 3000)
        return
      }
      state.rowConfirm = ''
      const user = derived.lists[state.tab].find((u) => u.id === id)
      if (user) runUnfollow([user])
    }
  }

  function onListChange(event) {
    if (!event.target.classList.contains('check')) return
    const id = event.target.closest('.row')?.dataset.id
    if (!id) return
    if (event.target.checked) state.selected.add(id)
    else state.selected.delete(id)
    event.target.closest('.row').classList.toggle('sel', event.target.checked)
    state.confirming = false
    renderBar()
  }

  /* ---------------------------------------------------------------- bottom bar */

  function renderBar() {
    const bar = ui.bar
    const run = state.run

    if (run) {
      const progress = h('div', { class: 'fill' })
      progress.style.width = Math.round((run.index / run.queue.length) * 100) + '%'
      fill(bar,
        h('div', { class: 'track' }, progress),
        h('div', { class: 'bar-row' },
          h('div', { class: 'grow' },
            h('b', null, 'Unfollowing ' + Math.min(run.index + 1, run.queue.length) + ' of ' + run.queue.length),
            run.nextIn ? ' · next in ' + formatDuration(run.nextIn) : run.current ? ' · @' + run.current : '',
          ),
          h('button', { class: 'btn secondary', disabled: run.stop, onclick: () => { run.stop = true; renderBar() } }, run.stop ? 'Stopping…' : 'Stop'),
        ),
      )
      bar.hidden = false
      return
    }

    if (state.summary) {
      const { ok, failed, halted } = state.summary
      fill(bar,
        halted && h('div', { class: 'note warn' }, halted),
        h('div', { class: 'bar-row' },
          h('div', { class: 'grow' }, h('b', null, 'Unfollowed ' + ok), failed ? ' · ' + failed + ' failed' : ''),
          h('button', { class: 'btn secondary', onclick: () => { state.summary = null; renderBar() } }, 'Done'),
        ),
      )
      bar.hidden = false
      return
    }

    if (!isSelectableTab()) {
      fill(bar, h('div', { class: 'bar-row' }, h('div', { class: 'grow' }, 'They follow you; you don’t follow them back.')))
      bar.hidden = false
      return
    }

    const selected = selectedUsers()
    if (state.confirming && selected.length) {
      const eta = estimate(selected.length, CONFIG.unfollow)
      fill(bar,
        selected.length > DAILY_UNFOLLOW_HINT && h('div', { class: 'note warn' },
          'Instagram usually blocks more than ~' + DAILY_UNFOLLOW_HINT + ' unfollows a day. Consider splitting this over several days.'),
        h('div', { class: 'bar-row' },
          h('div', { class: 'grow' },
            h('b', null, 'Unfollow ' + selected.length + (selected.length === 1 ? ' account?' : ' accounts?')),
            eta ? ' About ' + formatDuration(eta) + '.' : '',
          ),
          h('button', { class: 'btn secondary', onclick: () => { state.confirming = false; renderBar() } }, 'Cancel'),
          h('button', { class: 'btn danger', onclick: () => runUnfollow(selected) }, 'Unfollow'),
        ),
      )
      bar.hidden = false
      return
    }

    const candidates = visibleUsers().filter(isActionable)
    const allSelected = candidates.length > 0 && candidates.every((u) => state.selected.has(u.id))
    fill(bar,
      h('div', { class: 'bar-row' },
        h('button', {
          class: 'btn secondary',
          disabled: !candidates.length,
          onclick: () => {
            if (allSelected) candidates.forEach((u) => state.selected.delete(u.id))
            else candidates.forEach((u) => state.selected.add(u.id))
            renderList()
            renderBar()
          },
        }, allSelected ? 'Deselect all' : 'Select all (' + num.format(candidates.length) + ')'),
        h('div', { class: 'grow' }, selected.length ? num.format(selected.length) + ' selected' : ''),
        h('button', {
          class: 'btn danger',
          disabled: !selected.length,
          onclick: () => { state.confirming = true; renderBar() },
        }, 'Unfollow' + (selected.length ? ' ' + num.format(selected.length) : '')),
      ),
    )
    bar.hidden = false
  }

  /* ---------------------------------------------------------------- actions */

  async function runUnfollow(users) {
    if (state.run || !users.length) return
    const run = { queue: users, index: 0, ok: 0, failed: 0, stop: false, current: '', nextIn: 0, halted: '' }
    state.run = run
    state.confirming = false
    state.summary = null
    renderResults()

    for (; run.index < run.queue.length; run.index += 1) {
      if (run.stop || destroyed) break
      const user = run.queue[run.index]
      run.current = user.username
      run.nextIn = 0
      renderBar()
      try {
        await unfollowUser(user.id)
        run.ok += 1
        state.unfollowed.add(user.id)
        state.failed.delete(user.id)
      } catch (error) {
        console.warn('[iTrace] Unfollow failed for @' + user.username + ' (' + error.kind + ', HTTP ' + (error.status ?? '-') + '):', error.message)
        // These won't fix themselves on the next account, so stop the whole run.
        if (error.kind === 'rate_limit' || error.kind === 'auth' || error.kind === 'outdated') {
          run.halted = error.kind === 'rate_limit'
            ? 'Instagram is limiting unfollows, so iTrace stopped. Wait at least a few hours (ideally 24 h) before trying again.'
            : error.message
          state.failed.add(user.id)
          run.failed += 1
          break
        }
        run.failed += 1
        state.failed.add(user.id)
      }
      state.selected.delete(user.id)
      updateRow(user.id)
      renderStats()

      if (run.index < run.queue.length - 1) {
        const continued = await pace(run.index + 1, CONFIG.unfollow, () => run.stop, (left) => {
          const next = Math.ceil(left / 1000) * 1000
          if (next !== run.nextIn) {
            run.nextIn = next
            renderBar()
          }
        })
        if (!continued) {
          run.index += 1
          break
        }
      }
    }
    if (destroyed) return

    // Persist so a re-run reflects what was unfollowed.
    if (run.ok) {
      state.data.following = state.data.following.filter((u) => !state.unfollowed.has(u.id))
      saveCache()
    }
    state.summary = { ok: run.ok, failed: run.failed, halted: run.halted }
    state.run = null
    renderResults()
  }

  function usersForExport() {
    return visibleUsers()
  }

  async function copyUsernames(event) {
    const button = event.currentTarget
    const text = usersForExport().map((u) => u.username).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      button.lastChild.textContent = 'Copied'
    } catch {
      console.log(text)
      button.lastChild.textContent = 'See console'
    }
    setTimeout(() => { button.lastChild.textContent = 'Copy' }, 1600)
  }

  function exportCsv() {
    const quote = (v) => '"' + String(v).replace(/"/g, '""') + '"'
    const rows = [['username', 'full_name', 'profile_url', 'verified', 'private', 'kept']]
    for (const u of usersForExport()) {
      rows.push([u.username, u.name, 'https://www.instagram.com/' + u.username + '/', u.verified, u.private, state.kept.has(u.id)])
    }
    const blob = new Blob([rows.map((r) => r.map(quote).join(',')).join('\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = h('a', { href: url, download: 'itrace-' + state.tab + '-' + new Date().toISOString().slice(0, 10) + '.csv' })
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  /* -------------------------------------------------------------------- sync */

  function render() {
    if (destroyed) return
    if (state.phase === 'loading') renderLoading()
    else if (state.phase === 'error') renderError()
    else renderResults()
  }

  async function sync() {
    if (state.run) return
    const token = ++syncToken
    const stale = () => destroyed || token !== syncToken
    state.phase = 'loading'
    state.progress = { done: 0, total: 0, label: 'Connecting to Instagram…', waitNote: '' }
    ui.list = null
    render()

    const onWait = (error, left) => {
      if (stale()) return
      state.progress.waitNote = (error.kind === 'rate_limit' ? 'Instagram asked us to slow down. ' : 'Request failed. ')
        + 'Retrying in ' + formatDuration(left) + '…'
      render()
    }

    try {
      if (!viewerId) throw new IgError('auth', 'You appear to be logged out. Log in to Instagram, then run iTrace again.')
      const viewer = await fetchViewer(viewerId)
      if (stale()) return
      const total = viewer.followingCount + viewer.followerCount
      state.progress = { done: 0, total, label: 'Loading accounts you follow…', waitNote: '' }
      render()

      let followingDone = 0
      const following = await fetchList(viewerId, 'following', (n) => {
        if (stale()) return
        followingDone = n
        state.progress = { done: n, total, label: 'Loading accounts you follow…', waitNote: '' }
        render()
      }, onWait)
      if (stale() || !(await pace(1, CONFIG.fetch))) return

      const followers = await fetchList(viewerId, 'followers', (n) => {
        if (stale()) return
        state.progress = { done: followingDone + n, total, label: 'Loading your followers…', waitNote: '' }
        render()
      }, onWait)
      if (stale()) return

      state.data = { viewer, following, followers, syncedAt: Date.now() }
      state.unfollowed.clear()
      state.failed.clear()
      state.selected.clear()
      state.summary = null
      saveCache()
      derived.build()
      state.phase = 'ready'
      console.info('[iTrace] Synced @' + (viewer.username || viewerId) + ': ' + following.length + ' following, ' + followers.length + ' followers, ' + derived.lists.notBack.length + ' not following back.')
    } catch (error) {
      if (stale() || error.kind === 'cancelled') return
      console.error('[iTrace]', error)
      state.error = error instanceof IgError ? error : new IgError('http', String(error?.message || error))
      state.phase = 'error'
    }
    render()
  }

  const cached = viewerId ? loadCache() : null
  if (cached) {
    state.data = cached
    derived.build()
    state.phase = 'ready'
    render()
  } else {
    await sync()
  }
})(__ITRACE_CONFIG__)
