import gzip
import io
import json
from pathlib import Path
import tarfile

import fetch_card

ARO_DATA = b"ARO Accession\tARO Name\nARO:3000001\texample\n"
CARD_DATA = b'{"1":{"ARO_accession":"3000001","ARO_description":"Example gene."}}'
ARO_JSON_DATA = b'[{"accession":"ARO:3000001","description":"Example gene."}]'
PREVALENCE_DATA = b"ARO Accession\tPathogen\nARO:3000001\tExample species\n"


def make_archive(members):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:bz2") as archive:
        for name, data in members:
            info = tarfile.TarInfo(name)
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
    return buffer.getvalue()


ARO_ARCHIVE = make_archive(
    [
        ("./nested/aro_index.tsv", ARO_DATA),
        ("./nested/card.json", CARD_DATA),
        ("./nested/aro.json", ARO_JSON_DATA),
    ]
)
PREVALENCE_ARCHIVE = make_archive(
    [("./nested/card_prevalence.txt.gz", gzip.compress(PREVALENCE_DATA))]
)


def serve(monkeypatch, responses, calls=None):
    def urlopen(url, timeout=None):
        if calls is not None:
            calls.append(url)
        content = responses[url]
        if isinstance(content, Exception):
            raise content
        return io.BytesIO(content)

    monkeypatch.setattr(fetch_card.urllib.request, "urlopen", urlopen)


def archives():
    return {
        fetch_card.BROADSTREET_URL: ARO_ARCHIVE,
        fetch_card.PREVALENCE_URL: PREVALENCE_ARCHIVE,
    }


def read_version(raw_dir):
    return json.loads((raw_dir / "version.json").read_text(encoding="utf-8"))


def test_streams_extracts_and_records_versions(monkeypatch, tmp_path):
    calls = []
    serve(monkeypatch, archives(), calls)

    assert fetch_card.main(["--raw-dir", str(tmp_path)]) == 0

    assert calls.count(fetch_card.BROADSTREET_URL) == 1
    assert (tmp_path / "aro_index.tsv").read_bytes() == ARO_DATA
    assert (tmp_path / "card.json").read_bytes() == CARD_DATA
    assert (tmp_path / "aro.json").read_bytes() == ARO_JSON_DATA
    assert (tmp_path / "card_prevalence.txt").read_bytes() == PREVALENCE_DATA
    assert not (tmp_path / "card_prevalence.txt.gz").exists()
    assert not list(tmp_path.glob("*.part"))
    version = read_version(tmp_path)
    assert version["cardVersion"] == fetch_card.CARD_VERSION
    assert version["prevalenceVersion"] == fetch_card.CARD_VERSION
    assert len(version["retrievedAt"]) == 10


def test_existing_files_skip_downloads(monkeypatch, tmp_path):
    (tmp_path / "aro_index.tsv").write_text("existing ARO", encoding="utf-8")
    (tmp_path / "card.json").write_text("existing CARD", encoding="utf-8")
    (tmp_path / "card_prevalence.txt").write_text(
        "existing prevalence", encoding="utf-8"
    )

    def fail(*_args, **_kwargs):
        raise AssertionError("network must not be used when files exist")

    monkeypatch.setattr(fetch_card.urllib.request, "urlopen", fail)

    assert fetch_card.main(["--raw-dir", str(tmp_path)]) == 0
    assert (tmp_path / "aro_index.tsv").read_text(encoding="utf-8") == "existing ARO"
    assert (tmp_path / "card.json").read_text(encoding="utf-8") == "existing CARD"
    assert (tmp_path / "card_prevalence.txt").read_text(
        encoding="utf-8"
    ) == "existing prevalence"


def test_force_overwrites_existing_files(monkeypatch, tmp_path):
    (tmp_path / "aro_index.tsv").write_text("old ARO", encoding="utf-8")
    (tmp_path / "card.json").write_text("old CARD", encoding="utf-8")
    (tmp_path / "aro.json").write_text("old ARO JSON", encoding="utf-8")
    (tmp_path / "card_prevalence.txt").write_text("old prevalence", encoding="utf-8")
    calls = []
    serve(monkeypatch, archives(), calls)

    assert fetch_card.main(["--raw-dir", str(tmp_path), "--force"]) == 0

    assert calls.count(fetch_card.BROADSTREET_URL) == 1
    assert (tmp_path / "aro_index.tsv").read_bytes() == ARO_DATA
    assert (tmp_path / "card.json").read_bytes() == CARD_DATA
    assert (tmp_path / "aro.json").read_bytes() == ARO_JSON_DATA
    assert (tmp_path / "card_prevalence.txt").read_bytes() == PREVALENCE_DATA


def test_broadstreet_partial_cache_preserves_existing_members(monkeypatch, tmp_path):
    (tmp_path / "aro_index.tsv").write_text("cached ARO", encoding="utf-8")
    (tmp_path / "aro.json").write_text("cached ARO JSON", encoding="utf-8")
    calls = []
    serve(monkeypatch, archives(), calls)

    assert fetch_card.main(["--raw-dir", str(tmp_path)]) == 0

    assert calls.count(fetch_card.BROADSTREET_URL) == 1
    assert (tmp_path / "aro_index.tsv").read_text(encoding="utf-8") == "cached ARO"
    assert (tmp_path / "aro.json").read_text(encoding="utf-8") == "cached ARO JSON"
    assert (tmp_path / "card.json").read_bytes() == CARD_DATA


def test_broadstreet_allows_an_absent_optional_aro_json(monkeypatch, tmp_path):
    responses = archives()
    responses[fetch_card.BROADSTREET_URL] = make_archive(
        [("./aro_index.tsv", ARO_DATA), ("./card.json", CARD_DATA)]
    )
    calls = []
    serve(monkeypatch, responses, calls)

    assert fetch_card.main(["--raw-dir", str(tmp_path)]) == 0

    assert calls.count(fetch_card.BROADSTREET_URL) == 1
    assert not (tmp_path / "aro.json").exists()
    assert not list(tmp_path.glob("*.part"))


def test_broadstreet_failure_cleans_partials_and_preserves_existing_files(
    monkeypatch, tmp_path
):
    (tmp_path / "aro_index.tsv").write_text("old ARO", encoding="utf-8")
    (tmp_path / "card.json").write_text("old CARD", encoding="utf-8")
    responses = archives()
    responses[fetch_card.BROADSTREET_URL] = make_archive(
        [("./aro_index.tsv", ARO_DATA)]
    )
    serve(monkeypatch, responses)

    assert fetch_card.main(["--raw-dir", str(tmp_path), "--force"]) == 1

    assert (tmp_path / "aro_index.tsv").read_text(encoding="utf-8") == "old ARO"
    assert (tmp_path / "card.json").read_text(encoding="utf-8") == "old CARD"
    assert not list(tmp_path.glob("*.part"))
