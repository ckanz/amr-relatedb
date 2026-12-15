from wire import (
    HARBORS_PREVALENCE_PROPERTIES,
    NODE_LABELS,
    field,
    numeric_id,
    prop,
    to_graph_data,
    wire_node,
    wire_relationship,
)


def test_field_prefers_attributes_over_mapping_keys():
    class Native:
        def __init__(self):
            self.id = 7
            self.properties = {"id": "domain"}

        def __getitem__(self, key):
            return {"id": "mapping"}[key]

    class NativeMapping(Native, dict):
        pass

    native = NativeMapping()
    # Attributes must win for internal Relate values.
    assert field(native, "id") == 7
    assert field({"id": "mapping"}, "id") == "mapping"
    assert field({}, "missing", default="fallback") == "fallback"


def test_numeric_id_rejects_booleans():
    assert numeric_id(1)
    assert numeric_id(1.5)
    assert not numeric_id(True)
    assert not numeric_id("1")


def test_wire_node_and_relationship_reject_malformed_values():
    assert wire_node({"id": "domain", "labels": ["Pathogen"], "properties": {}}) is None
    assert wire_node({"id": 1, "labels": "Pathogen", "properties": {}}) is None
    assert wire_node({"id": 1, "labels": ["Pathogen"], "properties": "bad"}) is None
    assert (
        wire_relationship(
            {
                "id": 1,
                "kind": "relationship",
                "type": "HARBORS",
                "start_node": 1,
                "end_node": "two",
                "properties": {},
            }
        )
        is None
    )


def test_wire_node_restores_nullable_ontology_fields_without_string_coercion():
    expected_fields = {
        "ResistanceGene": ("description",),
        "DrugClass": ("aroAccession", "description"),
        "Mechanism": ("aroAccession", "description"),
    }
    for label, names in expected_fields.items():
        node = wire_node(
            {"id": 1, "labels": [label], "properties": {"id": "domain"}}
        )
        assert node is not None
        for name in names:
            assert name in node["properties"]
            assert node["properties"][name] is None
        assert "null" not in node["properties"].values()

    populated = wire_node(
        {
            "id": 2,
            "labels": ["DrugClass"],
            "properties": {
                "id": "drug_carbapenem",
                "aroAccession": "ARO:0000020",
                "description": "Carbapenems are beta-lactam antibiotics.",
            },
        }
    )
    assert populated is not None
    assert populated["properties"]["aroAccession"] == "ARO:0000020"
    assert populated["properties"]["description"] == (
        "Carbapenems are beta-lactam antibiotics."
    )


def test_wire_relationship_restores_null_harbors_prevalence_fields():
    relationship = wire_relationship(
        {
            "id": 2,
            "kind": "relationship",
            "type": "HARBORS",
            "start_node": 1,
            "end_node": 3,
            "properties": {"perfectPct": 1.0},
        }
    )
    assert relationship is not None
    assert relationship["properties"]["perfectPct"] == 1.0
    for name in HARBORS_PREVALENCE_PROPERTIES:
        assert name in relationship["properties"]
    assert relationship["properties"]["perfectPlasmidPct"] is None


def test_prop_reads_only_mappings():
    assert prop({"properties": {"name": "Gene"}}, "name") == "Gene"
    assert prop({"properties": "bad"}, "name") is None
    assert prop(object(), "name") is None


def test_to_graph_data_drops_unknown_labels_and_dangling_relationships():
    rows = [
        {
            "nested": [
                {
                    "id": 1,
                    "labels": ["Entity", "Pathogen"],
                    "properties": {"id": "p", "name": "Pathogen"},
                },
                {
                    "id": 2,
                    "kind": "node",
                    "labels": ["ResistanceGene"],
                    "properties": {"id": "g", "name": "Gene"},
                },
                {
                    "id": 3,
                    "kind": "relationship",
                    "type": "HARBORS",
                    "start_node": 1,
                    "end_node": 2,
                    "properties": {"perfectPct": None},
                },
                {
                    "id": 4,
                    "kind": "relationship",
                    "type": "HARBORS",
                    "start_node": 1,
                    "end_node": 999,
                    "properties": {},
                },
                {
                    "id": 5,
                    "kind": "node",
                    "labels": ["Unknown"],
                    "properties": {"id": "dropped"},
                },
            ]
        }
    ]
    graph = to_graph_data(rows)
    assert [node["id"] for node in graph["nodes"]] == ["p", "g"]
    assert [rel["id"] for rel in graph["rels"]] == ["p|HARBORS|g"]
    assert graph["nodes"][0]["label"] in NODE_LABELS
