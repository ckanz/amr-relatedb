"""Inspector snapshot assembly and node lookup helpers for MCP tool results.

Graph-returning tools attach the same per-node Inspector payloads the frontend
builds: full node details plus a prevalence breakdown for pathogens and genes.
Node/entity lookups raise ``ToolError`` so the server can surface actionable
messages without duplicating query code.
"""

from __future__ import annotations

from typing import Any

from mcp.server.mcpserver.exceptions import ToolError

import node_queries
import queries


def inspector_snapshots(
    connection: Any,
    graph: dict[str, list[dict[str, Any]]],
    filters: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Build real Inspector payloads for every node in a widget graph."""
    query_filters = {key: filters[key] for key in queries.DEFAULT_QUERY_FILTERS}
    node_details: dict[str, Any] = {}
    prevalence: dict[str, Any] = {}
    for node in graph["nodes"]:
        node_id = node["id"]
        label = node["label"]
        node_details[node_id] = node_queries.get_node_details(
            connection, node_id, label, query_filters
        )
        if label in ("Pathogen", "ResistanceGene"):
            prevalence[node_id] = node_queries.get_prevalence_breakdown(
                connection, node_id, label, query_filters
            )
    return node_details, prevalence


def require_entity(connection: Any, label: str, value: str, argument: str) -> dict[str, Any]:
    """Return the node matching a supplied name or ID, or raise ``ToolError``."""
    result = queries.run_readonly_cypher(
        connection,
        f"MATCH (n:{label}) "
        "WHERE n.id = $value OR toLower(n.name) CONTAINS toLower($value) "
        "RETURN n LIMIT 1",
        {"value": value},
    )
    if not result.graph["nodes"]:
        raise ToolError(
            f"Unknown {argument} {value!r}. Use search_amr_graph to find a valid "
            "name or ID, or change the selector."
        )
    return result.graph["nodes"][0]


def find_node(connection: Any, node_id: str) -> dict[str, Any]:
    """Return the single graph node with ``node_id``, or raise ``ToolError``."""
    result = queries.run_readonly_cypher(
        connection,
        "MATCH (n) WHERE n.id = $nodeId RETURN n LIMIT 1",
        {"nodeId": node_id},
    )
    if not result.graph["nodes"]:
        raise ToolError(
            f"Node not found: {node_id!r}. Select a node from the current graph or "
            "use search_amr_graph to find a valid ID."
        )
    return result.graph["nodes"][0]
