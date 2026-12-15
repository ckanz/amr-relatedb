import csv
import json
from pathlib import Path

import pytest

import build_amr_seed

FIXTURE = Path(__file__).parent / "fixtures" / "aro_index.tsv"
PREVALENCE_FIXTURE = Path(__file__).parent / "fixtures" / "card_prevalence.txt"
CARD_FIXTURE = Path(__file__).parent / "fixtures" / "card.json"
ARO_ONTOLOGY_FIXTURE = Path(__file__).parent / "fixtures" / "aro.json"


def parse_fixture():
    return build_amr_seed.parse_aro_index(FIXTURE)


def read_fixture_rows():
    with FIXTURE.open("r", encoding="utf-8", newline="") as source:
        return list(csv.DictReader(source, delimiter="\t"))


def write_rows(path, rows):
    with path.open("w", encoding="utf-8", newline="") as target:
        writer = csv.DictWriter(
            target,
            fieldnames=build_amr_seed.ARO_INDEX_COLUMNS,
            delimiter="\t",
            lineterminator="\n",
        )
        writer.writeheader()
        writer.writerows(rows)


def gene_by_accession(result, accession):
    return next(
        gene for gene in result["genes"] if gene["aroAccession"] == accession
    )


def test_every_unique_accession_becomes_one_gene_without_filtering():
    result = parse_fixture()

    assert len(result["genes"]) == 7
    assert len({gene["aroAccession"] for gene in result["genes"]}) == 7
    assert gene_by_accession(result, "ARO:3004000")["name"] == (
        "Orphan resistance protein"
    )


def test_duplicate_accessions_merge_models_in_numeric_model_order():
    result = parse_fixture()

    gene = gene_by_accession(result, "ARO:3000001")

    assert gene == {
        "id": "gene_aro3000001",
        "aroAccession": "ARO:3000001",
        "name": "Example transferase",
        "geneFamily": "Example family",
        "cvtermId": "30001",
        "shortName": "EXA",
        "models": [
            {
                "modelId": "2",
                "modelName": "Example transferase model 2",
                "modelType": None,
            },
            {
                "modelId": "10",
                "modelName": "Example transferase model 10",
                "modelType": None,
            },
        ],
    }


@pytest.mark.parametrize("column", build_amr_seed.GENE_LEVEL_COLUMNS)
def test_gene_level_conflicts_name_accession_and_column(column, tmp_path):
    rows = read_fixture_rows()
    rows[1][column] = "conflicting value"
    path = tmp_path / "aro_index.tsv"
    write_rows(path, rows)

    with pytest.raises(build_amr_seed.BuildError) as error:
        build_amr_seed.parse_aro_index(path)

    assert "ARO:3000001" in str(error.value)
    assert column in str(error.value)


def test_gene_values_are_verbatim_apart_from_whitespace_trimming():
    result = parse_fixture()

    kpc = gene_by_accession(result, "ARO:3002312")

    assert kpc["id"] == "gene_aro3002312"
    assert kpc["name"] == "KPC-2"
    assert kpc["geneFamily"] == "KPC beta-lactamase"
    assert kpc["cvtermId"] == "38712"
    assert kpc["shortName"] == "KPC-2"


def test_multi_value_fields_create_verbatim_nodes_with_slug_ids():
    result = parse_fixture()

    drug_classes = {node["id"]: node["name"] for node in result["drugClasses"]}
    mechanisms = {node["id"]: node["name"] for node in result["mechanisms"]}

    assert len(drug_classes) == 10
    assert drug_classes["drug_streptogramin_a_antibiotic"] == (
        "streptogramin A antibiotic"
    )
    assert drug_classes["drug_carbapenem"] == "carbapenem"
    assert drug_classes["drug_penicillin_beta_lactam"] == (
        "penicillin beta-lactam"
    )
    assert mechanisms["mech_antibiotic_efflux"] == "antibiotic efflux"
    assert build_amr_seed.slug(" Streptogramin A / antibiotic ") == (
        "streptogramin_a_antibiotic"
    )


def test_edges_are_deduplicated_and_empty_tokens_are_dropped():
    result = parse_fixture()

    mixed_edges = [
        edge
        for edge in result["confersResistance"]
        if edge["from"] == "gene_aro3003000"
    ]
    case_edges = [
        edge
        for edge in result["usesMechanism"]
        if edge["from"] == "gene_aro3006000"
    ]
    example_edges = [
        edge
        for edge in result["confersResistance"]
        if edge["from"] == "gene_aro3000001"
    ]

    assert mixed_edges == [
        {"from": "gene_aro3003000", "to": "drug_glycopeptide_antibiotic"},
        {"from": "gene_aro3003000", "to": "drug_streptogramin_a_antibiotic"},
    ]
    assert case_edges == [
        {"from": "gene_aro3006000", "to": "mech_antibiotic_efflux"}
    ]
    assert example_edges == [
        {"from": "gene_aro3000001", "to": "drug_aminoglycoside"}
    ]
    assert len(result["confersResistance"]) == 11
    assert len(result["usesMechanism"]) == 7
    assert len(
        {(edge["from"], edge["to"]) for edge in result["confersResistance"]}
    ) == len(result["confersResistance"])
    assert len(
        {(edge["from"], edge["to"]) for edge in result["usesMechanism"]}
    ) == len(result["usesMechanism"])


@pytest.mark.parametrize(
    ("column", "values", "entity_label"),
    [
        ("Drug Class", "Foo Bar;foo bar", "Drug class"),
        (
            "Resistance Mechanism",
            "Target Site;target site",
            "Resistance mechanism",
        ),
    ],
)
def test_distinct_values_with_colliding_slugs_fail(
    column, values, entity_label, tmp_path
):
    rows = read_fixture_rows()
    rows[2][column] = values
    path = tmp_path / "aro_index.tsv"
    write_rows(path, rows)

    with pytest.raises(build_amr_seed.BuildError) as error:
        build_amr_seed.parse_aro_index(path)

    message = str(error.value)
    assert entity_label in message
    assert "Foo Bar" in message or "Target Site" in message
    assert "foo bar" in message or "target site" in message


def test_collections_and_edges_have_deterministic_order():
    result = parse_fixture()

    assert [gene["id"] for gene in result["genes"]] == sorted(
        gene["id"] for gene in result["genes"]
    )
    for collection in ("drugClasses", "mechanisms"):
        assert [node["id"] for node in result[collection]] == sorted(
            node["id"] for node in result[collection]
        )
    for collection in ("confersResistance", "usesMechanism"):
        assert result[collection] == sorted(
            result[collection], key=lambda edge: (edge["from"], edge["to"])
        )
    assert result == build_amr_seed.parse_aro_index(FIXTURE)


def known_accessions():
    return {
        gene["aroAccession"] for gene in build_amr_seed.parse_aro_index(FIXTURE)["genes"]
    }


def parse_prevalence_fixture():
    return build_amr_seed.parse_prevalence(PREVALENCE_FIXTURE, known_accessions())


def read_prevalence_rows():
    with PREVALENCE_FIXTURE.open("r", encoding="utf-8", newline="") as source:
        return list(csv.DictReader(source, delimiter="\t"))


def write_prevalence_rows(path, rows):
    with path.open("w", encoding="utf-8", newline="") as target:
        writer = csv.DictWriter(
            target,
            fieldnames=build_amr_seed.PREVALENCE_COLUMNS,
            delimiter="\t",
            lineterminator="\n",
        )
        writer.writeheader()
        writer.writerows(rows)


def harbors_edge(result, pathogen_id, gene_id):
    return next(
        edge
        for edge in result["harbors"]
        if edge["from"] == pathogen_id and edge["to"] == gene_id
    )


def test_both_criteria_produce_one_lossless_kpc_style_harbors_edge():
    result = parse_prevalence_fixture()

    edge = harbors_edge(result, "path_klebsiella_pneumoniae", "gene_aro3002312")

    assert edge == {
        "from": "path_klebsiella_pneumoniae",
        "to": "gene_aro3002312",
        "perfectPct": 11.5,
        "perfectSource": "NCBI WGS",
        "perfectChromosomePct": 0.5,
        "perfectPlasmidPct": 5.25,
        "perfectWgsPct": 11.5,
        "perfectGenomicIslandPct": 0.0,
        "strictVariantPct": 12.5,
        "strictVariantSource": "NCBI WGS",
        "strictVariantChromosomePct": 0.5,
        "strictVariantPlasmidPct": 5.75,
        "strictVariantWgsPct": 12.5,
        "strictVariantGenomicIslandPct": 0.0,
    }
    assert len(
        [
            edge
            for edge in result["harbors"]
            if edge["to"] == "gene_aro3002312"
            and edge["from"] == "path_klebsiella_pneumoniae"
        ]
    ) == 1


def test_strict_only_pair_has_all_perfect_fields_present_as_null():
    result = parse_prevalence_fixture()

    edge = harbors_edge(result, "path_staphylococcus_aureus", "gene_aro3005000")

    assert edge["strictVariantPct"] == 8.0
    assert edge["strictVariantSource"] == "NCBI Plasmid"
    assert edge["strictVariantChromosomePct"] == 2.0
    assert edge["strictVariantPlasmidPct"] == 8.0
    assert edge["strictVariantWgsPct"] == 8.0
    assert edge["strictVariantGenomicIslandPct"] == 1.0
    assert {key: value for key, value in edge.items() if key.startswith("perfect")} == {
        "perfectPct": None,
        "perfectSource": None,
        "perfectChromosomePct": None,
        "perfectPlasmidPct": None,
        "perfectWgsPct": None,
        "perfectGenomicIslandPct": None,
    }


def test_pathogens_merge_case_variants_and_keep_sorted_first_spelling():
    result = parse_prevalence_fixture()

    pathogens = {node["id"]: node for node in result["pathogens"]}

    assert len(pathogens) == 4
    assert pathogens["path_klebsiella_pneumoniae"] == {
        "id": "path_klebsiella_pneumoniae",
        "name": "Klebsiella pneumoniae",
        "isPriority": True,
        "geneCount": 2,
    }
    assert pathogens["path_staphylococcus_aureus"]["isPriority"] is True
    assert pathogens["path_acinetobacter_nosocomialis"] == {
        "id": "path_acinetobacter_nosocomialis",
        "name": "Acinetobacter nosocomialis",
        "isPriority": False,
        "geneCount": 1,
    }
    assert pathogens["path_unknown_only_pathogen"]["geneCount"] == 0
    assert [node["id"] for node in result["pathogens"]] == sorted(pathogens)


def test_non_numeric_cells_are_null_and_maximum_ties_use_column_order(capsys):
    result = parse_prevalence_fixture()

    edge = harbors_edge(
        result, "path_acinetobacter_nosocomialis", "gene_aro3007000"
    )

    assert edge["perfectPct"] == 7.5
    assert edge["perfectSource"] == "NCBI Chromosome"
    assert edge["perfectChromosomePct"] == 7.5
    assert edge["perfectPlasmidPct"] == 7.5
    assert edge["perfectWgsPct"] is None
    assert edge["perfectGenomicIslandPct"] is None
    warnings = capsys.readouterr().err.splitlines()
    assert len(warnings) == 2
    assert "2 empty or non-numeric NCBI cells" in warnings[0]


def test_unknown_accessions_are_reported_without_creating_edges(capsys):
    result = parse_prevalence_fixture()

    assert result["skippedPrevalenceAccessions"] == ["ARO:3999999"]
    assert all(edge["to"] != "gene_aro3999999" for edge in result["harbors"])
    assert len(result["harbors"]) == 4
    warnings = capsys.readouterr().err.splitlines()
    assert len(warnings) == 2
    assert "ARO:3999999" in warnings[1]


def test_model_types_are_collected_for_joining_to_gene_models():
    genes = build_amr_seed.parse_aro_index(FIXTURE)["genes"]
    result = parse_prevalence_fixture()

    for gene in genes:
        for model in gene["models"]:
            model["modelType"] = result["modelTypes"].get(model["modelId"])

    kpc = gene_by_accession({"genes": genes}, "ARO:3002312")
    orphan = gene_by_accession({"genes": genes}, "ARO:3004000")
    assert kpc["models"][0]["modelType"] == "protein homolog model"
    assert orphan["models"][0]["modelType"] is None
    assert result["modelTypes"]["50"] == "protein overexpression model"
    assert result["modelTypes"]["60"] == "protein variant model"
    assert result["modelTypes"]["70"] == "rRNA gene variant model"


def test_invalid_criteria_fails_with_the_source_value(tmp_path):
    rows = read_prevalence_rows()
    rows[0]["Criteria"] = "loose"
    path = tmp_path / "card_prevalence.txt"
    write_prevalence_rows(path, rows)

    with pytest.raises(build_amr_seed.BuildError, match="loose"):
        build_amr_seed.parse_prevalence(path, known_accessions())


def test_duplicate_pathogen_accession_and_criteria_fails(tmp_path):
    rows = read_prevalence_rows()
    duplicate = dict(rows[0])
    duplicate["Pathogen"] = "KLEBSIELLA PNEUMONIAE"
    rows.append(duplicate)
    path = tmp_path / "card_prevalence.txt"
    write_prevalence_rows(path, rows)

    with pytest.raises(build_amr_seed.BuildError) as error:
        build_amr_seed.parse_prevalence(path, known_accessions())

    message = str(error.value)
    assert "ARO:3002312" in message
    assert "perfect" in message
    assert "KLEBSIELLA PNEUMONIAE" in message


def test_conflicting_model_types_fail_with_model_id(tmp_path):
    rows = read_prevalence_rows()
    rows[1]["Model Type"] = "protein variant model"
    path = tmp_path / "card_prevalence.txt"
    write_prevalence_rows(path, rows)

    with pytest.raises(build_amr_seed.BuildError) as error:
        build_amr_seed.parse_prevalence(path, known_accessions())

    assert "100" in str(error.value)
    assert "Model Type" in str(error.value)


def test_all_null_ncbi_cells_produce_null_maximum_and_source(tmp_path):
    rows = read_prevalence_rows()
    row = dict(rows[0])
    row.update(
        {
            "ARO Accession": "ARO:3004000",
            "Model ID": "40",
            "Pathogen": "All-null pathogen",
            "NCBI Plasmid": "",
            "NCBI WGS": "",
            "NCBI Chromosome": "",
            "NCBI Genomic Island": "",
        }
    )
    rows.append(row)
    path = tmp_path / "card_prevalence.txt"
    write_prevalence_rows(path, rows)

    result = build_amr_seed.parse_prevalence(path, known_accessions())
    edge = harbors_edge(result, "path_all_null_pathogen", "gene_aro3004000")

    assert edge["perfectPct"] is None
    assert edge["perfectSource"] is None
    assert all(
        edge[f"perfect{suffix}"] is None for _, suffix in build_amr_seed.NCBI_COLUMNS
    )


def test_non_case_variant_pathogen_slug_collision_fails(tmp_path):
    rows = read_prevalence_rows()
    collision = dict(rows[3])
    collision["ARO Accession"] = "ARO:3004000"
    collision["Model ID"] = "40"
    collision["Pathogen"] = "Staphylococcus-aureus"
    rows.append(collision)
    path = tmp_path / "card_prevalence.txt"
    write_prevalence_rows(path, rows)

    with pytest.raises(build_amr_seed.BuildError) as error:
        build_amr_seed.parse_prevalence(path, known_accessions())

    assert "Staphylococcus aureus" in str(error.value)
    assert "Staphylococcus-aureus" in str(error.value)


def test_prevalence_collections_have_deterministic_order():
    result = parse_prevalence_fixture()

    assert result["harbors"] == sorted(
        result["harbors"], key=lambda edge: (edge["from"], edge["to"])
    )
    assert list(result["modelTypes"]) == sorted(result["modelTypes"])
    assert result == build_amr_seed.parse_prevalence(
        PREVALENCE_FIXTURE, known_accessions()
    )


def make_raw_dir(tmp_path, include_ontology=False):
    raw_dir = tmp_path / "raw_data"
    raw_dir.mkdir()
    (raw_dir / "aro_index.tsv").write_bytes(FIXTURE.read_bytes())
    (raw_dir / "card_prevalence.txt").write_bytes(PREVALENCE_FIXTURE.read_bytes())
    if include_ontology:
        (raw_dir / "card.json").write_bytes(CARD_FIXTURE.read_bytes())
        (raw_dir / "aro.json").write_bytes(ARO_ONTOLOGY_FIXTURE.read_bytes())
    (raw_dir / "version.json").write_text(
        json.dumps(
            {
                "cardVersion": "4.0.2",
                "prevalenceVersion": "4.0.1",
                "retrievedAt": "2026-11-18",
            }
        ),
        encoding="utf-8",
    )
    return raw_dir


def test_build_seed_preserves_orphans_and_all_normalized_entities(tmp_path):
    seed = build_amr_seed.build_seed(make_raw_dir(tmp_path))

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
    assert len(seed["genes"]) == 7
    assert gene_by_accession(seed, "ARO:3004000")["models"] == [
        {
            "modelId": "40",
            "modelName": "Orphan model",
            "modelType": None,
        }
    ]
    assert {node["id"] for node in seed["drugClasses"]} >= {
        "drug_rifamycin_antibiotic"
    }
    assert {node["id"] for node in seed["mechanisms"]} >= {
        "mech_antibiotic_inactivation"
    }
    assert "path_acinetobacter_nosocomialis" in {
        node["id"] for node in seed["pathogens"]
    }
    assert gene_by_accession(seed, "ARO:3002312")["models"][0]["modelType"] == (
        "protein homolog model"
    )


def test_optional_ontology_files_default_all_new_text_fields_to_none(tmp_path):
    seed = build_amr_seed.build_seed(make_raw_dir(tmp_path))

    assert all(gene["description"] is None for gene in seed["genes"])
    for collection in ("drugClasses", "mechanisms"):
        assert all(node["aroAccession"] is None for node in seed[collection])
        assert all(node["description"] is None for node in seed[collection])


def test_card_and_aro_fixtures_enrich_genes_drug_classes_and_mechanisms(tmp_path):
    seed = build_amr_seed.build_seed(make_raw_dir(tmp_path, include_ontology=True))

    assert gene_by_accession(seed, "ARO:3000001")["description"] == (
        "An example transferase that reduces antibiotic activity."
    )
    assert gene_by_accession(seed, "ARO:3002312")["description"] == (
        "KPC-2 is a carbapenem-hydrolyzing beta-lactamase."
    )
    assert gene_by_accession(seed, "ARO:3007000")["description"] is None

    drugs = {node["name"]: node for node in seed["drugClasses"]}
    assert drugs["carbapenem"] == {
        "id": "drug_carbapenem",
        "name": "carbapenem",
        "aroAccession": "ARO:0000002",
        "description": "CARD category description for carbapenem.",
    }
    mechanisms = {node["name"]: node for node in seed["mechanisms"]}
    assert mechanisms["antibiotic efflux"] == {
        "id": "mech_antibiotic_efflux",
        "name": "antibiotic efflux",
        "aroAccession": "ARO:0000102",
        "description": "CARD category description of antibiotic efflux.",
    }
    assert drugs["aminoglycoside"]["description"] == (
        "A class of antibiotics that inhibits bacterial protein synthesis."
    )


def test_card_accessions_survive_without_aro_definitions(tmp_path):
    raw_dir = make_raw_dir(tmp_path)
    (raw_dir / "card.json").write_bytes(CARD_FIXTURE.read_bytes())

    seed = build_amr_seed.build_seed(raw_dir)

    carbapenem = next(
        node for node in seed["drugClasses"] if node["name"] == "carbapenem"
    )
    assert carbapenem["aroAccession"] == "ARO:0000002"
    assert carbapenem["description"] == "CARD category description for carbapenem."
    cephalosporin = next(
        node for node in seed["drugClasses"] if node["name"] == "cephalosporin"
    )
    assert cephalosporin["aroAccession"] == "ARO:0000003"
    assert cephalosporin["description"] is None
    assert gene_by_accession(seed, "ARO:3002312")["description"] is not None


def test_aro_record_list_supplies_fallbacks_without_overriding_card(tmp_path):
    raw_dir = make_raw_dir(tmp_path)
    (raw_dir / "card.json").write_bytes(CARD_FIXTURE.read_bytes())
    (raw_dir / "aro.json").write_text(
        json.dumps(
            [
                {
                    "accession": "0000003",
                    "name": "cephalosporin",
                    "description": "Definition from an ARO record list.",
                    "cvterm_id": "3",
                },
                {
                    "accession": "3002312",
                    "name": "KPC-2",
                    "description": "This must not override card.json.",
                    "cvterm_id": "38712",
                },
            ]
        ),
        encoding="utf-8",
    )

    seed = build_amr_seed.build_seed(raw_dir)

    cephalosporin = next(
        node for node in seed["drugClasses"] if node["name"] == "cephalosporin"
    )
    assert cephalosporin["description"] == "Definition from an ARO record list."
    assert gene_by_accession(seed, "ARO:3002312")["description"] == (
        "KPC-2 is a carbapenem-hydrolyzing beta-lactamase."
    )


def test_category_cvterm_id_is_not_used_as_an_accession(tmp_path):
    raw_dir = make_raw_dir(tmp_path)
    (raw_dir / "card.json").write_text(
        json.dumps(
            {
                "1": {
                    "ARO_accession": "3000001",
                    "ARO_description": "CARD gene description.",
                    "ARO_category": {
                        "drug": {
                            "category_aro_cvterm_id": "9999999",
                            "category_aro_class_name": "Drug Class",
                            "category_aro_name": "aminoglycoside",
                            "category_aro_description": "CARD category description.",
                        }
                    },
                }
            }
        ),
        encoding="utf-8",
    )

    seed = build_amr_seed.build_seed(raw_dir)

    aminoglycoside = next(
        node for node in seed["drugClasses"] if node["name"] == "aminoglycoside"
    )
    assert aminoglycoside["aroAccession"] is None
    assert aminoglycoside["description"] == "CARD category description."


def test_conflicting_duplicate_gene_descriptions_fail(tmp_path):
    raw_dir = make_raw_dir(tmp_path)
    card = json.loads(CARD_FIXTURE.read_text(encoding="utf-8"))
    card["11"] = {
        "ARO_accession": "ARO:3000001",
        "ARO_description": "A conflicting description.",
    }
    (raw_dir / "card.json").write_text(json.dumps(card), encoding="utf-8")

    with pytest.raises(build_amr_seed.BuildError, match="ARO:3000001"):
        build_amr_seed.build_seed(raw_dir)


def test_conflicting_duplicate_category_accessions_fail(tmp_path):
    raw_dir = make_raw_dir(tmp_path)
    card = json.loads(CARD_FIXTURE.read_text(encoding="utf-8"))
    card["101"] = {
        "ARO_accession": "3002312",
        "ARO_description": "KPC-2 is a carbapenem-hydrolyzing beta-lactamase.",
        "ARO_category": {
            "drug": {
                "category_aro_accession": "9999999",
                "category_aro_class_name": "Drug Class",
                "category_aro_name": "carbapenem",
            }
        },
    }
    (raw_dir / "card.json").write_text(json.dumps(card), encoding="utf-8")

    with pytest.raises(build_amr_seed.BuildError, match="carbapenem"):
        build_amr_seed.build_seed(raw_dir)


def test_pathogen_resistome_counts_use_distinct_reachable_nodes(tmp_path):
    seed = build_amr_seed.build_seed(make_raw_dir(tmp_path))
    pathogens = {node["id"]: node for node in seed["pathogens"]}

    assert pathogens["path_klebsiella_pneumoniae"]["drugClassCount"] == 5
    assert pathogens["path_klebsiella_pneumoniae"]["plasmidGeneCount"] == 2
    assert pathogens["path_staphylococcus_aureus"]["drugClassCount"] == 1
    assert pathogens["path_staphylococcus_aureus"]["plasmidGeneCount"] == 1
    assert pathogens["path_acinetobacter_nosocomialis"]["drugClassCount"] == 1
    assert pathogens["path_acinetobacter_nosocomialis"]["plasmidGeneCount"] == 1
    assert pathogens["path_unknown_only_pathogen"]["drugClassCount"] == 0
    assert pathogens["path_unknown_only_pathogen"]["plasmidGeneCount"] == 0


def test_build_seed_metadata_priorities_gene_counts_and_pair_counts(tmp_path):
    seed = build_amr_seed.build_seed(make_raw_dir(tmp_path))

    assert set(seed["metadata"]) == {
        "cardVersion",
        "prevalenceVersion",
        "retrievedAt",
        "priorityPathogens",
        "counts",
        "skippedPrevalenceAccessions",
    }
    assert seed["metadata"]["cardVersion"] == "4.0.2"
    assert seed["metadata"]["prevalenceVersion"] == "4.0.1"
    assert seed["metadata"]["retrievedAt"] == "2026-11-18"
    assert seed["metadata"]["priorityPathogens"] == list(
        build_amr_seed.PRIORITY_PATHOGENS
    )
    assert seed["metadata"]["skippedPrevalenceAccessions"] == ["ARO:3999999"]
    assert seed["metadata"]["counts"] == {
        collection: len(seed[collection])
        for collection in build_amr_seed.NODE_COLLECTIONS
        + build_amr_seed.EDGE_COLLECTIONS
    }
    assert seed["metadata"]["counts"]["harbors"] == 4
    pathogens = {node["id"]: node for node in seed["pathogens"]}
    assert sum(node["isPriority"] for node in seed["pathogens"]) == 2
    assert pathogens["path_klebsiella_pneumoniae"]["isPriority"] is True
    assert pathogens["path_klebsiella_pneumoniae"]["geneCount"] == 2
    assert pathogens["path_acinetobacter_nosocomialis"]["isPriority"] is False
    assert pathogens["path_unknown_only_pathogen"]["geneCount"] == 0


@pytest.mark.parametrize("collection", build_amr_seed.EDGE_COLLECTIONS)
@pytest.mark.parametrize("endpoint", ("from", "to"))
def test_dangling_references_fail_with_collection_and_id(
    collection, endpoint, tmp_path
):
    seed = build_amr_seed.build_seed(make_raw_dir(tmp_path))
    seed[collection][0][endpoint] = "missing_reference"

    with pytest.raises(build_amr_seed.BuildError) as error:
        build_amr_seed.validate_references(seed)

    assert collection in str(error.value)
    assert "missing_reference" in str(error.value)


def test_cli_writes_compact_sorted_deterministic_output_and_reports_stats(
    tmp_path, capsys
):
    raw_dir = make_raw_dir(tmp_path)
    output = tmp_path / "nested" / "amr_seed.json"

    first_result = build_amr_seed.main(
        ["--raw-dir", str(raw_dir), "--out", str(output)]
    )
    first_output = output.read_bytes()
    first_stdout = capsys.readouterr().out
    second_result = build_amr_seed.main(
        ["--raw-dir", str(raw_dir), "--out", str(output)]
    )
    second_output = output.read_bytes()

    assert first_result == 0
    assert second_result == 0
    assert first_output == second_output
    assert first_output.endswith(b"\n")
    assert b": " not in first_output
    seed = json.loads(first_output)
    assert first_output.decode("utf-8") == build_amr_seed.serialize_seed(seed)
    for collection in build_amr_seed.NODE_COLLECTIONS:
        assert [node["id"] for node in seed[collection]] == sorted(
            node["id"] for node in seed[collection]
        )
    for collection in build_amr_seed.EDGE_COLLECTIONS:
        assert seed[collection] == sorted(
            seed[collection], key=lambda edge: (edge["from"], edge["to"])
        )
    assert "genes: 7" in first_stdout
    assert "pathogens: 4" in first_stdout
    assert "harbors: 4" in first_stdout
    assert "priority pathogens: 2" in first_stdout
    assert "strict-only HARBORS edges: 1" in first_stdout
    assert "skipped prevalence accessions: 1" in first_stdout
    assert f"output size: {len(first_output)} bytes raw" in first_stdout
    assert "bytes gzipped" in first_stdout


def test_cli_rejects_output_over_the_configured_size_limit(
    tmp_path, monkeypatch, capsys
):
    raw_dir = make_raw_dir(tmp_path)
    output = tmp_path / "amr_seed.json"
    monkeypatch.setattr(build_amr_seed, "MAX_OUTPUT_BYTES", 1)

    result = build_amr_seed.main(
        ["--raw-dir", str(raw_dir), "--out", str(output)]
    )

    assert result != 0
    assert "exceeds 10 MiB" in capsys.readouterr().err
    assert not output.exists()
