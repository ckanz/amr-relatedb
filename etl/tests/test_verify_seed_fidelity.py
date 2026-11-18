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
