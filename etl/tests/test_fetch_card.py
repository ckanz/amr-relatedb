import gzip
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import urllib.error

import fetch_card

FIXTURES = Path(__file__).parent / "fixtures"


class CloseTrackingResponse(io.BytesIO):
    def __init__(self, content):
        super().__init__(content)
        self.close_called = False

    def close(self):
        self.close_called = True
        super().close()


def make_tar_bz2(members):
    content = io.BytesIO()
    with tarfile.open(fileobj=content, mode="w:bz2") as archive:
        for name, data in members:
            member = tarfile.TarInfo(name=name)
            member.size = len(data)
            archive.addfile(member, io.BytesIO(data))
    return content.getvalue()


def test_discovers_latest_version_from_saved_download_page():
    html = (FIXTURES / "card_download.html").read_text(encoding="utf-8")

    assert fetch_card.discover_latest_version(html) == "4.0.2"


def test_version_discovery_falls_back_when_network_fails(monkeypatch, capsys):
    def fail(_url):
        raise urllib.error.URLError("offline")

    monkeypatch.setattr(fetch_card.urllib.request, "urlopen", fail)

    assert fetch_card.discover_latest_version() == fetch_card.DEFAULT_VERSION
    assert "using pinned version 4.0.2" in capsys.readouterr().err


def test_archive_url_construction():
    assert fetch_card.broadstreet_url("4.0.2") == (
        "https://card.mcmaster.ca/download/0/broadstreet-v4.0.2.tar.bz2"
    )
    assert fetch_card.prevalence_url("4.0.2") == (
        "https://card.mcmaster.ca/download/6/prevalence-v4.0.2.tar.bz2"
    )


def test_extracts_aro_index_from_nested_archive_member(monkeypatch, tmp_path):
    expected = b"ARO Accession\tARO Name\nARO:3000001\texample\n"
    archive = make_tar_bz2(
        [
            ("./v4.0.2/nested/aro_index.tsv", expected),
            ("./v4.0.2/sequence_data.fasta", b"must not be extracted"),
        ]
    )
    response = CloseTrackingResponse(archive)
    monkeypatch.setattr(
        fetch_card.urllib.request, "urlopen", lambda _url: response
    )

    output = fetch_card.download_aro_index("4.0.2", tmp_path)

    assert output == tmp_path / "aro_index.tsv"
    assert output.read_bytes() == expected
    assert not (tmp_path / "sequence_data.fasta").exists()
    assert response.close_called


def test_streams_and_decompresses_prevalence_then_closes_response(
    monkeypatch, tmp_path
):
    expected = b"ARO Accession\tPathogen\nARO:3000001\tEscherichia coli\n"
    archive = make_tar_bz2(
        [
            ("./nested/card_prevalence.txt.gz", gzip.compress(expected)),
            ("./nested/unneeded.dat", b"must not be extracted"),
        ]
    )
    response = CloseTrackingResponse(archive)
    monkeypatch.setattr(
        fetch_card.urllib.request, "urlopen", lambda _url: response
    )

    output = fetch_card.download_prevalence("4.0.2", tmp_path)

    assert output == tmp_path / "card_prevalence.txt"
    assert output.read_bytes() == expected
    assert not (tmp_path / "card_prevalence.txt.gz").exists()
    assert not (tmp_path / "unneeded.dat").exists()
    assert response.close_called


def test_existing_outputs_skip_network_and_version_metadata_is_written(
    monkeypatch, tmp_path
):
    aro_index = tmp_path / "aro_index.tsv"
    prevalence = tmp_path / "card_prevalence.txt"
    aro_index.write_text("existing ARO data", encoding="utf-8")
    prevalence.write_text("existing prevalence data", encoding="utf-8")

    def fail(_url):
        raise AssertionError("Network must not be used when outputs exist")

    monkeypatch.setattr(fetch_card.urllib.request, "urlopen", fail)

    result = fetch_card.main(
        [
            "--version",
            "4.0.2",
            "--prevalence-version",
            "4.0.1",
            "--raw-dir",
            str(tmp_path),
        ]
    )

    assert result == 0
    assert aro_index.read_text(encoding="utf-8") == "existing ARO data"
    assert prevalence.read_text(encoding="utf-8") == "existing prevalence data"
    metadata = json.loads((tmp_path / "version.json").read_text(encoding="utf-8"))
    assert metadata["cardVersion"] == "4.0.2"
    assert metadata["prevalenceVersion"] == "4.0.1"
    assert len(metadata["retrievedAt"]) == 10


def test_network_failure_returns_nonzero_and_prints_manual_instructions(
    monkeypatch, tmp_path, capsys
):
    def fail(_url):
        raise urllib.error.URLError("offline")

    monkeypatch.setattr(fetch_card.urllib.request, "urlopen", fail)

    result = fetch_card.main(
        [
            "--version",
            "4.0.2",
            "--prevalence-version",
            "4.0.2",
            "--raw-dir",
            str(tmp_path),
        ]
    )

    captured = capsys.readouterr()
    assert result != 0
    assert "Download and extract the required files manually" in captured.err
    assert fetch_card.broadstreet_url("4.0.2") in captured.err
    assert fetch_card.prevalence_url("4.0.2") in captured.err
    assert str(tmp_path / "aro_index.tsv") in captured.err
    assert str(tmp_path / "card_prevalence.txt") in captured.err


def test_cli_help_runs_in_subprocess():
    script = Path(fetch_card.__file__).resolve()

    result = subprocess.run(
        [sys.executable, str(script), "--help"],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )

    assert result.returncode == 0
    assert "--prevalence-version" in result.stdout
    assert "--force" in result.stdout
