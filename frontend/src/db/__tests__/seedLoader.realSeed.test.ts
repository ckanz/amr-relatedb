import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'
import type { AmrSeed } from '../../types/amr'
import { configureRelateInit, resetRelateForTests, runCypher } from '../relateClient'
import { hydrateDatabase } from '../seedLoader'

interface CountRow {
  count: number
}

async function count(query: string): Promise<number> {
  const result = await runCypher<CountRow>(query)
  return result.rows[0]?.count ?? -1
}

describe('hydrateDatabase with the configured seed', () => {
  beforeEach(() => {
    resetRelateForTests()
    configureRelateInit(initRelateNode)
  })

  afterEach(() => {
    resetRelateForTests()
  })

  it('hydrates every node and relationship in amr_seed.json', async () => {
    const seed = JSON.parse(
      readFileSync(new URL('../../../public/data/amr_seed.json', import.meta.url), 'utf8'),
    ) as AmrSeed
    const startedAt = performance.now()

    await hydrateDatabase(seed)
    const durationMs = performance.now() - startedAt

    const assertions: Array<[string, number]> = [
      ['MATCH (n:Pathogen) RETURN count(n) AS count', seed.metadata.counts.pathogens],
      ['MATCH (n:ResistanceGene) RETURN count(n) AS count', seed.metadata.counts.genes],
      ['MATCH (n:DrugClass) RETURN count(n) AS count', seed.metadata.counts.drugClasses],
      ['MATCH (n:Mechanism) RETURN count(n) AS count', seed.metadata.counts.mechanisms],
      ['MATCH ()-[r:HARBORS]->() RETURN count(r) AS count', seed.metadata.counts.harbors],
      [
        'MATCH ()-[r:CONFERS_RESISTANCE_TO]->() RETURN count(r) AS count',
        seed.metadata.counts.confersResistance,
      ],
      [
        'MATCH ()-[r:USES_MECHANISM]->() RETURN count(r) AS count',
        seed.metadata.counts.usesMechanism,
      ],
    ]
    for (const [query, expected] of assertions) {
      expect(await count(query)).toBe(expected)
    }

    console.info(`Configured seed hydration completed in ${durationMs.toFixed(1)} ms`)
  }, 30_000)
})
