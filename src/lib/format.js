const numberFormat = new Intl.NumberFormat()
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' })

export const formatNumber = (n) => numberFormat.format(n)

/** Instagram export timestamps are in seconds. */
export const formatMonth = (seconds) => (seconds ? dateFormat.format(new Date(seconds * 1000)) : '')

export function formatDuration(ms) {
  const s = Math.max(1, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
}

/** Best-guess DevTools console shortcut for the visitor's browser. */
export function consoleShortcut() {
  if (typeof navigator === 'undefined') return { keys: ['F12'], browser: 'your browser' }
  const ua = navigator.userAgent
  const mac = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform || ua)
  if (/Firefox\//.test(ua)) return { keys: mac ? ['⌘', '⌥', 'K'] : ['Ctrl', 'Shift', 'K'], browser: 'Firefox' }
  if (/Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) {
    return { keys: ['⌘', '⌥', 'C'], browser: 'Safari', note: 'Enable Settings → Advanced → “Show features for web developers” first.' }
  }
  const browser = /Edg\//.test(ua) ? 'Edge' : 'Chrome'
  // Chromium's console makes first-time pasters type "allow pasting".
  return { keys: mac ? ['⌘', '⌥', 'J'] : ['Ctrl', 'Shift', 'J'], browser, asksAllowPasting: true }
}

export function downloadCsv(filename, header, rows) {
  const quote = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const csv = [header, ...rows].map((r) => r.map(quote).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
