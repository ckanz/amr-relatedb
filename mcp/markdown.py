"""Markdown rendering helpers shared by MCP formatters and Cypher results.

Keeping these helpers in a leaf module avoids a formatting/guard import cycle:
both the citation formatters and the raw-Cypher renderer need cell escaping and
nested null rendering, while only the formatters need pathway tables.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from typing import Any

from wire import prop, wire_node, wire_relationship


ARO_ACCESSION = re.compile(r"ARO:([0-9]+)$")


def md(value: Any) -> str:
    """Render a scalar as one escaped Markdown table cell, with em dash for null."""
    if value is None:
        return "—"
    return str(value).replace("|", "\\|").replace("\r", " ").replace("\n", " ")


def percentage(value: Any) -> str:
    """Render a stored percent value, preserving null as an em dash."""
    return "—" if value is None else f"{md(value)}%"


def gene_link(gene: Any) -> str:
    """Render a gene name as a CARD ARO link when it has a valid accession."""
    name = md(prop(gene, "name") or prop(gene, "id"))
    accession = prop(gene, "aroAccession")
    match = ARO_ACCESSION.fullmatch(accession) if isinstance(accession, str) else None
    if match is None:
        return name
    return f"[{name}](https://card.mcmaster.ca/aro/{match.group(1)})"


def markdown_json_value(value: Any) -> Any:
    """Keep nested nulls visible as em dashes in Markdown-only JSON cells."""
    if value is None:
        return "—"
    if isinstance(value, Mapping):
        return {key: markdown_json_value(nested) for key, nested in value.items()}
    if isinstance(value, (list, tuple)):
        return [markdown_json_value(nested) for nested in value]
    return value


def markdown_value(value: Any) -> str:
    """Render any Cypher cell value as Markdown, citing genes and JSON cells."""
    if value is None:
        return "—"
    node = wire_node(value)
    if node is not None:
        if "ResistanceGene" in node["labels"]:
            return gene_link(node)
        properties = node["properties"]
        return md(
            f"{properties.get('name', properties.get('id', 'node'))} "
            f"({properties.get('id', '—')})"
        )
    relationship = wire_relationship(value)
    if relationship is not None:
        return md(
            f"{relationship['type']} "
            + json.dumps(
                markdown_json_value(relationship["properties"]),
                ensure_ascii=False,
                default=str,
            )
        )
    if isinstance(value, (Mapping, list, tuple)):
        return md(
            json.dumps(markdown_json_value(value), ensure_ascii=False, default=str)
        )
    return md(value)


def markdown_cell(value: Any) -> str:
    """Render one escaped Markdown table cell, with an em dash for null."""
    return md(value)
