"""Build the lossless AMR graph seed from CARD data."""

import argparse
import csv
import gzip
import json
import math
import re
import sys
from pathlib import Path

ARO_INDEX_COLUMNS = (
    "ARO Accession",
    "CVTERM ID",
    "Model Sequence ID",
    "Model ID",
    "Model Name",
    "ARO Name",
    "Protein Accession",
    "DNA Accession",
    "AMR Gene Family",
    "Drug Class",
    "Resistance Mechanism",
    "CARD Short Name",
)

GENE_LEVEL_COLUMNS = (
    "ARO Name",
    "AMR Gene Family",
    "CVTERM ID",
    "CARD Short Name",
    "Drug Class",
    "Resistance Mechanism",
)

PREVALENCE_COLUMNS = (
    "ARO Accession",
    "Name",
    "Model ID",
    "Model Type",
    "Pathogen",
    "NCBI Plasmid",
    "NCBI WGS",
    "NCBI Chromosome",
    "NCBI Genomic Island",
    "Criteria",
    "ARO Categories",
)

NCBI_COLUMNS = (
    ("NCBI Chromosome", "ChromosomePct"),
    ("NCBI Plasmid", "PlasmidPct"),
    ("NCBI WGS", "WgsPct"),
    ("NCBI Genomic Island", "GenomicIslandPct"),
)

CRITERIA_PREFIXES = {
    "perfect": "perfect",
    "perfect_strict": "strictVariant",
}

PRIORITY_PATHOGENS = (
    "Enterococcus faecium",
    "Staphylococcus aureus",
    "Klebsiella pneumoniae",
    "Acinetobacter baumannii",
    "Pseudomonas aeruginosa",
    "Enterobacter cloacae",
    "Escherichia coli",
    "Salmonella enterica",
    "Mycobacterium tuberculosis",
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


class BuildError(ValueError):
    """Raised when ETL inputs or output invariants are invalid."""


def slug(value):
    """Normalize a label into a stable underscore identifier fragment."""
    return re.sub(r"[^a-z0-9]+", "_", value.strip().lower()).strip("_")


def _gene_id(accession):
    match = re.fullmatch(r"ARO:(\d+)", accession)
    if match is None:
        raise BuildError(f"Invalid ARO Accession: {accession!r}")
    return f"gene_aro{match.group(1)}"


def _trimmed(row, column):
    return (row.get(column) or "").strip()


def _split_multi_value(value):
    values = []
    seen = set()
    for token in value.split(";"):
        token = token.strip()
        if token and token not in seen:
            values.append(token)
            seen.add(token)
    return values


def _entity_id(value, prefix, names_by_id, entity_label):
    entity_id = prefix + slug(value)
    previous = names_by_id.get(entity_id)
    if previous is not None and previous != value:
        raise BuildError(
            f"{entity_label} slug collision for {entity_id}: "
            f"{previous!r} and {value!r}"
        )
    names_by_id[entity_id] = value
    return entity_id


def parse_aro_index(path):
    """Parse aro_index.tsv into genes, drug classes, mechanisms, and edges."""
    genes_by_accession = {}
    gene_level_values = {}
    drug_class_names = {}
    mechanism_names = {}
    confers_resistance = set()
    uses_mechanism = set()

    with Path(path).open("r", encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source, delimiter="\t")
        missing_columns = [
            column for column in ARO_INDEX_COLUMNS if column not in (reader.fieldnames or [])
        ]
        if missing_columns:
            raise BuildError(
                "Missing aro_index.tsv columns: " + ", ".join(missing_columns)
            )

        for row in reader:
            accession = _trimmed(row, "ARO Accession")
            current_gene_values = {
                column: _trimmed(row, column) for column in GENE_LEVEL_COLUMNS
            }
            if accession in gene_level_values:
                for column, previous in gene_level_values[accession].items():
                    current = current_gene_values[column]
                    if current != previous:
                        raise BuildError(
                            f"Conflicting {column} values for {accession}: "
                            f"{previous!r} and {current!r}"
                        )
            else:
                gene_level_values[accession] = current_gene_values
                genes_by_accession[accession] = {
                    "id": _gene_id(accession),
                    "aroAccession": accession,
                    "name": current_gene_values["ARO Name"],
                    "geneFamily": current_gene_values["AMR Gene Family"],
                    "cvtermId": current_gene_values["CVTERM ID"],
                    "shortName": current_gene_values["CARD Short Name"],
                    "models": [],
                }

            gene = genes_by_accession[accession]
            model_id = _trimmed(row, "Model ID")
            try:
                int(model_id)
            except ValueError as exc:
                raise BuildError(
                    f"Invalid Model ID for {accession}: {model_id!r}"
                ) from exc
            gene["models"].append(
                {
                    "modelId": model_id,
                    "modelName": _trimmed(row, "Model Name"),
                    "modelType": None,
                }
            )

            for value in _split_multi_value(current_gene_values["Drug Class"]):
                drug_class_id = _entity_id(
                    value, "drug_", drug_class_names, "Drug class"
                )
                confers_resistance.add((gene["id"], drug_class_id))
            for value in _split_multi_value(
                current_gene_values["Resistance Mechanism"]
            ):
                mechanism_id = _entity_id(
                    value, "mech_", mechanism_names, "Resistance mechanism"
                )
                uses_mechanism.add((gene["id"], mechanism_id))

    genes = sorted(genes_by_accession.values(), key=lambda gene: gene["id"])
    for gene in genes:
        gene["models"].sort(key=lambda model: int(model["modelId"]))

    return {
        "genes": genes,
        "drugClasses": [
            {"id": entity_id, "name": drug_class_names[entity_id]}
            for entity_id in sorted(drug_class_names)
        ],
        "mechanisms": [
            {"id": entity_id, "name": mechanism_names[entity_id]}
            for entity_id in sorted(mechanism_names)
        ],
        "confersResistance": [
            {"from": source, "to": target}
            for source, target in sorted(confers_resistance)
        ],
        "usesMechanism": [
            {"from": source, "to": target}
            for source, target in sorted(uses_mechanism)
        ],
    }


def _empty_criteria_fields(prefix):
    fields = {f"{prefix}Pct": None, f"{prefix}Source": None}
    fields.update({f"{prefix}{suffix}": None for _, suffix in NCBI_COLUMNS})
    return fields


def _parse_ncbi_values(row):
    values = {}
    invalid_cells = 0
    for column, suffix in NCBI_COLUMNS:
        raw_value = _trimmed(row, column)
        try:
            value = float(raw_value)
            if not math.isfinite(value):
                raise ValueError
        except ValueError:
            value = None
            invalid_cells += 1
        values[suffix] = value
    return values, invalid_cells


def _criteria_fields(prefix, values):
    available = [
        (column, suffix, values[suffix])
        for column, suffix in NCBI_COLUMNS
        if values[suffix] is not None
    ]
    maximum = None
    source = None
    if available:
        source, _, maximum = max(available, key=lambda item: item[2])
    fields = {f"{prefix}Pct": maximum, f"{prefix}Source": source}
    fields.update(
        {f"{prefix}{suffix}": values[suffix] for _, suffix in NCBI_COLUMNS}
    )
    return fields


def parse_prevalence(path, known_accessions):
    """Parse card_prevalence.txt into pathogens, HARBORS edges, and model types."""
    known_accessions = set(known_accessions)
    pathogen_names = {}
    pathogen_name_folds = {}
    rows_by_pair = {}
    model_types = {}
    skipped_accessions = set()
    invalid_cells = 0

    with Path(path).open("r", encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source, delimiter="\t")
        missing_columns = [
            column
            for column in PREVALENCE_COLUMNS
            if column not in (reader.fieldnames or [])
        ]
        if missing_columns:
            raise BuildError(
                "Missing card_prevalence.txt columns: " + ", ".join(missing_columns)
            )

        for row in reader:
            accession = _trimmed(row, "ARO Accession")
            pathogen_name = _trimmed(row, "Pathogen")
            pathogen_id = "path_" + slug(pathogen_name)
            name_fold = pathogen_name.casefold()
            previous_name = pathogen_name_folds.get(pathogen_id)
            if previous_name is not None and previous_name[0] != name_fold:
                raise BuildError(
                    f"Pathogen slug collision for {pathogen_id}: "
                    f"{previous_name[1]!r} and {pathogen_name!r}"
                )
            pathogen_name_folds[pathogen_id] = (name_fold, pathogen_name)
            pathogen_names.setdefault(pathogen_id, set()).add(pathogen_name)

            criteria = _trimmed(row, "Criteria")
            if criteria not in CRITERIA_PREFIXES:
                raise BuildError(f"Invalid Criteria value: {criteria!r}")

            model_id = _trimmed(row, "Model ID")
            model_type = _trimmed(row, "Model Type")
            if model_id in model_types and model_types[model_id] != model_type:
                raise BuildError(
                    f"Conflicting Model Type values for Model ID {model_id}: "
                    f"{model_types[model_id]!r} and {model_type!r}"
                )
            model_types[model_id] = model_type

            pair = (pathogen_id, accession)
            pair_rows = rows_by_pair.setdefault(pair, {})
            if criteria in pair_rows:
                raise BuildError(
                    f"Duplicate prevalence row for {pathogen_name!r}, "
                    f"{accession}, Criteria {criteria!r}"
                )
            values, row_invalid_cells = _parse_ncbi_values(row)
            invalid_cells += row_invalid_cells
            pair_rows[criteria] = values

            if accession not in known_accessions:
                skipped_accessions.add(accession)

    if invalid_cells:
        print(
            f"Warning: {invalid_cells} empty or non-numeric NCBI cells in {path}",
            file=sys.stderr,
        )
    if skipped_accessions:
        print(
            "Warning: skipped prevalence accessions absent from aro_index.tsv: "
            + ", ".join(sorted(skipped_accessions)),
            file=sys.stderr,
        )

    gene_counts = {pathogen_id: 0 for pathogen_id in pathogen_names}
    harbors = []
    for (pathogen_id, accession), pair_rows in rows_by_pair.items():
        if accession not in known_accessions:
            continue
        gene_counts[pathogen_id] += 1
        edge = {"from": pathogen_id, "to": _gene_id(accession)}
        for criteria, prefix in CRITERIA_PREFIXES.items():
            if criteria in pair_rows:
                edge.update(_criteria_fields(prefix, pair_rows[criteria]))
            else:
                edge.update(_empty_criteria_fields(prefix))
        harbors.append(edge)

    priority_names = {name.casefold() for name in PRIORITY_PATHOGENS}
    pathogens = []
    for pathogen_id in sorted(pathogen_names):
        name = sorted(pathogen_names[pathogen_id])[0]
        pathogens.append(
            {
                "id": pathogen_id,
                "name": name,
                "isPriority": name.casefold() in priority_names,
                "geneCount": gene_counts[pathogen_id],
            }
        )

    return {
        "pathogens": pathogens,
        "harbors": sorted(harbors, key=lambda edge: (edge["from"], edge["to"])),
        "modelTypes": {
            model_id: model_types[model_id] for model_id in sorted(model_types)
        },
        "skippedPrevalenceAccessions": sorted(skipped_accessions),
    }


def _normalize_aro_accession(value):
    """Return an ARO:XXXXXXX accession from CARD JSON or OBO identifiers."""
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        return None
    text = str(value).strip()
    match = re.fullmatch(r"(?:ARO[:_])?(\d+)", text, flags=re.IGNORECASE)
    if match is None:
        match = re.fullmatch(r"https?://.*/ARO_(\d+)", text, flags=re.IGNORECASE)
    return f"ARO:{match.group(1)}" if match is not None else None


def _ontology_text(value):
    return value.strip() if isinstance(value, str) and value.strip() else None


def _merge_description(descriptions, accession, value, source):
    description = _ontology_text(value)
    if accession is None or description is None:
        return
    previous = descriptions.get(accession)
    if previous is not None and previous != description:
        raise BuildError(
            f"Conflicting {source} descriptions for {accession}: "
            f"{previous!r} and {description!r}"
        )
    descriptions[accession] = description


def _read_aro_definitions(path):
    """Read optional ARO record-list or OBO Graph JSON term definitions."""
    if not path.is_file():
        return {}
    with path.open("r", encoding="utf-8") as source:
        ontology = json.load(source)

    definitions = {}
    if isinstance(ontology, list):
        for record in ontology:
            if not isinstance(record, dict):
                continue
            accession = _normalize_aro_accession(record.get("accession"))
            _merge_description(
                definitions, accession, record.get("description"), "aro.json"
            )
        return definitions

    graphs = ontology.get("graphs", []) if isinstance(ontology, dict) else []
    if not isinstance(graphs, list):
        return definitions
    for graph in graphs:
        nodes = graph.get("nodes", []) if isinstance(graph, dict) else []
        if not isinstance(nodes, list):
            continue
        for node in nodes:
            if not isinstance(node, dict):
                continue
            accession = _normalize_aro_accession(node.get("id"))
            meta = node.get("meta")
            definition = meta.get("definition") if isinstance(meta, dict) else None
            text = definition.get("val") if isinstance(definition, dict) else None
            _merge_description(definitions, accession, text, "aro.json")
    return definitions


def _merge_category(category_details, name, accession, description, class_name):
    details = category_details.setdefault(
        name, {"aroAccession": None, "description": None}
    )
    previous_accession = details["aroAccession"]
    if (
        accession is not None
        and previous_accession is not None
        and previous_accession != accession
    ):
        raise BuildError(
            f"Conflicting {class_name} accessions for {name!r}: "
            f"{previous_accession!r} and {accession!r}"
        )
    if accession is not None:
        details["aroAccession"] = accession

    description = _ontology_text(description)
    previous_description = details["description"]
    if (
        description is not None
        and previous_description is not None
        and previous_description != description
    ):
        raise BuildError(
            f"Conflicting {class_name} descriptions for {name!r}: "
            f"{previous_description!r} and {description!r}"
        )
    if description is not None:
        details["description"] = description


def _read_card_ontology(raw_dir):
    """Join CARD model/category metadata to optional ARO definition fallbacks."""
    raw_dir = Path(raw_dir)
    definitions = _read_aro_definitions(raw_dir / "aro.json")
    gene_descriptions = {}
    category_details = {"Drug Class": {}, "Resistance Mechanism": {}}
    card_path = raw_dir / "card.json"
    if card_path.is_file():
        with card_path.open("r", encoding="utf-8") as source:
            card = json.load(source)
        models = card.values() if isinstance(card, dict) else []
        for model in models:
            if not isinstance(model, dict):
                continue
            accession = _normalize_aro_accession(model.get("ARO_accession"))
            _merge_description(
                gene_descriptions,
                accession,
                model.get("ARO_description"),
                "card.json ARO_description",
            )

            categories = model.get("ARO_category")
            category_values = categories.values() if isinstance(categories, dict) else []
            for category in category_values:
                if not isinstance(category, dict):
                    continue
                class_name = category.get("category_aro_class_name")
                name = _ontology_text(category.get("category_aro_name"))
                if class_name not in category_details or name is None:
                    continue
                category_accession = _normalize_aro_accession(
                    category.get("category_aro_accession")
                )
                _merge_category(
                    category_details[class_name],
                    name,
                    category_accession,
                    category.get("category_aro_description"),
                    class_name,
                )

    for categories in category_details.values():
        for details in categories.values():
            if details["description"] is None:
                details["description"] = definitions.get(details["aroAccession"])
    return gene_descriptions, category_details


def _enrich_ontology(seed, raw_dir):
    gene_descriptions, category_details = _read_card_ontology(raw_dir)
    for gene in seed["genes"]:
        gene["description"] = gene_descriptions.get(gene["aroAccession"])
    for collection, class_name in (
        ("drugClasses", "Drug Class"),
        ("mechanisms", "Resistance Mechanism"),
    ):
        details = category_details[class_name]
        for node in seed[collection]:
            node.update(
                details.get(
                    node["name"], {"aroAccession": None, "description": None}
                )
            )


def _add_pathogen_resistome_counts(seed):
    """Compute deterministic pathogen totals from the normalized seed edges."""
    drugs_by_gene = {}
    for edge in seed["confersResistance"]:
        drugs_by_gene.setdefault(edge["from"], set()).add(edge["to"])

    drugs_by_pathogen = {node["id"]: set() for node in seed["pathogens"]}
    plasmid_genes_by_pathogen = {node["id"]: set() for node in seed["pathogens"]}
    for edge in seed["harbors"]:
        pathogen_id = edge["from"]
        gene_id = edge["to"]
        drugs_by_pathogen[pathogen_id].update(drugs_by_gene.get(gene_id, ()))
        if any(
            edge[field] is not None and edge[field] > 0
            for field in ("perfectPlasmidPct", "strictVariantPlasmidPct")
        ):
            plasmid_genes_by_pathogen[pathogen_id].add(gene_id)

    for pathogen in seed["pathogens"]:
        pathogen_id = pathogen["id"]
        pathogen["drugClassCount"] = len(drugs_by_pathogen[pathogen_id])
        pathogen["plasmidGeneCount"] = len(plasmid_genes_by_pathogen[pathogen_id])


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
    _enrich_ontology(seed, raw_dir)
    _add_pathogen_resistome_counts(seed)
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
