from dataclasses import asdict

import pytest
from mcp.server.mcpserver.exceptions import ToolError

import queries


KLEBSIELLA = "path_klebsiella_pneumoniae"
ECOLI = "path_escherichia_coli"
CITROBACTER = "path_citrobacter_freundii"
KPC = "gene_aro3002312"
OXA = "gene_aro3000002"
CARBAPENEM = "drug_carbapenem"
STRICT_ONLY_REL = f"{ECOLI}|HARBORS|{KPC}"


def rel_ids(result):
    return {rel["id"] for rel in result.graph["rels"]}


def harbors(result, source, target):
    return next(
        rel
        for rel in result.graph["rels"]
        if rel["id"] == f"{source}|HARBORS|{target}"
    )


def test_default_filters_and_overrides_match_fixture_semantics(readonly_connection):
    default = queries.get_resistance_pathway(readonly_connection, gene="KPC")
    assert f"{CITROBACTER}|HARBORS|{OXA}" not in rel_ids(default)
    assert STRICT_ONLY_REL not in rel_ids(default)

    all_pathogens = queries.get_resistance_pathway(
        readonly_connection,
        gene="oxa-48",
        priorityOnly=False,
    )
    assert f"{CITROBACTER}|HARBORS|{OXA}" in rel_ids(all_pathogens)

    strict = queries.get_resistance_pathway(
        readonly_connection,
        pathogen="escherichia",
        gene="KPC",
        includeStrictVariants=True,
    )
    edge = harbors(strict, ECOLI, KPC)
    assert edge["properties"]["strictVariantPct"] == 3.2
    assert edge["properties"]["perfectPct"] is None
    assert edge["properties"]["perfectPlasmidPct"] is None
    assert "3.2%" in strict.markdown
    assert "https://card.mcmaster.ca/aro/3002312" in strict.markdown


def test_filters_mapping_and_explicit_overrides_are_supported(readonly_connection):
    result = queries.search_amr_entities(
        readonly_connection,
        "CITROBACTER",
        {"priorityOnly": False, "minPrevalence": 0},
        10,
        includeStrictVariants=False,
    )
    assert CITROBACTER in {node["id"] for node in result.graph["nodes"]}
    with pytest.raises(ValueError, match="maxNodes"):
        queries.search_amr_entities(readonly_connection, "KPC", {"maxNodes": 100})


def test_search_matches_all_four_labels_case_insensitively(readonly_connection):
    for term, expected in (
        ("kLeBs", KLEBSIELLA),
        ("kPc-2", KPC),
        ("CEPHALOSPORIN", "drug_cephalosporin"),
    ):
        result = queries.search_amr_entities(readonly_connection, term)
        assert expected in {node["id"] for node in result.graph["nodes"]}

    # Efflux is attached to OXA-48. Its only pathways need these overrides.
    mechanism = queries.search_amr_entities(
        readonly_connection,
        "EFFLUX",
        priorityOnly=False,
        minPrevalence=0,
    )
    assert OXA in {node["id"] for node in mechanism.graph["nodes"]}
    assert "mech_antibiotic_efflux" in {
        node["id"] for node in mechanism.graph["nodes"]
    }


def test_search_limit_ranks_by_active_prevalence(readonly_connection):
    result = queries.search_amr_entities(
        readonly_connection,
        "OXA",
        priorityOnly=False,
        minPrevalence=0,
        limit=1,
    )
    assert rel_ids(result) == {
        f"{CITROBACTER}|HARBORS|{OXA}",
        f"{OXA}|CONFERS_RESISTANCE_TO|{CARBAPENEM}",
        f"{OXA}|USES_MECHANISM|mech_antibiotic_efflux",
    }
    assert result.truncated is True


def test_pathway_id_substring_plasmid_and_empty_result(readonly_connection):
    by_id = queries.get_resistance_pathway(
        readonly_connection,
        pathogen=KLEBSIELLA,
        gene=KPC,
        drugClass=CARBAPENEM,
        plasmid_only=True,
    )
    assert len(by_id.graph["nodes"]) == 4
    assert "5.25%" in by_id.markdown
    assert "11.5%" in by_id.markdown
    assert "perfectPct" in by_id.markdown
    assert "strictVariantPct" in by_id.markdown

    empty = queries.get_resistance_pathway(
        readonly_connection,
        pathogen="no such pathogen",
        plasmid_only=True,
    )
    assert empty.graph == {"nodes": [], "rels": []}
    assert "No resistance pathways matched" in empty.markdown
    assert "priorityOnly=true" in empty.markdown
    assert "minPrevalence=0.25" in empty.markdown
    assert "includeStrictVariants=false" in empty.markdown
    assert "plasmidOnly=true" in empty.markdown
    assert "pathogen=no such pathogen" in empty.markdown


def test_pathway_limit_is_applied_before_mechanism_expansion(readonly_connection):
    result = queries.get_resistance_pathway(
        readonly_connection,
        pathogen=KLEBSIELLA,
        limit=1,
    )
    assert result.truncated is True
    assert sum(rel["type"] == "HARBORS" for rel in result.graph["rels"]) == 1
    assert any(rel["type"] == "USES_MECHANISM" for rel in result.graph["rels"])


def test_expand_direct_and_gene_hub_neighborhoods(readonly_connection):
    gene = queries.expand_node_neighbors(
        readonly_connection,
        KPC,
        "ResistanceGene",
        priorityOnly=False,
        minPrevalence=0,
        includeStrictVariants=True,
        limit=5,
    )
    assert sum(rel["type"] == "CONFERS_RESISTANCE_TO" for rel in gene.graph["rels"]) == 3
    assert sum(rel["type"] == "USES_MECHANISM" for rel in gene.graph["rels"]) == 1
    assert f"{KLEBSIELLA}|HARBORS|{KPC}" in rel_ids(gene)
    assert STRICT_ONLY_REL not in rel_ids(gene)

    pathogen = queries.expand_node_neighbors(
        readonly_connection,
        ECOLI,
        "Pathogen",
        minPrevalence=0,
        includeStrictVariants=True,
        limit=1,
    )
    assert rel_ids(pathogen) == {STRICT_ONLY_REL}
    assert pathogen.truncated is True

    drug = queries.expand_node_neighbors(
        readonly_connection,
        CARBAPENEM,
        "DrugClass",
        priorityOnly=False,
    )
    assert {node["id"] for node in drug.graph["nodes"]} == {KPC, OXA, CARBAPENEM}

    mechanism = queries.expand_node_neighbors(
        readonly_connection,
        "mech_antibiotic_efflux",
        "Mechanism",
        priorityOnly=False,
    )
    assert {node["id"] for node in mechanism.graph["nodes"]} == {
        OXA,
        "mech_antibiotic_efflux",
    }


def test_expand_uncapped_neighborhood_omits_the_row_cap(readonly_connection):
    everything = {
        "priorityOnly": False,
        "minPrevalence": 0,
        "includeStrictVariants": True,
    }
    capped = queries.expand_node_neighbors(
        readonly_connection, KPC, "ResistanceGene", limit=2, **everything
    )
    uncapped = queries.expand_node_neighbors(
        readonly_connection, KPC, "ResistanceGene", limit=None, **everything
    )
    assert capped.truncated is True
    assert len(capped.graph["rels"]) == 2
    # limit=None mirrors the app explorer's Max tier: no LIMIT clause, so the
    # full ranked neighborhood comes back and nothing is reported truncated.
    assert uncapped.truncated is False
    assert len(uncapped.graph["rels"]) == 6
    assert set(rel_ids(capped)) < set(rel_ids(uncapped))


def test_expand_default_limit_is_independent_of_browser_tiers(readonly_connection):
    assert "maxNodes" not in queries.DEFAULT_QUERY_FILTERS
    assert queries.expand_node_neighbors.__defaults__[1] == 25
    with pytest.raises(ValueError, match="Unsupported node label"):
        queries.expand_node_neighbors(readonly_connection, KPC, "Unknown")


def test_expand_without_limit_omits_the_limit_clause(readonly_connection):
    capped = queries.expand_node_neighbors(
        readonly_connection,
        KPC,
        "ResistanceGene",
        priorityOnly=False,
        minPrevalence=0,
        includeStrictVariants=True,
        limit=1,
    )
    uncapped = queries.expand_node_neighbors(
        readonly_connection,
        KPC,
        "ResistanceGene",
        priorityOnly=False,
        minPrevalence=0,
        includeStrictVariants=True,
        limit=None,
    )
    assert capped.truncated is True
    assert uncapped.truncated is False
    assert len(rel_ids(uncapped)) > len(rel_ids(capped))
    assert sum(
        rel["type"] == "CONFERS_RESISTANCE_TO" for rel in uncapped.graph["rels"]
    ) == 3
    assert STRICT_ONLY_REL in rel_ids(uncapped)

    # The uncapped option also spans gene-hub expansion for drug classes.
    hub_capped = queries.expand_node_neighbors(
        readonly_connection,
        CARBAPENEM,
        "DrugClass",
        priorityOnly=False,
        minPrevalence=0,
        limit=1,
    )
    hub_uncapped = queries.expand_node_neighbors(
        readonly_connection,
        CARBAPENEM,
        "DrugClass",
        priorityOnly=False,
        minPrevalence=0,
        limit=None,
    )
    assert len(hub_uncapped.graph["nodes"]) > len(hub_capped.graph["nodes"])
    assert hub_uncapped.truncated is False


def test_node_details_and_prevalence_breakdown_match_standalone_contract(
    readonly_connection,
):
    details = queries.get_node_details(readonly_connection, KPC, "ResistanceGene")
    assert details["node"]["id"] == KPC
    assert details["neighborCounts"]["CONFERS_RESISTANCE_TO"] == 3
    assert details["neighborCounts"]["USES_MECHANISM"] == 1
    assert details["neighborCounts"]["HARBORS_in"] == 2
    assert details["harbors"] == {"total": 2, "matching": 1, "plasmidBorne": 1}

    breakdown = queries.get_prevalence_breakdown(
        readonly_connection, KPC, "ResistanceGene"
    )
    assert breakdown["totalMatching"] == 1
    assert len(breakdown["rows"]) == 1
    row = breakdown["rows"][0]
    assert row["counterpartId"] == KLEBSIELLA
    assert row["counterpartName"] == "Klebsiella pneumoniae"
    assert row["isPriority"] is True
    assert row["perfectPct"] == 11.5
    assert row["strictVariantPct"] == 12.5
    assert row["perfectPlasmidPct"] == 5.25

    strict = queries.get_prevalence_breakdown(
        readonly_connection,
        KPC,
        "ResistanceGene",
        {"priorityOnly": False, "minPrevalence": 0, "includeStrictVariants": True},
    )
    assert strict["totalMatching"] == 2
    strict_only = next(row for row in strict["rows"] if row["counterpartId"] == ECOLI)
    assert strict_only["strictVariantPct"] == 3.2
    assert strict_only["perfectPct"] is None
    assert strict_only["perfectPlasmidPct"] is None


def test_to_graph_data_normalizes_native_and_mapping_values(readonly_connection):
    native = queries.run_readonly_cypher(
        readonly_connection,
        "MATCH (p:Pathogen)-[r:HARBORS]->(g:ResistanceGene) "
        "RETURN p, r, g LIMIT 1",
    )
    assert len(native.graph["nodes"]) == 2
    assert len(native.graph["rels"]) == 1

    native_path = queries.run_readonly_cypher(
        readonly_connection,
        "MATCH path=(p:Pathogen)-[r:HARBORS]->(g:ResistanceGene) "
        "RETURN path LIMIT 1",
    )
    assert len(native_path.graph["nodes"]) == 2
    assert len(native_path.graph["rels"]) == 1

    rows = [
        {
            "nested": [
                {
                    "id": 1,
                    "labels": ["Entity", "Pathogen"],
                    "properties": {"id": "p", "name": "Pathogen"},
                },
                {
                    "id": 2,
                    "kind": "node",
                    "labels": ["ResistanceGene"],
                    "properties": {"id": "g", "name": "Gene"},
                },
                {
                    "id": 3,
                    "kind": "relationship",
                    "type": "HARBORS",
                    "start_node": 1,
                    "end_node": 2,
                    "properties": {"perfectPct": None},
                },
                {
                    "id": 4,
                    "kind": "relationship",
                    "type": "HARBORS",
                    "start_node": 1,
                    "end_node": 999,
                    "properties": {},
                },
                {
                    "id": 5,
                    "kind": "node",
                    "labels": ["Unknown"],
                    "properties": {"id": "dropped"},
                },
            ]
        }
    ]
    graph = queries.to_graph_data(rows)
    assert [node["id"] for node in graph["nodes"]] == ["p", "g"]
    assert graph["rels"] == [
        {
            "id": "p|HARBORS|g",
            "from": "p",
            "to": "g",
            "type": "HARBORS",
            "properties": {
                name: None for name in queries.HARBORS_PREVALENCE_PROPERTIES
            },
        }
    ]


def test_readonly_guard_rejects_writes_outside_strings_and_comments(readonly_connection):
    forbidden = (
        "CREATE (n:Pathogen {id:'x'})",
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
    )
    for cypher in forbidden:
        with pytest.raises(queries.ReadOnlyQueryError):
            queries.run_readonly_cypher(readonly_connection, cypher)

    allowed = queries.run_readonly_cypher(
        readonly_connection,
        "MATCH (p:Pathogen) RETURN p.name",
    )
    assert len(allowed.graph["nodes"]) == 0
    assert "Klebsiella pneumoniae" in allowed.markdown

    ignored = queries.run_readonly_cypher(
        readonly_connection,
        "MATCH (p:Pathogen) // CREATE DELETE ;\n"
        "RETURN 'MERGE; SET' AS literal, p.name /* DROP */ LIMIT 1;",
    )
    assert "MERGE; SET" in ignored.markdown


def test_readonly_row_cap_and_null_markdown(readonly_connection):
    capped = queries.run_readonly_cypher(
        readonly_connection,
        "UNWIND range(1, 1005) AS n RETURN n",
    )
    assert capped.truncated is True
    assert "1000 row(s)" in capped.markdown

    nulls = queries.run_readonly_cypher(
        readonly_connection,
        "MATCH (p:Pathogen {id: $id})-[r:HARBORS]->(g:ResistanceGene {id: $gene}) "
        "RETURN r.perfectPct AS perfectPct, r.perfectPlasmidPct AS perfectPlasmidPct",
        {"id": ECOLI, "gene": KPC},
    )
    assert "—" in nulls.markdown
    assert "0.0%" not in nulls.markdown


def test_internal_helpers_are_not_subject_to_raw_query_row_cap():
    row = {
        "p": {
            "kind": "node",
            "id": 1,
            "labels": ["Pathogen"],
            "properties": {"id": "p", "name": "Pathogen"},
        },
        "h": {
            "kind": "relationship",
            "id": 2,
            "type": "HARBORS",
            "start_node": 1,
            "end_node": 3,
            "properties": {"perfectPct": 1.0},
        },
        "g": {
            "kind": "node",
            "id": 3,
            "labels": ["ResistanceGene"],
            "properties": {"id": "g", "name": "Gene"},
        },
        "c": {
            "kind": "relationship",
            "id": 4,
            "type": "CONFERS_RESISTANCE_TO",
            "start_node": 3,
            "end_node": 5,
            "properties": {},
        },
        "d": {
            "kind": "node",
            "id": 5,
            "labels": ["DrugClass"],
            "properties": {"id": "d", "name": "Drug"},
        },
        "u": None,
        "m": None,
        "pathwayPathogenId": "p",
        "pathwayGeneId": "g",
        "pathwayDrugClassId": "d",
    }

    class UncappedCursor:
        columns = list(row)

        def fetchall(self):
            return [row] * 1001

        def fetchmany(self, size):
            raise AssertionError("Internal helper unexpectedly applied a row cap")

    class ReadOnlyConnection:
        _amr_read_only = True

        def execute(self, cypher, params):
            return UncappedCursor()

    result = queries.get_resistance_pathway(ReadOnlyConnection(), limit=1001)
    assert result.truncated is False
    assert len(result.graph["nodes"]) == 3


def test_aro_links_require_ascii_digits_only():
    for accession in ("ARO:１２３", "ARO:12x", "aro:123"):
        gene = {
            "properties": {
                "id": "gene_invalid",
                "name": "Invalid accession",
                "aroAccession": accession,
            }
        }
        assert queries._gene_link(gene) == "Invalid accession"


def test_query_result_contract(readonly_connection):
    result = queries.get_resistance_pathway(readonly_connection, gene="KPC", limit=1)
    assert set(asdict(result)) == {
        "markdown",
        "graph",
        "node_details",
        "prevalence",
        "truncated",
        "elapsed_ms",
    }
    assert result.markdown
    assert result.elapsed_ms >= 0
    assert all(node["label"] in queries.NODE_LABELS for node in result.graph["nodes"])
    node_ids = {node["id"] for node in result.graph["nodes"]}
    assert all(
        rel["from"] in node_ids and rel["to"] in node_ids for rel in result.graph["rels"]
    )


def test_compare_single_pathogen_focus_attaches_drugs_and_mechanisms(readonly_connection):
    result = queries.compare_pathogens_graph(readonly_connection, ["klebsiella"])
    assert rel_ids(result) == {
        f"{KLEBSIELLA}|HARBORS|{KPC}",
        f"{KPC}|CONFERS_RESISTANCE_TO|{CARBAPENEM}",
        f"{KPC}|CONFERS_RESISTANCE_TO|drug_cephalosporin",
        f"{KPC}|CONFERS_RESISTANCE_TO|drug_monobactam",
        f"{KPC}|USES_MECHANISM|mech_antibiotic_inactivation",
    }
    assert "Shared Resistance Genes" not in result.markdown
    assert "Pathogen focus: **Klebsiella pneumoniae**" in result.markdown
    assert "https://card.mcmaster.ca/aro/3002312" in result.markdown
    assert result.truncated is False


def test_compare_two_pathogens_shares_kpc_with_plasmid_highlight(readonly_connection):
    result = queries.compare_pathogens_graph(
        readonly_connection,
        ["Klebsiella Pneumoniae", ECOLI],
        includeStrictVariants=True,
        minPrevalence=0,
    )
    assert {f"{KLEBSIELLA}|HARBORS|{KPC}", f"{ECOLI}|HARBORS|{KPC}"} <= rel_ids(result)
    assert f"{ECOLI}|HARBORS|{OXA}" in rel_ids(result)
    shared = result.markdown.split("## Shared Resistance Genes")[1].split("\n## ")[0]
    assert "[KPC-2](https://card.mcmaster.ca/aro/3002312)" in shared
    assert "OXA-48" not in shared
    assert "**Yes** (Klebsiella pneumoniae)" in shared
    assert "## Klebsiella pneumoniae" in result.markdown
    assert "## Escherichia coli" in result.markdown


def test_compare_keeps_cross_pathogen_bridges_beyond_the_per_pathogen_limit(
    readonly_connection,
):
    result = queries.compare_pathogens_graph(
        readonly_connection,
        [CITROBACTER, ECOLI],
        limit_per_pathogen=1,
        priorityOnly=False,
        includeStrictVariants=True,
        minPrevalence=0,
    )
    # OXA-48 is Citrobacter's top gene but E. coli's second; the bridge stays.
    assert {
        f"{CITROBACTER}|HARBORS|{OXA}",
        f"{ECOLI}|HARBORS|{OXA}",
        f"{ECOLI}|HARBORS|{KPC}",
    } <= rel_ids(result)
    assert result.truncated is True
    shared = result.markdown.split("## Shared Resistance Genes")[1].split("\n## ")[0]
    assert "OXA-48" in shared


def test_compare_plasmid_only_and_zero_match_pathogen_is_retained(readonly_connection):
    result = queries.compare_pathogens_graph(
        readonly_connection,
        [KLEBSIELLA, CITROBACTER],
        plasmid_only=True,
        priorityOnly=False,
        minPrevalence=0,
    )
    assert f"{KLEBSIELLA}|HARBORS|{KPC}" in rel_ids(result)
    assert f"{CITROBACTER}|HARBORS|{OXA}" not in rel_ids(result)
    assert CITROBACTER in {node["id"] for node in result.graph["nodes"]}
    assert "plasmidOnly=true" in result.markdown
    assert "No resistance genes matched" in result.markdown
    assert "No resistance gene is shared" in result.markdown


def test_compare_resolves_exact_id_and_dedupes(readonly_connection):
    result = queries.compare_pathogens_graph(
        readonly_connection, [ECOLI, "ESCHERICHIA COLI", " escherichia "]
    )
    pathogens = [n["id"] for n in result.graph["nodes"] if n["label"] == "Pathogen"]
    assert pathogens == [ECOLI]
    assert "Shared Resistance Genes" not in result.markdown


def test_compare_rejects_unknown_and_empty_pathogens(readonly_connection):
    with pytest.raises(ToolError, match="search_amr_graph"):
        queries.compare_pathogens_graph(readonly_connection, [KLEBSIELLA, "Nope"])
    with pytest.raises(ValueError, match="at least 1 pathogen"):
        queries.compare_pathogens_graph(readonly_connection, [])
    with pytest.raises(ValueError, match="non-empty"):
        queries.compare_pathogens_graph(readonly_connection, ["  "])
    # Any number of pathogens is accepted: a large comparison fails only on unknown
    # names, never on a count cap.
    with pytest.raises(ToolError, match="search_amr_graph"):
        queries.compare_pathogens_graph(
            readonly_connection, [f"unknown-{i}" for i in range(12)]
        )
    for bad in (0, 51, True):
        with pytest.raises(ValueError, match="limit_per_pathogen"):
            queries.compare_pathogens_graph(
                readonly_connection, [KLEBSIELLA], limit_per_pathogen=bad
            )
