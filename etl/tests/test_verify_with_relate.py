import builtins
import json
import re
from pathlib import Path
from types import SimpleNamespace

import pytest

import build_amr_seed
import verify_with_relate


FIXTURES = Path(__file__).parent / "fixtures"


class RecordingCursor:
    def __init__(self, count=None):
        self.count = count

    def fetchone(self):
        if self.count is None:
            return None
        return {"count": self.count}


class RecordingConnection:
    def __init__(self):
        self.calls = []
        self.counts = {}

    def execute(self, query, params=None):
        self.calls.append((query, params))
        node_match = re.search(r"MATCH \(n:(\w+)\) RETURN", query)
        if node_match:
            return RecordingCursor(self.counts[node_match.group(1)])
        edge_match = re.search(r"-\[r:(\w+)\]->.*RETURN count\(r\)", query)
        if edge_match:
            return RecordingCursor(self.counts[edge_match.group(1)])
        return RecordingCursor()

    def __enter__(self):
        return self

    def __exit__(self, *exc_info):
        return False


def fixture_seed():
    return build_amr_seed.build_seed(FIXTURES)


def seed_counts(seed):
    return {
        "Pathogen": len(seed["pathogens"]),
        "ResistanceGene": len(seed["genes"]),
        "DrugClass": len(seed["drugClasses"]),
        "Mechanism": len(seed["mechanisms"]),
        "HARBORS": len(seed["harbors"]),
        "CONFERS_RESISTANCE_TO": len(seed["confersResistance"]),
        "USES_MECHANISM": len(seed["usesMechanism"]),
    }


class FakeRelateError(Exception):
    pass


def fake_relate(connection):
    return SimpleNamespace(connect=lambda _path: connection, Error=FakeRelateError)


def write_seed(tmp_path, seed):
    path = tmp_path / "amr_seed.json"
    path.write_text(json.dumps(seed), encoding="utf-8")
    return path


def patch_relate_import(monkeypatch, error):
    original_import = builtins.__import__

    def failing_import(name, *args, **kwargs):
        if name == "relate":
            raise error
        return original_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", failing_import)


def test_ingest_batches_rows_and_flattens_gene_models():
    seed = fixture_seed()
    connection = RecordingConnection()

    verify_with_relate.ingest_seed(connection, seed, batch_size=3)

    genes = seed["genes"]
    expected_calls = sum(
        (len(seed[collection]) + 2) // 3
        for collection in (
            "pathogens",
            "genes",
            "drugClasses",
            "mechanisms",
            "harbors",
            "confersResistance",
            "usesMechanism",
        )
    )
    assert len(connection.calls) == expected_calls
    assert all("UNWIND $batch AS row" in query for query, _ in connection.calls)
    assert all("SET n += row" not in query for query, _ in connection.calls)
    assert all("SET n = row" not in query for query, _ in connection.calls)

    gene_batches = [
        params["batch"]
        for query, params in connection.calls
        if "MERGE (n:ResistanceGene" in query
    ]
    gene_rows = [row for batch in gene_batches for row in batch]
    assert len(gene_rows) == len(genes)
    for source, row in zip(genes, gene_rows):
        assert row["id"] == source["id"]
        assert "models" not in row
        assert row["modelIds"] == [model["modelId"] for model in source["models"]]
        assert row["modelNames"] == [
            model["modelName"] for model in source["models"]
        ]
        assert row["modelTypes"] == [
            model["modelType"] or "" for model in source["models"]
        ]
    assert any("" in row["modelTypes"] for row in gene_rows)


def test_harbors_statement_explicitly_assigns_all_prevalence_properties():
    statement = verify_with_relate.EDGE_STATEMENTS["harbors"]
    expected = {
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

    assert set(re.findall(r"r\.(\w+) = row\.\w+", statement)) == expected
    assert "SET r += row" not in statement
    assert "SET r = row" not in statement


def test_verify_counts_returns_matching_label_and_relationship_counts():
    seed = fixture_seed()
    connection = RecordingConnection()
    connection.counts = seed_counts(seed)

    counts = verify_with_relate.verify_counts(connection, seed)

    assert counts == connection.counts
    connection.counts["HARBORS"] += 1
    with pytest.raises(
        verify_with_relate.RelateVerificationError,
        match="HARBORS count mismatch.*--reset",
    ):
        verify_with_relate.verify_counts(connection, seed)


def test_missing_optional_dependency_prints_install_instructions(
    monkeypatch, capsys
):
    patch_relate_import(
        monkeypatch,
        ModuleNotFoundError("No module named 'relate'", name="relate"),
    )

    assert verify_with_relate.main([]) == 0
    captured = capsys.readouterr()
    assert "pip install relate-db" in captured.out
    assert "skipped" in captured.out
    assert captured.err == ""


@pytest.mark.parametrize(
    "error",
    [
        ImportError("libstdc++.so.6: cannot open shared object file"),
        ModuleNotFoundError("No module named 'relate_dependency'", name="relate_dependency"),
    ],
)
def test_broken_relate_install_fails_instead_of_skipping(monkeypatch, capsys, error):
    patch_relate_import(monkeypatch, error)

    assert verify_with_relate.main([]) == 1
    captured = capsys.readouterr()
    assert "installed but could not be imported" in captured.err
    assert "skipped" not in captured.out


def test_reset_clears_database_before_loading(monkeypatch, tmp_path, capsys):
    seed = fixture_seed()
    connection = RecordingConnection()
    connection.counts = seed_counts(seed)
    monkeypatch.setattr(
        verify_with_relate, "_import_relate", lambda: fake_relate(connection)
    )

    result = verify_with_relate.main(
        ["--seed", str(write_seed(tmp_path, seed)), "--database", str(tmp_path / "t.rl"), "--reset"]
    )

    assert result == 0, capsys.readouterr().err
    assert connection.calls[0] == (verify_with_relate.RESET_STATEMENT, None)
    assert "UNWIND $batch AS row" in connection.calls[1][0]


def test_without_reset_existing_data_is_kept(monkeypatch, tmp_path, capsys):
    seed = fixture_seed()
    connection = RecordingConnection()
    connection.counts = seed_counts(seed)
    connection.counts["Pathogen"] += 1
    monkeypatch.setattr(
        verify_with_relate, "_import_relate", lambda: fake_relate(connection)
    )

    result = verify_with_relate.main(
        ["--seed", str(write_seed(tmp_path, seed)), "--database", str(tmp_path / "t.rl")]
    )

    assert result == 1
    assert all(
        query != verify_with_relate.RESET_STATEMENT for query, _ in connection.calls
    )
    assert "--reset" in capsys.readouterr().err


def test_invalid_batch_size_fails_before_writes():
    connection = RecordingConnection()

    with pytest.raises(
        verify_with_relate.RelateVerificationError, match="Batch size"
    ):
        verify_with_relate.ingest_seed(connection, fixture_seed(), batch_size=0)

    assert connection.calls == []
