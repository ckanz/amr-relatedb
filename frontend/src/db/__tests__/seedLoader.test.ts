import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'
import type {
  AmrSeed,
  NodeLabel,
  RelateWireNode,
  RelateWireRelationship,
} from '../../types/amr'
import { configureRelateInit, resetRelateForTests, runCypher } from '../relateClient'
import { hydrateDatabase, loadSeed } from '../seedLoader'

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/seed.fixture.json', import.meta.url), 'utf8'),
) as AmrSeed

interface NodeRow {
  node: RelateWireNode
}

interface RelationshipRow {
  relationship: RelateWireRelationship
}

interface CountRow {
  count: number
}

function withoutNulls(properties: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(properties).filter(([, value]) => value !== null))
}

async function count(query: string): Promise<number> {
  const result = await runCypher<CountRow>(query)
  const value = result.rows[0]?.count
  if (value === undefined) {
    throw new Error(`Count query returned no row: ${query}`)
  }
  return value
}

async function expectFixtureCounts(): Promise<void> {
  const labels: Array<[NodeLabel, number]> = [
    ['Pathogen', fixture.pathogens.length],
    ['ResistanceGene', fixture.genes.length],
    ['DrugClass', fixture.drugClasses.length],
    ['Mechanism', fixture.mechanisms.length],
  ]
  for (const [label, expected] of labels) {
    expect(await count(`MATCH (n:${label}) RETURN count(n) AS count`)).toBe(expected)
  }

  expect(await count('MATCH ()-[r:HARBORS]->() RETURN count(r) AS count')).toBe(
    fixture.harbors.length,
  )
  expect(
    await count('MATCH ()-[r:CONFERS_RESISTANCE_TO]->() RETURN count(r) AS count'),
  ).toBe(fixture.confersResistance.length)
  expect(await count('MATCH ()-[r:USES_MECHANISM]->() RETURN count(r) AS count')).toBe(
    fixture.usesMechanism.length,
  )
}

async function nodeProperties(id: string, label: NodeLabel): Promise<Record<string, unknown>> {
  const result = await runCypher<NodeRow>(`MATCH (n:${label} {id: $id}) RETURN n AS node`, { id })
  const node = result.rows[0]?.node
  if (node === undefined) {
    throw new Error(`Missing ${label} node ${id}`)
  }
  return node.properties
}

async function relationshipProperties(
  from: string,
  to: string,
  type: 'HARBORS' | 'CONFERS_RESISTANCE_TO' | 'USES_MECHANISM',
): Promise<Record<string, unknown>> {
  const labels = {
    HARBORS: ['Pathogen', 'ResistanceGene'],
    CONFERS_RESISTANCE_TO: ['ResistanceGene', 'DrugClass'],
    USES_MECHANISM: ['ResistanceGene', 'Mechanism'],
  } as const
  const [fromLabel, toLabel] = labels[type]
  const result = await runCypher<RelationshipRow>(
    `MATCH (a:${fromLabel} {id: $from})-[r:${type}]->(b:${toLabel} {id: $to}) RETURN r AS relationship`,
    { from, to },
  )
  const relationship = result.rows[0]?.relationship
  if (relationship === undefined) {
    throw new Error(`Missing ${type} relationship ${from} -> ${to}`)
  }
  return relationship.properties
}

describe('loadSeed', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fetches and parses the seed JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(fixture)))
    const url = 'https://example.test/explorer/data/amr_seed.json'

    await expect(loadSeed(url)).resolves.toEqual(fixture)
    expect(fetch).toHaveBeenCalledWith(url)
  })

  it('throws a clear error for an HTTP failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 503, statusText: 'Unavailable' })),
    )

    await expect(loadSeed('https://example.test/amr_seed.json')).rejects.toThrow(
      'Failed to load AMR seed from https://example.test/amr_seed.json: HTTP 503 Unavailable',
    )
  })

  it('throws a clear error for malformed JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{not-json')))

    await expect(loadSeed('https://example.test/amr_seed.json')).rejects.toThrow(
      /^AMR seed from https:\/\/example\.test\/amr_seed\.json is not valid JSON:/,
    )
  })
})

describe('hydrateDatabase with the fixture', () => {
  beforeEach(async () => {
    resetRelateForTests()
    configureRelateInit(initRelateNode)
    await hydrateDatabase(fixture)
  })

  afterEach(() => {
    resetRelateForTests()
  })

  it('creates the exact node and relationship counts', async () => {
    await expectFixtureCounts()
  })

  it('round-trips every non-null node property and omits null ontology text', async () => {
    for (const pathogen of fixture.pathogens) {
      expect(await nodeProperties(pathogen.id, 'Pathogen')).toEqual(withoutNulls(pathogen))
    }

    for (const gene of fixture.genes) {
      const { models, ...scalars } = gene
      expect(await nodeProperties(gene.id, 'ResistanceGene')).toEqual({
        ...withoutNulls(scalars),
        modelIds: models.map((model) => model.modelId),
        modelNames: models.map((model) => model.modelName),
        modelTypes: models.map((model) => model.modelType ?? ''),
      })
    }

    for (const drugClass of fixture.drugClasses) {
      expect(await nodeProperties(drugClass.id, 'DrugClass')).toEqual(withoutNulls(drugClass))
    }

    for (const mechanism of fixture.mechanisms) {
      expect(await nodeProperties(mechanism.id, 'Mechanism')).toEqual(withoutNulls(mechanism))
    }
  })

  it('stores pathogen resistome totals and CARD ontology annotations', async () => {
    expect(await nodeProperties('path_klebsiella_pneumoniae', 'Pathogen')).toMatchObject({
      drugClassCount: 3,
      plasmidGeneCount: 1,
    })
    expect(await nodeProperties('gene_aro3002312', 'ResistanceGene')).toMatchObject({
      description: 'KPC-2 is a carbapenem-hydrolyzing class A beta-lactamase.',
    })
    expect(await nodeProperties('drug_carbapenem', 'DrugClass')).toMatchObject({
      aroAccession: 'ARO:0000020',
      description: 'Carbapenems are broad-spectrum beta-lactam antibiotics.',
    })
    expect(await nodeProperties('mech_antibiotic_efflux', 'Mechanism')).toMatchObject({
      aroAccession: 'ARO:0010000',
      description: 'Antibiotic efflux removes antibacterial drugs from the cell.',
    })

    const monobactam = await nodeProperties('drug_monobactam', 'DrugClass')
    expect(monobactam).not.toHaveProperty('aroAccession')
    expect(monobactam).not.toHaveProperty('description')
    expect(Object.values(monobactam)).not.toContain('null')
  })

  it('round-trips every relationship property and omits null prevalence values', async () => {
    for (const edge of fixture.harbors) {
      const { from, to, ...fields } = edge
      const expected = Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== null),
      )
      expect(await relationshipProperties(from, to, 'HARBORS')).toEqual(expected)
    }

    for (const edge of fixture.confersResistance) {
      expect(
        await relationshipProperties(edge.from, edge.to, 'CONFERS_RESISTANCE_TO'),
      ).toEqual({})
    }

    for (const edge of fixture.usesMechanism) {
      expect(await relationshipProperties(edge.from, edge.to, 'USES_MECHANISM')).toEqual({})
    }
  })

  it('starts from a fresh database on every hydration', async () => {
    await hydrateDatabase(fixture)

    await expectFixtureCounts()
  })

  it('reports monotonic row-weighted progress reaching 100', async () => {
    const progress = vi.fn<(stage: string, pct: number) => void>()

    await hydrateDatabase(fixture, progress)

    const percentages = progress.mock.calls.map(([, pct]) => pct)
    const stages = progress.mock.calls.map(([stage]) => stage)
    expect(progress.mock.calls.length).toBeGreaterThan(1)
    expect(percentages[0]).toBe(0)
    expect(percentages.at(-1)).toBe(100)
    expect(Math.max(...percentages)).toBe(100)
    expect(percentages.every((pct, index) => index === 0 || pct >= percentages[index - 1]!)).toBe(
      true,
    )
    expect(stages).toContain('Loading genes…')
    expect(stages).toContain('Linking pathogens to genes…')
  })
})
