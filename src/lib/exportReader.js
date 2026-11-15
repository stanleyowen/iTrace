/**
 * Reads Instagram "Download your information" exports entirely in the browser.
 *
 * Accepts the export .zip itself (only the follower/following entries are read,
 * so even multi-GB exports with media are fine) or the individual JSON files.
 * Large accounts get followers split across followers_1.json, followers_2.json…
 * — all of them are merged.
 */

const FOLLOWING_FILE = /(^|\/)following\.json$/i
const FOLLOWERS_FILE = /(^|\/)followers(_\d+)?\.json$/i
const HTML_FILE = /(^|\/)(following|followers(_\d+)?)\.html$/i

/* ------------------------------------------------------------------ zip */

const SIG_EOCD = 0x06054b50
const SIG_EOCD64_LOCATOR = 0x07064b50
const SIG_EOCD64 = 0x06064b50
const SIG_CENTRAL = 0x02014b50
const SIG_LOCAL = 0x04034b50
const U32_MAX = 0xffffffff

async function readBytes(file, start, end) {
  return new DataView(await file.slice(start, end).arrayBuffer())
}

const u64 = (view, offset) => Number(view.getBigUint64(offset, true))

async function readCentralDirectory(file) {
  const tailSize = Math.min(file.size, 65557)
  const tail = await readBytes(file, file.size - tailSize, file.size)
  let eocd = -1
  for (let i = tail.byteLength - 22; i >= 0; i -= 1) {
    if (tail.getUint32(i, true) === SIG_EOCD) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('not a zip')

  let count = tail.getUint16(eocd + 10, true)
  let size = tail.getUint32(eocd + 12, true)
  let offset = tail.getUint32(eocd + 16, true)

  // ZIP64: real values live in a separate record pointed to by a locator.
  if (count === 0xffff || size === U32_MAX || offset === U32_MAX) {
    const locatorAt = eocd - 20
    if (locatorAt < 0 || tail.getUint32(locatorAt, true) !== SIG_EOCD64_LOCATOR) throw new Error('bad zip64')
    const recordOffset = u64(tail, locatorAt + 8)
    const record = await readBytes(file, recordOffset, recordOffset + 56)
    if (record.getUint32(0, true) !== SIG_EOCD64) throw new Error('bad zip64')
    count = u64(record, 32)
    size = u64(record, 40)
    offset = u64(record, 48)
  }

  const dir = await readBytes(file, offset, offset + size)
  const decoder = new TextDecoder()
  const entries = []
  let p = 0
  for (let n = 0; n < count && p + 46 <= dir.byteLength; n += 1) {
    if (dir.getUint32(p, true) !== SIG_CENTRAL) break
    const flags = dir.getUint16(p + 8, true)
    const method = dir.getUint16(p + 10, true)
    let compressedSize = dir.getUint32(p + 20, true)
    let uncompressedSize = dir.getUint32(p + 24, true)
    const nameLength = dir.getUint16(p + 28, true)
    const extraLength = dir.getUint16(p + 30, true)
    const commentLength = dir.getUint16(p + 32, true)
    let localOffset = dir.getUint32(p + 42, true)
    const name = decoder.decode(new Uint8Array(dir.buffer, dir.byteOffset + p + 46, nameLength))

    // ZIP64 extra field (0x0001) holds whichever sizes overflowed, in order.
    let e = p + 46 + nameLength
    const extraEnd = e + extraLength
    while (e + 4 <= extraEnd) {
      const id = dir.getUint16(e, true)
      const len = dir.getUint16(e + 2, true)
      if (id === 0x0001) {
        let q = e + 4
        if (uncompressedSize === U32_MAX) { uncompressedSize = u64(dir, q); q += 8 }
        if (compressedSize === U32_MAX) { compressedSize = u64(dir, q); q += 8 }
        if (localOffset === U32_MAX) { localOffset = u64(dir, q) }
      }
      e += 4 + len
    }

    entries.push({ name, flags, method, compressedSize, uncompressedSize, localOffset })
    p = extraEnd + commentLength
  }
  return entries
}

async function readZipEntryText(file, entry) {
  if (entry.flags & 1) throw new Error(`${entry.name} is encrypted`)
  const header = await readBytes(file, entry.localOffset, entry.localOffset + 30)
  if (header.getUint32(0, true) !== SIG_LOCAL) throw new Error(`Corrupt zip entry ${entry.name}`)
  const dataStart = entry.localOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true)
  const blob = file.slice(dataStart, dataStart + entry.compressedSize)

  if (entry.method === 0) return blob.text()
  if (entry.method === 8) {
    return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
  }
  throw new Error(`${entry.name} uses an unsupported compression method`)
}

/* -------------------------------------------------------------- parsing */

function usernameFromHref(href) {
  if (typeof href !== 'string') return ''
  const match = href.match(/instagram\.com\/(?:_u\/)?([^/?#]+)/i)
  return match ? match[1] : ''
}

function toEntry(item) {
  if (typeof item === 'string') return { username: item, ts: 0 }
  const data = item?.string_list_data?.[0] ?? {}
  // Instagram has moved the username between `value` and `title` over time.
  const username = data.value || item?.title || item?.username || usernameFromHref(data.href)
  return { username, ts: Number(data.timestamp) || 0 }
}

function addEntries(target, items) {
  let added = 0
  for (const item of items) {
    const { username, ts } = toEntry(item)
    const key = String(username || '').trim().toLowerCase()
    if (!key) continue
    if (!target.has(key)) added += 1
    target.set(key, Math.max(target.get(key) || 0, ts))
  }
  return added
}

/** Works out whether a parsed JSON file is a following or followers list. */
function classify(payload, fileName) {
  if (Array.isArray(payload)) {
    return { kind: /following/i.test(fileName) ? 'following' : 'followers', items: payload }
  }
  if (payload && typeof payload === 'object') {
    if (Array.isArray(payload.relationships_following)) return { kind: 'following', items: payload.relationships_following }
    if (Array.isArray(payload.relationships_followers)) return { kind: 'followers', items: payload.relationships_followers }
  }
  return null
}

function baseName(path) {
  return path.split('/').pop()
}

/**
 * @param {File[]} files
 * @param {{ following: Map<string, number>, followers: Map<string, number> }} [into]
 *   Existing lists to merge into, so files can be added in several drops.
 */
export async function readExportFiles(files, into) {
  const lists = {
    following: new Map(into?.following),
    followers: new Map(into?.followers),
  }
  const sources = []
  const problems = []

  async function ingest(name, text) {
    let payload
    try {
      payload = JSON.parse(text)
    } catch {
      problems.push(`${baseName(name)} isn’t valid JSON.`)
      return
    }
    const found = classify(payload, baseName(name))
    if (!found) {
      problems.push(`${baseName(name)} isn’t a followers or following file, so it was skipped.`)
      return
    }
    const count = addEntries(lists[found.kind], found.items)
    sources.push({ name: baseName(name), kind: found.kind, count: found.items.length, added: count })
  }

  for (const file of files) {
    const isZip = /\.zip$/i.test(file.name) || file.type === 'application/zip'
    if (isZip) {
      let entries
      try {
        entries = await readCentralDirectory(file)
      } catch {
        problems.push(`${file.name} couldn’t be opened as a zip file.`)
        continue
      }
      const wanted = entries.filter((e) => FOLLOWING_FILE.test(e.name) || FOLLOWERS_FILE.test(e.name))
      if (!wanted.length) {
        problems.push(
          entries.some((e) => HTML_FILE.test(e.name))
            ? `${file.name} is an HTML export. Request a new export with the format set to JSON.`
            : `${file.name} has no followers or following files. Make sure “Followers and following” was selected.`,
        )
        continue
      }
      for (const entry of wanted) {
        try {
          await ingest(entry.name, await readZipEntryText(file, entry))
        } catch (error) {
          problems.push(error.message)
        }
      }
    } else if (/\.html?$/i.test(file.name)) {
      problems.push(`${file.name} is from an HTML export. Request a new export with the format set to JSON.`)
    } else {
      await ingest(file.name, await file.text())
    }
  }

  return { lists, sources, problems }
}

/** Splits two username→timestamp maps into the three relationship groups. */
export function compareLists({ following, followers }) {
  const notBack = []
  const mutual = []
  const fans = []
  for (const [username, ts] of following) {
    if (followers.has(username)) mutual.push({ username, ts, theirTs: followers.get(username) })
    else notBack.push({ username, ts })
  }
  for (const [username, ts] of followers) {
    if (!following.has(username)) fans.push({ username, ts })
  }
  return { notBack, mutual, fans }
}
