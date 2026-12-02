"""Inspector detail and prevalence queries for the MCP server.

These queries power the per-node Inspector payloads attached to graph tool
results. They keep stored percent values exactly as stored: null means missing
data and is never coerced to zero. Read-only execution is delegated to
:mod:`cypher_guard`.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from cypher_guard import execute_readonly
from query_builders import (
    ACTIVE_PLASMID_PREVALENCE,
    ACTIVE_PREVALENCE,
    HARBORS_PATHOGEN,
    labeled_node_match,
)
from query_filters import filters as _filters
from query_filters import limit as _limit
from wire import HARBORS_PREVALENCE_PROPERTIES, to_graph_data


def _harbors_count(
    connection: Any,
    node_id: str,
    label: str,
    params: Mapping[str, Any],
    scope: str,
) -> int:
    active = ACTIVE_PREVALENCE.format(rel="r")
    active_plasmid = ACTIVE_PLASMID_PREVALENCE.format(rel="r")
    conditions: list[str] = []
    if scope != "all":
        conditions.append(
            "($priorityOnly = false OR p.isPriority = true) "
            f"AND ({active}) >= $minPrevalence"
        )
    if scope == "plasmidBorne":
        conditions.append(f"({active_plasmid}) > 0")
    where = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    execution = execute_readonly(
        connection,
        f"""
        {labeled_node_match(label)}-[r:HARBORS]-(m)
        WITH r, {HARBORS_PATHOGEN} AS p
        {where}
        RETURN count(r) AS count
        """,
        params,
    )
    return execution.rows[0]["count"] if execution.rows else 0


def get_node_details(
    connection: Any,
    node_id: str,
    label: str,
    filters: Mapping[str, Any] | None = None,
    *,
    priorityOnly: bool | None = None,
    minPrevalence: float | None = None,
    includeStrictVariants: bool | None = None,
) -> dict[str, Any]:
    """Return the selected node, directional neighbor counts, and HARBORS totals."""
    params = _filters(filters, priorityOnly, minPrevalence, includeStrictVariants)
    params["id"] = node_id
    node_result = execute_readonly(
        connection, f"{labeled_node_match(label)} RETURN n", params
    )
    nodes = to_graph_data(node_result.rows)["nodes"]
    if not nodes:
        raise ValueError(f"Node not found: {label} {node_id}")

    outgoing = execute_readonly(
        connection,
        f"{labeled_node_match(label)}-[r]->(m) "
        "RETURN type(r) AS type, count(r) AS count",
        params,
    )
    incoming = execute_readonly(
        connection,
        f"{labeled_node_match(label)}<-[r]-(m) "
        "RETURN type(r) AS type, count(r) AS count",
        params,
    )
    neighbor_counts = {row["type"]: row["count"] for row in outgoing.rows}
    for row in incoming.rows:
        neighbor_counts[f"{row['type']}_in"] = row["count"]

    return {
        "node": nodes[0],
        "neighborCounts": neighbor_counts,
        "harbors": {
            "total": _harbors_count(connection, node_id, label, params, "all"),
            "matching": _harbors_count(connection, node_id, label, params, "matching"),
            "plasmidBorne": _harbors_count(
                connection, node_id, label, params, "plasmidBorne"
            ),
        },
    }


def get_prevalence_breakdown(
    connection: Any,
    node_id: str,
    label: str,
    filters: Mapping[str, Any] | None = None,
    limit: int = 25,
    *,
    priorityOnly: bool | None = None,
    minPrevalence: float | None = None,
    includeStrictVariants: bool | None = None,
) -> dict[str, Any]:
    """Return filtered counterpart prevalence rows without coercing null values."""
    if label not in ("Pathogen", "ResistanceGene"):
        raise ValueError(
            "Prevalence breakdown is only available for pathogens and resistance genes"
        )
    params = _filters(filters, priorityOnly, minPrevalence, includeStrictVariants)
    params["id"] = node_id
    params["limit"] = _limit(limit)
    active = ACTIVE_PREVALENCE.format(rel="r")
    match_and_filter = f"""
        {labeled_node_match(label)}-[r:HARBORS]-(m)
        WITH n, r, m, {HARBORS_PATHOGEN} AS p
        WHERE ($priorityOnly = false OR p.isPriority = true)
          AND ({active}) >= $minPrevalence
    """
    total = execute_readonly(
        connection, f"{match_and_filter} RETURN count(r) AS totalMatching", params
    )
    breakdown = execute_readonly(
        connection,
        f"""
        {match_and_filter}
        RETURN m.id AS counterpartId,
               m.name AS counterpartName,
               p.isPriority AS isPriority,
               r.perfectPct AS perfectPct,
               r.perfectSource AS perfectSource,
               r.perfectChromosomePct AS perfectChromosomePct,
               r.perfectPlasmidPct AS perfectPlasmidPct,
               r.perfectWgsPct AS perfectWgsPct,
               r.perfectGenomicIslandPct AS perfectGenomicIslandPct,
               r.strictVariantPct AS strictVariantPct,
               r.strictVariantSource AS strictVariantSource,
               r.strictVariantChromosomePct AS strictVariantChromosomePct,
               r.strictVariantPlasmidPct AS strictVariantPlasmidPct,
               r.strictVariantWgsPct AS strictVariantWgsPct,
               r.strictVariantGenomicIslandPct AS strictVariantGenomicIslandPct
        ORDER BY ({active}) DESC, m.name ASC
        LIMIT $limit
        """,
        params,
    )

    rows = []
    for row in breakdown.rows:
        rows.append(
            {
                "counterpartId": row["counterpartId"],
                "counterpartName": row["counterpartName"],
                "isPriority": row["isPriority"],
                **{
                    name: row.get(name)
                    for name in HARBORS_PREVALENCE_PROPERTIES
                },
            }
        )
    return {
        "rows": rows,
        "totalMatching": total.rows[0]["totalMatching"] if total.rows else 0,
    }
