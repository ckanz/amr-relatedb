"""Build a persistent Relate database from the AMR graph seed."""

import argparse
import json
import os
import sys
from pathlib import Path

REPOSITORY_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INPUT = REPOSITORY_ROOT / "frontend" / "public" / "data" / "amr_seed.json"
DEFAULT_OUTPUT = REPOSITORY_ROOT / "etl" / "output" / "amr.rl"
DEFAULT_BATCH_SIZE = 5000
INSTALL_COMMAND = "pip install relate-db==1.2.0"

NODE_STATEMENTS = {
    "pathogens": """
        UNWIND $batch AS row
        MERGE (n:Pathogen {id: row.id})
        SET n.name = row.name,
            n.isPriority = row.isPriority,
            n.geneCount = row.geneCount,
            n.drugClassCount = row.drugClassCount,
            n.plasmidGeneCount = row.plasmidGeneCount
    """,
    "genes": """
        UNWIND $batch AS row
        MERGE (n:ResistanceGene {id: row.id})
        SET n.aroAccession = row.aroAccession,
            n.name = row.name,
            n.geneFamily = row.geneFamily,
            n.cvtermId = row.cvtermId,
            n.shortName = row.shortName,
            n.description = row.description,
            n.modelIds = row.modelIds,
            n.modelNames = row.modelNames,
            n.modelTypes = row.modelTypes
    """,
    "drugClasses": """
        UNWIND $batch AS row
        MERGE (n:DrugClass {id: row.id})
        SET n.name = row.name,
            n.aroAccession = row.aroAccession,
            n.description = row.description
    """,
    "mechanisms": """
        UNWIND $batch AS row
        MERGE (n:Mechanism {id: row.id})
        SET n.name = row.name,
            n.aroAccession = row.aroAccession,
            n.description = row.description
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


class RelateBuildError(ValueError):
    pass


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
                "description": gene.get("description"),
                "modelIds": [model["modelId"] for model in gene["models"]],
                "modelNames": [model["modelName"] for model in gene["models"]],
                "modelTypes": [
                    model["modelType"] if model["modelType"] is not None else ""
                    for model in gene["models"]
                ],
            }
        )
    return rows


def _import_relate():
    try:
        import relate
    except ModuleNotFoundError as exc:
        if exc.name != "relate":
            raise
        return None
    return relate


def _execute_batches(connection, statement, rows, batch_size):
    for start in range(0, len(rows), batch_size):
        connection.execute(statement, {"batch": rows[start : start + batch_size]})


def ingest_seed(connection, seed, batch_size=DEFAULT_BATCH_SIZE):
    """Load every seed collection using the shared ETL-007 statements."""
    if batch_size < 1:
        raise RelateBuildError("Batch size must be at least 1")

    for collection, statement in NODE_STATEMENTS.items():
        rows = (
            gene_rows(seed[collection])
            if collection == "genes"
            else seed[collection]
        )
        _execute_batches(connection, statement, rows, batch_size)
    for collection, statement in EDGE_STATEMENTS.items():
        _execute_batches(connection, statement, seed[collection], batch_size)


def _count(connection, query):
    row = connection.execute(query).fetchone()
    if row is None:
        raise RelateBuildError(f"Count query returned no row: {query}")
    return row["count"]


def graph_counts(connection):
    """Return actual database counts in the same order as the verifier."""
    counts = {}
    for label in NODE_COUNTS:
        counts[label] = _count(
            connection, f"MATCH (n:{label}) RETURN count(n) AS count"
        )
    for relationship_type in EDGE_COUNTS:
        counts[relationship_type] = _count(
            connection,
            f"MATCH ()-[r:{relationship_type}]->() RETURN count(r) AS count",
        )
    return counts


def build_database(
    input_path=DEFAULT_INPUT,
    output_path=DEFAULT_OUTPUT,
    batch_size=DEFAULT_BATCH_SIZE,
    force=False,
    relate_module=None,
):
    """Build a new database atomically and return its node/relationship counts."""
    input_path = Path(input_path)
    output_path = Path(output_path)
    temporary_path = Path(f"{output_path}.tmp.rl")

    if batch_size < 1:
        raise RelateBuildError("Batch size must be at least 1")
    if output_path.exists() and not force:
        raise RelateBuildError(
            f"Output already exists: {output_path}. Use --force to rebuild it."
        )
    if not input_path.is_file():
        raise RelateBuildError(
            f"Input seed not found: {input_path}. Provide a valid path with --input."
        )

    if relate_module is None:
        relate_module = _import_relate()
        if relate_module is None:
            raise RelateBuildError(
                f"relate-db is not installed. Install it with: {INSTALL_COMMAND}"
            )

    try:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        temporary_path.unlink(missing_ok=True)
        with input_path.open("r", encoding="utf-8") as source:
            seed = json.load(source)
        with relate_module.connect(str(temporary_path)) as connection:
            ingest_seed(connection, seed, batch_size)
            counts = graph_counts(connection)
        os.replace(temporary_path, output_path)
    except Exception:
        try:
            temporary_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise

    return counts


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Build a persistent amr.rl database from amr_seed.json."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=DEFAULT_INPUT,
        help="Input AMR seed JSON (default: %(default)s)",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="Output Relate database (default: %(default)s)",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=DEFAULT_BATCH_SIZE,
        help="Rows per UNWIND statement (default: %(default)s)",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Replace an existing output with a fresh build",
    )
    args = parser.parse_args(argv)

    try:
        relate = _import_relate()
    except ImportError as exc:
        print(
            "Relate build failed: relate-db is installed but could not be imported: "
            f"{exc}. Reinstall it with: {INSTALL_COMMAND}",
            file=sys.stderr,
        )
        return 1
    if relate is None:
        print(
            "Relate build failed: relate-db is not installed. "
            f"Install it with: {INSTALL_COMMAND}",
            file=sys.stderr,
        )
        return 1

    try:
        counts = build_database(
            input_path=args.input,
            output_path=args.output,
            batch_size=args.batch_size,
            force=args.force,
            relate_module=relate,
        )
    except (OSError, ValueError, KeyError, relate.Error) as exc:
        print(f"Relate build failed: {exc}", file=sys.stderr)
        return 1

    for name, count in counts.items():
        print(f"{name}: {count}")
    print(f"Database: {args.output}")
    print("Relate build passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
