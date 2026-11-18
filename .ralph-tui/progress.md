# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*

---

## [2026-11-18] - ETL-001
- Implemented ETL/project configuration, the stdlib CARD downloader, selective streaming extraction, version metadata, manual-download failure handling, and 8 offline tests covering discovery, URLs, extraction, response closing, caching, failures, and the CLI.
- Files changed: `.gitignore`, `pyproject.toml`, `etl/requirements-dev.txt`, `etl/fetch_card.py`, `etl/tests/test_fetch_card.py`, and `etl/tests/fixtures/card_download.html`.
- **Learnings:**
  - Stream both tar archives with `r|bz2` and match `os.path.basename(member.name)` so CARD's `./` prefixes and nested version directories work; stop the prevalence member loop immediately after extraction.
  - Closing a streaming `TarFile` is not enough to release its HTTP socket, so the response is closed explicitly in `finally`.
  - `pytest etl/ -q` passes (8 tests). The container has no `python` executable; `python3 -m py_compile etl/*.py` passes as the equivalent syntax check.
---

