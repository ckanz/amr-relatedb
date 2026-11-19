#!/usr/bin/env node
import { strict as assert } from 'node:assert'

const COLLECTION_KEYS = [
  'confersResistance',
  'drugClasses',
  'genes',
  'harbors',
  'mechanisms',
  'pathogens',
  'usesMechanism',
]
const EXPECTED_SEED_KEYS = ['metadata', ...COLLECTION_KEYS]
const WASM_PATTERN = /([\w.-]+\.wasm)\b/g

function normalizeBase(rawBaseUrl) {
  if (!rawBaseUrl) {
    throw new Error(
      'Usage: node scripts/smoke-static.mjs <baseUrl> (for example http://localhost:4173/)',
    )
  }

  let baseUrl
  try {
    baseUrl = new URL(rawBaseUrl)
  } catch {
    throw new Error(`Invalid base URL: ${rawBaseUrl}`)
  }

  if (!baseUrl.pathname.endsWith('/')) {
    baseUrl.pathname = `${baseUrl.pathname}/`
  }
  baseUrl.search = ''
  baseUrl.hash = ''
  return baseUrl
}

async function fetchOrThrow(url, label) {
  let response
  try {
    response = await fetch(url)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`Could not fetch ${label} from ${url}: ${reason}`)
  }

  if (!response.ok) {
    throw new Error(
      `${label} at ${url} returned HTTP ${response.status} ${response.statusText}`,
    )
  }
  return response
}

function findScriptRefs(html) {
  return [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)].map(
    (match) => match[1],
  )
}

function findEntryScript(html, baseUrl) {
  const scriptRefs = findScriptRefs(html)
  if (scriptRefs.length === 0) {
    throw new Error('index.html does not reference a JavaScript entry script')
  }

  const entryRef =
    scriptRefs.find((ref) => /\.m?js(?:\?|#|$)/i.test(ref)) ?? scriptRefs[0]
  return new URL(entryRef, baseUrl).href
}

function findHtmlJsRefs(html, baseUrl) {
  const refs = [
    ...findScriptRefs(html),
    ...[...html.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)].map(
      (match) => match[1],
    ),
  ]

  return refs
    .filter((ref) => /\.m?js(?:\?|#|$)/i.test(ref))
    .map((ref) => new URL(ref, baseUrl).href)
}

function findChunkRefs(source, sourceUrl) {
  return [
    ...source.matchAll(/["'`]([^"'`\s]+?\.m?js)(?:\?[^"'`]*)?["'`]/g),
  ].map((match) => new URL(match[1], sourceUrl).href)
}

function findWasmAssets(source) {
  return [...new Set([...source.matchAll(WASM_PATTERN)].map((match) => match[1]))]
}

async function locateWasm(entryUrl, entrySource, indexHtml, baseUrl) {
  const directMatches = findWasmAssets(entrySource)
  if (directMatches.length > 0) {
    return new URL(directMatches[0], entryUrl)
  }

  const candidates = new Set([
    ...findChunkRefs(entrySource, entryUrl),
    ...findHtmlJsRefs(indexHtml, baseUrl),
  ])
  candidates.delete(entryUrl)

  for (const candidate of candidates) {
    let response
    try {
      response = await fetch(candidate)
    } catch {
      continue
    }
    if (!response.ok) {
      continue
    }

    const source = await response.text()
    const matches = findWasmAssets(source)
    if (matches.length > 0) {
      return new URL(matches[0], candidate)
    }
  }

  throw new Error(
    'Could not find a .wasm asset referenced by the entry JavaScript or its chunks',
  )
}

function validateSeed(seed, seedUrl) {
  assert.ok(
    seed !== null && typeof seed === 'object' && !Array.isArray(seed),
    `AMR seed at ${seedUrl} must be a JSON object`,
  )

  for (const key of EXPECTED_SEED_KEYS) {
    assert.ok(key in seed, `AMR seed at ${seedUrl} is missing top-level key "${key}"`)
  }

  const counts = seed.metadata?.counts
  assert.ok(
    counts !== null && typeof counts === 'object' && !Array.isArray(counts),
    `AMR seed at ${seedUrl} is missing metadata.counts`,
  )

  assert.deepEqual(
    Object.keys(counts).sort(),
    [...COLLECTION_KEYS].sort(),
    `AMR seed metadata.counts must describe exactly: ${COLLECTION_KEYS.join(', ')}`,
  )

  for (const key of COLLECTION_KEYS) {
    assert.ok(
      Array.isArray(seed[key]),
      `AMR seed collection "${key}" must be an array`,
    )
    assert.equal(
      seed[key].length,
      counts[key],
      `AMR seed collection "${key}" has ${seed[key].length} entries but metadata.counts.${key} is ${counts[key]}`,
    )
  }
}

async function main() {
  const baseUrl = normalizeBase(process.argv[2])

  const indexResponse = await fetchOrThrow(baseUrl.href, 'index.html')
  const indexHtml = await indexResponse.text()
  const entryUrl = findEntryScript(indexHtml, baseUrl)
  const entryResponse = await fetchOrThrow(entryUrl, 'JavaScript entry')
  const entrySource = await entryResponse.text()
  const wasmUrl = await locateWasm(entryUrl, entrySource, indexHtml, baseUrl)

  const wasmResponse = await fetchOrThrow(wasmUrl.href, 'Relate WASM asset')
  const wasmContentType = wasmResponse.headers.get('content-type') ?? ''
  assert.match(
    wasmContentType,
    /application\/wasm/i,
    `Relate WASM asset at ${wasmUrl.href} has Content-Type "${wasmContentType || '(missing)'}" instead of application/wasm`,
  )
  const wasmBytes = await wasmResponse.arrayBuffer()
  assert.ok(
    wasmBytes.byteLength > 0,
    `Relate WASM asset at ${wasmUrl.href} is empty`,
  )

  const seedUrl = new URL('data/amr_seed.json', baseUrl)
  const seedResponse = await fetchOrThrow(seedUrl.href, 'AMR seed JSON')
  const seedText = await seedResponse.text()
  let seed
  try {
    seed = JSON.parse(seedText)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`AMR seed at ${seedUrl.href} is not valid JSON: ${reason}`)
  }
  validateSeed(seed, seedUrl.href)

  console.log(`Smoke check passed for ${baseUrl.href}`)
  console.log(`  index: ${baseUrl.href}`)
  console.log(`  entry: ${entryUrl}`)
  console.log(`  wasm:  ${wasmUrl.href} (${wasmContentType})`)
  console.log(
    `  seed:  ${seedUrl.href} (${COLLECTION_KEYS.map((key) => `${key}=${seed[key].length}`).join(', ')})`,
  )
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`\nSmoke check failed: ${message}`)
  process.exitCode = 1
})
