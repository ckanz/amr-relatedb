"""Markdown formatters and CARD citation helpers for MCP query results.

Pathway tables, neighborhood tables, raw-Cypher tables, and Markdown-only search
results all share the same escaping and citation rules. Keeping them here lets
the query module focus on Cypher and lets the server module focus on tool
registration.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping
from typing import Any

from cypher_guard import QueryResult
from markdown import (
    ARO_ACCESSION,
    gene_link,
    markdown_cell,
    markdown_json_value,
    markdown_value,
    md,
    percentage,
    prop,
)


PREVALENCE_CAVEAT = (
    "Prevalence caveat: `perfectPct` and `strictVariantPct` are distinct CARD "
    "criteria. Active percentages use `strictVariantPct` only when "
    "`includeStrictVariants=true`; otherwise they use `perfectPct`. Missing "
    "values remain null and are shown as —."
)


def filter_summary(
    filters: Mapping[str, Any], plasmid_only: bool | None = None
) -> str:
    """Render the active filter values as a stable, human-readable summary."""
    parts = [
        f"priorityOnly={json.dumps(filters['priorityOnly'])}",
        f"minPrevalence={filters['minPrevalence']}",
        f"includeStrictVariants={json.dumps(filters['includeStrictVariants'])}",
    ]
    if plasmid_only is not None:
        parts.append(f"plasmidOnly={json.dumps(plasmid_only)}")
    return ", ".join(parts)


def pathway_markdown(
    rows: list[Any],
    filters: Mapping[str, Any],
    *,
    heading: str,
    empty: str,
    selectors: Iterable[str] = (),
    plasmid_only: bool | None = None,
    truncated: bool = False,
) -> str:
    """Render ranked pathway rows as a Markdown table with a prevalence caveat."""
    filter_text = filter_summary(filters, plasmid_only)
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
        key = (prop(pathogen, "id"), prop(gene, "id"), prop(drug, "id"))
        if key in seen:
            continue
        seen.add(key)
        lines.append(
            "| "
            + " | ".join(
                (
                    md(prop(pathogen, "name")),
                    gene_link(gene),
                    md(prop(drug, "name")),
                    percentage(prop(harbors, f"{prefix}Pct")),
                    percentage(prop(harbors, f"{prefix}PlasmidPct")),
                    percentage(prop(harbors, f"{prefix}ChromosomePct")),
                    percentage(prop(harbors, f"{prefix}WgsPct")),
                    percentage(prop(harbors, f"{prefix}GenomicIslandPct")),
                    md(prop(harbors, f"{prefix}Source")),
                )
            )
            + " |"
        )
    lines.extend(
        [
            "",
            f"Showing {len(seen)} distinct pathway(s)."
            + (
                " The result reached the requested limit and may be truncated."
                if truncated
                else ""
            ),
            "",
            PREVALENCE_CAVEAT,
        ]
    )
    return "\n".join(lines)


def neighborhood_markdown(
    graph: dict[str, list[dict[str, Any]]],
    node_id: str,
    label: str,
    filters: Mapping[str, Any],
    truncated: bool,
) -> str:
    """Render a neighborhood graph as a Markdown node table."""
    if not graph["nodes"]:
        return (
            f"No matching neighbors found for `{label}` `{md(node_id)}`.\n\n"
            f"Filters applied: {filter_summary(filters)}.\n\n{PREVALENCE_CAVEAT}"
        )
    lines = [
        f"Neighborhood for `{label}` `{md(node_id)}`",
        "",
        f"Filters applied: {filter_summary(filters)}.",
        "",
        "| Type | Name | ID |",
        "| --- | --- | --- |",
    ]
    for node in graph["nodes"]:
        name = (
            gene_link(node)
            if node["label"] == "ResistanceGene"
            else md(node["properties"].get("name"))
        )
        lines.append(f"| {node['label']} | {name} | {md(node['id'])} |")
    lines.extend(
        [
            "",
            f"Returned {len(graph['nodes'])} node(s) and "
            f"{len(graph['rels'])} relationship(s)."
            + (" The requested neighborhood limit was reached." if truncated else ""),
            "",
            PREVALENCE_CAVEAT,
        ]
    )
    return "\n".join(lines)


def with_gene_citations(
    markdown_text: str, graph: dict[str, list[dict[str, Any]]]
) -> str:
    """Ensure genes nested in paths or other composite values are still cited."""
    missing = []
    for node in graph["nodes"]:
        if node["label"] != "ResistanceGene":
            continue
        citation = gene_link(node)
        if "https://card.mcmaster.ca/aro/" in citation and citation not in markdown_text:
            missing.append(citation)
    if not missing:
        return markdown_text
    return markdown_text + "\n\nARO citations: " + "; ".join(missing)


def markdown_cell(value: Any) -> str:
    """Render one escaped Markdown table cell."""
    return md(value)


def search_markdown(
    term: str, result: QueryResult, filters: Mapping[str, Any]
) -> str:
    """Render a Markdown-only entity table for search results."""
    if not result.graph["nodes"]:
        return result.markdown

    lines = [
        f"AMR entities matching **{markdown_cell(term)}**",
        "",
        "Filters applied: "
        f"priorityOnly={str(filters['priorityOnly']).lower()}, "
        f"minPrevalence={filters['minPrevalence']}, "
        f"includeStrictVariants={str(filters['includeStrictVariants']).lower()}.",
        "",
        "| Type | Name | ID | Priority pathogen |",
        "| --- | --- | --- | --- |",
    ]
    for node in result.graph["nodes"]:
        properties = node["properties"]
        name = (
            gene_link(node)
            if node["label"] == "ResistanceGene"
            else markdown_cell(properties.get("name") or node["id"])
        )
        priority = (
            markdown_cell(properties.get("isPriority"))
            if node["label"] == "Pathogen"
            else "—"
        )
        lines.append(
            f"| {node['label']} | {name} | {markdown_cell(node['id'])} | {priority} |"
        )
    lines.extend(
        [
            "",
            f"Returned {len(result.graph['nodes'])} entity/entities."
            + (
                " The requested limit was reached; results may be truncated."
                if result.truncated
                else ""
            ),
            "",
            PREVALENCE_CAVEAT,
        ]
    )
    return "\n".join(lines)


# Backwards-compatible aliases for the pre-split helper names. ``_pathway_markdown``
# and ``_neighborhood_markdown`` are defined above under their public names.
_gene_link = gene_link
_markdown_value = markdown_value
_markdown_cell = markdown_cell
_markdown_json_value = markdown_json_value
_filter_summary = filter_summary
_pathway_markdown = pathway_markdown
_neighborhood_markdown = neighborhood_markdown
_with_gene_citations = with_gene_citations
_search_markdown = search_markdown
