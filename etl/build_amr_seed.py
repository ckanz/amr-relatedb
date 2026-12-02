"""Build the lossless AMR graph seed from CARD data."""

import argparse
import gzip
import json
import sys
from pathlib import Path

from aro_parser import (
    ARO_INDEX_COLUMNS,
    GENE_LEVEL_COLUMNS,
    BuildError,
    parse_aro_index,
    slug,
)
from prevalence_parser import (
    CRITERIA_PREFIXES,
    NCBI_COLUMNS,
    PREVALENCE_COLUMNS,
    PRIORITY_PATHOGENS,
    parse_prevalence,
)

REPOSITORY_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RAW_DIR = Path(__file__).resolve().parent / "raw_data"
DEFAULT_OUTPUT = REPOSITORY_ROOT / "frontend" / "public" / "data" / "amr_seed.json"
MAX_OUTPUT_BYTES = 10 * 1024 * 1024
NODE_COLLECTIONS = ("pathogens", "genes", "drugClasses", "mechanisms")
EDGE_COLLECTIONS = ("harbors", "confersResistance", "usesMechanism")
EDGE_ENDPOINTS = {
    "harbors": ("pathogens", "genes"),
    "confersResistance": ("genes", "drugClasses"),
    "usesMechanism": ("genes", "mechanisms"),
}
VERSION_FIELDS = ("cardVersion", "prevalenceVersion", "retrievedAt")

# Re-exported for backward compatibility with existing tests and callers.
__all__ = [
    "ARO_INDEX_COLUMNS",
    "BuildError",
    "CRITERIA_PREFIXES",
    "EDGE_COLLECTIONS",
    "EDGE_ENDPOINTS",
    "GENE_LEVEL_COLUMNS",
    "MAX_OUTPUT_BYTES",
    "NCBI_COLUMNS",
    "NODE_COLLECTIONS",
    "PREVALENCE_COLUMNS",
    "PRIORITY_PATHOGENS",
    "build_seed",
    "main",
    "parse_aro_index",
    "parse_prevalence",
    "serialize_seed",
    "slug",
    "validate_references",
]


def _read_version_metadata(raw_dir):
    path = Path(raw_dir) / "version.json"
    with path.open("r", encoding="utf-8") as source:
        version = json.load(source)
    missing_fields = [field for field in VERSION_FIELDS if field not in version]
    if missing_fields:
        raise BuildError(
            f"Missing version.json fields: {', '.join(missing_fields)}"
        )
    return {field: version[field] for field in VERSION_FIELDS}


def build_seed(raw_dir=DEFAULT_RAW_DIR):
    """Build the full, validated AMR seed object from raw CARD files."""
    raw_dir = Path(raw_dir)
    version = _read_version_metadata(raw_dir)
    aro = parse_aro_index(raw_dir / "aro_index.tsv")
    known_accessions = {gene["aroAccession"] for gene in aro["genes"]}
    prevalence = parse_prevalence(
        raw_dir / "card_prevalence.txt", known_accessions
    )

    for gene in aro["genes"]:
        for model in gene["models"]:
            model["modelType"] = prevalence["modelTypes"].get(model["modelId"])

    seed = {
        "metadata": {
            **version,
            "priorityPathogens": list(PRIORITY_PATHOGENS),
            "skippedPrevalenceAccessions": prevalence[
                "skippedPrevalenceAccessions"
            ],
        },
        "pathogens": prevalence["pathogens"],
        "genes": aro["genes"],
        "drugClasses": aro["drugClasses"],
        "mechanisms": aro["mechanisms"],
        "harbors": prevalence["harbors"],
        "confersResistance": aro["confersResistance"],
        "usesMechanism": aro["usesMechanism"],
    }
    seed["metadata"]["counts"] = {
        collection: len(seed[collection])
        for collection in NODE_COLLECTIONS + EDGE_COLLECTIONS
    }

    for collection in NODE_COLLECTIONS:
        seed[collection].sort(key=lambda node: node["id"])
    for collection in EDGE_COLLECTIONS:
        seed[collection].sort(key=lambda edge: (edge["from"], edge["to"]))
    return seed


def validate_references(seed):
    """Ensure every edge endpoint resolves to a known node ID."""
    node_ids = {
        collection: {node["id"] for node in seed[collection]}
        for collection in NODE_COLLECTIONS
    }
    for collection in EDGE_COLLECTIONS:
        from_collection, to_collection = EDGE_ENDPOINTS[collection]
        for edge in seed[collection]:
            if edge["from"] not in node_ids[from_collection]:
                raise BuildError(
                    f"Dangling reference in {collection}: {edge['from']}"
                )
            if edge["to"] not in node_ids[to_collection]:
                raise BuildError(
                    f"Dangling reference in {collection}: {edge['to']}"
                )


def serialize_seed(seed):
    """Serialize the seed as compact, sorted, deterministic JSON."""
    return (
        json.dumps(
            seed,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
            allow_nan=False,
        )
        + "\n"
    )


def _strict_only_count(harbors):
    return sum(
        edge["perfectPct"] is None and edge["strictVariantPct"] is not None
        for edge in harbors
    )


def main(argv=None):
    """CLI entry point for building the AMR seed JSON."""
    parser = argparse.ArgumentParser(
        description="Build the lossless AMR graph seed from CARD data."
    )
    parser.add_argument(
        "--raw-dir", type=Path, default=DEFAULT_RAW_DIR, help="CARD raw data directory"
    )
    parser.add_argument(
        "--out", type=Path, default=DEFAULT_OUTPUT, help="Output amr_seed.json path"
    )
    args = parser.parse_args(argv)

    try:
        seed = build_seed(args.raw_dir)
        validate_references(seed)
        output = serialize_seed(seed).encode("utf-8")
        if len(output) > MAX_OUTPUT_BYTES:
            raise BuildError(
                f"Output exceeds 10 MiB: {len(output)} bytes > {MAX_OUTPUT_BYTES} bytes"
            )
        compressed_size = len(gzip.compress(output, mtime=0))
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_bytes(output)
    except (OSError, ValueError) as exc:
        print(f"Build failed: {exc}", file=sys.stderr)
        return 1

    for collection in NODE_COLLECTIONS + EDGE_COLLECTIONS:
        print(f"{collection}: {len(seed[collection])}")
    print(
        "priority pathogens: "
        + str(sum(pathogen["isPriority"] for pathogen in seed["pathogens"]))
    )
    print(f"strict-only HARBORS edges: {_strict_only_count(seed['harbors'])}")
    print(
        "skipped prevalence accessions: "
        + str(len(seed["metadata"]["skippedPrevalenceAccessions"]))
    )
    print(f"output size: {len(output)} bytes raw, {compressed_size} bytes gzipped")
    print(f"Wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
