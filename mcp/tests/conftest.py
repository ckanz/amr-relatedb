from pathlib import Path

import pytest

relate = pytest.importorskip("relate")

import build_relate_db
import queries


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
SEED_FIXTURE = (
    REPOSITORY_ROOT
    / "frontend"
    / "src"
    / "db"
    / "__tests__"
    / "fixtures"
    / "seed.fixture.json"
)


@pytest.fixture(scope="session", autouse=True)
def mcp_widget_stub(tmp_path_factory):
    """Server protocol tests never require the frontend MCP production build."""
    widget = tmp_path_factory.mktemp("mcp-widget") / "stub.html"
    widget.write_text(
        '<!doctype html><html><body><div id="root"></div></body></html>',
        encoding="utf-8",
    )
    environment = pytest.MonkeyPatch()
    environment.setenv("AMR_WIDGET_PATH", str(widget))
    yield widget
    environment.undo()


@pytest.fixture(scope="session")
def db_path(tmp_path_factory):
    output = tmp_path_factory.mktemp("mcp-queries") / "fixture.rl"
    build_relate_db.build_database(
        input_path=SEED_FIXTURE,
        output_path=output,
        batch_size=2,
        relate_module=relate,
    )
    return output


@pytest.fixture(scope="session")
def readonly_connection(db_path):
    # One self-contained synthetic store and one read-only connection are reused.
    with queries.connect_readonly(db_path) as connection:
        yield connection
