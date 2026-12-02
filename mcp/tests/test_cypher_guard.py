from pathlib import Path
import shutil

import pytest
import relate

import cypher_guard
import queries


def test_lexer_blanks_strings_and_comments_and_keeps_code():
    # Quotes are blanked too (the tokenizer must not see string contents), and a
    # single trailing semicolon is preserved for the multi-statement check.
    cleaned = cypher_guard.lex_readonly(
        "MATCH (p:Pathogen) // CREATE DELETE ;\nRETURN 'MERGE; SET' AS literal LIMIT 1;"
    )
    assert "CREATE" not in cleaned
    assert "DELETE" not in cleaned
    assert "MERGE" not in cleaned
    assert "MATCH (p:Pathogen)" in cleaned
    assert "AS literal LIMIT 1;" in cleaned


@pytest.mark.parametrize(
    "cypher",
    [
        "CREATE (n:Pathogen {id: 'x'})",
        "MATCH (n) MERGE (n)-[:X]->()",
        "MATCH (n) DELETE n",
        "MATCH (n) DETACH DELETE n",
        "MATCH (n) SET n.name = 'x'",
        "MATCH (n) REMOVE n.name",
        "DROP INDEX x",
        "LOAD CSV FROM 'x' AS row RETURN row",
        "FOREACH (x IN [1] | CREATE ())",
        "CALL db.labels()",
        "ALTER CURRENT USER SET PASSWORD",
        "CREATE INDEX x FOR (n:Pathogen) ON (n.id)",
        "CREATE CONSTRAINT x FOR (n:Pathogen) REQUIRE n.id IS UNIQUE",
        "MATCH (n) RETURN n; MATCH (m) RETURN m",
        "",
        "RETURN 'unterminated",
        "RETURN 1 /* unterminated",
    ],
)
def test_lexer_rejects_unsafe_or_malformed_statements(cypher):
    with pytest.raises(cypher_guard.ReadOnlyQueryError):
        cypher_guard.lex_readonly(cypher)


def test_lexer_requires_a_string():
    with pytest.raises(cypher_guard.ReadOnlyQueryError):
        cypher_guard.lex_readonly(None)  # type: ignore[arg-type]


def test_run_readonly_cypher_caps_rows_and_keeps_nulls_visible(readonly_connection):
    capped = cypher_guard.run_readonly_cypher(
        readonly_connection,
        "UNWIND range(1, 1005) AS n RETURN n",
    )
    assert capped.truncated is True
    assert "1000 row(s)" in capped.markdown

    nulls = cypher_guard.run_readonly_cypher(
        readonly_connection,
        "MATCH (p:Pathogen {id: $id})-[r:HARBORS]->"
        "(g:ResistanceGene {id: $gene}) "
        "RETURN r.perfectPct AS perfectPct, r.perfectPlasmidPct AS perfectPlasmidPct",
        {"id": "path_escherichia_coli", "gene": "gene_aro3002312"},
    )
    assert "—" in nulls.markdown
    assert "0.0%" not in nulls.markdown


def test_run_readonly_cypher_empty_result_includes_caveat(readonly_connection):
    result = cypher_guard.run_readonly_cypher(
        readonly_connection,
        "MATCH (n:NoSuchLabel) RETURN n",
    )
    assert result.markdown.startswith("Query returned no rows.")
    assert "Prevalence caveat" in result.markdown
    assert result.graph == {"nodes": [], "rels": []}


def test_writable_persistent_connection_is_reopened_readonly(
    db_path: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    writable_path = tmp_path / "writable.rl"
    shutil.copyfile(db_path, writable_path)
    with relate.connect(str(writable_path)) as writable:
        # Bypass only the lexical guard to prove the native execution target is
        # read-only too; executing this statement on `writable` would succeed.
        monkeypatch.setattr(cypher_guard, "lex_readonly", lambda cypher: cypher)
        with pytest.raises(relate.Error):
            queries.run_readonly_cypher(
                writable, "CREATE (n:Pathogen {id: 'must_not_write'})"
            )
