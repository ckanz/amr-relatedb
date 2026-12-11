from contextlib import asynccontextmanager
import os
import subprocess
import sys

import pytest
from mcp import ClientSession
from mcp.client._memory import InMemoryTransport

import server


KPC = "gene_aro3002312"
WIDGET_URI = "ui://amr-graph-explorer/widget.html"
DISPLAY_OPTIONS = {
    "showPathogens": True,
    "showResistanceGenes": True,
    "showDrugClasses": True,
    "showMechanisms": False,
    "showHarbors": True,
    "showPlasmidBorne": True,
    "showConfersResistance": True,
    "showUsesMechanism": False,
    "plasmidOnly": False,
    "groupByGeneFamily": False,
}


@pytest.fixture
def anyio_backend():
    return "asyncio"


@asynccontextmanager
async def connected_session(db_path):
    mcp_server = server.create_server(db_path=db_path)
    async with InMemoryTransport(mcp_server) as (read_stream, write_stream):
        async with ClientSession(read_stream, write_stream) as session:
            await session.initialize()
            yield session


def text_of(result):
    return "\n".join(
        item.text for item in result.content if getattr(item, "type", None) == "text"
    )


def assert_graph_contract(graph):
    assert set(graph) == {"nodes", "rels"}
    assert graph["nodes"]
    node_ids = set()
    for node in graph["nodes"]:
        assert isinstance(node["id"], str)
        assert node["label"] in {
            "Pathogen",
            "ResistanceGene",
            "DrugClass",
            "Mechanism",
        }
        assert isinstance(node["properties"], dict)
        node_ids.add(node["id"])
    for rel in graph["rels"]:
        assert isinstance(rel["id"], str)
        assert isinstance(rel["type"], str)
        assert rel["from"] in node_ids
        assert rel["to"] in node_ids
        assert isinstance(rel["properties"], dict)


@pytest.mark.anyio
async def test_tool_list_metadata_and_widget_resource(db_path):
    async with connected_session(db_path) as session:
        tools = {tool.name: tool for tool in (await session.list_tools()).tools}
        assert set(tools) == {
            "visualize_resistance_pathway",
            "compare_pathogens",
            "search_amr_graph",
            "query_amr_cypher",
            "expand_node",
        }
        pathway_meta = tools["visualize_resistance_pathway"].model_dump(
            by_alias=True
        )["_meta"]
        assert pathway_meta["ui"]["resourceUri"] == WIDGET_URI
        expand_meta = tools["expand_node"].model_dump(by_alias=True)["_meta"]
        assert expand_meta["ui"]["visibility"] == ["app"]
        assert "_meta" not in tools["search_amr_graph"].model_dump(
            by_alias=True, exclude_none=True
        )
        compare_meta = tools["compare_pathogens"].model_dump(by_alias=True)["_meta"]
        assert compare_meta["ui"]["resourceUri"] == WIDGET_URI
        for name in (
            "visualize_resistance_pathway",
            "compare_pathogens",
            "search_amr_graph",
            "query_amr_cypher",
        ):
            description = tools[name].description
            assert "priorityOnly=true" in description
            assert "minPrevalence=0.25" in description
            assert "includeStrictVariants=false" in description
            assert "Null prevalence" in description
            assert "ARO" in description

        resources = await session.list_resources()
        resource = next(item for item in resources.resources if str(item.uri) == WIDGET_URI)
        assert resource.mime_type == "text/html;profile=mcp-app"
        contents = await session.read_resource(WIDGET_URI)
        assert contents.contents[0].mime_type == "text/html;profile=mcp-app"
        assert '<div id="root"></div>' in contents.contents[0].text


@pytest.mark.anyio
async def test_visualize_pathway_returns_citations_and_widget_graph(db_path):
    async with connected_session(db_path) as session:
        result = await session.call_tool(
            "visualize_resistance_pathway", {"gene": "KPC-2"}
        )
        assert result.is_error is False
        assert "https://card.mcmaster.ca/aro/3002312" in text_of(result)
        assert "perfectPct" in text_of(result)
        assert "strictVariantPct" in text_of(result)
        structured = result.structured_content
        assert set(structured) >= {
            "graph",
            "nodeDetails",
            "prevalence",
            "filters",
            "truncated",
        }
        assert_graph_contract(structured["graph"])
        assert structured["nodeDetails"][KPC]["node"]["id"] == KPC
        assert structured["nodeDetails"][KPC]["harbors"]["total"] > 0
        assert structured["prevalence"][KPC]["totalMatching"] > 0
        assert structured["prevalence"][KPC]["rows"][0]["perfectPct"] == 11.5
        assert structured["filters"] == {
            "priorityOnly": True,
            "minPrevalence": 0.25,
            "includeStrictVariants": False,
            "plasmidOnly": False,
            "limit": 40,
        }
        assert structured["layout"] == "forceDirected"
        assert structured["displayOptions"] == DISPLAY_OPTIONS
        # Gene-only views have no protected subject, so the hint is omitted.
        assert "protectedNodeIds" not in structured

        combined = await session.call_tool(
            "visualize_resistance_pathway",
            {
                "pathogen": "klebsiella",
                "drugClass": "carbapenem",
                "plasmidOnly": True,
            },
        )
        assert combined.structured_content["layout"] == "forceDirected"
        assert combined.structured_content["protectedNodeIds"] == [
            "path_klebsiella_pneumoniae",
            "drug_carbapenem",
        ]
        assert combined.structured_content["displayOptions"] == {
            **DISPLAY_OPTIONS,
            "plasmidOnly": True,
        }


@pytest.mark.anyio
async def test_pathway_protects_every_pathogen_an_ambiguous_selector_matches(db_path):
    async with connected_session(db_path) as session:
        result = await session.call_tool(
            "visualize_resistance_pathway",
            {
                "pathogen": "i",
                "drugClass": "carbapenem",
                "priorityOnly": False,
                "minPrevalence": 0,
            },
        )
        structured = result.structured_content
        pathogen_ids = [
            node["id"]
            for node in structured["graph"]["nodes"]
            if node["label"] == "Pathogen"
        ]
        assert len(pathogen_ids) > 1
        assert structured["protectedNodeIds"] == [*pathogen_ids, "drug_carbapenem"]


@pytest.mark.anyio
async def test_compare_pathogens_returns_widget_graph_and_layout_hints(db_path):
    async with connected_session(db_path) as session:
        result = await session.call_tool(
            "compare_pathogens",
            {
                "pathogens": ["Klebsiella pneumoniae", "escherichia coli"],
                "includeStrictVariants": True,
                "minPrevalence": 0,
            },
        )
        assert result.is_error is False
        assert "Shared Resistance Genes" in text_of(result)
        assert "https://card.mcmaster.ca/aro/3002312" in text_of(result)
        structured = result.structured_content
        assert set(structured) >= {
            "graph",
            "nodeDetails",
            "prevalence",
            "filters",
            "truncated",
            "layout",
            "displayOptions",
        }
        assert structured["layout"] == "forceDirected"
        assert structured["displayOptions"] == DISPLAY_OPTIONS
        assert structured["protectedNodeIds"] == [
            "path_klebsiella_pneumoniae",
            "path_escherichia_coli",
        ]
        assert structured["filters"]["includeStrictVariants"] is True
        assert_graph_contract(structured["graph"])
        rel_ids = {rel["id"] for rel in structured["graph"]["rels"]}
        assert f"path_klebsiella_pneumoniae|HARBORS|{KPC}" in rel_ids
        assert f"path_escherichia_coli|HARBORS|{KPC}" in rel_ids
        assert structured["nodeDetails"]["path_escherichia_coli"]["node"]["id"]

        single = await session.call_tool(
            "compare_pathogens", {"pathogens": ["klebsiella"], "plasmidOnly": True}
        )
        assert single.structured_content["displayOptions"]["plasmidOnly"] is True
        assert single.structured_content["layout"] == "forceDirected"


@pytest.mark.anyio
async def test_compare_pathogens_rejects_bad_selectors(db_path):
    async with connected_session(db_path) as session:
        unknown = await session.call_tool(
            "compare_pathogens", {"pathogens": ["klebsiella", "not-a-pathogen"]}
        )
        assert unknown.is_error is True
        assert "search_amr_graph" in text_of(unknown)
        for pathogens in ([], [f"unknown-{i}" for i in range(7)], ["  "]):
            result = await session.call_tool(
                "compare_pathogens", {"pathogens": pathogens}
            )
            assert result.is_error is True


@pytest.mark.anyio
async def test_compare_pathogens_accepts_any_number_of_selectors(db_path):
    async with connected_session(db_path) as session:
        # Eight selectors (names and IDs, all resolving to the three seeded pathogens):
        # the count itself must never be rejected.
        result = await session.call_tool(
            "compare_pathogens",
            {
                "pathogens": [
                    "Klebsiella pneumoniae",
                    "path_klebsiella_pneumoniae",
                    "KLEBSIELLA PNEUMONIAE",
                    "escherichia coli",
                    "path_escherichia_coli",
                    "ESCHERICHIA COLI",
                    "citrobacter freundii",
                    "path_citrobacter_freundii",
                ]
            },
        )
        assert result.is_error is False
        structured = result.structured_content
        pathogens = [
            node["id"]
            for node in structured["graph"]["nodes"]
            if node["label"] == "Pathogen"
        ]
        assert sorted(pathogens) == [
            "path_citrobacter_freundii",
            "path_escherichia_coli",
            "path_klebsiella_pneumoniae",
        ]


@pytest.mark.anyio
async def test_expand_node_honors_explicit_widget_arguments(db_path):
    async with connected_session(db_path) as session:
        result = await session.call_tool(
            "expand_node",
            {
                "nodeId": KPC,
                "limit": 2,
                "priorityOnly": False,
                "minPrevalence": 0,
                "includeStrictVariants": True,
            },
        )
        assert result.is_error is False
        structured = result.structured_content
        assert_graph_contract(structured["graph"])
        assert KPC in {node["id"] for node in structured["graph"]["nodes"]}
        assert len(structured["graph"]["nodes"]) > 1
        assert structured["nodeDetails"][KPC]["node"]["id"] == KPC
        assert structured["nodeDetails"][KPC]["harbors"]["matching"] > 0
        assert structured["prevalence"][KPC]["totalMatching"] > 0
        assert structured["filters"] == {
            "priorityOnly": False,
            "minPrevalence": 0,
            "includeStrictVariants": True,
            "limit": 2,
        }
        assert "https://card.mcmaster.ca/aro/3002312" in text_of(result)


@pytest.mark.anyio
async def test_expand_node_without_limit_returns_all_neighbours(db_path):
    async with connected_session(db_path) as session:
        capped = await session.call_tool(
            "expand_node",
            {"nodeId": KPC, "limit": 1, "priorityOnly": False, "minPrevalence": 0},
        )
        uncapped = await session.call_tool(
            "expand_node",
            {
                "nodeId": KPC,
                "limit": None,
                "priorityOnly": False,
                "minPrevalence": 0,
            },
        )
        omitted = await session.call_tool(
            "expand_node",
            {"nodeId": KPC, "priorityOnly": False, "minPrevalence": 0},
        )
        assert capped.is_error is False
        assert uncapped.is_error is False
        assert omitted.is_error is False
        assert len(uncapped.structured_content["graph"]["nodes"]) > len(
            capped.structured_content["graph"]["nodes"]
        )
        assert uncapped.structured_content["graph"] == omitted.structured_content["graph"]
        assert uncapped.structured_content["truncated"] is False
        assert omitted.structured_content["truncated"] is False
        assert omitted.structured_content["filters"]["limit"] is None
        # The widget keeps the current view's protected nodes itself.
        assert "protectedNodeIds" not in omitted.structured_content


@pytest.mark.anyio
async def test_expand_node_rejects_integer_limits_outside_0_to_100(db_path):
    async with connected_session(db_path) as session:
        for limit in (-1, 101):
            result = await session.call_tool(
                "expand_node", {"nodeId": KPC, "limit": limit}
            )
            assert result.is_error is True


@pytest.mark.anyio
async def test_expand_empty_neighborhood_retains_hub_and_inspector(db_path):
    async with connected_session(db_path) as session:
        result = await session.call_tool(
            "expand_node", {"nodeId": "path_escherichia_coli"}
        )
        assert result.is_error is False
        structured = result.structured_content
        assert [node["id"] for node in structured["graph"]["nodes"]] == [
            "path_escherichia_coli"
        ]
        assert structured["graph"]["rels"] == []
        details = structured["nodeDetails"]["path_escherichia_coli"]
        assert details["node"]["id"] == "path_escherichia_coli"
        assert details["harbors"]["total"] > 0
        assert details["harbors"]["matching"] == 0
        assert structured["prevalence"]["path_escherichia_coli"] == {
            "rows": [],
            "totalMatching": 0,
        }


@pytest.mark.anyio
async def test_search_is_markdown_only_with_entity_fields(db_path):
    async with connected_session(db_path) as session:
        result = await session.call_tool("search_amr_graph", {"term": "KPC"})
        assert result.is_error is False
        assert result.structured_content is None
        markdown = text_of(result)
        assert "| Type | Name | ID | Priority pathogen |" in markdown
        assert "ResistanceGene" in markdown
        assert KPC in markdown
        assert "https://card.mcmaster.ca/aro/3002312" in markdown

        pathogen = await session.call_tool(
            "search_amr_graph", {"term": "Klebsiella"}
        )
        assert "Pathogen" in text_of(pathogen)
        assert "True" in text_of(pathogen)


@pytest.mark.anyio
async def test_cypher_graph_and_scalar_result_contracts(db_path):
    async with connected_session(db_path) as session:
        graph_result = await session.call_tool(
            "query_amr_cypher",
            {
                "cypher": "MATCH (p:Pathogen)-[r:HARBORS]->"
                "(g:ResistanceGene {id: $gene}) RETURN p, r, g LIMIT 1",
                "params": {"gene": KPC},
            },
        )
        assert graph_result.is_error is False
        assert_graph_contract(graph_result.structured_content["graph"])
        assert graph_result.structured_content["filters"] == {}
        assert "truncated" in graph_result.structured_content
        assert "nodeDetails" not in graph_result.structured_content
        assert "prevalence" not in graph_result.structured_content

        scalar = await session.call_tool(
            "query_amr_cypher", {"cypher": "RETURN 1 AS value"}
        )
        assert scalar.is_error is False
        assert "graph" not in scalar.structured_content
        assert scalar.structured_content["filters"] == {}


@pytest.mark.anyio
async def test_invalid_calls_and_unknown_entities_are_error_results(db_path):
    async with connected_session(db_path) as session:
        write = await session.call_tool(
            "query_amr_cypher", {"cypher": "CREATE (n:Pathogen {id: 'x'})"}
        )
        assert write.is_error is True
        assert "read-only" in text_of(write).lower()
        assert "CREATE" in text_of(write)

        invalid = await session.call_tool(
            "query_amr_cypher", {"cypher": "MATCH ("}
        )
        assert invalid.is_error is True
        assert "Cypher" in text_of(invalid)

        unknown_tool = await session.call_tool("not_a_tool", {})
        assert unknown_tool.is_error is True
        assert "not_a_tool" in text_of(unknown_tool)

        unknown_entity = await session.call_tool(
            "visualize_resistance_pathway", {"gene": "not-a-real-gene"}
        )
        assert unknown_entity.is_error is True
        assert "Unknown gene" in text_of(unknown_entity)
        assert "search_amr_graph" in text_of(unknown_entity)

        missing_node = await session.call_tool(
            "expand_node", {"nodeId": "not-a-real-node"}
        )
        assert missing_node.is_error is True
        assert "Node not found" in text_of(missing_node)

        missing_selector = await session.call_tool(
            "visualize_resistance_pathway", {}
        )
        assert missing_selector.is_error is True
        assert "at least one" in text_of(missing_selector)


def test_missing_database_subprocess_fails_with_setup_command(tmp_path):
    missing = tmp_path / "missing.rl"
    environment = os.environ.copy()
    environment["AMR_DB_PATH"] = str(missing)
    completed = subprocess.run(
        [sys.executable, str(server.REPOSITORY_ROOT / "mcp" / "server.py")],
        cwd=server.REPOSITORY_ROOT,
        env=environment,
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )
    assert completed.returncode != 0
    assert str(missing) in completed.stderr
    assert "etl/build_relate_db.py" in completed.stderr


def test_missing_widget_names_build_command(db_path, tmp_path):
    missing = tmp_path / "missing-widget.html"
    with pytest.raises(server.StartupError) as error:
        server.create_server(db_path=db_path, widget_path=missing)
    assert str(missing) in str(error.value)
    assert "cd frontend && npm run build:mcp" in str(error.value)
