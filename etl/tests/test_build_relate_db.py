from pathlib import Path

import pytest

relate = pytest.importorskip("relate")

import build_relate_db


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
SEED_FIXTURE = (
    REPOSITORY_ROOT
    / "frontend"
    / "src"
    / "db"
    / "__tests__"
    / "fixtures"
    / "seed.fixture.json"
)


def count(connection, label=None, relationship_type=None):
    if label is not None:
        query = f"MATCH (n:{label}) RETURN count(n) AS count"
    else:
        query = (
            f"MATCH ()-[r:{relationship_type}]->() RETURN count(r) AS count"
        )
    return connection.execute(query).fetchone()["count"]


def test_build_is_self_contained_read_only_and_force_replaces(tmp_path, capsys):
    output = tmp_path / "nested" / "amr.rl"
    arguments = [
        "--input",
        str(SEED_FIXTURE),
        "--output",
        str(output),
        "--batch-size",
        "2",
    ]

    assert build_relate_db.main(arguments) == 0, capsys.readouterr().err
    assert output.is_file()
    assert not Path(f"{output}.tmp.rl").exists()
    captured = capsys.readouterr()
    for expected in (
        "Pathogen: 3",
        "ResistanceGene: 4",
        "DrugClass: 3",
        "Mechanism: 2",
        "HARBORS: 4",
        "CONFERS_RESISTANCE_TO: 6",
        "USES_MECHANISM: 4",
        f"Database: {output}",
    ):
        assert expected in captured.out

    with relate.connect(str(output), read_only=True) as connection:
        assert {
            label: count(connection, label=label)
            for label in ("Pathogen", "ResistanceGene", "DrugClass", "Mechanism")
        } == {
            "Pathogen": 3,
            "ResistanceGene": 4,
            "DrugClass": 3,
            "Mechanism": 2,
        }
        assert {
            relationship_type: count(
                connection, relationship_type=relationship_type
            )
            for relationship_type in (
                "HARBORS",
                "CONFERS_RESISTANCE_TO",
                "USES_MECHANISM",
            )
        } == {
            "HARBORS": 4,
            "CONFERS_RESISTANCE_TO": 6,
            "USES_MECHANISM": 4,
        }
        kpc2 = connection.execute(
            """
            MATCH (p:Pathogen {id: $pathogen})-[r:HARBORS]->
                  (g:ResistanceGene {id: $gene})
            RETURN r.perfectPct AS perfectPct,
                   r.strictVariantPct AS strictVariantPct
            """,
            {
                "pathogen": "path_klebsiella_pneumoniae",
                "gene": "gene_aro3002312",
            },
        ).fetchone()
        assert kpc2["perfectPct"] == 11.5
        assert kpc2["strictVariantPct"] == 12.5
        ontology = connection.execute(
            """
            MATCH (p:Pathogen {id: $pathogen}),
                  (g:ResistanceGene {id: $gene}),
                  (d:DrugClass {id: $drug})
            RETURN p.drugClassCount AS drugClassCount,
                   p.plasmidGeneCount AS plasmidGeneCount,
                   g.description AS geneDescription,
                   d.aroAccession AS drugAccession,
                   d.description AS drugDescription
            """,
            {
                "pathogen": "path_klebsiella_pneumoniae",
                "gene": "gene_aro3002312",
                "drug": "drug_carbapenem",
            },
        ).fetchone()
        assert ontology == {
            "drugClassCount": 3,
            "plasmidGeneCount": 1,
            "geneDescription": "KPC-2 is a carbapenem-hydrolyzing beta-lactamase.",
            "drugAccession": "ARO:0000002",
            "drugDescription": "A broad-spectrum beta-lactam antibiotic class.",
        }
        with pytest.raises(relate.Error):
            connection.execute("CREATE (n:Pathogen {id: 'not_allowed'})")

    original = output.read_bytes()
    assert build_relate_db.main(arguments) == 1
    assert output.read_bytes() == original
    assert "--force" in capsys.readouterr().err

    with relate.connect(str(output)) as connection:
        connection.execute("CREATE (n:Pathogen {id: 'stale_node'})")
    assert build_relate_db.main(arguments + ["--force"]) == 0
    assert not Path(f"{output}.tmp.rl").exists()
    with relate.connect(str(output), read_only=True) as connection:
        assert count(connection, label="Pathogen") == 3
