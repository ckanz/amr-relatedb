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


def direct_neighborhood_query(label: str, *, unlimited: bool = False) -> str:
    """Cypher for direct one-hop expansion of a pathogen or resistance gene.

    ``unlimited`` omits the ``LIMIT`` clause so the widget can request the
    uncapped neighborhood, matching the app's Max-tier explorer expansions.
    """
    active = ACTIVE_PREVALENCE.format(rel="r")
    limit_clause = "" if unlimited else "LIMIT $limit"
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
        {limit_clause}
    """


def gene_hub_neighborhood_query(label: str, *, unlimited: bool = False) -> str:
    """Cypher for ranked gene-hub expansion of a drug class or mechanism.

    ``unlimited`` omits the ``LIMIT`` clause for uncapped widget expansions.
    """
    active = ACTIVE_PREVALENCE.format(rel="h")
    limit_clause = "" if unlimited else "LIMIT $limit"
    return f"""
        MATCH (n:{label} {{id: $id}})<-[r]-(m:ResistanceGene)<-[h:HARBORS]-(p:Pathogen)
        WHERE ($priorityOnly = false OR p.isPriority = true)
          AND ({active}) >= $minPrevalence
        WITH n, r, m, count(DISTINCT p) AS pathogenCount,
             max({active}) AS topPrevalence
        ORDER BY pathogenCount DESC, topPrevalence DESC, m.name ASC
        {limit_clause}
        RETURN n, r, m
    """


def pathogen_lookup_query() -> str:
    """Cypher resolving one selector to the best-matching pathogen.

    Exact ID wins, then an exact case-insensitive name, then a name substring;
    ties prefer priority pathogens and then alphabetical order.
    """
    return """
        MATCH (p:Pathogen)
        WHERE p.id = $selector
           OR toLower(p.name) CONTAINS toLower($selector)
        RETURN p
        ORDER BY CASE WHEN p.id = $selector THEN 0
                      WHEN toLower(p.name) = toLower($selector) THEN 1
                      ELSE 2 END ASC,
                 CASE WHEN p.isPriority = true THEN 0 ELSE 1 END ASC,
                 p.name ASC,
                 p.id ASC
        LIMIT 1
    """


def _harbors_filter(plasmid_only: bool) -> str:
    active = ACTIVE_PREVALENCE.format(rel="h")
    active_plasmid = ACTIVE_PLASMID_PREVALENCE.format(rel="h")
    plasmid_clause = f"AND ({active_plasmid}) > 0" if plasmid_only else ""
    return (
        "($priorityOnly = false OR p.isPriority = true) "
        f"AND ({active}) >= $minPrevalence {plasmid_clause}"
    )


def pathogen_top_genes_query(plasmid_only: bool) -> str:
    """Cypher for one pathogen's top-ranked HARBORS genes (mirrors US-002 focus)."""
    active = ACTIVE_PREVALENCE.format(rel="h")
    return f"""
        MATCH (p:Pathogen {{id: $pathogenId}})-[h:HARBORS]->(g:ResistanceGene)
        WHERE {_harbors_filter(plasmid_only)}
        WITH p, h, g
        ORDER BY ({active}) DESC, g.name ASC, g.id ASC
        LIMIT $limit
        RETURN p, h, g
    """


def pathogen_bridges_query(plasmid_only: bool) -> str:
    """Cypher for every HARBORS edge from a selected pathogen to a returned gene.

    Guarantees shared genes show all bridges among the compared pathogens even
    when the gene ranks far lower for one of them.
    """
    return f"""
        MATCH (p:Pathogen)-[h:HARBORS]->(g:ResistanceGene)
        WHERE p.id IN $pathogenIds AND g.id IN $geneIds
          AND {_harbors_filter(plasmid_only)}
        RETURN p, h, g
        ORDER BY p.name ASC, g.name ASC, g.id ASC
    """


def gene_drug_classes_query() -> str:
    """Cypher attaching drug classes to already-limited genes."""
    return """
        MATCH (g:ResistanceGene)-[c:CONFERS_RESISTANCE_TO]->(d:DrugClass)
        WHERE g.id IN $geneIds
        RETURN g, c, d
        ORDER BY g.name ASC, d.name ASC
    """


def gene_mechanisms_query() -> str:
    """Cypher attaching mechanisms to already-limited genes."""
    return """
        MATCH (g:ResistanceGene)-[u:USES_MECHANISM]->(m:Mechanism)
        WHERE g.id IN $geneIds
        RETURN g, u, m
        ORDER BY g.name ASC, m.name ASC
    """
