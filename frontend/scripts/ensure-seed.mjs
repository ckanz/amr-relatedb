#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const defaultRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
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
const syntheticHint =
  'run python3 etl/fetch_card.py && python3 etl/build_amr_seed.py for full CARD data'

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

function sameCounts(left, right) {
  const leftKeys = Object.keys(left).sort()
  const rightKeys = Object.keys(right).sort()
  if (leftKeys.length !== rightKeys.length) {
    return false
  }
  return leftKeys.every((key, index) => key === rightKeys[index] && left[key] === right[key])
}

export function isSyntheticSeed(seed, fixture) {
  if (!fixture) {
    return false
  }
  if (seed.metadata.cardVersion === fixture.metadata.cardVersion) {
    return true
  }
  return sameCounts(seed.metadata.counts, fixture.metadata.counts)
}

function printSeedDetails(seed, logger) {
  logger.log(`[seed] CARD version: ${seed.metadata.cardVersion}`)
  logger.log(`[seed] Counts: ${JSON.stringify(seed.metadata.counts)}`)
}

export function ensureSeed({ rootDir = defaultRootDir, logger = console } = {}) {
  const seedPath = path.join(rootDir, 'public', 'data', 'amr_seed.json')
  const fixturePath = path.join(
    rootDir,
    'src',
    'db',
    '__tests__',
    'fixtures',
    'seed.fixture.json',
  )
  const relativeSeedPath = path.relative(rootDir, seedPath)
  const fixture = existsSync(fixturePath) ? readSeed(fixturePath) : undefined

  if (existsSync(seedPath)) {
    const seed = readSeed(seedPath)
    if (isSyntheticSeed(seed, fixture)) {
      logger.log(
        `[seed] Using synthetic fixture at ${relativeSeedPath} (${syntheticHint})`,
      )
    } else {
      logger.log(
        `[seed] Using the real CARD seed (version: ${seed.metadata.cardVersion}) at ${relativeSeedPath}`,
      )
    }
    printSeedDetails(seed, logger)
    return
  }

  if (!fixture) {
    throw new Error(
      `Neither the AMR seed (${seedPath}) nor the synthetic fixture (${fixturePath}) exists`,
    )
  }

  mkdirSync(path.dirname(seedPath), { recursive: true })
  copyFileSync(fixturePath, seedPath)
  logger.warn('WARNING: The real AMR seed is absent; using the synthetic test fixture.')
  logger.warn('[seed] To build the real seed, run these commands from the repository root:')
  logger.warn('  python3 etl/fetch_card.py')
  logger.warn('  python3 etl/build_amr_seed.py')
  logger.log(`[seed] Using synthetic fixture at ${relativeSeedPath} (${syntheticHint})`)
  printSeedDetails(fixture, logger)
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : undefined
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    ensureSeed()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Seed setup failed: ${message}`)
    process.exitCode = 1
  }
}
