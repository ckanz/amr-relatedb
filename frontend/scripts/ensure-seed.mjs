#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const seedPath = path.join(rootDir, 'public', 'data', 'amr_seed.json')
const fixturePath = path.join(
  rootDir,
  'src',
  'db',
  '__tests__',
  'fixtures',
  'seed.fixture.json',
)
const requiredKeys = [
  'metadata',
  'pathogens',
  'genes',
  'drugClasses',
  'mechanisms',
  'harbors',
  'confersResistance',
  'usesMechanism',
]

function readSeed(filePath) {
  let source
  try {
    source = readFileSync(filePath, 'utf8')
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`Cannot read ${filePath}: ${reason}`)
  }

  let seed
  try {
    seed = JSON.parse(source)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`${filePath} is not valid JSON: ${reason}`)
  }

  if (seed === null || typeof seed !== 'object' || Array.isArray(seed)) {
    throw new Error(`${filePath} must contain a JSON object`)
  }
  const missingKeys = requiredKeys.filter((key) => !(key in seed))
  if (missingKeys.length > 0) {
    throw new Error(`${filePath} is missing top-level keys: ${missingKeys.join(', ')}`)
  }
  if (
    seed.metadata === null ||
    typeof seed.metadata !== 'object' ||
    Array.isArray(seed.metadata) ||
    typeof seed.metadata.cardVersion !== 'string' ||
    seed.metadata.counts === null ||
    typeof seed.metadata.counts !== 'object' ||
    Array.isArray(seed.metadata.counts)
  ) {
    throw new Error(`${filePath} must contain metadata.cardVersion and metadata.counts`)
  }
  return seed
}

function printSeedDetails(seed) {
  console.log(`[seed] CARD version: ${seed.metadata.cardVersion}`)
  console.log(`[seed] Counts: ${JSON.stringify(seed.metadata.counts)}`)
}

function main() {
  const CARD_VERSION_FIXTURE = "4.0.2-fixture"
  if (existsSync(seedPath)) {
    const seed = readSeed(seedPath)
    const version = seed.metadata.cardVersion
    if (version === CARD_VERSION_FIXTURE) {
      console.warn('[seed] WARNING: Seed file detected is the synthetic fixture copy. Use python3 etl/fetch_card.py && python3 etl/build_amr_seed.py for full CARD data.')
      console.log(`[seed] Using synthetic fixture at ${path.relative(rootDir, seedPath)}`)
    } else {
      console.log(`[seed] Using the real AMR seed (Version: ${version}) at ${path.relative(rootDir, seedPath)}`)
    }
    printSeedDetails(seed)
    return
  }


  if (!existsSync(fixturePath)) {
    throw new Error(
      `Neither the AMR seed (${seedPath}) nor the synthetic fixture (${fixturePath}) exists`,
    )
  }

  const fixture = readSeed(fixturePath)
  mkdirSync(path.dirname(seedPath), { recursive: true })
  copyFileSync(fixturePath, seedPath)
  console.warn('WARNING: The real AMR seed is absent; using the synthetic test fixture.')
  console.warn('[seed] To build the real seed, run these commands from the repository root:')
  console.warn('  python3 etl/fetch_card.py')
  console.warn('  python3 etl/build_amr_seed.py')
  printSeedDetails(fixture)
}

try {
  main()
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`Seed setup failed: ${message}`)
  process.exitCode = 1
}
