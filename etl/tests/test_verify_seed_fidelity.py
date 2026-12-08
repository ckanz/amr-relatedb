import copy
import json
from pathlib import Path

import pytest

import build_amr_seed
import verify_seed_fidelity


FIXTURES = Path(__file__).parent / "fixtures"


def fixture_seed():
    return build_amr_seed.build_seed(FIXTURES)


def test_fixture_seed_matches_independent_input_reference():
    result = verify_seed_fidelity.verify_seed(fixture_seed(), FIXTURES)

    assert result["counts"] == {
        "genes": 7,
        "pathogens": 4,
        "drugClasses": 10,
        "mechanisms": 4,
        "harbors": 4,
        "confersResistance": 11,
        "usesMechanism": 7,
    }
    assert result["ncbiCells"] == 20


def test_output_count_mismatch_fails_verification():
    seed = fixture_seed()
    seed["genes"].pop()

    with pytest.raises(verify_seed_fidelity.VerificationError, match="genes count"):
        verify_seed_fidelity.verify_seed(seed, FIXTURES)


def test_ncbi_value_mismatch_fails_verification():
    seed = fixture_seed()
    edge = next(
        edge
        for edge in seed["harbors"]
        if edge["from"] == "path_klebsiella_pneumoniae"
        and edge["to"] == "gene_aro3002312"
    )
    edge["perfectPlasmidPct"] = 99.0

    with pytest.raises(verify_seed_fidelity.VerificationError, match="NCBI Plasmid"):
        verify_seed_fidelity.verify_seed(seed, FIXTURES)


def test_missing_harbors_edge_is_reported_by_pair():
    seed = fixture_seed()
    harbors = {(edge["from"], edge["to"]): edge for edge in seed["harbors"]}
    missing = ("path_klebsiella_pneumoniae", "gene_aro3002312")
    harbors.pop(missing)

    with pytest.raises(
        verify_seed_fidelity.VerificationError, match="HARBORS edge missing"
    ) as error:
        verify_seed_fidelity._verify_prevalence(
            {"harbors": list(harbors.values())}, FIXTURES, {"ARO:3002312"}
        )

    assert "gene_aro3002312" in str(error.value)


def test_cli_exits_nonzero_for_mismatched_seed(tmp_path, capsys):
    seed = copy.deepcopy(fixture_seed())
    seed["mechanisms"].pop()
    output = tmp_path / "bad_seed.json"
    output.write_text(json.dumps(seed), encoding="utf-8")

    result = verify_seed_fidelity.main(
        ["--raw-dir", str(FIXTURES), "--seed", str(output)]
    )

    assert result == 1
    assert "mechanisms count mismatch" in capsys.readouterr().err


def synthetic_kpc2_seed():
    return {
        "genes": [{"id": "gene_aro3002312", "cvtermId": "38712"}],
        "confersResistance": [
            {"from": "gene_aro3002312", "to": "drug_carbapenem"}
        ],
        "harbors": [
            {
                "from": "path_klebsiella_pneumoniae",
                "to": "gene_aro3002312",
                "perfectPct": 11.5,
                "perfectSource": "NCBI WGS",
                "perfectPlasmidPct": 5.25,
                "strictVariantPct": 12.5,
                "strictVariantPlasmidPct": 5.75,
            },
            {"from": "path_escherichia_coli", "to": "gene_aro3002312"},
        ],
        "pathogens": [
            {"id": "path_klebsiella_pneumoniae", "isPriority": True},
            *[
                {"id": f"path_priority_{index}", "isPriority": True}
                for index in range(8)
            ],
            {"id": "path_escherichia_coli", "isPriority": False},
        ],
    }


def test_verify_kpc2_accepts_structural_invariants():
    assert verify_seed_fidelity.verify_kpc2(synthetic_kpc2_seed()) == 9


def test_verify_kpc2_rejects_missing_gene():
    seed = synthetic_kpc2_seed()
    seed["genes"] = []

    with pytest.raises(
        verify_seed_fidelity.VerificationError, match="gene_aro3002312 is missing"
    ):
        verify_seed_fidelity.verify_kpc2(seed)


def test_verify_kpc2_rejects_missing_klebsiella_harbors_edge():
    seed = synthetic_kpc2_seed()
    seed["harbors"] = [
        edge
        for edge in seed["harbors"]
        if edge["from"] != "path_klebsiella_pneumoniae"
    ]

    with pytest.raises(
        verify_seed_fidelity.VerificationError,
        match="Klebsiella pneumoniae HARBORS edge is missing",
    ):
        verify_seed_fidelity.verify_kpc2(seed)


def test_verify_kpc2_rejects_non_positive_plasmid_prevalence():
    seed = synthetic_kpc2_seed()
    klebsiella = next(
        edge
        for edge in seed["harbors"]
        if edge["from"] == "path_klebsiella_pneumoniae"
    )
    klebsiella["perfectPlasmidPct"] = 0

    with pytest.raises(
        verify_seed_fidelity.VerificationError, match="perfectPlasmidPct=0"
    ):
        verify_seed_fidelity.verify_kpc2(seed)


def test_verify_kpc2_rejects_strict_variant_below_perfect():
    seed = synthetic_kpc2_seed()
    klebsiella = next(
        edge
        for edge in seed["harbors"]
        if edge["from"] == "path_klebsiella_pneumoniae"
    )
    klebsiella["strictVariantPct"] = klebsiella["perfectPct"] - 0.1

    with pytest.raises(
        verify_seed_fidelity.VerificationError, match="strictVariantPct"
    ):
        verify_seed_fidelity.verify_kpc2(seed)


def test_verify_kpc2_rejects_wrong_priority_pathogen_count():
    seed = synthetic_kpc2_seed()
    seed["pathogens"] = [
        pathogen
        for pathogen in seed["pathogens"]
        if pathogen["id"] != "path_priority_0"
    ]

    with pytest.raises(
        verify_seed_fidelity.VerificationError,
        match="Priority pathogen count mismatch",
    ):
        verify_seed_fidelity.verify_kpc2(seed)
