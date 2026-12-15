"""Normalize native and wire Relate entities into the frontend graph contract.

Relate returns nodes, relationships, and paths as native objects when queried
through the embedded Python driver, but the same shapes appear as plain
mappings in tests and across the wire. This module isolates that boundary so
query modules stay focused on Cypher and formatting.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any


NODE_LABELS = frozenset({"Pathogen", "ResistanceGene", "DrugClass", "Mechanism"})
NODE_NULLABLE_TEXT_PROPERTIES = {
    "ResistanceGene": ("description",),
    "DrugClass": ("aroAccession", "description"),
    "Mechanism": ("aroAccession", "description"),
}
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


def field(value: Any, name: str, default: Any = None) -> Any:
    """Read an entity field, preferring attributes over mapping keys.

    Native Relate values expose properties through Mapping, but their internal
    numeric id/type/endpoints live on attributes. Attributes must win.
    """
    if not isinstance(value, Mapping) and hasattr(value, name):
        return getattr(value, name)
    if isinstance(value, Mapping) and name in value:
        return value[name]
    if hasattr(value, name):
        return getattr(value, name)
    return default


def numeric_id(value: Any) -> bool:
    """Return whether ``value`` is a numeric (non-boolean) internal id."""
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def wire_node(value: Any) -> dict[str, Any] | None:
    """Return the normalized node mapping for a native/wire node, or None."""
    kind = field(value, "kind")
    labels = field(value, "labels")
    properties = field(value, "properties")
    internal_id = field(value, "id")
    if kind not in (None, "node") or not numeric_id(internal_id):
        return None
    if not isinstance(labels, (list, tuple)) or not all(
        isinstance(label, str) for label in labels
    ):
        return None
    if not isinstance(properties, Mapping):
        return None
    normalized_properties = dict(properties)
    # Native Relate omits properties assigned null. Restore optional ontology text
    # as JSON null rather than allowing a missing value to become the string "null".
    for label in labels:
        for name in NODE_NULLABLE_TEXT_PROPERTIES.get(label, ()):
            normalized_properties.setdefault(name, None)
    return {
        "id": internal_id,
        "kind": "node",
        "labels": list(labels),
        "properties": normalized_properties,
    }


def wire_relationship(value: Any) -> dict[str, Any] | None:
    """Return the normalized relationship mapping, or None when malformed."""
    kind = field(value, "kind")
    internal_id = field(value, "id")
    start_node = field(value, "start_node")
    end_node = field(value, "end_node")
    properties = field(value, "properties")
    relationship_type = field(value, "type")
    if kind not in (None, "relationship") or not numeric_id(internal_id):
        return None
    if not numeric_id(start_node) or not numeric_id(end_node):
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


def prop(entity: Any, name: str) -> Any:
    """Read a named property from a native/wire node or relationship."""
    properties = field(entity, "properties", {})
    return properties.get(name) if isinstance(properties, Mapping) else None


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

        node = wire_node(value)
        if node is not None:
            wire_nodes.append(node)
            return
        relationship = wire_relationship(value)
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
            path_nodes = field(value, "nodes")
            path_relationships = field(value, "relationships")
            if isinstance(path_nodes, Iterable) and isinstance(
                path_relationships, Iterable
            ):
                for nested in (*path_nodes, *path_relationships):
                    collect(nested)

    for row in rows:
        collect(row)

    nodes: dict[str, dict[str, Any]] = {}
    domain_ids: dict[int | float, str] = {}
    for wire_node_value in wire_nodes:
        properties = wire_node_value["properties"]
        domain_id = properties.get("id")
        label = next(
            (
                candidate
                for candidate in wire_node_value["labels"]
                if candidate in NODE_LABELS
            ),
            None,
        )
        if not isinstance(domain_id, str) or label is None:
            continue
        domain_ids[wire_node_value["id"]] = domain_id
        if domain_id not in nodes:
            nodes[domain_id] = {
                "id": domain_id,
                "label": label,
                "properties": properties,
            }

    relationships: dict[str, dict[str, Any]] = {}
    for wire_relationship_value in wire_relationships:
        source = domain_ids.get(wire_relationship_value["start_node"])
        target = domain_ids.get(wire_relationship_value["end_node"])
        relationship_type = wire_relationship_value["type"]
        if source is None or target is None or relationship_type is None:
            continue
        relationship_id = f"{source}|{relationship_type}|{target}"
        if relationship_id not in relationships:
            relationships[relationship_id] = {
                "id": relationship_id,
                "from": source,
                "to": target,
                "type": relationship_type,
                "properties": wire_relationship_value["properties"],
            }

    return {"nodes": list(nodes.values()), "rels": list(relationships.values())}
