"""Read-only AMR Cypher queries and shared domain helpers.

The Cypher in this module is a deliberate hand-mirror of:
- ``frontend/src/db/queries.ts`` (search and direct/gene-hub neighborhoods)
- ``frontend/src/db/browseQueries.ts`` (strict resistance pathways)
- ``frontend/src/db/pathogenQueries.ts`` (pathogen focus and multi-pathogen comparison)
- ``frontend/src/db/filters.ts`` (active prevalence and plasmid semantics)
- ``frontend/src/db/queryLimits.ts`` (browser budget concepts only)

MCP tool limits are independent of the browser's ``maxNodes`` tiers. In
particular, the app-only ``expand_node`` tool defaults to the uncapped
neighborhood (``limit=None``), matching the app explorer's Max tier, while
this module's query default remains a 25-row cap for direct callers.

Read-only lexing/execution lives in :mod:`cypher_guard`, graph normalization in
:mod:`wire`, Markdown/citation formatting in :mod:`formatting`, Cypher fragments
in :mod:`query_builders`, and Inspector snapshots in :mod:`node_queries`. The
public names below are re-exported for existing callers and tests.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from mcp.server.mcpserver.exceptions import ToolError

from cypher_guard import (
    READONLY_ROW_CAP,
    Execution,
    ReadOnlyQueryError,
    QueryResult,
    _execute_readonly as _execute_readonly,
    connect_readonly,
    run_readonly_cypher,
)
from formatting import (
    PREVALENCE_CAVEAT,
    compare_markdown as _compare_markdown,
    gene_link as _gene_link,
    neighborhood_markdown as _neighborhood_markdown,
    pathway_markdown as _pathway_markdown,
)
from markdown import md as _md
from markdown import prop as _prop
from query_builders import (
    ACTIVE_PLASMID_PREVALENCE,
    ACTIVE_PREVALENCE,
    PATHWAY_MATCH,
    PATHWAY_ORDER,
    direct_neighborhood_query as _direct_neighborhood_query,
    gene_drug_classes_query as _gene_drug_classes_query,
    gene_hub_neighborhood_query as _gene_hub_neighborhood_query,
    gene_mechanisms_query as _gene_mechanisms_query,
    pathogen_bridges_query as _pathogen_bridges_query,
    pathogen_lookup_query as _pathogen_lookup_query,
    pathogen_top_genes_query as _pathogen_top_genes_query,
)
from query_filters import (
    DEFAULT_QUERY_FILTERS,
    filters as _filters,
    limit as _limit,
)
from wire import (
    HARBORS_PREVALENCE_PROPERTIES,
    NODE_LABELS,
    to_graph_data,
)


SEARCH_RANKING_POOL = 2000
MAX_GENES_PER_PATHOGEN = 50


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


def compare_pathogens_graph(
    connection: Any,
    pathogens: Sequence[str],
    plasmid_only: bool = False,
    limit_per_pathogen: int = 20,
    filters: Mapping[str, Any] | None = None,
    *,
    priorityOnly: bool | None = None,
    minPrevalence: float | None = None,
    includeStrictVariants: bool | None = None,
) -> QueryResult:
    """Compare any number of pathogens by their top HARBORS genes and shared bridges.

    Each selector (exact ID, exact case-insensitive name, else best name
    match) resolves to one pathogen that is always kept in the graph. Each
    pathogen contributes its top ``limit_per_pathogen`` genes by active
    prevalence; every HARBORS edge from another selected pathogen to a returned
    gene is then added, and drug classes and mechanisms are attached only after
    the genes are limited.
    """
    selectors = _selectors(pathogens)
    params = _filters(filters, priorityOnly, minPrevalence, includeStrictVariants)
    if not isinstance(plasmid_only, bool):
        raise ValueError("plasmid_only must be a boolean")
    if (
        isinstance(limit_per_pathogen, bool)
        or not isinstance(limit_per_pathogen, int)
        or not 1 <= limit_per_pathogen <= MAX_GENES_PER_PATHOGEN
    ):
        raise ValueError(
            f"limit_per_pathogen must be an integer from 1 to {MAX_GENES_PER_PATHOGEN}"
        )

    elapsed_ms = 0.0
    resolved: list[Any] = []
    for selector in selectors:
        execution = _execute_readonly(
            connection, _pathogen_lookup_query(), {**params, "selector": selector}
        )
        elapsed_ms += execution.elapsed_ms
        if not execution.rows:
            raise ToolError(
                f"Unknown pathogen {selector!r}. Use search_amr_graph to find a "
                "valid pathogen name or ID, or change the selector."
            )
        pathogen = execution.rows[0]["p"]
        if all(_prop(pathogen, "id") != _prop(known, "id") for known in resolved):
            resolved.append(pathogen)
    pathogen_ids = [_prop(pathogen, "id") for pathogen in resolved]

    # Fetch one extra row per pathogen so truncation is exact, not a guess.
    harbors_rows: dict[tuple[str, str], Any] = {}
    gene_ids: list[str] = []
    truncated = False
    for pathogen_id in pathogen_ids:
        execution = _execute_readonly(
            connection,
            _pathogen_top_genes_query(plasmid_only),
            {**params, "pathogenId": pathogen_id, "limit": limit_per_pathogen + 1},
        )
        elapsed_ms += execution.elapsed_ms
        rows = execution.rows
        if len(rows) > limit_per_pathogen:
            truncated = True
            rows = rows[:limit_per_pathogen]
        for row in rows:
            gene_id = _prop(row["g"], "id")
            harbors_rows[(pathogen_id, gene_id)] = row
            if gene_id not in gene_ids:
                gene_ids.append(gene_id)

    drug_classes: dict[str, list[str]] = {}
    attachments: list[Any] = []
    if gene_ids:
        if len(pathogen_ids) > 1:
            execution = _execute_readonly(
                connection,
                _pathogen_bridges_query(plasmid_only),
                {**params, "pathogenIds": pathogen_ids, "geneIds": gene_ids},
            )
            elapsed_ms += execution.elapsed_ms
            truncated = truncated or execution.truncated
            for row in execution.rows:
                key = (_prop(row["p"], "id"), _prop(row["g"], "id"))
                harbors_rows.setdefault(key, row)
        for query in (_gene_drug_classes_query(), _gene_mechanisms_query()):
            execution = _execute_readonly(connection, query, {"geneIds": gene_ids})
            elapsed_ms += execution.elapsed_ms
            truncated = truncated or execution.truncated
            attachments.extend(execution.rows)
        for row in attachments:
            if "d" in row:
                drug_classes.setdefault(_prop(row["g"], "id"), []).append(
                    _prop(row["d"], "name")
                )

    graph = to_graph_data(
        [{"p": pathogen} for pathogen in resolved]
        + list(harbors_rows.values())
        + attachments
    )
    return QueryResult(
        markdown=_compare_markdown(
            resolved,
            list(harbors_rows.values()),
            drug_classes,
            params,
            plasmid_only=plasmid_only,
            limit_per_pathogen=limit_per_pathogen,
            truncated=truncated,
        ),
        graph=graph,
        truncated=truncated,
        elapsed_ms=elapsed_ms,
    )


def _selectors(pathogens: Sequence[str]) -> list[str]:
    if isinstance(pathogens, (str, bytes)) or not isinstance(pathogens, Sequence):
        raise ValueError("pathogens must be a list of pathogen names or IDs")
    selectors = []
    for value in pathogens:
        if not isinstance(value, str) or not value.strip():
            raise ValueError("pathogens must contain only non-empty names or IDs")
        selectors.append(value.strip())
    if not selectors:
        raise ValueError(
            "Supply at least 1 pathogen. Use search_amr_graph to find valid names or IDs."
        )
    return selectors


def expand_node_neighbors(
    connection: Any,
    node_id: str,
    label: str,
    filters: Mapping[str, Any] | None = None,
    limit: int | None = 25,
    *,
    priorityOnly: bool | None = None,
    minPrevalence: float | None = None,
    includeStrictVariants: bool | None = None,
) -> QueryResult:
    """Mirror the app's direct vs. gene-hub ranked one-hop neighborhood split.

    ``limit=None`` requests the uncapped neighborhood (no ``LIMIT`` clause),
    matching the app explorer's Max tier; an integer limit keeps the row cap.
    """
    if label not in NODE_LABELS:
        raise ValueError(f"Unsupported node label: {label}")
    params = _filters(filters, priorityOnly, minPrevalence, includeStrictVariants)
    params.update({"id": node_id})
    if limit is None:
        unlimited = True
    else:
        limit = _limit(limit)
        params["limit"] = limit
        unlimited = False
    cypher = (
        _direct_neighborhood_query(label, unlimited=unlimited)
        if label in ("Pathogen", "ResistanceGene")
        else _gene_hub_neighborhood_query(label, unlimited=unlimited)
    )
    execution = _execute_readonly(connection, cypher, params)
    graph = to_graph_data(execution.rows)
    truncated = execution.truncated or (
        not unlimited and limit > 0 and len(execution.rows) == limit
    )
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
    "compare_pathogens_graph",
    "connect_readonly",
    "expand_node_neighbors",
    "get_node_details",
    "get_prevalence_breakdown",
    "get_resistance_pathway",
    "run_readonly_cypher",
    "search_amr_entities",
    "to_graph_data",
]
