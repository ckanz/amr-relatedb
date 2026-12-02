import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ensureSeed } from './ensure-seed.mjs'

function makeSeed(overrides = {}) {
  const metadata = {
    cardVersion: '4.0.2-fixture',
    counts: {
      pathogens: 3,
      genes: 4,
      drugClasses: 3,
      mechanisms: 2,
      harbors: 4,
      confersResistance: 6,
      usesMechanism: 4,
    },
    ...overrides,
  }
  return {
    metadata,
    pathogens: [],
    genes: [],
    drugClasses: [],
    mechanisms: [],
    harbors: [],
    confersResistance: [],
    usesMechanism: [],
  }
}

const syntheticMessage =
  '[seed] Using synthetic fixture at public/data/amr_seed.json (run python3 etl/fetch_card.py && python3 etl/build_amr_seed.py for full CARD data)'

describe('ensure-seed script', () => {
  let rootDir
  let seedPath
  let fixturePath
  let logs
  let warnings
  let logger

  beforeEach(() => {
    rootDir = mkdtempSync(path.join(os.tmpdir(), 'ensure-seed-'))
    seedPath = path.join(rootDir, 'public', 'data', 'amr_seed.json')
    fixturePath = path.join(
      rootDir,
      'src',
      'db',
      '__tests__',
      'fixtures',
      'seed.fixture.json',
    )
    mkdirSync(path.dirname(fixturePath), { recursive: true })
    writeFileSync(fixturePath, JSON.stringify(makeSeed(), null, 2))
    logs = []
    warnings = []
    logger = {
      log: (message) => logs.push(message),
      warn: (message) => warnings.push(message),
    }
  })

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true })
  })

  it('copies the fixture and warns when the seed is missing', () => {
    ensureSeed({ rootDir, logger })

    expect(readFileSync(seedPath, 'utf8')).toBe(readFileSync(fixturePath, 'utf8'))
    expect(warnings.join('\n')).toContain('using the synthetic test fixture')
    expect(logs).toContain(syntheticMessage)
  })

  it('keeps a previously copied fixture and reports it as synthetic', () => {
    mkdirSync(path.dirname(seedPath), { recursive: true })
    const copiedFixture = JSON.stringify(makeSeed(), null, 4)
    writeFileSync(seedPath, copiedFixture)

    ensureSeed({ rootDir, logger })

    expect(readFileSync(seedPath, 'utf8')).toBe(copiedFixture)
    expect(logs).toContain(syntheticMessage)
    expect(logs.some((message) => message.includes('real CARD seed'))).toBe(false)
  })

  it('classifies matching counts with a different version as synthetic', () => {
    mkdirSync(path.dirname(seedPath), { recursive: true })
    writeFileSync(
      seedPath,
      JSON.stringify(makeSeed({ cardVersion: '9.9.9-copy' }), null, 2),
    )

    ensureSeed({ rootDir, logger })

    expect(logs).toContain(syntheticMessage)
  })

  it('keeps a full CARD seed and reports its version', () => {
    mkdirSync(path.dirname(seedPath), { recursive: true })
    const fullSeed = makeSeed({
      cardVersion: '4.0.2',
      counts: {
        pathogens: 100,
        genes: 200,
        drugClasses: 50,
        mechanisms: 30,
        harbors: 300,
        confersResistance: 400,
        usesMechanism: 500,
      },
    })
    const fullSeedSource = JSON.stringify(fullSeed, null, 2)
    writeFileSync(seedPath, fullSeedSource)

    ensureSeed({ rootDir, logger })

    expect(readFileSync(seedPath, 'utf8')).toBe(fullSeedSource)
    expect(logs).toContain(
      '[seed] Using the real CARD seed (version: 4.0.2) at public/data/amr_seed.json',
    )
    expect(logs).not.toContain(syntheticMessage)
    expect(logs.join('\n')).toContain('CARD version: 4.0.2')
  })
})
