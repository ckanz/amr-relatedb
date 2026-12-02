"""Filter and limit validation shared by every MCP query function."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any


DEFAULT_QUERY_FILTERS = {
    "priorityOnly": True,
    "minPrevalence": 0.25,
    "includeStrictVariants": False,
}


def filters(
    filters: Mapping[str, Any] | None,
    priorityOnly: bool | None,
    minPrevalence: float | None,
    includeStrictVariants: bool | None,
) -> dict[str, Any]:
    """Merge defaults, an optional mapping, and explicit keyword overrides."""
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


def limit(limit: int) -> int:
    """Validate and return a non-negative integer result limit."""
    if isinstance(limit, bool) or not isinstance(limit, int) or limit < 0:
        raise ValueError("limit must be a non-negative integer")
    return limit
