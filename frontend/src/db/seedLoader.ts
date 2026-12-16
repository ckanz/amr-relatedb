import type { AmrSeed, NodeLabel, ResistanceGene } from '../types/amr'
import { resetDatabase, runCypher } from './relateClient'

const BATCH_SIZE = 500

const INDEX_STATEMENTS: Record<NodeLabel, string> = {
  Pathogen: 'CREATE INDEX pathogen_id FOR (n:Pathogen) ON (n.id)',
  ResistanceGene: 'CREATE INDEX resistance_gene_id FOR (n:ResistanceGene) ON (n.id)',
  DrugClass: 'CREATE INDEX drug_class_id FOR (n:DrugClass) ON (n.id)',
  Mechanism: 'CREATE INDEX mechanism_id FOR (n:Mechanism) ON (n.id)',
}

const NODE_STATEMENTS: Record<NodeLabel, string> = {
  Pathogen: `
    UNWIND $batch AS row
    CREATE (n:Pathogen {
      id: row.id,
      name: row.name,
      isPriority: row.isPriority,
      geneCount: row.geneCount,
      drugClassCount: row.drugClassCount,
      plasmidGeneCount: row.plasmidGeneCount
    })
  `,
  ResistanceGene: `
    UNWIND $batch AS row
    CREATE (n:ResistanceGene {
      id: row.id,
      aroAccession: row.aroAccession,
      name: row.name,
      description: row.description,
      geneFamily: row.geneFamily,
      cvtermId: row.cvtermId,
      shortName: row.shortName,
      modelIds: row.modelIds,
      modelNames: row.modelNames,
      modelTypes: row.modelTypes
    })
  `,
  DrugClass: `
    UNWIND $batch AS row
    CREATE (n:DrugClass {
      id: row.id,
      name: row.name,
      aroAccession: row.aroAccession,
      description: row.description
    })
  `,
  Mechanism: `
    UNWIND $batch AS row
    CREATE (n:Mechanism {
      id: row.id,
      name: row.name,
      aroAccession: row.aroAccession,
      description: row.description
    })
  `,
}

const HARBORS_STATEMENT = `
  UNWIND $batch AS row
  MATCH (a:Pathogen {id: row.from}), (b:ResistanceGene {id: row.to})
  CREATE (a)-[r:HARBORS {
    perfectPct: row.perfectPct,
    perfectSource: row.perfectSource,
    perfectChromosomePct: row.perfectChromosomePct,
    perfectPlasmidPct: row.perfectPlasmidPct,
    perfectWgsPct: row.perfectWgsPct,
    perfectGenomicIslandPct: row.perfectGenomicIslandPct,
    strictVariantPct: row.strictVariantPct,
    strictVariantSource: row.strictVariantSource,
    strictVariantChromosomePct: row.strictVariantChromosomePct,
    strictVariantPlasmidPct: row.strictVariantPlasmidPct,
    strictVariantWgsPct: row.strictVariantWgsPct,
    strictVariantGenomicIslandPct: row.strictVariantGenomicIslandPct
  }]->(b)
`

const CONFERS_RESISTANCE_STATEMENT = `
  UNWIND $batch AS row
  MATCH (a:ResistanceGene {id: row.from}), (b:DrugClass {id: row.to})
  CREATE (a)-[:CONFERS_RESISTANCE_TO]->(b)
`

const USES_MECHANISM_STATEMENT = `
  UNWIND $batch AS row
  MATCH (a:ResistanceGene {id: row.from}), (b:Mechanism {id: row.to})
  CREATE (a)-[:USES_MECHANISM]->(b)
`

type ProgressCallback = (stage: string, pct: number) => void

function geneRows(genes: readonly ResistanceGene[]): object[] {
  return genes.map((gene) => ({
    id: gene.id,
    aroAccession: gene.aroAccession,
    name: gene.name,
    description: gene.description,
    geneFamily: gene.geneFamily,
    cvtermId: gene.cvtermId,
    shortName: gene.shortName,
    modelIds: gene.models.map((model) => model.modelId),
    modelNames: gene.models.map((model) => model.modelName),
    modelTypes: gene.models.map((model) => model.modelType ?? ''),
  }))
}

/** Fetches and parses the AMR seed, adding the source URL to network and JSON errors. */
export async function loadSeed(
  url = import.meta.env.BASE_URL + 'data/amr_seed.json',
): Promise<AmrSeed> {
  let response: Response

  try {
    response = await fetch(url)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Failed to load AMR seed from ${url}: ${message}`, { cause: error })
  }

  if (!response.ok) {
    throw new Error(
      `Failed to load AMR seed from ${url}: HTTP ${response.status} ${response.statusText}`.trim(),
    )
  }

  try {
    return (await response.json()) as AmrSeed
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`AMR seed from ${url} is not valid JSON: ${message}`, { cause: error })
  }
}

/**
 * Replaces the current database with a seed, creating indexes before batched inserts.
 * Progress is based on seed metadata counts; yielding after each batch keeps the UI
 * responsive even though Cypher operations themselves are serialized by Relate.
 */
export async function hydrateDatabase(
  seed: AmrSeed,
  onProgress?: ProgressCallback,
): Promise<void> {
  await resetDatabase()

  for (const statement of Object.values(INDEX_STATEMENTS)) {
    await runCypher(statement)
  }

  const totalRows = Object.values(seed.metadata.counts).reduce((total, count) => total + count, 0)
  let completedRows = 0
  onProgress?.('Preparing database…', 0)

  const ingest = async (
    statement: string,
    rows: readonly object[],
    stage: string,
  ): Promise<void> => {
    for (let start = 0; start < rows.length; start += BATCH_SIZE) {
      const batch = rows.slice(start, start + BATCH_SIZE)
      await runCypher(statement, { batch })
      completedRows += batch.length
      onProgress?.(stage, (completedRows / totalRows) * 100)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
  }

  await ingest(NODE_STATEMENTS.Pathogen, seed.pathogens, 'Loading pathogens…')
  await ingest(NODE_STATEMENTS.ResistanceGene, geneRows(seed.genes), 'Loading genes…')
  await ingest(NODE_STATEMENTS.DrugClass, seed.drugClasses, 'Loading drug classes…')
  await ingest(NODE_STATEMENTS.Mechanism, seed.mechanisms, 'Loading mechanisms…')
  await ingest(HARBORS_STATEMENT, seed.harbors, 'Linking pathogens to genes…')
  await ingest(
    CONFERS_RESISTANCE_STATEMENT,
    seed.confersResistance,
    'Linking genes to drug classes…',
  )
  await ingest(
    USES_MECHANISM_STATEMENT,
    seed.usesMechanism,
    'Linking genes to mechanisms…',
  )

  onProgress?.('Hydration complete', 100)
}
