"""Lexical read-only enforcement and capped execution for Relate Cypher.

The guard is intentionally lexical rather than a full parser: it rejects
statements containing writes, DDL, procedures, ``LOAD CSV``, or multiple
statements after blanking string literals and comments. Execution itself also
targets a connection opened with Relate's native read-only protection.
"""

from __future__ import annotations

import re
import time
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from markdown import md
from wire import field as entity_field
from wire import to_graph_data, wire_node, wire_relationship


READONLY_ROW_CAP = 1000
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
class Execution:
    """One executed statement plus its column names and timing."""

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


def lex_readonly(cypher: str) -> str:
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


def execute_readonly(
    connection: Any,
    cypher: str,
    params: Mapping[str, Any] | None = None,
    *,
    row_cap: int | None = None,
) -> Execution:
    """Execute one guarded statement, optionally capping the returned rows."""
    lex_readonly(cypher)

    def execute(open_connection: Any) -> Execution:
        started = time.perf_counter()
        cursor = open_connection.execute(cypher, dict(params or {}))
        fetched = (
            cursor.fetchall()
            if row_cap is None
            else cursor.fetchmany(row_cap + 1)
        )
        elapsed_ms = (time.perf_counter() - started) * 1000
        return Execution(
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


def run_readonly_cypher(
    connection: Any,
    cypher: str,
    params: Mapping[str, Any] | None = None,
) -> QueryResult:
    """Execute one guarded statement on a read-only connection, capped at 1000 rows."""
    from formatting import PREVALENCE_CAVEAT
    from markdown import markdown_value

    execution = execute_readonly(connection, cypher, params, row_cap=READONLY_ROW_CAP)
    graph = to_graph_data(execution.rows)
    if not execution.rows:
        markdown = f"Query returned no rows.\n\n{PREVALENCE_CAVEAT}"
    else:
        lines = [
            "Read-only Cypher result",
            "",
            "| " + " | ".join(md(column) for column in execution.columns) + " |",
            "| " + " | ".join("---" for _ in execution.columns) + " |",
        ]
        for row in execution.rows:
            lines.append(
                "| "
                + " | ".join(
                    markdown_value(row.get(column)) for column in execution.columns
                )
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


# Backwards-compatible private aliases for callers and tests that predate the
# split into focused modules.
_lex_readonly = lex_readonly
_execute_readonly = execute_readonly
# Compatibility aliases preserving the pre-split names of the normalization
# helpers now exposed with public names in this module.
_field = entity_field
_wire_node = wire_node
_wire_relationship = wire_relationship
