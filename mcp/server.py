"""Stdio-only MCP server for read-only AMR graph exploration."""

from __future__ import annotations

import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any

from mcp.server.apps import Apps
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import CallToolResult, TextContent
from pydantic import Field

import queries


REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DB_PATH = Path("etl/output/amr.rl")
DEFAULT_WIDGET_PATH = Path("frontend/dist-mcp/mcp-widget.html")
WIDGET_URI = "ui://amr-graph-explorer/widget.html"
WIDGET_MIME_TYPE = "text/html;profile=mcp-app"
DB_SETUP_COMMAND = "python3 etl/build_relate_db.py"
WIDGET_SETUP_COMMAND = "cd frontend && npm run build:mcp"

_FILTER_DOCUMENTATION = (
    "Filter defaults: priorityOnly=true, minPrevalence=0.25 in stored percent "
    "units, and includeStrictVariants=false. Null prevalence means missing data, "
    "never zero; a null active prevalence does not pass the threshold. Resistance "
    "genes with valid ARO accessions are cited with "
    "https://card.mcmaster.ca/aro/<accession> links."
)
_PATHWAY_DESCRIPTION = (
    "Visualize ranked pathogen → resistance gene → drug-class pathways. At least "
    "one of pathogen, gene, or drugClass is required; names match case-insensitively "
    "and IDs match exactly. plasmidOnly defaults to false and limit defaults to 40 "
    "(maximum 100). "
    + _FILTER_DOCUMENTATION
)
_SEARCH_DESCRIPTION = (
    "Search AMR pathogens, resistance genes, drug classes, and mechanisms by "
    "case-insensitive name or exact ID. Returns a Markdown entity table without a "
    "graph or widget. limit defaults to 40 (maximum 100). "
    + _FILTER_DOCUMENTATION
)
_CYPHER_DESCRIPTION = (
    "Run one read-only Cypher statement with optional parameters. A lexical guard "
    "rejects writes, DDL, procedures, LOAD CSV, and multiple statements; the native "
    "database connection is also read-only. Results are capped at 1000 rows. "
    "Companion graph filter defaults are priorityOnly=true, minPrevalence=0.25 in "
    "stored percent units, and includeStrictVariants=false; this raw query applies "
    "only filters written in the supplied Cypher. Null prevalence means missing "
    "data, never zero, and is rendered as —. Resistance genes with valid ARO "
    "accessions are cited with https://card.mcmaster.ca/aro/<accession> links."
)
_EXPAND_DESCRIPTION = (
    "App-only one-hop graph expansion. The node ID is resolved server-side. "
    + _FILTER_DOCUMENTATION
    + " limit defaults to 25 (maximum 100)."
)

PathwayLimit = Annotated[int, Field(ge=0, le=100)]


class StartupError(RuntimeError):
    """A startup prerequisite is missing or cannot be opened."""


def _resolve_path(value: str | Path | None, default: Path) -> Path:
    path = Path(value) if value is not None else default
    return path if path.is_absolute() else REPOSITORY_ROOT / path


def _environment_path(name: str, default: Path) -> Path:
    return _resolve_path(os.environ.get(name), default)


def _read_widget(path: Path) -> str:
    if not path.is_file():
        raise StartupError(
            f"MCP widget HTML not found: {path}\nRun: {WIDGET_SETUP_COMMAND}"
        )
    try:
        return path.read_text(encoding="utf-8")
    except OSError as exc:
        raise StartupError(
            f"Cannot read MCP widget HTML: {path}: {exc}\n"
            f"Run: {WIDGET_SETUP_COMMAND}"
        ) from exc


def _open_database(path: Path):
    if not path.is_file():
        raise StartupError(
            f"AMR Relate database not found: {path}\nRun: {DB_SETUP_COMMAND}"
        )
    try:
        return queries.connect_readonly(path)
    except Exception as exc:
        raise StartupError(
            f"Cannot open AMR Relate database read-only: {path}: {exc}\n"
            f"Run: {DB_SETUP_COMMAND}"
        ) from exc


def _text_result(markdown: str, structured: dict[str, Any] | None = None):
    return CallToolResult(
        content=[TextContent(type="text", text=markdown)],
        structured_content=structured,
    )


def _inspector_snapshots(
    connection: Any,
    graph: dict[str, list[dict[str, Any]]],
    filters: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Build real Inspector payloads for every node in a widget graph."""
    query_filters = {
        key: filters[key] for key in queries.DEFAULT_QUERY_FILTERS
    }
    node_details: dict[str, Any] = {}
    prevalence: dict[str, Any] = {}
    for node in graph["nodes"]:
        node_id = node["id"]
        label = node["label"]
        node_details[node_id] = queries.get_node_details(
            connection, node_id, label, query_filters
        )
        if label in ("Pathogen", "ResistanceGene"):
            prevalence[node_id] = queries.get_prevalence_breakdown(
                connection, node_id, label, query_filters
            )
    return node_details, prevalence


def _graph_result(
    connection: Any,
    result: queries.QueryResult,
    filters: dict[str, Any],
) -> CallToolResult:
    node_details, prevalence = _inspector_snapshots(connection, result.graph, filters)
    # Keep all widget keys present even when inspector snapshots do not apply.
    structured = {
        "graph": result.graph,
        "nodeDetails": node_details,
        "prevalence": prevalence,
        "filters": filters,
        "truncated": result.truncated,
        "elapsedMs": result.elapsed_ms,
    }
    return _text_result(_with_gene_citations(result.markdown, result.graph), structured)


def _with_gene_citations(
    markdown: str, graph: dict[str, list[dict[str, Any]]]
) -> str:
    """Ensure genes nested in paths or other composite values are still cited."""
    missing = []
    for node in graph["nodes"]:
        if node["label"] != "ResistanceGene":
            continue
        citation = queries._gene_link(node)
        if "https://card.mcmaster.ca/aro/" in citation and citation not in markdown:
            missing.append(citation)
    if not missing:
        return markdown
    return markdown + "\n\nARO citations: " + "; ".join(missing)


def _markdown_cell(value: Any) -> str:
    if value is None:
        return "—"
    return str(value).replace("|", "\\|").replace("\r", " ").replace("\n", " ")


def _search_markdown(term: str, result: queries.QueryResult, filters: dict[str, Any]) -> str:
    if not result.graph["nodes"]:
        return result.markdown

    lines = [
        f"AMR entities matching **{_markdown_cell(term)}**",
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
            queries._gene_link(node)
            if node["label"] == "ResistanceGene"
            else _markdown_cell(properties.get("name") or node["id"])
        )
        priority = (
            _markdown_cell(properties.get("isPriority"))
            if node["label"] == "Pathogen"
            else "—"
        )
        lines.append(
            f"| {node['label']} | {name} | {_markdown_cell(node['id'])} | {priority} |"
        )
    lines.extend(
        [
            "",
            f"Returned {len(result.graph['nodes'])} entity/entities."
            + (" The requested limit was reached; results may be truncated." if result.truncated else ""),
            "",
            queries.PREVALENCE_CAVEAT,
        ]
    )
    return "\n".join(lines)


def _require_selector(value: str | None, name: str) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        raise ToolError(f"{name} must not be empty; omit it or supply a name or ID.")
    return value


def _require_entity(connection: Any, label: str, value: str, argument: str) -> None:
    result = queries.run_readonly_cypher(
        connection,
        f"MATCH (n:{label}) "
        "WHERE n.id = $value OR toLower(n.name) CONTAINS toLower($value) "
        "RETURN n LIMIT 1",
        {"value": value},
    )
    if not result.graph["nodes"]:
        raise ToolError(
            f"Unknown {argument} {value!r}. Use search_amr_graph to find a valid "
            "name or ID, or change the selector."
        )


def _find_node(connection: Any, node_id: str) -> dict[str, Any]:
    result = queries.run_readonly_cypher(
        connection,
        "MATCH (n) WHERE n.id = $nodeId RETURN n LIMIT 1",
        {"nodeId": node_id},
    )
    if not result.graph["nodes"]:
        raise ToolError(
            f"Node not found: {node_id!r}. Select a node from the current graph or "
            "use search_amr_graph to find a valid ID."
        )
    return result.graph["nodes"][0]


def _tool_failure(action: str, exc: Exception) -> ToolError:
    return ToolError(f"{action}: {exc}")


def create_server(
    db_path: str | Path | None = None,
    widget_path: str | Path | None = None,
) -> MCPServer:
    """Validate local assets, open Relate read-only, and build an MCP server."""
    resolved_db = _resolve_path(db_path, DEFAULT_DB_PATH) if db_path is not None else _environment_path("AMR_DB_PATH", DEFAULT_DB_PATH)
    resolved_widget = (
        _resolve_path(widget_path, DEFAULT_WIDGET_PATH)
        if widget_path is not None
        else _environment_path("AMR_WIDGET_PATH", DEFAULT_WIDGET_PATH)
    )
    # Validate both paths before the stdio loop starts. Neither asset is modified.
    connection = _open_database(resolved_db)

    @asynccontextmanager
    async def lifespan(_: MCPServer):
        try:
            yield {}
        finally:
            connection.close()

    try:
        widget_html = _read_widget(resolved_widget)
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
                    _require_entity(connection, label, value, argument)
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
            )
        except ToolError:
            raise
        except Exception as exc:
            raise _tool_failure("Could not visualize the resistance pathway", exc) from exc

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
            return _text_result(_search_markdown(term, result, filters))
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
                _with_gene_citations(result.markdown, result.graph), structured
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
        limit: PathwayLimit = 25,
        priorityOnly: bool = True,
        minPrevalence: float = 0.25,
        includeStrictVariants: bool = False,
    ) -> CallToolResult:
        try:
            nodeId = nodeId.strip()
            if not nodeId:
                raise ToolError("nodeId must not be empty; select a node from the graph.")
            node = _find_node(connection, nodeId)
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
