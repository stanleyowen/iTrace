import overlaySource from '../overlay/itrace-overlay.js?raw'

/**
 * Pacing presets for the live overlay. "Fetch" pacing is for read requests
 * (loading lists); "unfollow" pacing is for write requests, which Instagram
 * rate-limits far more aggressively.
 */
export const SPEED_PRESETS = {
  careful: {
    label: 'Careful',
    hint: 'Slowest. For large accounts or after a recent block.',
    fetch: { delayMs: 1200, jitterMs: 800, pauseEvery: 5, pauseMs: 6000 },
    unfollow: { delayMs: 6000, jitterMs: 3000, pauseEvery: 5, pauseMs: 45000 },
  },
  balanced: {
    label: 'Balanced',
    hint: 'Recommended for most accounts.',
    fetch: { delayMs: 600, jitterMs: 400, pauseEvery: 5, pauseMs: 3000 },
    unfollow: { delayMs: 3000, jitterMs: 1500, pauseEvery: 5, pauseMs: 15000 },
  },
  fast: {
    label: 'Fast',
    hint: 'Quickest. Higher chance of hitting a temporary limit.',
    fetch: { delayMs: 400, jitterMs: 200, pauseEvery: 5, pauseMs: 1500 },
    unfollow: { delayMs: 2000, jitterMs: 1000, pauseEvery: 5, pauseMs: 10000 },
  },
}

export const DEFAULT_PRESET = 'balanced'

/** Lower bounds so a typo can't turn the script into a request flood. */
export const MIN = {
  fetch: { delayMs: 300, jitterMs: 0, pauseEvery: 0, pauseMs: 0 },
  unfollow: { delayMs: 1000, jitterMs: 0, pauseEvery: 0, pauseMs: 0 },
}

function clampGroup(group, fallback, min) {
  const out = {}
  for (const key of Object.keys(fallback)) {
    const raw = group?.[key]
    const value = raw === '' || raw === null || raw === undefined ? NaN : Number(raw)
    out[key] = Number.isFinite(value) ? Math.max(min[key], Math.floor(value)) : fallback[key]
  }
  return out
}

export function resolveConfig(presetKey, custom) {
  const preset = SPEED_PRESETS[presetKey] ?? SPEED_PRESETS[DEFAULT_PRESET]
  if (presetKey !== 'custom' || !custom) {
    return { fetch: { ...preset.fetch }, unfollow: { ...preset.unfollow } }
  }
  const base = SPEED_PRESETS[DEFAULT_PRESET]
  return {
    fetch: clampGroup(custom.fetch, base.fetch, MIN.fetch),
    unfollow: clampGroup(custom.unfollow, base.unfollow, MIN.unfollow),
  }
}

export function buildScript(config) {
  return overlaySource.replace('__ITRACE_CONFIG__', JSON.stringify(config))
}

/** Rough wall-clock time to unfollow `count` accounts with the given pacing. */
export function estimateUnfollowMs(count, cfg) {
  if (count <= 1) return 0
  const gaps = count - 1
  const breaks = cfg.pauseEvery > 0 ? Math.floor(gaps / cfg.pauseEvery) : 0
  return gaps * (cfg.delayMs + cfg.jitterMs / 2) + breaks * (cfg.pauseMs + cfg.jitterMs / 2)
}
