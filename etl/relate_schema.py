"""Shared Relate schema statements and seed-row transformations."""

NODE_STATEMENTS = {
    "pathogens": """
        UNWIND $batch AS row
        MERGE (n:Pathogen {id: row.id})
        SET n.name = row.name,
            n.isPriority = row.isPriority,
            n.geneCount = row.geneCount
    """,
    "genes": """
        UNWIND $batch AS row
        MERGE (n:ResistanceGene {id: row.id})
        SET n.aroAccession = row.aroAccession,
            n.name = row.name,
            n.geneFamily = row.geneFamily,
            n.cvtermId = row.cvtermId,
            n.shortName = row.shortName,
            n.modelIds = row.modelIds,
            n.modelNames = row.modelNames,
            n.modelTypes = row.modelTypes
    """,
    "drugClasses": """
        UNWIND $batch AS row
        MERGE (n:DrugClass {id: row.id})
        SET n.name = row.name
    """,
    "mechanisms": """
        UNWIND $batch AS row
        MERGE (n:Mechanism {id: row.id})
        SET n.name = row.name
    """,
}

EDGE_STATEMENTS = {
    "harbors": """
        UNWIND $batch AS row
        MATCH (source:Pathogen {id: row.from}),
              (target:ResistanceGene {id: row.to})
        MERGE (source)-[r:HARBORS]->(target)
        SET r.perfectPct = row.perfectPct,
            r.perfectSource = row.perfectSource,
            r.perfectChromosomePct = row.perfectChromosomePct,
            r.perfectPlasmidPct = row.perfectPlasmidPct,
            r.perfectWgsPct = row.perfectWgsPct,
            r.perfectGenomicIslandPct = row.perfectGenomicIslandPct,
            r.strictVariantPct = row.strictVariantPct,
            r.strictVariantSource = row.strictVariantSource,
            r.strictVariantChromosomePct = row.strictVariantChromosomePct,
            r.strictVariantPlasmidPct = row.strictVariantPlasmidPct,
            r.strictVariantWgsPct = row.strictVariantWgsPct,
            r.strictVariantGenomicIslandPct = row.strictVariantGenomicIslandPct
    """,
    "confersResistance": """
        UNWIND $batch AS row
        MATCH (source:ResistanceGene {id: row.from}),
              (target:DrugClass {id: row.to})
        MERGE (source)-[:CONFERS_RESISTANCE_TO]->(target)
    """,
    "usesMechanism": """
        UNWIND $batch AS row
        MATCH (source:ResistanceGene {id: row.from}),
              (target:Mechanism {id: row.to})
        MERGE (source)-[:USES_MECHANISM]->(target)
    """,
}

NODE_COUNTS = {
    "Pathogen": "pathogens",
    "ResistanceGene": "genes",
    "DrugClass": "drugClasses",
    "Mechanism": "mechanisms",
}
EDGE_COUNTS = {
    "HARBORS": "harbors",
    "CONFERS_RESISTANCE_TO": "confersResistance",
    "USES_MECHANISM": "usesMechanism",
}


def gene_rows(genes):
    """Flatten gene model maps into Relate's parallel string-list properties."""
    rows = []
    for gene in genes:
        rows.append(
            {
                "id": gene["id"],
                "aroAccession": gene["aroAccession"],
                "name": gene["name"],
                "geneFamily": gene["geneFamily"],
                "cvtermId": gene["cvtermId"],
                "shortName": gene["shortName"],
                "modelIds": [model["modelId"] for model in gene["models"]],
                "modelNames": [model["modelName"] for model in gene["models"]],
                "modelTypes": [
                    model["modelType"] if model["modelType"] is not None else ""
                    for model in gene["models"]
                ],
            }
        )
    return rows
