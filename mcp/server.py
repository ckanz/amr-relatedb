"""Stdio-only MCP server for read-only AMR graph exploration."""

from __future__ import annotations

import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any

from mcp.server.apps import Apps
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import CallToolResult, TextContent
from pydantic import Field

import formatting
import queries
import snapshots
import tool_docs
from tool_docs import (
    COMPARE_DESCRIPTION as _COMPARE_DESCRIPTION,
    CYPHER_DESCRIPTION as _CYPHER_DESCRIPTION,
    DEFAULT_DB_PATH,
    DEFAULT_WIDGET_PATH,
    EXPAND_DESCRIPTION as _EXPAND_DESCRIPTION,
    PATHWAY_DESCRIPTION as _PATHWAY_DESCRIPTION,
    REPOSITORY_ROOT,
    SEARCH_DESCRIPTION as _SEARCH_DESCRIPTION,
    WIDGET_URI,
    StartupError,
    resolve_path as _resolve_path,
)


PathwayLimit = Annotated[int, Field(ge=0, le=100)]
GenesPerPathogenLimit = Annotated[int, Field(ge=1, le=50)]
PathogenSelectors = Annotated[list[str], Field(min_length=1)]


def _display_options(plasmid_only: bool) -> dict[str, bool]:
    """Anti-hairball layer defaults handed to the widget as ``displayOptions``."""
    return {
        "showPathogens": True,
        "showResistanceGenes": True,
        "showDrugClasses": True,
        "showMechanisms": False,
        "showHarbors": True,
        "showPlasmidBorne": True,
        "showConfersResistance": True,
        "showUsesMechanism": False,
        "plasmidOnly": plasmid_only,
        "groupByGeneFamily": False,
    }


def _require_selector(value: str | None, name: str) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        raise ToolError(f"{name} must not be empty; omit it or supply a name or ID.")
    return value


def _text_result(markdown: str, structured: dict[str, Any] | None = None):
    return CallToolResult(
        content=[TextContent(type="text", text=markdown)],
        structured_content=structured,
    )


def _tool_failure(action: str, exc: Exception) -> ToolError:
    return ToolError(f"{action}: {exc}")


def _selector_matches(node: dict[str, Any], selector: str) -> bool:
    """Mirror the pathway query's selector rule: exact id or case-insensitive name substring."""
    name = node.get("properties", {}).get("name")
    return node["id"] == selector or (
        isinstance(name, str) and selector.lower() in name.lower()
    )


def _graph_result(
    connection: Any,
    result: queries.QueryResult,
    filters: dict[str, Any],
    *,
    layout: str | None = None,
    display_options: dict[str, bool] | None = None,
    protected_node_ids: list[str] | None = None,
) -> CallToolResult:
    node_details, prevalence = snapshots.inspector_snapshots(
        connection, result.graph, filters
    )
    # Keep all widget keys present even when inspector snapshots do not apply.
    structured = {
        "graph": result.graph,
        "nodeDetails": node_details,
        "prevalence": prevalence,
        "filters": filters,
        "truncated": result.truncated,
        "elapsedMs": result.elapsed_ms,
    }
    # Optional widget hints are top-level so every existing key stays unchanged.
    if layout is not None:
        structured["layout"] = layout
    if display_options is not None:
        structured["displayOptions"] = display_options
    if protected_node_ids is not None:
        structured["protectedNodeIds"] = list(protected_node_ids)
    return _text_result(
        formatting.with_gene_citations(result.markdown, result.graph), structured
    )


def create_server(
    db_path: str | Path | None = None,
    widget_path: str | Path | None = None,
) -> MCPServer:
    """Validate local assets, open Relate read-only, and build an MCP server."""
    resolved_db = (
        _resolve_path(db_path, DEFAULT_DB_PATH)
        if db_path is not None
        else tool_docs.environment_path("AMR_DB_PATH", DEFAULT_DB_PATH)
    )
    resolved_widget = (
        _resolve_path(widget_path, DEFAULT_WIDGET_PATH)
        if widget_path is not None
        else tool_docs.environment_path("AMR_WIDGET_PATH", DEFAULT_WIDGET_PATH)
    )
    # Validate both paths before the stdio loop starts. Neither asset is modified.
    connection = tool_docs.open_database(resolved_db)

    @asynccontextmanager
    async def lifespan(_: MCPServer):
        try:
            yield {}
        finally:
            connection.close()

    try:
        widget_html = tool_docs.read_widget(resolved_widget)
        apps = Apps()
        apps.add_html_resource(
            WIDGET_URI,
            widget_html,
            name="AMR Graph Explorer",
            description="Interactive antimicrobial-resistance graph explorer",
        )
        server = MCPServer(
            "amr-graph-explorer", extensions=[apps], lifespan=lifespan
        )
    except Exception:
        connection.close()
        raise

    @server.tool(
        meta={"ui": {"resourceUri": WIDGET_URI}},
        description=_PATHWAY_DESCRIPTION,
        structured_output=False,
    )
    async def visualize_resistance_pathway(
        pathogen: str | None = None,
        gene: str | None = None,
        drugClass: str | None = None,
        plasmidOnly: bool = False,
        priorityOnly: bool = True,
        minPrevalence: float = 0.25,
        includeStrictVariants: bool = False,
        limit: PathwayLimit = 40,
    ) -> CallToolResult:
        try:
            pathogen = _require_selector(pathogen, "pathogen")
            gene = _require_selector(gene, "gene")
            drugClass = _require_selector(drugClass, "drugClass")
            if pathogen is None and gene is None and drugClass is None:
                raise ToolError(
                    "Supply at least one of pathogen, gene, or drugClass. "
                    "Use search_amr_graph to discover valid names and IDs."
                )
            for label, value, argument in (
                ("Pathogen", pathogen, "pathogen"),
                ("ResistanceGene", gene, "gene"),
                ("DrugClass", drugClass, "drugClass"),
            ):
                if value is not None:
                    snapshots.require_entity(connection, label, value, argument)
            result = queries.get_resistance_pathway(
                connection,
                pathogen=pathogen,
                gene=gene,
                drugClass=drugClass,
                plasmid_only=plasmidOnly,
                limit=limit,
                priorityOnly=priorityOnly,
                minPrevalence=minPrevalence,
                includeStrictVariants=includeStrictVariants,
            )
            # Protect the view's subject from the widget's automatic clean-up of
            # nodes left without links. A selector can match several nodes (the query
            # uses name CONTAINS), so every matching pathogen and drug class is protected.
            protected_node_ids = [
                node["id"]
                for label, selector in (("Pathogen", pathogen), ("DrugClass", drugClass))
                if selector is not None
                for node in result.graph["nodes"]
                if node["label"] == label and _selector_matches(node, selector)
            ]
            return _graph_result(
                connection,
                result,
                {
                    "priorityOnly": priorityOnly,
                    "minPrevalence": minPrevalence,
                    "includeStrictVariants": includeStrictVariants,
                    "plasmidOnly": plasmidOnly,
                    "limit": limit,
                },
                layout="forceDirected",
                display_options=_display_options(plasmidOnly),
                protected_node_ids=protected_node_ids or None,
            )
        except ToolError:
            raise
        except Exception as exc:
            raise _tool_failure("Could not visualize the resistance pathway", exc) from exc

    @server.tool(
        meta={"ui": {"resourceUri": WIDGET_URI}},
        description=_COMPARE_DESCRIPTION,
        structured_output=False,
    )
    async def compare_pathogens(
        pathogens: PathogenSelectors,
        plasmidOnly: bool = False,
        limitPerPathogen: GenesPerPathogenLimit = 20,
        priorityOnly: bool = True,
        minPrevalence: float = 0.25,
        includeStrictVariants: bool = False,
    ) -> CallToolResult:
        try:
            selectors = [
                _require_selector(value, "pathogens entry") for value in pathogens
            ]
            if len(selectors) < 1:
                raise ToolError(
                    "Supply at least 1 pathogen. Use search_amr_graph to discover "
                    "valid names and IDs."
                )
            result = queries.compare_pathogens_graph(
                connection,
                [value for value in selectors if value is not None],
                plasmid_only=plasmidOnly,
                limit_per_pathogen=limitPerPathogen,
                priorityOnly=priorityOnly,
                minPrevalence=minPrevalence,
                includeStrictVariants=includeStrictVariants,
            )
            return _graph_result(
                connection,
                result,
                {
                    "priorityOnly": priorityOnly,
                    "minPrevalence": minPrevalence,
                    "includeStrictVariants": includeStrictVariants,
                    "plasmidOnly": plasmidOnly,
                    "limit": limitPerPathogen,
                },
                layout="forceDirected",
                display_options=_display_options(plasmidOnly),
                # The compared pathogens are the view's protected subject.
                protected_node_ids=[
                    node["id"]
                    for node in result.graph["nodes"]
                    if node["label"] == "Pathogen"
                ],
            )
        except ToolError:
            raise
        except Exception as exc:
            raise _tool_failure("Could not compare pathogens", exc) from exc

    @server.tool(description=_SEARCH_DESCRIPTION, structured_output=False)
    async def search_amr_graph(
        term: str,
        priorityOnly: bool = True,
        minPrevalence: float = 0.25,
        includeStrictVariants: bool = False,
        limit: PathwayLimit = 40,
    ) -> CallToolResult:
        try:
            term = term.strip()
            if not term:
                raise ToolError("Search term must not be empty; supply a name or ID fragment.")
            result = queries.search_amr_entities(
                connection,
                term,
                limit=limit,
                priorityOnly=priorityOnly,
                minPrevalence=minPrevalence,
                includeStrictVariants=includeStrictVariants,
            )
            filters = {
                "priorityOnly": priorityOnly,
                "minPrevalence": minPrevalence,
                "includeStrictVariants": includeStrictVariants,
            }
            # Deliberately no structuredContent: this model-facing tool is text-only.
            return _text_result(formatting.search_markdown(term, result, filters))
        except ToolError:
            raise
        except Exception as exc:
            raise _tool_failure("Could not search the AMR graph", exc) from exc

    @server.tool(description=_CYPHER_DESCRIPTION, structured_output=False)
    async def query_amr_cypher(
        cypher: str,
        params: dict[str, Any] | None = None,
    ) -> CallToolResult:
        try:
            result = queries.run_readonly_cypher(connection, cypher, params)
            structured: dict[str, Any] = {
                "filters": {},
                "truncated": result.truncated,
                "elapsedMs": result.elapsed_ms,
            }
            if result.graph["nodes"] or result.graph["rels"]:
                structured["graph"] = result.graph
            return _text_result(
                formatting.with_gene_citations(result.markdown, result.graph), structured
            )
        except ToolError:
            raise
        except Exception as exc:
            raise _tool_failure(
                "Invalid or failed read-only Cypher; check the syntax, parameters, "
                "and read-only guard",
                exc,
            ) from exc

    @server.tool(
        meta={"ui": {"resourceUri": WIDGET_URI, "visibility": ["app"]}},
        description=_EXPAND_DESCRIPTION,
        structured_output=False,
    )
    async def expand_node(
        nodeId: str,
        limit: PathwayLimit | None = None,
        priorityOnly: bool = True,
        minPrevalence: float = 0.25,
        includeStrictVariants: bool = False,
    ) -> CallToolResult:
        try:
            nodeId = nodeId.strip()
            if not nodeId:
                raise ToolError("nodeId must not be empty; select a node from the graph.")
            node = snapshots.find_node(connection, nodeId)
            result = queries.expand_node_neighbors(
                connection,
                nodeId,
                node["label"],
                limit=limit,
                priorityOnly=priorityOnly,
                minPrevalence=minPrevalence,
                includeStrictVariants=includeStrictVariants,
            )
            # Keep the hub available to the widget and Inspector even when every
            # neighborhood relationship is filtered out.
            if not any(item["id"] == nodeId for item in result.graph["nodes"]):
                result.graph["nodes"].insert(0, node)
            return _graph_result(
                connection,
                result,
                {
                    "priorityOnly": priorityOnly,
                    "minPrevalence": minPrevalence,
                    "includeStrictVariants": includeStrictVariants,
                    "limit": limit,
                },
            )
        except ToolError:
            raise
        except Exception as exc:
            raise _tool_failure(f"Could not expand node {nodeId!r}", exc) from exc

    return server


def main() -> int:
    try:
        server = create_server()
    except StartupError as exc:
        print(f"AMR MCP startup failed: {exc}", file=sys.stderr)
        return 1

    server.run("stdio")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
