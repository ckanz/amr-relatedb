import csv
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

import pytest


ETL_DIR = Path(__file__).resolve().parent.parent
SCRIPT = ETL_DIR / "build_amr_seed.py"
FIXTURES = Path(__file__).parent / "fixtures"
REQUIRED_INPUT_FILES = ("aro_index.tsv", "card_prevalence.txt", "version.json")
INPUT_FILES = REQUIRED_INPUT_FILES + ("card.json", "aro.json")
NODE_COLLECTIONS = ("pathogens", "genes", "drugClasses", "mechanisms")
EDGE_COLLECTIONS = ("harbors", "confersResistance", "usesMechanism")
HARBORS_FIELDS = {
    "from",
    "to",
    "perfectPct",
    "perfectSource",
    "perfectChromosomePct",
    "perfectPlasmidPct",
    "perfectWgsPct",
    "perfectGenomicIslandPct",
    "strictVariantPct",
    "strictVariantSource",
    "strictVariantChromosomePct",
    "strictVariantPlasmidPct",
    "strictVariantWgsPct",
    "strictVariantGenomicIslandPct",
}
NCBI_FIELDS = (
    ("NCBI Chromosome", "ChromosomePct"),
    ("NCBI Plasmid", "PlasmidPct"),
    ("NCBI WGS", "WgsPct"),
    ("NCBI Genomic Island", "GenomicIslandPct"),
)


def make_raw_dir(tmp_path):
    raw_dir = tmp_path / "raw_data"
    raw_dir.mkdir()
    for filename in INPUT_FILES:
        shutil.copyfile(FIXTURES / filename, raw_dir / filename)
    return raw_dir


def run_cli(raw_dir, output):
    return subprocess.run(
        [
            sys.executable,
            str(SCRIPT),
            "--raw-dir",
            str(raw_dir),
            "--out",
            str(output),
        ],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )


def build_fixture_seed(tmp_path):
    raw_dir = make_raw_dir(tmp_path)
    output = tmp_path / "amr_seed.json"
    result = run_cli(raw_dir, output)
    assert result.returncode == 0, result.stderr
    return json.loads(output.read_text(encoding="utf-8"))


def read_tsv(path):
    with path.open("r", encoding="utf-8", newline="") as source:
        return list(csv.DictReader(source, delimiter="\t"))


def reference_slug(value):
    return re.sub(r"[^a-z0-9]+", "_", value.strip().lower()).strip("_")


def reference_gene_id(accession):
    return "gene_aro" + accession.strip().removeprefix("ARO:")


def assert_output_schema(seed):
    assert set(seed) == {
        "metadata",
        "pathogens",
        "genes",
        "drugClasses",
        "mechanisms",
        "harbors",
        "confersResistance",
        "usesMechanism",
    }
    assert set(seed["metadata"]) == {
        "cardVersion",
        "prevalenceVersion",
        "retrievedAt",
        "priorityPathogens",
        "counts",
        "skippedPrevalenceAccessions",
    }
    assert set(seed["metadata"]["counts"]) == set(
        NODE_COLLECTIONS + EDGE_COLLECTIONS
    )

    expected_node_keys = {
        "pathogens": {
            "id",
            "name",
            "isPriority",
            "geneCount",
            "drugClassCount",
            "plasmidGeneCount",
        },
        "genes": {
            "id",
            "aroAccession",
            "name",
            "description",
            "geneFamily",
            "cvtermId",
            "shortName",
            "models",
        },
        "drugClasses": {"id", "name", "aroAccession", "description"},
        "mechanisms": {"id", "name", "aroAccession", "description"},
    }
    for collection, expected_keys in expected_node_keys.items():
        for node in seed[collection]:
            assert set(node) == expected_keys
    for gene in seed["genes"]:
        assert re.fullmatch(r"gene_aro\d+", gene["id"])
        for model in gene["models"]:
            assert set(model) == {"modelId", "modelName", "modelType"}
    for pathogen in seed["pathogens"]:
        assert pathogen["id"].startswith("path_")
    for drug_class in seed["drugClasses"]:
        assert drug_class["id"].startswith("drug_")
    for mechanism in seed["mechanisms"]:
        assert mechanism["id"].startswith("mech_")

    for edge in seed["harbors"]:
        assert set(edge) == HARBORS_FIELDS
    for collection in ("confersResistance", "usesMechanism"):
        for edge in seed[collection]:
            assert set(edge) == {"from", "to"}

    node_ids = {
        collection: {node["id"] for node in seed[collection]}
        for collection in NODE_COLLECTIONS
    }
    endpoint_collections = {
        "harbors": ("pathogens", "genes"),
        "confersResistance": ("genes", "drugClasses"),
        "usesMechanism": ("genes", "mechanisms"),
    }
    for collection, (from_collection, to_collection) in endpoint_collections.items():
        for edge in seed[collection]:
            assert edge["from"] in node_ids[from_collection]
            assert edge["to"] in node_ids[to_collection]


def test_subprocess_output_matches_schema_and_has_no_dangling_references(tmp_path):
    seed = build_fixture_seed(tmp_path)

    assert_output_schema(seed)
    assert seed["metadata"]["counts"] == {
        collection: len(seed[collection])
        for collection in NODE_COLLECTIONS + EDGE_COLLECTIONS
    }


def test_output_is_lossless_against_independent_csv_reference(tmp_path):
    seed = build_fixture_seed(tmp_path)
    aro_rows = read_tsv(FIXTURES / "aro_index.tsv")
    prevalence_rows = read_tsv(FIXTURES / "card_prevalence.txt")

    accessions = {row["ARO Accession"].strip() for row in aro_rows}
    drug_classes = {
        value.strip()
        for row in aro_rows
        for value in row["Drug Class"].split(";")
        if value.strip()
    }
    mechanisms = {
        value.strip()
        for row in aro_rows
        for value in row["Resistance Mechanism"].split(";")
        if value.strip()
    }
    pathogens = {row["Pathogen"].strip().casefold() for row in prevalence_rows}
    pairs = {
        (
            "path_" + reference_slug(row["Pathogen"]),
            reference_gene_id(row["ARO Accession"]),
        )
        for row in prevalence_rows
        if row["ARO Accession"].strip() in accessions
    }

    assert {gene["aroAccession"] for gene in seed["genes"]} == accessions
    assert {node["name"] for node in seed["drugClasses"]} == drug_classes
    assert {node["name"] for node in seed["mechanisms"]} == mechanisms
    assert {node["name"].casefold() for node in seed["pathogens"]} == pathogens
    assert {(edge["from"], edge["to"]) for edge in seed["harbors"]} == pairs

    harbors = {(edge["from"], edge["to"]): edge for edge in seed["harbors"]}
    for row in prevalence_rows:
        accession = row["ARO Accession"].strip()
        if accession not in accessions:
            continue
        pair = (
            "path_" + reference_slug(row["Pathogen"]),
            reference_gene_id(accession),
        )
        prefix = {
            "perfect": "perfect",
            "perfect_strict": "strictVariant",
        }[row["Criteria"].strip()]
        edge = harbors[pair]
        for column, suffix in NCBI_FIELDS:
            raw_value = row[column].strip()
            try:
                expected = float(raw_value)
            except ValueError:
                assert edge[prefix + suffix] is None
            else:
                assert edge[prefix + suffix] == expected


def test_enriched_cli_output_uses_card_text_and_aro_fallbacks(tmp_path):
    seed = build_fixture_seed(tmp_path)

    kpc = next(
        gene for gene in seed["genes"] if gene["aroAccession"] == "ARO:3002312"
    )
    carbapenem = next(
        node for node in seed["drugClasses"] if node["name"] == "carbapenem"
    )
    aminoglycoside = next(
        node for node in seed["drugClasses"] if node["name"] == "aminoglycoside"
    )
    efflux = next(
        node for node in seed["mechanisms"] if node["name"] == "antibiotic efflux"
    )
    assert kpc["description"] == "KPC-2 is a carbapenem-hydrolyzing beta-lactamase."
    assert carbapenem["aroAccession"] == "ARO:0000002"
    assert carbapenem["description"] == "CARD category description for carbapenem."
    assert aminoglycoside["description"] == (
        "A class of antibiotics that inhibits bacterial protein synthesis."
    )
    assert efflux["description"] == "CARD category description of antibiotic efflux."


def test_optional_ontology_files_can_be_absent(tmp_path):
    raw_dir = make_raw_dir(tmp_path)
    (raw_dir / "card.json").unlink()
    (raw_dir / "aro.json").unlink()
    output = tmp_path / "amr_seed.json"

    result = run_cli(raw_dir, output)

    assert result.returncode == 0, result.stderr
    seed = json.loads(output.read_text(encoding="utf-8"))
    assert all(gene["description"] is None for gene in seed["genes"])
    assert all(node["description"] is None for node in seed["drugClasses"])
    assert all(node["aroAccession"] is None for node in seed["mechanisms"])


def test_repeated_cli_runs_produce_byte_identical_output(tmp_path):
    raw_dir = make_raw_dir(tmp_path)
    first_output = tmp_path / "first.json"
    second_output = tmp_path / "second.json"

    first_result = run_cli(raw_dir, first_output)
    second_result = run_cli(raw_dir, second_output)

    assert first_result.returncode == 0, first_result.stderr
    assert second_result.returncode == 0, second_result.stderr
    assert first_output.read_bytes() == second_output.read_bytes()


@pytest.mark.parametrize("missing_file", REQUIRED_INPUT_FILES)
def test_missing_required_input_fails_and_names_the_file(tmp_path, missing_file):
    raw_dir = make_raw_dir(tmp_path)
    (raw_dir / missing_file).unlink()
    output = tmp_path / "amr_seed.json"

    result = run_cli(raw_dir, output)

    assert result.returncode != 0
    assert missing_file in result.stderr
    assert not output.exists()
