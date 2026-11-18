import builtins
import re
from pathlib import Path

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


def fixture_seed():
    return build_amr_seed.build_seed(FIXTURES)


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
    connection.counts = {
        "Pathogen": len(seed["pathogens"]),
        "ResistanceGene": len(seed["genes"]),
        "DrugClass": len(seed["drugClasses"]),
        "Mechanism": len(seed["mechanisms"]),
        "HARBORS": len(seed["harbors"]),
        "CONFERS_RESISTANCE_TO": len(seed["confersResistance"]),
        "USES_MECHANISM": len(seed["usesMechanism"]),
    }

    counts = verify_with_relate.verify_counts(connection, seed)

    assert counts == connection.counts
    connection.counts["HARBORS"] += 1
    with pytest.raises(
        verify_with_relate.RelateVerificationError,
        match="HARBORS count mismatch",
    ):
        verify_with_relate.verify_counts(connection, seed)


def test_missing_optional_dependency_prints_install_instructions(
    monkeypatch, capsys
):
    original_import = builtins.__import__

    def import_without_relate(name, *args, **kwargs):
        if name == "relate":
            raise ImportError("No module named 'relate'")
        return original_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", import_without_relate)

    assert verify_with_relate.main([]) == 0
    captured = capsys.readouterr()
    assert "pip install relate-db" in captured.out
    assert "skipped" in captured.out
    assert captured.err == ""


def test_invalid_batch_size_fails_before_writes():
    connection = RecordingConnection()

    with pytest.raises(
        verify_with_relate.RelateVerificationError, match="Batch size"
    ):
        verify_with_relate.ingest_seed(connection, fixture_seed(), batch_size=0)

    assert connection.calls == []
