"""Shared Cypher expression and neighborhood query builders for the MCP layer.

These fragments mirror the frontend's active-prevalence semantics: the
``strictVariant`` criteria are selected only when ``includeStrictVariants`` is
true, otherwise ``perfect`` criteria are used. Null values are preserved and
never coerced to zero.
"""

from __future__ import annotations

from wire import NODE_LABELS


PATHWAY_MATCH = (
    "MATCH (p:Pathogen)-[r1:HARBORS]->(g:ResistanceGene)"
    "-[r2:CONFERS_RESISTANCE_TO]->(d:DrugClass)"
)
ACTIVE_PREVALENCE = (
    "CASE WHEN $includeStrictVariants THEN {rel}.strictVariantPct "
    "ELSE {rel}.perfectPct END"
)
ACTIVE_PLASMID_PREVALENCE = (
    "CASE WHEN $includeStrictVariants THEN {rel}.strictVariantPlasmidPct "
    "ELSE {rel}.perfectPlasmidPct END"
)
HARBORS_PATHOGEN = "CASE WHEN n:Pathogen THEN n ELSE m END"
PATHWAY_ORDER = (
    "ORDER BY ("
    + ACTIVE_PREVALENCE.format(rel="r1")
    + ") DESC, p.name ASC, g.name ASC, d.name ASC"
)


def labeled_node_match(label: str) -> str:
    """Return the anchored node match used by detail and prevalence queries."""
    if label not in NODE_LABELS:
        raise ValueError(f"Unsupported node label: {label}")
    return f"MATCH (n:{label} {{id: $id}})"


def direct_neighborhood_query(label: str) -> str:
    """Cypher for direct one-hop expansion of a pathogen or resistance gene."""
    active = ACTIVE_PREVALENCE.format(rel="r")
    return f"""
        MATCH (n:{label} {{id: $id}})-[r]-(m)
        WITH n, r, m, {HARBORS_PATHOGEN} AS p
        WHERE type(r) <> 'HARBORS'
           OR (($priorityOnly = false OR p.isPriority = true)
               AND ({active}) >= $minPrevalence)
        RETURN n, r, m
        ORDER BY CASE WHEN type(r) = 'HARBORS' THEN 1 ELSE 0 END ASC,
                 ({active}) DESC,
                 m.name ASC
        LIMIT $limit
    """


def gene_hub_neighborhood_query(label: str) -> str:
    """Cypher for ranked gene-hub expansion of a drug class or mechanism."""
    active = ACTIVE_PREVALENCE.format(rel="h")
    return f"""
        MATCH (n:{label} {{id: $id}})<-[r]-(m:ResistanceGene)<-[h:HARBORS]-(p:Pathogen)
        WHERE ($priorityOnly = false OR p.isPriority = true)
          AND ({active}) >= $minPrevalence
        WITH n, r, m, count(DISTINCT p) AS pathogenCount,
             max({active}) AS topPrevalence
        ORDER BY pathogenCount DESC, topPrevalence DESC, m.name ASC
        LIMIT $limit
        RETURN n, r, m
    """
