import pytest
from mcp.server.mcpserver.exceptions import ToolError

import node_queries
import queries
import snapshots


def graph_with(nodes):
    return {"nodes": nodes, "rels": []}


def node(node_id, label, **properties):
    return {
        "id": node_id,
        "label": label,
        "properties": {"id": node_id, **properties},
    }


def test_inspector_snapshots_covers_every_node_and_limits_queries(monkeypatch):
    calls = []

    def fake_details(connection, node_id, label, filters):
        calls.append(("details", node_id, label, dict(filters)))
        return {"node": {"id": node_id}, "harbors": {}}

    def fake_prevalence(connection, node_id, label, filters):
        calls.append(("prevalence", node_id, label, dict(filters)))
        return {"rows": [], "totalMatching": 0}

    monkeypatch.setattr(node_queries, "get_node_details", fake_details)
    monkeypatch.setattr(node_queries, "get_prevalence_breakdown", fake_prevalence)

    graph = graph_with(
        [
            node("p", "Pathogen", name="Pathogen"),
            node("g", "ResistanceGene", name="Gene"),
            node("d", "DrugClass", name="Drug"),
            node("m", "Mechanism", name="Mechanism"),
        ]
    )
    filters = {
        "priorityOnly": True,
        "minPrevalence": 0.25,
        "includeStrictVariants": False,
        "limit": 25,
    }

    details, prevalence = snapshots.inspector_snapshots(object(), graph, filters)

    assert set(details) == {"p", "g", "d", "m"}
    # Only pathogens and resistance genes get a prevalence breakdown.
    assert set(prevalence) == {"p", "g"}
    # The limit is not a query filter and must not be forwarded.
    assert all(
        call[3] == {
            "priorityOnly": True,
            "minPrevalence": 0.25,
            "includeStrictVariants": False,
        }
        for call in calls
    )


def test_require_entity_returns_the_matching_node_id(monkeypatch):
    captured = {}
    expected = node("gene_aro3002312", "ResistanceGene")

    def fake_run(connection, cypher, params):
        captured["cypher"] = cypher
        captured["params"] = params
        return queries.QueryResult(
            markdown="",
            graph=graph_with([expected]),
        )

    monkeypatch.setattr(queries, "run_readonly_cypher", fake_run)
    # The matched node id backs the protectedNodeIds hint, so it is the id
    # (not the whole node) that require_entity reports back.
    assert (
        snapshots.require_entity(object(), "ResistanceGene", "KPC", "gene")
        == expected["id"]
    )
    assert captured["params"] == {"value": "KPC"}
    assert "ResistanceGene" in captured["cypher"]


def test_require_entity_reports_the_argument_and_search_tool(monkeypatch):
    monkeypatch.setattr(
        queries,
        "run_readonly_cypher",
        lambda *args, **kwargs: queries.QueryResult(
            markdown="", graph=graph_with([])
        ),
    )
    with pytest.raises(ToolError) as error:
        snapshots.require_entity(object(), "Pathogen", "nope", "pathogen")
    message = str(error.value)
    assert "Unknown pathogen" in message
    assert "search_amr_graph" in message


def test_find_node_returns_the_single_match(monkeypatch):
    expected = node("path_klebsiella_pneumoniae", "Pathogen")
    captured = {}

    def fake_run(connection, cypher, params):
        captured["params"] = params
        return queries.QueryResult(markdown="", graph=graph_with([expected]))

    monkeypatch.setattr(queries, "run_readonly_cypher", fake_run)
    assert snapshots.find_node(object(), expected["id"]) == expected
    assert captured["params"] == {"nodeId": expected["id"]}


def test_find_node_reports_missing_ids(monkeypatch):
    monkeypatch.setattr(
        queries,
        "run_readonly_cypher",
        lambda *args, **kwargs: queries.QueryResult(
            markdown="", graph=graph_with([])
        ),
    )
    with pytest.raises(ToolError) as error:
        snapshots.find_node(object(), "missing")
    message = str(error.value)
    assert "Node not found" in message
    assert "search_amr_graph" in message
