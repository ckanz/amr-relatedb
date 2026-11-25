"""Read-only AMR Cypher queries, graph normalization, and Markdown citations.

The Cypher in this module is a deliberate hand-mirror of:
- ``frontend/src/db/queries.ts`` (search and direct/gene-hub neighborhoods)
- ``frontend/src/db/browseQueries.ts`` (strict resistance pathways)
- ``frontend/src/db/filters.ts`` (active prevalence and plasmid semantics)
- ``frontend/src/db/queryLimits.ts`` (browser budget concepts only)

MCP tool limits are independent of the browser's ``maxNodes`` tiers. In
particular, neighborhood expansion defaults to 25 rather than a browser tier.
"""

from __future__ import annotations

import json
import re
import time
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


DEFAULT_QUERY_FILTERS = {
    "priorityOnly": True,
    "minPrevalence": 0.25,
    "includeStrictVariants": False,
}
NODE_LABELS = frozenset({"Pathogen", "ResistanceGene", "DrugClass", "Mechanism"})
SEARCH_RANKING_POOL = 2000
READONLY_ROW_CAP = 1000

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
PREVALENCE_CAVEAT = (
    "Prevalence caveat: `perfectPct` and `strictVariantPct` are distinct CARD "
    "criteria. Active percentages use `strictVariantPct` only when "
    "`includeStrictVariants=true`; otherwise they use `perfectPct`. Missing "
    "values remain null and are shown as —."
)
ARO_ACCESSION = re.compile(r"ARO:([0-9]+)$")
HARBORS_PREVALENCE_PROPERTIES = tuple(
    f"{criterion}{suffix}"
    for criterion in ("perfect", "strictVariant")
    for suffix in (
        "Pct",
        "Source",
        "ChromosomePct",
        "PlasmidPct",
        "WgsPct",
        "GenomicIslandPct",
    )
)
FORBIDDEN_KEYWORDS = frozenset(
    {
        "CREATE",
        "MERGE",
        "DELETE",
        "DETACH",
        "SET",
        "REMOVE",
        "DROP",
        "FOREACH",
        "CALL",
        "ALTER",
        "INDEX",
        "CONSTRAINT",
    }
)


class ReadOnlyQueryError(ValueError):
    """Raised when a query is not a single, lexically read-only statement."""


@dataclass(slots=True)
class QueryResult:
    """Shared text/widget result; prevalence values are never null-coerced."""

    markdown: str
    graph: dict[str, list[dict[str, Any]]]
    node_details: dict[str, Any] = field(default_factory=dict)
    prevalence: dict[str, Any] = field(default_factory=dict)
    truncated: bool = False
    elapsed_ms: float = 0.0


@dataclass(slots=True)
class _Execution:
    rows: list[Any]
    columns: list[str]
    truncated: bool
    elapsed_ms: float


def connect_readonly(db_path: str | Path):
    """Open a persistent Relate store with its native read-only protection."""
    import relate

    connection = relate.connect(str(db_path), read_only=True)
    # Relate does not expose its mode publicly; mark connections opened here so
    # query execution can distinguish them from arbitrary writable connections.
    connection._amr_read_only = True
    return connection


def _field(value: Any, name: str, default: Any = None) -> Any:
    # Native Relate values expose properties through Mapping, but their internal
    # numeric id/type/endpoints live on attributes. Attributes must win.
    if not isinstance(value, Mapping) and hasattr(value, name):
        return getattr(value, name)
    if isinstance(value, Mapping) and name in value:
        return value[name]
    if hasattr(value, name):
        return getattr(value, name)
    return default


def _numeric_id(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _wire_node(value: Any) -> dict[str, Any] | None:
    kind = _field(value, "kind")
    labels = _field(value, "labels")
    properties = _field(value, "properties")
    internal_id = _field(value, "id")
    if kind not in (None, "node") or not _numeric_id(internal_id):
        return None
    if not isinstance(labels, (list, tuple)) or not all(
        isinstance(label, str) for label in labels
    ):
        return None
    if not isinstance(properties, Mapping):
        return None
    return {
        "id": internal_id,
        "kind": "node",
        "labels": list(labels),
        "properties": dict(properties),
    }


def _wire_relationship(value: Any) -> dict[str, Any] | None:
    kind = _field(value, "kind")
    internal_id = _field(value, "id")
    start_node = _field(value, "start_node")
    end_node = _field(value, "end_node")
    properties = _field(value, "properties")
    relationship_type = _field(value, "type")
    if kind not in (None, "relationship") or not _numeric_id(internal_id):
        return None
    if not _numeric_id(start_node) or not _numeric_id(end_node):
        return None
    if not isinstance(properties, Mapping):
        return None
    if relationship_type is not None and not isinstance(relationship_type, str):
        return None
    normalized_properties = dict(properties)
    if relationship_type == "HARBORS":
        # Native Relate omits properties assigned null. Restore the complete
        # prevalence contract for native and wire mappings without coercion.
        for name in HARBORS_PREVALENCE_PROPERTIES:
            normalized_properties.setdefault(name, None)
    return {
        "id": internal_id,
        "kind": "relationship",
        "type": relationship_type,
        "start_node": start_node,
        "end_node": end_node,
        "properties": normalized_properties,
    }


def to_graph_data(rows: Iterable[Any]) -> dict[str, list[dict[str, Any]]]:
    """Normalize native/wire Relate entities into the frontend graph contract.

    Unknown labels, malformed entities, and relationships whose endpoints are
    absent from the normalized node set are deliberately dropped.
    """

    wire_nodes: list[dict[str, Any]] = []
    wire_relationships: list[dict[str, Any]] = []
    visited: set[int] = set()

    def collect(value: Any) -> None:
        if isinstance(value, (str, bytes, int, float, bool)) or value is None:
            return
        identity = id(value)
        if identity in visited:
            return
        visited.add(identity)

        node = _wire_node(value)
        if node is not None:
            wire_nodes.append(node)
            return
        relationship = _wire_relationship(value)
        if relationship is not None:
            wire_relationships.append(relationship)
            return
        if isinstance(value, Mapping):
            for nested in value.values():
                collect(nested)
        elif isinstance(value, Iterable):
            for nested in value:
                collect(nested)
        else:
            # Native relate.Path is neither a Mapping nor an Iterable.
            path_nodes = _field(value, "nodes")
            path_relationships = _field(value, "relationships")
            if isinstance(path_nodes, Iterable) and isinstance(
                path_relationships, Iterable
            ):
                for nested in (*path_nodes, *path_relationships):
                    collect(nested)

    for row in rows:
        collect(row)

    nodes: dict[str, dict[str, Any]] = {}
    domain_ids: dict[int | float, str] = {}
    for wire_node in wire_nodes:
        properties = wire_node["properties"]
        domain_id = properties.get("id")
        label = next(
            (candidate for candidate in wire_node["labels"] if candidate in NODE_LABELS),
            None,
        )
        if not isinstance(domain_id, str) or label is None:
            continue
        domain_ids[wire_node["id"]] = domain_id
        if domain_id not in nodes:
            nodes[domain_id] = {
                "id": domain_id,
                "label": label,
                "properties": properties,
            }

    relationships: dict[str, dict[str, Any]] = {}
    for wire_relationship in wire_relationships:
        source = domain_ids.get(wire_relationship["start_node"])
        target = domain_ids.get(wire_relationship["end_node"])
        relationship_type = wire_relationship["type"]
        if source is None or target is None or relationship_type is None:
            continue
        relationship_id = f"{source}|{relationship_type}|{target}"
        if relationship_id not in relationships:
            relationships[relationship_id] = {
                "id": relationship_id,
                "from": source,
                "to": target,
                "type": relationship_type,
                "properties": wire_relationship["properties"],
            }

    return {"nodes": list(nodes.values()), "rels": list(relationships.values())}


def _lex_readonly(cypher: str) -> str:
    """Return code with strings/comments blanked, rejecting unsafe statements."""
    if not isinstance(cypher, str):
        raise ReadOnlyQueryError("Cypher must be a string.")

    chars = list(cypher)
    cleaned = list(cypher)
    semicolons: list[int] = []
    index = 0
    state = "code"
    quote = ""

    def blank(position: int) -> None:
        if cleaned[position] not in "\r\n":
            cleaned[position] = " "

    while index < len(chars):
        char = chars[index]
        following = chars[index + 1] if index + 1 < len(chars) else ""
        if state == "code":
            if char in ("'", '"', "`"):
                state = "quoted"
                quote = char
                blank(index)
            elif char == "/" and following == "/":
                state = "line_comment"
                blank(index)
                blank(index + 1)
                index += 1
            elif char == "/" and following == "*":
                state = "block_comment"
                blank(index)
                blank(index + 1)
                index += 1
            elif char == ";":
                semicolons.append(index)
        elif state == "quoted":
            blank(index)
            if char == "\\" and quote != "`" and following:
                blank(index + 1)
                index += 1
            elif char == quote:
                if following == quote:
                    blank(index + 1)
                    index += 1
                else:
                    state = "code"
        elif state == "line_comment":
            blank(index)
            if char in "\r\n":
                state = "code"
        elif state == "block_comment":
            blank(index)
            if char == "*" and following == "/":
                blank(index + 1)
                index += 1
                state = "code"
        index += 1

    if state in ("quoted", "block_comment"):
        raise ReadOnlyQueryError("Cypher contains an unterminated string or comment.")

    code = "".join(cleaned)
    if not code.strip():
        raise ReadOnlyQueryError("Cypher must contain one read-only statement.")
    if semicolons:
        if len(semicolons) > 1 or code[semicolons[0] + 1 :].strip():
            raise ReadOnlyQueryError("Multiple Cypher statements are not allowed.")

    tokens = re.findall(r"[A-Za-z_][A-Za-z_0-9]*", code.upper())
    for token in tokens:
        if token in FORBIDDEN_KEYWORDS:
            raise ReadOnlyQueryError(f"Read-only Cypher forbids {token}.")
    for first, second in zip(tokens, tokens[1:]):
        if first == "LOAD" and second == "CSV":
            raise ReadOnlyQueryError("Read-only Cypher forbids LOAD CSV.")
    return code


def _execute_readonly(
    connection: Any,
    cypher: str,
    params: Mapping[str, Any] | None = None,
    *,
    row_cap: int | None = None,
) -> _Execution:
    _lex_readonly(cypher)

    def execute(open_connection: Any) -> _Execution:
        started = time.perf_counter()
        cursor = open_connection.execute(cypher, dict(params or {}))
        fetched = (
            cursor.fetchall()
            if row_cap is None
            else cursor.fetchmany(row_cap + 1)
        )
        elapsed_ms = (time.perf_counter() - started) * 1000
        return _Execution(
            rows=fetched if row_cap is None else fetched[:row_cap],
            columns=list(cursor.columns),
            truncated=row_cap is not None and len(fetched) > row_cap,
            elapsed_ms=elapsed_ms,
        )

    if isinstance(connection, (str, Path)):
        with connect_readonly(connection) as open_connection:
            return execute(open_connection)
    if getattr(connection, "_amr_read_only", False):
        return execute(connection)

    # A caller may supply a native connection directly, including a writable
    # one. Reopen its persistent store read-only instead of trusting its mode.
    database = getattr(connection, "_database", None)
    if isinstance(database, str) and database != ":memory:":
        with connect_readonly(database) as open_connection:
            return execute(open_connection)
    raise ReadOnlyQueryError(
        "Supply a persistent database path or a connection from connect_readonly()."
    )


def _filters(
    filters: Mapping[str, Any] | None,
    priorityOnly: bool | None,
    minPrevalence: float | None,
    includeStrictVariants: bool | None,
) -> dict[str, Any]:
    values = dict(DEFAULT_QUERY_FILTERS)
    if filters is not None:
        unknown = set(filters) - set(values)
        if unknown:
            raise ValueError(f"Unsupported MCP query filters: {', '.join(sorted(unknown))}")
        values.update(filters)
    overrides = {
        "priorityOnly": priorityOnly,
        "minPrevalence": minPrevalence,
        "includeStrictVariants": includeStrictVariants,
    }
    values.update({key: value for key, value in overrides.items() if value is not None})
    if not isinstance(values["priorityOnly"], bool):
        raise ValueError("priorityOnly must be a boolean")
    if not isinstance(values["includeStrictVariants"], bool):
        raise ValueError("includeStrictVariants must be a boolean")
    prevalence = values["minPrevalence"]
    if isinstance(prevalence, bool) or not isinstance(prevalence, (int, float)):
        raise ValueError("minPrevalence must be a number in stored percent units")
    return values


def _limit(limit: int) -> int:
    if isinstance(limit, bool) or not isinstance(limit, int) or limit < 0:
        raise ValueError("limit must be a non-negative integer")
    return limit


def _prop(entity: Any, name: str) -> Any:
    properties = _field(entity, "properties", {})
    return properties.get(name) if isinstance(properties, Mapping) else None


def _md(value: Any) -> str:
    if value is None:
        return "—"
    return str(value).replace("|", "\\|").replace("\r", " ").replace("\n", " ")


def _percentage(value: Any) -> str:
    return "—" if value is None else f"{_md(value)}%"


def _gene_link(gene: Any) -> str:
    name = _md(_prop(gene, "name") or _prop(gene, "id"))
    accession = _prop(gene, "aroAccession")
    match = ARO_ACCESSION.fullmatch(accession) if isinstance(accession, str) else None
    if match is None:
        return name
    return f"[{name}](https://card.mcmaster.ca/aro/{match.group(1)})"


def _filter_summary(filters: Mapping[str, Any], plasmid_only: bool | None = None) -> str:
    parts = [
        f"priorityOnly={json.dumps(filters['priorityOnly'])}",
        f"minPrevalence={filters['minPrevalence']}",
        f"includeStrictVariants={json.dumps(filters['includeStrictVariants'])}",
    ]
    if plasmid_only is not None:
        parts.append(f"plasmidOnly={json.dumps(plasmid_only)}")
    return ", ".join(parts)


def _pathway_markdown(
    rows: list[Any],
    filters: Mapping[str, Any],
    *,
    heading: str,
    empty: str,
    selectors: Iterable[str] = (),
    plasmid_only: bool | None = None,
    truncated: bool = False,
) -> str:
    filter_text = _filter_summary(filters, plasmid_only)
    selector_text = ", ".join(selector for selector in selectors if selector)
    applied = filter_text + (f"; selectors: {selector_text}" if selector_text else "")
    if not rows:
        return f"{empty}\n\nFilters applied: {applied}.\n\n{PREVALENCE_CAVEAT}"

    prefix = "strictVariant" if filters["includeStrictVariants"] else "perfect"
    lines = [
        heading,
        "",
        f"Filters applied: {applied}.",
        "",
        "| Pathogen | Gene | Drug class | Active prevalence | Plasmid % | Chromosome % | WGS % | Genomic island % | Source |",
        "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ]
    seen: set[tuple[Any, Any, Any]] = set()
    for row in rows:
        pathogen, gene, drug, harbors = row["p"], row["g"], row["d"], row["h"]
        key = (_prop(pathogen, "id"), _prop(gene, "id"), _prop(drug, "id"))
        if key in seen:
            continue
        seen.add(key)
        lines.append(
            "| "
            + " | ".join(
                (
                    _md(_prop(pathogen, "name")),
                    _gene_link(gene),
                    _md(_prop(drug, "name")),
                    _percentage(_prop(harbors, f"{prefix}Pct")),
                    _percentage(_prop(harbors, f"{prefix}PlasmidPct")),
                    _percentage(_prop(harbors, f"{prefix}ChromosomePct")),
                    _percentage(_prop(harbors, f"{prefix}WgsPct")),
                    _percentage(_prop(harbors, f"{prefix}GenomicIslandPct")),
                    _md(_prop(harbors, f"{prefix}Source")),
                )
            )
            + " |"
        )
    lines.extend(
        [
            "",
            f"Showing {len(seen)} distinct pathway(s)."
            + (" The result reached the requested limit and may be truncated." if truncated else ""),
            "",
            PREVALENCE_CAVEAT,
        ]
    )
    return "\n".join(lines)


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


def _direct_neighborhood_query(label: str) -> str:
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


def _gene_hub_neighborhood_query(label: str) -> str:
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


def _neighborhood_markdown(
    graph: dict[str, list[dict[str, Any]]],
    node_id: str,
    label: str,
    filters: Mapping[str, Any],
    truncated: bool,
) -> str:
    if not graph["nodes"]:
        return (
            f"No matching neighbors found for `{label}` `{_md(node_id)}`.\n\n"
            f"Filters applied: {_filter_summary(filters)}.\n\n{PREVALENCE_CAVEAT}"
        )
    lines = [
        f"Neighborhood for `{label}` `{_md(node_id)}`",
        "",
        f"Filters applied: {_filter_summary(filters)}.",
        "",
        "| Type | Name | ID |",
        "| --- | --- | --- |",
    ]
    for node in graph["nodes"]:
        name = (
            _gene_link(node)
            if node["label"] == "ResistanceGene"
            else _md(node["properties"].get("name"))
        )
        lines.append(f"| {node['label']} | {name} | {_md(node['id'])} |")
    lines.extend(
        [
            "",
            f"Returned {len(graph['nodes'])} node(s) and {len(graph['rels'])} relationship(s)."
            + (" The requested neighborhood limit was reached." if truncated else ""),
            "",
            PREVALENCE_CAVEAT,
        ]
    )
    return "\n".join(lines)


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


def _labeled_node_match(label: str) -> str:
    if label not in NODE_LABELS:
        raise ValueError(f"Unsupported node label: {label}")
    return f"MATCH (n:{label} {{id: $id}})"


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
    execution = _execute_readonly(
        connection,
        f"""
        {_labeled_node_match(label)}-[r:HARBORS]-(m)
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
    node_result = _execute_readonly(
        connection, f"{_labeled_node_match(label)} RETURN n", params
    )
    nodes = to_graph_data(node_result.rows)["nodes"]
    if not nodes:
        raise ValueError(f"Node not found: {label} {node_id}")

    outgoing = _execute_readonly(
        connection,
        f"{_labeled_node_match(label)}-[r]->(m) "
        "RETURN type(r) AS type, count(r) AS count",
        params,
    )
    incoming = _execute_readonly(
        connection,
        f"{_labeled_node_match(label)}<-[r]-(m) "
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
        {_labeled_node_match(label)}-[r:HARBORS]-(m)
        WITH n, r, m, {HARBORS_PATHOGEN} AS p
        WHERE ($priorityOnly = false OR p.isPriority = true)
          AND ({active}) >= $minPrevalence
    """
    total = _execute_readonly(
        connection, f"{match_and_filter} RETURN count(r) AS totalMatching", params
    )
    breakdown = _execute_readonly(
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


def _markdown_json_value(value: Any) -> Any:
    """Keep nested nulls visible as em dashes in Markdown-only JSON cells."""
    if value is None:
        return "—"
    if isinstance(value, Mapping):
        return {key: _markdown_json_value(nested) for key, nested in value.items()}
    if isinstance(value, (list, tuple)):
        return [_markdown_json_value(nested) for nested in value]
    return value


def _markdown_value(value: Any) -> str:
    if value is None:
        return "—"
    node = _wire_node(value)
    if node is not None:
        if "ResistanceGene" in node["labels"]:
            return _gene_link(node)
        properties = node["properties"]
        return _md(f"{properties.get('name', properties.get('id', 'node'))} ({properties.get('id', '—')})")
    relationship = _wire_relationship(value)
    if relationship is not None:
        return _md(
            f"{relationship['type']} "
            + json.dumps(
                _markdown_json_value(relationship["properties"]),
                ensure_ascii=False,
                default=str,
            )
        )
    if isinstance(value, (Mapping, list, tuple)):
        return _md(
            json.dumps(_markdown_json_value(value), ensure_ascii=False, default=str)
        )
    return _md(value)


def run_readonly_cypher(
    connection: Any,
    cypher: str,
    params: Mapping[str, Any] | None = None,
) -> QueryResult:
    """Execute one guarded statement on a read-only connection, capped at 1000 rows."""
    execution = _execute_readonly(
        connection, cypher, params, row_cap=READONLY_ROW_CAP
    )
    graph = to_graph_data(execution.rows)
    if not execution.rows:
        markdown = f"Query returned no rows.\n\n{PREVALENCE_CAVEAT}"
    else:
        lines = [
            "Read-only Cypher result",
            "",
            "| " + " | ".join(_md(column) for column in execution.columns) + " |",
            "| " + " | ".join("---" for _ in execution.columns) + " |",
        ]
        for row in execution.rows:
            lines.append(
                "| "
                + " | ".join(_markdown_value(row.get(column)) for column in execution.columns)
                + " |"
            )
        lines.extend(
            [
                "",
                f"Returned {len(execution.rows)} row(s)."
                + (" Output was capped at 1000 rows." if execution.truncated else ""),
                "",
                PREVALENCE_CAVEAT,
            ]
        )
        markdown = "\n".join(lines)
    return QueryResult(
        markdown=markdown,
        graph=graph,
        truncated=execution.truncated,
        elapsed_ms=execution.elapsed_ms,
    )
