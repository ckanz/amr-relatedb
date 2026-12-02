"""Read-only AMR Cypher queries and shared domain helpers.

The Cypher in this module is a deliberate hand-mirror of:
- ``frontend/src/db/queries.ts`` (search and direct/gene-hub neighborhoods)
- ``frontend/src/db/browseQueries.ts`` (strict resistance pathways)
- ``frontend/src/db/filters.ts`` (active prevalence and plasmid semantics)
- ``frontend/src/db/queryLimits.ts`` (browser budget concepts only)

MCP tool limits are independent of the browser's ``maxNodes`` tiers. In
particular, neighborhood expansion defaults to 25 rather than a browser tier.

Read-only lexing/execution lives in :mod:`cypher_guard`, graph normalization in
:mod:`wire`, Markdown/citation formatting in :mod:`formatting`, Cypher fragments
in :mod:`query_builders`, and Inspector snapshots in :mod:`node_queries`. The
public names below are re-exported for existing callers and tests.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from cypher_guard import (
    READONLY_ROW_CAP,
    Execution,
    ReadOnlyQueryError,
    QueryResult,
    _execute_readonly as _execute_readonly,
    _lex_readonly as _lex_readonly,
    connect_readonly,
    execute_readonly,
    run_readonly_cypher,
)
from formatting import (
    PREVALENCE_CAVEAT,
    filter_summary as _filter_summary,
    gene_link as _gene_link,
    neighborhood_markdown as _neighborhood_markdown,
    pathway_markdown as _pathway_markdown,
)
from markdown import md as _md
from markdown import markdown_value as _markdown_value
from markdown import prop as _prop
from query_builders import (
    ACTIVE_PLASMID_PREVALENCE,
    ACTIVE_PREVALENCE,
    HARBORS_PATHOGEN,
    PATHWAY_MATCH,
    PATHWAY_ORDER,
    direct_neighborhood_query as _direct_neighborhood_query,
    gene_hub_neighborhood_query as _gene_hub_neighborhood_query,
    labeled_node_match as _labeled_node_match,
)
from query_filters import (
    DEFAULT_QUERY_FILTERS,
    filters as _filters,
    limit as _limit,
)
from wire import (
    HARBORS_PREVALENCE_PROPERTIES,
    NODE_LABELS,
    field as _field,
    numeric_id as _numeric_id,
    to_graph_data,
    wire_node as _wire_node,
    wire_relationship as _wire_relationship,
)


SEARCH_RANKING_POOL = 2000


def search_amr_entities(
    connection: Any,
    term: str,
    filters: Mapping[str, Any] | None = None,
    limit: int = 40,
    *,
    priorityOnly: bool | None = None,
    minPrevalence: float | None = None,
    includeStrictVariants: bool | None = None,
) -> QueryResult:
    """Search pathogen, gene, drug-class, and mechanism names in pathways."""
    params = _filters(filters, priorityOnly, minPrevalence, includeStrictVariants)
    limit = _limit(limit)
    params.update({"term": term, "limit": limit, "rankingPool": SEARCH_RANKING_POOL})
    active = ACTIVE_PREVALENCE.format(rel="r1")
    execution = _execute_readonly(
        connection,
        f"""
        {PATHWAY_MATCH}
        WHERE ($priorityOnly = false OR p.isPriority = true)
          AND ({active}) >= $minPrevalence
          AND (toLower(p.name) CONTAINS toLower($term)
               OR toLower(g.name) CONTAINS toLower($term)
               OR toLower(d.name) CONTAINS toLower($term)
               OR EXISTS {{
                 MATCH (g)-[:USES_MECHANISM]->(searchMechanism:Mechanism)
                 WHERE toLower(searchMechanism.name) CONTAINS toLower($term)
               }})
        WITH DISTINCT p, r1, g, r2, d
        LIMIT $rankingPool
        WITH p, r1, g, r2, d
        {PATHWAY_ORDER}
        LIMIT $limit
        OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)
        RETURN p, r1 AS h, g, r2 AS c, d, u, m
        """,
        params,
    )
    pathway_keys = {
        (_prop(row["p"], "id"), _prop(row["g"], "id"), _prop(row["d"], "id"))
        for row in execution.rows
    }
    truncated = execution.truncated or (limit > 0 and len(pathway_keys) == limit)
    return QueryResult(
        markdown=_pathway_markdown(
            execution.rows,
            params,
            heading=f"AMR pathways matching **{_md(term)}**",
            empty=f"No AMR entities or pathways matched **{_md(term)}**.",
            truncated=truncated,
        ),
        graph=to_graph_data(execution.rows),
        truncated=truncated,
        elapsed_ms=execution.elapsed_ms,
    )


def get_resistance_pathway(
    connection: Any,
    pathogen: str | None = None,
    gene: str | None = None,
    drugClass: str | None = None,
    plasmid_only: bool = False,
    filters: Mapping[str, Any] | None = None,
    limit: int = 40,
    *,
    priorityOnly: bool | None = None,
    minPrevalence: float | None = None,
    includeStrictVariants: bool | None = None,
) -> QueryResult:
    """Return ranked strict pathways, expanding mechanisms only after limiting."""
    params = _filters(filters, priorityOnly, minPrevalence, includeStrictVariants)
    limit = _limit(limit)
    if not isinstance(plasmid_only, bool):
        raise ValueError("plasmid_only must be a boolean")
    params.update(
        {"pathogen": pathogen, "gene": gene, "drugClass": drugClass, "limit": limit}
    )
    active = ACTIVE_PREVALENCE.format(rel="h")
    active_plasmid = ACTIVE_PLASMID_PREVALENCE.format(rel="h")
    plasmid_clause = f"AND ({active_plasmid}) > 0" if plasmid_only else ""
    execution = _execute_readonly(
        connection,
        f"""
        MATCH (p:Pathogen)-[h:HARBORS]->(g:ResistanceGene)-[c:CONFERS_RESISTANCE_TO]->(d:DrugClass)
        WHERE ($priorityOnly = false OR p.isPriority = true)
          AND ({active}) >= $minPrevalence
          AND ($pathogen IS NULL OR p.id = $pathogen
               OR toLower(p.name) CONTAINS toLower($pathogen))
          AND ($gene IS NULL OR g.id = $gene
               OR toLower(g.name) CONTAINS toLower($gene))
          AND ($drugClass IS NULL OR d.id = $drugClass
               OR toLower(d.name) CONTAINS toLower($drugClass))
          {plasmid_clause}
        WITH DISTINCT p, h, g, c, d
        ORDER BY ({active}) DESC, g.name ASC, g.id ASC
        LIMIT $limit
        OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)
        RETURN p, h, g, c, d, u, m,
               p.id AS pathwayPathogenId,
               g.id AS pathwayGeneId,
               d.id AS pathwayDrugClassId
        """,
        params,
    )
    pathway_keys = {
        (row["pathwayPathogenId"], row["pathwayGeneId"], row["pathwayDrugClassId"])
        for row in execution.rows
    }
    truncated = execution.truncated or (limit > 0 and len(pathway_keys) == limit)
    selectors = [
        f"pathogen={value}" for value in (pathogen,) if value is not None
    ] + [f"gene={value}" for value in (gene,) if value is not None] + [
        f"drugClass={value}" for value in (drugClass,) if value is not None
    ]
    return QueryResult(
        markdown=_pathway_markdown(
            execution.rows,
            params,
            heading="Resistance pathways",
            empty="No resistance pathways matched.",
            selectors=selectors,
            plasmid_only=plasmid_only,
            truncated=truncated,
        ),
        graph=to_graph_data(execution.rows),
        truncated=truncated,
        elapsed_ms=execution.elapsed_ms,
    )


def expand_node_neighbors(
    connection: Any,
    node_id: str,
    label: str,
    filters: Mapping[str, Any] | None = None,
    limit: int = 25,
    *,
    priorityOnly: bool | None = None,
    minPrevalence: float | None = None,
    includeStrictVariants: bool | None = None,
) -> QueryResult:
    """Mirror the app's direct vs. gene-hub ranked one-hop neighborhood split."""
    if label not in NODE_LABELS:
        raise ValueError(f"Unsupported node label: {label}")
    params = _filters(filters, priorityOnly, minPrevalence, includeStrictVariants)
    limit = _limit(limit)
    params.update({"id": node_id, "limit": limit})
    cypher = (
        _direct_neighborhood_query(label)
        if label in ("Pathogen", "ResistanceGene")
        else _gene_hub_neighborhood_query(label)
    )
    execution = _execute_readonly(connection, cypher, params)
    graph = to_graph_data(execution.rows)
    truncated = execution.truncated or (limit > 0 and len(execution.rows) == limit)
    return QueryResult(
        markdown=_neighborhood_markdown(graph, node_id, label, params, truncated),
        graph=graph,
        truncated=truncated,
        elapsed_ms=execution.elapsed_ms,
    )


# Inspector detail/prevalence queries live in their own module; re-export them
# so existing callers can keep importing from ``queries``.
from node_queries import (  # noqa: E402
    get_node_details,
    get_prevalence_breakdown,
)


__all__ = [
    "DEFAULT_QUERY_FILTERS",
    "HARBORS_PREVALENCE_PROPERTIES",
    "NODE_LABELS",
    "PATHWAY_MATCH",
    "PREVALENCE_CAVEAT",
    "READONLY_ROW_CAP",
    "Execution",
    "QueryResult",
    "ReadOnlyQueryError",
    "connect_readonly",
    "expand_node_neighbors",
    "get_node_details",
    "get_prevalence_breakdown",
    "get_resistance_pathway",
    "run_readonly_cypher",
    "search_amr_entities",
    "to_graph_data",
]
