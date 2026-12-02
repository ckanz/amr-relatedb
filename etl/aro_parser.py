"""Parse CARD aro_index.tsv into normalized gene/class/mechanism records."""

import csv
import re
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
