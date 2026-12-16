"""Startup asset resolution and MCP tool documentation.

The server module keeps orchestration and tool registration; this module holds
the long tool descriptions that define the public MCP contract plus the path
resolution and asset validation used before the stdio loop starts.
"""

from __future__ import annotations

import os
from pathlib import Path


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
PATHWAY_DESCRIPTION = (
    "Visualize ranked pathogen → resistance gene → drug-class pathways. At least "
    "one of pathogen, gene, or drugClass is required; names match case-insensitively "
    "and IDs match exactly. plasmidOnly defaults to false and limit defaults to 40 "
    "(maximum 100). "
    + _FILTER_DOCUMENTATION
)
COMPARE_DESCRIPTION = (
    "Visualize and compare any number of pathogens (names match case-insensitively, IDs "
    "exactly) as a pinned, pathogen-centric graph: each pathogen's top resistance "
    "genes by active prevalence, every HARBORS bridge among the selected pathogens "
    "so shared genes (for example KPC-2 or OXA-48) connect them, and the drug "
    "classes and mechanisms of those genes. Markdown lists the Shared Resistance "
    "Genes (highlighting plasmid-borne jumpers) then per-pathogen summaries. "
    "plasmidOnly defaults to false and limitPerPathogen defaults to 20 (1 to 50). "
    "Use search_amr_graph to discover valid pathogens. "
    + _FILTER_DOCUMENTATION
)
SEARCH_DESCRIPTION = (
    "Search AMR pathogens, resistance genes, drug classes, and mechanisms by "
    "case-insensitive name or exact ID. Returns a Markdown entity table without a "
    "graph or widget. limit defaults to 40 (maximum 100). "
    + _FILTER_DOCUMENTATION
)
CYPHER_DESCRIPTION = (
    "Run one read-only Cypher statement with optional parameters. A lexical guard "
    "rejects writes, DDL, procedures, LOAD CSV, and multiple statements; the native "
    "database connection is also read-only. Results are capped at 1000 rows. "
    "Companion graph filter defaults are priorityOnly=true, minPrevalence=0.25 in "
    "stored percent units, and includeStrictVariants=false; this raw query applies "
    "only filters written in the supplied Cypher. Null prevalence means missing "
    "data, never zero, and is rendered as —. Resistance genes with valid ARO "
    "accessions are cited with https://card.mcmaster.ca/aro/<accession> links."
)
EXPAND_DESCRIPTION = (
    "App-only one-hop graph expansion. The node ID is resolved server-side. "
    + _FILTER_DOCUMENTATION
    + " limit defaults to no cap: every matching neighbour is returned, like the "
    "app's expansion. Supply an integer from 0 to 100 to cap the result."
)


class StartupError(RuntimeError):
    """A startup prerequisite is missing or cannot be opened."""


def resolve_path(value: str | Path | None, default: Path) -> Path:
    """Resolve a caller path relative to the repository root."""
    path = Path(value) if value is not None else default
    return path if path.is_absolute() else REPOSITORY_ROOT / path


def environment_path(name: str, default: Path) -> Path:
    """Resolve a path from an environment variable, falling back to a default."""
    return resolve_path(os.environ.get(name), default)


def read_widget(path: Path) -> str:
    """Read the built MCP widget HTML or raise a setup-oriented StartupError."""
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


def open_database(path: Path):
    """Open the Relate store read-only or raise a setup-oriented StartupError."""
    import queries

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
