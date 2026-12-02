import formatting
import markdown as markdown_helpers
import queries


def gene_node(accession="ARO:3002312"):
    return {
        "id": "gene_aro3002312",
        "label": "ResistanceGene",
        "properties": {
            "id": "gene_aro3002312",
            "name": "KPC-2",
            "aroAccession": accession,
        },
    }


def test_gene_link_only_cites_valid_ascii_accessions():
    assert (
        markdown_helpers.gene_link(gene_node())
        == "[KPC-2](https://card.mcmaster.ca/aro/3002312)"
    )
    for accession in ("ARO:１２３", "ARO:12x", "aro:123", None):
        assert markdown_helpers.gene_link(gene_node(accession)) == "KPC-2"


def test_markdown_cell_and_value_escape_and_render_nulls():
    assert formatting.markdown_cell(None) == "—"
    assert formatting.markdown_cell("a|b\nc") == "a\\|b c"

    relationship = {
        "id": 2,
        "kind": "relationship",
        "type": "HARBORS",
        "start_node": 1,
        "end_node": 3,
        "properties": {"perfectPct": None, "source": "CARD"},
    }
    rendered = markdown_helpers.markdown_value(relationship)
    assert rendered.startswith("HARBORS ")
    assert '"perfectPct": "—"' in rendered
    assert markdown_helpers.markdown_value({"nested": [None]}) == '{"nested": ["—"]}'


def test_with_gene_citations_appends_missing_citations_once():
    graph = {"nodes": [gene_node()], "rels": []}
    citation = "[KPC-2](https://card.mcmaster.ca/aro/3002312)"

    already_cited = f"Already cites {citation}"
    assert formatting.with_gene_citations(already_cited, graph) == already_cited

    appended = formatting.with_gene_citations("No citation here", graph)
    assert appended.startswith("No citation here")
    assert appended.count(citation) == 1
    assert "ARO citations:" in appended


def test_search_markdown_renders_citations_and_priority_column():
    graph = {
        "nodes": [
            gene_node(),
            {
                "id": "path_klebsiella_pneumoniae",
                "label": "Pathogen",
                "properties": {
                    "id": "path_klebsiella_pneumoniae",
                    "name": "Klebsiella pneumoniae",
                    "isPriority": True,
                },
            },
        ],
        "rels": [],
    }
    result = queries.QueryResult(markdown="", graph=graph)
    filters = {
        "priorityOnly": True,
        "minPrevalence": 0.25,
        "includeStrictVariants": False,
    }
    rendered = formatting.search_markdown("KPC", result, filters)
    assert "| Type | Name | ID | Priority pathogen |" in rendered
    assert "https://card.mcmaster.ca/aro/3002312" in rendered
    assert "| Pathogen | Klebsiella pneumoniae | path_klebsiella_pneumoniae | True |" in rendered
    assert "priorityOnly=true" in rendered
    assert "minPrevalence=0.25" in rendered
    assert "includeStrictVariants=false" in rendered


def test_search_markdown_falls_back_to_query_markdown_when_empty():
    result = queries.QueryResult(markdown="nothing found", graph={"nodes": [], "rels": []})
    filters = {
        "priorityOnly": True,
        "minPrevalence": 0.25,
        "includeStrictVariants": False,
    }
    assert formatting.search_markdown("x", result, filters) == "nothing found"


def test_filter_summary_includes_optional_plasmid_flag():
    filters = {
        "priorityOnly": False,
        "minPrevalence": 0,
        "includeStrictVariants": True,
    }
    assert (
        formatting.filter_summary(filters, plasmid_only=True)
        == "priorityOnly=false, minPrevalence=0, "
        "includeStrictVariants=true, plasmidOnly=true"
    )
