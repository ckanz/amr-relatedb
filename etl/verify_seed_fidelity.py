import argparse
import csv
import json
import math
import re
import sys
from pathlib import Path


ETL_DIR = Path(__file__).resolve().parent
DEFAULT_RAW_DIR = ETL_DIR / "raw_data"
DEFAULT_SEED = ETL_DIR.parent / "frontend" / "public" / "data" / "amr_seed.json"
COLLECTIONS = (
    "genes",
    "pathogens",
    "drugClasses",
    "mechanisms",
    "harbors",
    "confersResistance",
    "usesMechanism",
)
NCBI_FIELDS = (
    ("NCBI Chromosome", "ChromosomePct"),
    ("NCBI Plasmid", "PlasmidPct"),
    ("NCBI WGS", "WgsPct"),
    ("NCBI Genomic Island", "GenomicIslandPct"),
)
CRITERIA_PREFIXES = {
    "perfect": "perfect",
    "perfect_strict": "strictVariant",
}


class VerificationError(ValueError):
    pass


def _read_tsv(path):
    with Path(path).open("r", encoding="utf-8", newline="") as source:
        yield from csv.DictReader(source, delimiter="\t")


def _slug(value):
    return re.sub(r"[^a-z0-9]+", "_", value.strip().lower()).strip("_")


def _gene_id(accession):
    match = re.fullmatch(r"ARO:(\d+)", accession.strip())
    if match is None:
        raise VerificationError(f"Invalid ARO Accession in input: {accession!r}")
    return f"gene_aro{match.group(1)}"


def _multi_values(value):
    return {token.strip() for token in value.split(";") if token.strip()}


def _reference_entities(raw_dir):
    accessions = set()
    drug_classes = set()
    mechanisms = set()
    confers_resistance = set()
    uses_mechanism = set()

    for row in _read_tsv(Path(raw_dir) / "aro_index.tsv"):
        accession = row["ARO Accession"].strip()
        accessions.add(accession)
        gene_id = _gene_id(accession)
        for name in _multi_values(row["Drug Class"]):
            drug_classes.add(name)
            confers_resistance.add((gene_id, "drug_" + _slug(name)))
        for name in _multi_values(row["Resistance Mechanism"]):
            mechanisms.add(name)
            uses_mechanism.add((gene_id, "mech_" + _slug(name)))

    pathogens = set()
    harbors = set()
    for row in _read_tsv(Path(raw_dir) / "card_prevalence.txt"):
        pathogen = row["Pathogen"].strip()
        pathogens.add(pathogen.casefold())
        accession = row["ARO Accession"].strip()
        if accession in accessions:
            harbors.add(("path_" + _slug(pathogen), _gene_id(accession)))

    return {
        "genes": accessions,
        "pathogens": pathogens,
        "drugClasses": drug_classes,
        "mechanisms": mechanisms,
        "harbors": harbors,
        "confersResistance": confers_resistance,
        "usesMechanism": uses_mechanism,
    }


def _assert_same_set(collection, actual, expected):
    if actual != expected:
        missing = sorted(expected - actual)[:3]
        unexpected = sorted(actual - expected)[:3]
        raise VerificationError(
            f"{collection} entity mismatch: missing={missing}, unexpected={unexpected}"
        )


def _verify_entities(seed, expected):
    for collection in COLLECTIONS:
        actual_count = len(seed[collection])
        expected_count = len(expected[collection])
        if actual_count != expected_count:
            raise VerificationError(
                f"{collection} count mismatch: output={actual_count}, input={expected_count}"
            )

    _assert_same_set(
        "genes",
        {gene["aroAccession"] for gene in seed["genes"]},
        expected["genes"],
    )
    _assert_same_set(
        "pathogens",
        {pathogen["name"].casefold() for pathogen in seed["pathogens"]},
        expected["pathogens"],
    )
    _assert_same_set(
        "drugClasses",
        {entity["name"] for entity in seed["drugClasses"]},
        expected["drugClasses"],
    )
    _assert_same_set(
        "mechanisms",
        {entity["name"] for entity in seed["mechanisms"]},
        expected["mechanisms"],
    )
    for collection in ("harbors", "confersResistance", "usesMechanism"):
        _assert_same_set(
            collection,
            {(edge["from"], edge["to"]) for edge in seed[collection]},
            expected[collection],
        )


def _input_number(value):
    try:
        number = float(value.strip())
        if not math.isfinite(number):
            raise ValueError
    except ValueError:
        return None
    return number


def _verify_prevalence(seed, raw_dir, known_accessions):
    harbors = {(edge["from"], edge["to"]): edge for edge in seed["harbors"]}
    checked_cells = 0
    for row in _read_tsv(Path(raw_dir) / "card_prevalence.txt"):
        accession = row["ARO Accession"].strip()
        if accession not in known_accessions:
            continue
        pair = ("path_" + _slug(row["Pathogen"]), _gene_id(accession))
        edge = harbors.get(pair)
        if edge is None:
            raise VerificationError(
                f"HARBORS edge missing for {pair} (input {row['Pathogen'].strip()!r}, "
                f"{accession}, Criteria {row['Criteria'].strip()!r})"
            )
        criteria = row["Criteria"].strip()
        if criteria not in CRITERIA_PREFIXES:
            raise VerificationError(f"Invalid Criteria value in input: {criteria!r}")
        prefix = CRITERIA_PREFIXES[criteria]
        for column, suffix in NCBI_FIELDS:
            field = prefix + suffix
            expected = _input_number(row[column])
            if field not in edge or edge[field] != expected:
                actual = edge.get(field, "<missing>")
                raise VerificationError(
                    f"NCBI value mismatch for {pair}, Criteria {criteria}, "
                    f"{column}: output={actual!r}, input={expected!r}"
                )
            checked_cells += 1
    return checked_cells


def verify_seed(seed, raw_dir=DEFAULT_RAW_DIR):
    expected = _reference_entities(raw_dir)
    _verify_entities(seed, expected)
    checked_cells = _verify_prevalence(seed, raw_dir, expected["genes"])
    return {
        "counts": {collection: len(expected[collection]) for collection in COLLECTIONS},
        "ncbiCells": checked_cells,
    }


def verify_kpc2(seed):
    genes = {gene["id"]: gene for gene in seed["genes"]}
    gene_id = "gene_aro3002312"
    if gene_id not in genes:
        raise VerificationError(f"KPC-2 spot-check failed: {gene_id} is missing")
    if genes[gene_id]["cvtermId"] != "38712":
        raise VerificationError(
            f"KPC-2 spot-check failed: cvtermId={genes[gene_id]['cvtermId']!r}"
        )
    if not any(
        edge["from"] == gene_id and edge["to"] == "drug_carbapenem"
        for edge in seed["confersResistance"]
    ):
        raise VerificationError(
            "KPC-2 spot-check failed: drug_carbapenem relationship is missing"
        )

    harbors = {(edge["from"], edge["to"]): edge for edge in seed["harbors"]}
    klebsiella_pair = ("path_klebsiella_pneumoniae", gene_id)
    klebsiella_edge = harbors.get(klebsiella_pair)
    if klebsiella_edge is None:
        raise VerificationError(
            "KPC-2 spot-check failed: Klebsiella pneumoniae HARBORS edge is missing"
        )
    if klebsiella_edge.get("perfectSource") != "NCBI WGS":
        raise VerificationError(
            "KPC-2 spot-check failed: perfectSource="
            f"{klebsiella_edge.get('perfectSource')!r}, expected 'NCBI WGS'"
        )

    prevalence_fields = (
        "perfectPct",
        "perfectPlasmidPct",
        "strictVariantPct",
        "strictVariantPlasmidPct",
    )
    for field in prevalence_fields:
        value = klebsiella_edge.get(field)
        if (
            not isinstance(value, (int, float))
            or isinstance(value, bool)
            or not math.isfinite(value)
        ):
            raise VerificationError(
                f"KPC-2 spot-check failed: {field}={value!r}, expected a finite number"
            )

    perfect_pct = klebsiella_edge["perfectPct"]
    perfect_plasmid_pct = klebsiella_edge["perfectPlasmidPct"]
    strict_variant_pct = klebsiella_edge["strictVariantPct"]
    strict_variant_plasmid_pct = klebsiella_edge["strictVariantPlasmidPct"]
    if perfect_pct <= 0:
        raise VerificationError(
            f"KPC-2 spot-check failed: perfectPct={perfect_pct!r}, expected > 0"
        )
    if perfect_plasmid_pct <= 0:
        raise VerificationError(
            "KPC-2 spot-check failed: perfectPlasmidPct="
            f"{perfect_plasmid_pct!r}, expected > 0"
        )
    if strict_variant_pct < perfect_pct:
        raise VerificationError(
            "KPC-2 spot-check failed: strictVariantPct="
            f"{strict_variant_pct!r} is below perfectPct={perfect_pct!r}"
        )
    if strict_variant_plasmid_pct < perfect_plasmid_pct:
        raise VerificationError(
            "KPC-2 spot-check failed: strictVariantPlasmidPct="
            f"{strict_variant_plasmid_pct!r} is below "
            f"perfectPlasmidPct={perfect_plasmid_pct!r}"
        )

    if ("path_escherichia_coli", gene_id) not in harbors:
        raise VerificationError(
            "KPC-2 spot-check failed: Escherichia coli HARBORS edge is missing"
        )

    pathogens = {pathogen["id"]: pathogen for pathogen in seed["pathogens"]}
    if not pathogens["path_klebsiella_pneumoniae"]["isPriority"]:
        raise VerificationError(
            "KPC-2 spot-check failed: Klebsiella pneumoniae is not priority"
        )
    priority_count = sum(pathogen["isPriority"] for pathogen in seed["pathogens"])
    if priority_count != 9:
        raise VerificationError(
            f"Priority pathogen count mismatch: {priority_count}, expected 9"
        )
    return priority_count


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Verify amr_seed.json against the raw CARD TSV inputs."
    )
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    parser.add_argument("--seed", type=Path, default=DEFAULT_SEED)
    parser.add_argument(
        "--check-kpc2",
        action="store_true",
        help="Also run the real-data KPC-2 and priority-pathogen spot-check",
    )
    args = parser.parse_args(argv)

    try:
        with args.seed.open("r", encoding="utf-8") as source:
            seed = json.load(source)
        result = verify_seed(seed, args.raw_dir)
        if args.check_kpc2:
            verify_kpc2(seed)
    except (OSError, ValueError, KeyError) as exc:
        print(f"Fidelity verification failed: {exc}", file=sys.stderr)
        return 1

    for collection in COLLECTIONS:
        print(f"{collection}: {result['counts'][collection]} (matches input)")
    print(f"NCBI prevalence cells verified: {result['ncbiCells']}")
    if args.check_kpc2:
        print("KPC-2 spot-check: passed")
        print("Priority pathogens: 9")
    print("Fidelity verification passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
