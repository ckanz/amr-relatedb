import argparse
import json
import sys
from pathlib import Path


REPOSITORY_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SEED = REPOSITORY_ROOT / "frontend" / "public" / "data" / "amr_seed.json"
DEFAULT_DATABASE = Path("test_amr.rl")
DEFAULT_BATCH_SIZE = 5000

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


RESET_STATEMENT = "MATCH (n) DETACH DELETE n"
RESET_HINT = " (rerun with --reset if the database holds data from an older seed)"


class RelateVerificationError(ValueError):
    pass


def _import_relate():
    try:
        import relate
    except ModuleNotFoundError as exc:
        if exc.name != "relate":
            raise
        return None
    return relate


def _gene_rows(genes):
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


def _execute_batches(connection, statement, rows, batch_size):
    for start in range(0, len(rows), batch_size):
        connection.execute(statement, {"batch": rows[start : start + batch_size]})


def reset_database(connection):
    connection.execute(RESET_STATEMENT)


def ingest_seed(connection, seed, batch_size=DEFAULT_BATCH_SIZE):
    if batch_size < 1:
        raise RelateVerificationError("Batch size must be at least 1")

    for collection, statement in NODE_STATEMENTS.items():
        rows = _gene_rows(seed[collection]) if collection == "genes" else seed[collection]
        _execute_batches(connection, statement, rows, batch_size)
    for collection, statement in EDGE_STATEMENTS.items():
        _execute_batches(connection, statement, seed[collection], batch_size)


def _count(connection, query):
    row = connection.execute(query).fetchone()
    if row is None:
        raise RelateVerificationError(f"Count query returned no row: {query}")
    return row["count"]


def verify_counts(connection, seed):
    counts = {}
    for label, collection in NODE_COUNTS.items():
        expected = len(seed[collection])
        actual = _count(
            connection, f"MATCH (n:{label}) RETURN count(n) AS count"
        )
        if actual != expected:
            raise RelateVerificationError(
                f"{label} count mismatch: database={actual}, seed={expected}"
                f"{RESET_HINT}"
            )
        counts[label] = actual

    for relationship_type, collection in EDGE_COUNTS.items():
        expected = len(seed[collection])
        actual = _count(
            connection,
            f"MATCH ()-[r:{relationship_type}]->() RETURN count(r) AS count",
        )
        if actual != expected:
            raise RelateVerificationError(
                f"{relationship_type} count mismatch: database={actual}, seed={expected}"
                f"{RESET_HINT}"
            )
        counts[relationship_type] = actual
    return counts


def main(argv=None):
    try:
        relate = _import_relate()
    except ImportError as exc:
        print(
            f"Relate verification failed: relate-db is installed but could not be imported: {exc}",
            file=sys.stderr,
        )
        return 1
    if relate is None:
        print("Optional relate-db verification skipped: relate-db is not installed.")
        print("Install it with: pip install relate-db")
        return 0

    parser = argparse.ArgumentParser(
        description="Load amr_seed.json into Relate and verify graph counts."
    )
    parser.add_argument("--seed", type=Path, default=DEFAULT_SEED)
    parser.add_argument("--database", type=Path, default=DEFAULT_DATABASE)
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH_SIZE)
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Delete all existing nodes and relationships before loading",
    )
    args = parser.parse_args(argv)

    try:
        with args.seed.open("r", encoding="utf-8") as source:
            seed = json.load(source)
        with relate.connect(str(args.database)) as connection:
            if args.reset:
                reset_database(connection)
            ingest_seed(connection, seed, args.batch_size)
            counts = verify_counts(connection, seed)
    except (OSError, ValueError, KeyError, relate.Error) as exc:
        print(f"Relate verification failed: {exc}", file=sys.stderr)
        return 1

    for name, count in counts.items():
        print(f"{name}: {count} (matches seed)")
    print(f"Database: {args.database}")
    print("Relate verification passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
