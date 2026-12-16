import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { computePathogenPinMap } from '../../graph/pathogenAnchors'
import { initRelateNode } from '../../test/initRelateNode'
import type { AmrSeed, GraphData, QueryFilters } from '../../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'
import { getDrugClassDirectory, getDrugClassFocusSubgraph } from '../drugClassQueries'
import { configureRelateInit, resetRelateForTests } from '../relateClient'
import { hydrateDatabase } from '../seedLoader'

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/seed.fixture.json', import.meta.url), 'utf8'),
) as AmrSeed

const KLEBSIELLA = 'path_klebsiella_pneumoniae'
const ECOLI = 'path_escherichia_coli'
const CITROBACTER = 'path_citrobacter_freundii'
const KPC_2 = 'gene_aro3002312'
const OXA_48 = 'gene_aro3000002'
const CARBAPENEM = 'drug_carbapenem'
const CEPHALOSPORIN = 'drug_cephalosporin'
const MONOBACTAM = 'drug_monobactam'
const LENIENT: QueryFilters = {
  ...DEFAULT_QUERY_FILTERS,
  priorityOnly: false,
  minPrevalence: 0,
  includeStrictVariants: true,
}

function nodeIds(data: GraphData): string[] {
  return data.nodes.map((node) => node.id).sort()
}

function relIds(data: GraphData, type: string): string[] {
  return data.rels
    .filter((rel) => rel.type === type)
    .map((rel) => rel.id)
    .sort()
}

beforeEach(async () => {
  resetRelateForTests()
  configureRelateInit(initRelateNode)
  await hydrateDatabase(fixture)
})

afterEach(() => {
  resetRelateForTests()
})

describe('getDrugClassDirectory', () => {
  it('counts distinct connected genes, pathogens, and plasmid-borne genes', async () => {
    const directory = await getDrugClassDirectory(LENIENT)

    expect(directory).toEqual([
      {
        id: CARBAPENEM,
        name: 'carbapenem',
        geneCount: 2,
        pathogenCount: 3,
        plasmidBorneCount: 2,
      },
      {
        id: CEPHALOSPORIN,
        name: 'cephalosporin',
        geneCount: 1,
        pathogenCount: 2,
        plasmidBorneCount: 1,
      },
      {
        id: MONOBACTAM,
        name: 'monobactam',
        geneCount: 1,
        pathogenCount: 2,
        plasmidBorneCount: 1,
      },
    ])
  })

  it('retains zero-match classes with zeroed counts under strict filters', async () => {
    const directory = await getDrugClassDirectory({ ...LENIENT, minPrevalence: 99 })

    expect(directory).toHaveLength(3)
    for (const entry of directory) {
      expect(entry).toMatchObject({ geneCount: 0, pathogenCount: 0, plasmidBorneCount: 0 })
    }
  })
})

describe('getDrugClassFocusSubgraph', () => {
  it('focuses one antibiotic with every pathogen connected to its selected genes', async () => {
    const result = await getDrugClassFocusSubgraph([CARBAPENEM], LENIENT)

    expect(result.truncated).toBe(false)
    expect(nodeIds(result.data)).toEqual(
      [
        CARBAPENEM,
        KPC_2,
        OXA_48,
        KLEBSIELLA,
        ECOLI,
        CITROBACTER,
        'mech_antibiotic_efflux',
        'mech_antibiotic_inactivation',
      ].sort(),
    )
    expect(relIds(result.data, 'HARBORS')).toHaveLength(4)
    expect(relIds(result.data, 'CONFERS_RESISTANCE_TO')).toEqual(
      [
        `${KPC_2}|CONFERS_RESISTANCE_TO|${CARBAPENEM}`,
        `${OXA_48}|CONFERS_RESISTANCE_TO|${CARBAPENEM}`,
      ].sort(),
    )
    expect(relIds(result.data, 'USES_MECHANISM')).toHaveLength(2)
    const pins = computePathogenPinMap(result.data.nodes, true)
    expect([...pins.keys()].sort()).toEqual([KLEBSIELLA, ECOLI, CITROBACTER].sort())
  })

  it('retains shared genes and all selected antibiotic bridges in a comparison', async () => {
    const result = await getDrugClassFocusSubgraph([CARBAPENEM, MONOBACTAM], LENIENT, 1)

    expect(result.truncated).toBe(true)
    expect(nodeIds(result.data)).toEqual(
      [
        CARBAPENEM,
        MONOBACTAM,
        KPC_2,
        KLEBSIELLA,
        ECOLI,
        'mech_antibiotic_inactivation',
      ].sort(),
    )
    expect(relIds(result.data, 'CONFERS_RESISTANCE_TO')).toEqual([
      `${KPC_2}|CONFERS_RESISTANCE_TO|${CARBAPENEM}`,
      `${KPC_2}|CONFERS_RESISTANCE_TO|${MONOBACTAM}`,
    ])
    expect(relIds(result.data, 'HARBORS')).toEqual(
      [`${KLEBSIELLA}|HARBORS|${KPC_2}`, `${ECOLI}|HARBORS|${KPC_2}`].sort(),
    )
  })

  it('keeps selected antibiotics with no matching pathways', async () => {
    const result = await getDrugClassFocusSubgraph(
      [CEPHALOSPORIN, MONOBACTAM],
      { ...LENIENT, minPrevalence: 99 },
    )

    expect(nodeIds(result.data)).toEqual([CEPHALOSPORIN, MONOBACTAM].sort())
    expect(result.data.rels).toEqual([])
    expect(result.truncated).toBe(false)
  })

  it('rejects empty and unknown selections without imposing a comparison cap', async () => {
    await expect(getDrugClassFocusSubgraph([], LENIENT)).rejects.toThrow(
      'Select at least 1 drug class',
    )
    await expect(
      getDrugClassFocusSubgraph(['a', 'b', 'c', 'd', 'e', 'f', 'g'], LENIENT),
    ).rejects.toThrow('Drug class not found: a, b, c, d, e, f, g')
    await expect(getDrugClassFocusSubgraph(['drug_missing'], LENIENT)).rejects.toThrow(
      'Drug class not found: drug_missing',
    )
  })
})
