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


def _active_value(harbors: Any, filters: Mapping[str, Any], suffix: str) -> Any:
    prefix = "strictVariant" if filters["includeStrictVariants"] else "perfect"
    return prop(harbors, f"{prefix}{suffix}")


def _is_plasmid_borne(harbors: Any, filters: Mapping[str, Any]) -> bool:
    value = _active_value(harbors, filters, "PlasmidPct")
    return value is not None and value > 0


def compare_markdown(
    pathogens: list[Any],
    harbors_rows: list[Any],
    drug_classes: Mapping[str, list[str]],
    filters: Mapping[str, Any],
    *,
    plasmid_only: bool = False,
    limit_per_pathogen: int = 20,
    truncated: bool = False,
) -> str:
    """Render a pathogen comparison: shared genes table, then per-pathogen summaries.

    ``harbors_rows`` hold ``p``/``h``/``g`` entities (one row per HARBORS edge);
    ``drug_classes`` maps gene IDs to drug-class names. The Shared Resistance
    Genes table appears only when two or more pathogens are compared.
    """
    names = [md(prop(pathogen, "name")) for pathogen in pathogens]
    heading = "Pathogen comparison: " + " vs. ".join(f"**{name}**" for name in names)
    if len(pathogens) == 1:
        heading = f"Pathogen focus: **{names[0]}**"
    selectors = ", ".join(f"pathogen={prop(pathogen, 'id')}" for pathogen in pathogens)
    lines = [
        heading,
        "",
        f"Filters applied: {filter_summary(filters, plasmid_only)}; selectors: {selectors}.",
        f"Up to {limit_per_pathogen} top resistance gene(s) per pathogen, plus every "
        "HARBORS bridge among the selected pathogens.",
        "",
    ]

    by_pathogen: dict[str, list[tuple[Any, Any]]] = {
        prop(pathogen, "id"): [] for pathogen in pathogens
    }
    by_gene: dict[str, dict[str, Any]] = {}
    for row in harbors_rows:
        pathogen_id, gene = prop(row["p"], "id"), row["g"]
        by_pathogen.setdefault(pathogen_id, []).append((gene, row["h"]))
        entry = by_gene.setdefault(prop(gene, "id"), {"gene": gene, "edges": {}})
        entry["edges"][pathogen_id] = row["h"]

    def prevalence_key(item: tuple[Any, Any]) -> tuple[float, str, str]:
        gene, harbors = item
        value = _active_value(harbors, filters, "Pct")
        return (-(value if value is not None else -1), md(prop(gene, "name")), md(prop(gene, "id")))

    pathogen_names = {
        prop(pathogen, "id"): md(prop(pathogen, "name")) for pathogen in pathogens
    }

    def drugs_for(gene: Any) -> str:
        return ", ".join(md(name) for name in drug_classes.get(prop(gene, "id"), [])) or "—"

    if len(pathogens) >= 2:
        shared = [
            entry for entry in by_gene.values() if len(entry["edges"]) >= 2
        ]
        lines.extend(["## Shared Resistance Genes", ""])
        if not shared:
            lines.append(
                "No resistance gene is shared by two or more of the selected "
                "pathogens under the current filters."
            )
        else:
            shared.sort(
                key=lambda entry: (
                    -len(entry["edges"]),
                    md(prop(entry["gene"], "name")),
                    md(prop(entry["gene"], "id")),
                )
            )
            lines.extend(
                [
                    "| Gene | Drug classes | Pathogens | Active prevalence by pathogen | Plasmid-borne |",
                    "| --- | --- | ---: | --- | --- |",
                ]
            )
            for entry in shared:
                edges = entry["edges"]
                ordered = [pid for pid in pathogen_names if pid in edges]
                prevalence = "; ".join(
                    f"{pathogen_names[pid]}: "
                    f"{percentage(_active_value(edges[pid], filters, 'Pct'))}"
                    for pid in ordered
                )
                jumpers = [
                    pathogen_names[pid]
                    for pid in ordered
                    if _is_plasmid_borne(edges[pid], filters)
                ]
                plasmid = "**Yes** (" + ", ".join(jumpers) + ")" if jumpers else "No"
                lines.append(
                    f"| {gene_link(entry['gene'])} | {drugs_for(entry['gene'])} | "
                    f"{len(edges)} of {len(pathogens)} | {prevalence} | {plasmid} |"
                )
        lines.append("")

    prefix = "strictVariant" if filters["includeStrictVariants"] else "perfect"
    for pathogen in pathogens:
        pathogen_id = prop(pathogen, "id")
        entries = sorted(by_pathogen.get(pathogen_id, []), key=prevalence_key)
        priority = " (priority pathogen)" if prop(pathogen, "isPriority") else ""
        lines.extend([f"## {pathogen_names[pathogen_id]}{priority}", ""])
        if not entries:
            lines.extend(
                [
                    "No resistance genes matched the current filters.",
                    "",
                ]
            )
            continue
        plasmid_count = sum(1 for _, edge in entries if _is_plasmid_borne(edge, filters))
        lines.extend(
            [
                f"{len(entries)} resistance gene(s) shown; {plasmid_count} plasmid-borne.",
                "",
                "| Gene | Drug classes | Active prevalence | Plasmid % | Chromosome % | Source |",
                "| --- | --- | ---: | ---: | ---: | --- |",
            ]
        )
        for gene, edge in entries:
            lines.append(
                f"| {gene_link(gene)} | {drugs_for(gene)} | "
                f"{percentage(prop(edge, f'{prefix}Pct'))} | "
                f"{percentage(prop(edge, f'{prefix}PlasmidPct'))} | "
                f"{percentage(prop(edge, f'{prefix}ChromosomePct'))} | "
                f"{md(prop(edge, f'{prefix}Source'))} |"
            )
        lines.append("")

    if truncated:
        lines.extend(
            [
                "At least one pathogen had more matching genes than the per-pathogen "
                "limit; the result may be truncated.",
                "",
            ]
        )
    lines.append(PREVALENCE_CAVEAT)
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
_compare_markdown = compare_markdown
_with_gene_citations = with_gene_citations
_search_markdown = search_markdown
