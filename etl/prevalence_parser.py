"""Parse CARD prevalence data into pathogen nodes and HARBORS edges."""

import csv
import math
import sys
from pathlib import Path

from aro_parser import BuildError, slug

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


def _gene_id(accession):
    """Return the seed gene ID for an ARO accession."""
    match = accession
    if not match.startswith("ARO:"):
        raise BuildError(f"Invalid ARO Accession: {accession!r}")
    return f"gene_aro{accession.split(':', 1)[1]}"


def _trimmed(row, column):
    return (row.get(column) or "").strip()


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
