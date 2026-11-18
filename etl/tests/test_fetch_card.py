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


def fake_archives(monkeypatch, responses, calls=None):
    def urlopen(url, timeout=None):
        if calls is not None:
            calls.append((url, timeout))
        content = responses[url]
        if isinstance(content, Exception):
            raise content
        return CloseTrackingResponse(content)

    monkeypatch.setattr(fetch_card.urllib.request, "urlopen", urlopen)


def aro_archive(data=b"aro data\n"):
    return make_tar_bz2([("./aro_index.tsv", data)])


def prevalence_archive(data=b"prevalence data\n"):
    return make_tar_bz2([("./card_prevalence.txt.gz", gzip.compress(data))])


def read_version(raw_dir):
    return json.loads((raw_dir / "version.json").read_text(encoding="utf-8"))


def test_discovers_latest_version_of_each_archive_from_saved_download_page():
    html = (FIXTURES / "card_download.html").read_text(encoding="utf-8")

    assert fetch_card.discover_latest_versions(html) == {
        "cardVersion": "4.0.2",
        "prevalenceVersion": "4.0.1",
    }


def test_missing_archive_link_falls_back_to_pinned_version(capsys):
    html = '<a href="/download/0/broadstreet-v4.1.0.tar.bz2">CARD</a>'

    assert fetch_card.discover_latest_versions(html) == {
        "cardVersion": "4.1.0",
        "prevalenceVersion": fetch_card.DEFAULT_VERSION,
    }
    assert "prevalence" in capsys.readouterr().err


def test_version_discovery_falls_back_when_network_fails(monkeypatch, capsys):
    calls = []
    fake_archives(
        monkeypatch,
        {fetch_card.DOWNLOAD_PAGE_URL: urllib.error.URLError("offline")},
        calls,
    )

    assert fetch_card.discover_latest_versions() == {
        "cardVersion": fetch_card.DEFAULT_VERSION,
        "prevalenceVersion": fetch_card.DEFAULT_VERSION,
    }
    assert "using pinned version 4.0.2" in capsys.readouterr().err
    assert calls == [(fetch_card.DOWNLOAD_PAGE_URL, fetch_card.TIMEOUT_SECONDS)]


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
    calls = []

    def urlopen(url, timeout=None):
        calls.append((url, timeout))
        return response

    monkeypatch.setattr(fetch_card.urllib.request, "urlopen", urlopen)

    output, downloaded = fetch_card.download_aro_index("4.0.2", tmp_path)

    assert downloaded
    assert output == tmp_path / "aro_index.tsv"
    assert output.read_bytes() == expected
    assert not (tmp_path / "sequence_data.fasta").exists()
    assert response.close_called
    assert calls == [(fetch_card.broadstreet_url("4.0.2"), fetch_card.TIMEOUT_SECONDS)]


def test_streams_and_decompresses_prevalence_then_closes_response(
    monkeypatch, tmp_path
):
    expected = b"ARO Accession\tPathogen\nARO:3000001\tExample species\n"
    archive = make_tar_bz2(
        [
            ("./nested/card_prevalence.txt.gz", gzip.compress(expected)),
            ("./nested/unneeded.dat", b"must not be extracted"),
        ]
    )
    response = CloseTrackingResponse(archive)
    monkeypatch.setattr(
        fetch_card.urllib.request, "urlopen", lambda _url, timeout=None: response
    )

    output, downloaded = fetch_card.download_prevalence("4.0.2", tmp_path)

    assert downloaded
    assert output == tmp_path / "card_prevalence.txt"
    assert output.read_bytes() == expected
    assert not (tmp_path / "card_prevalence.txt.gz").exists()
    assert not (tmp_path / "unneeded.dat").exists()
    assert response.close_called


def test_download_records_versions_and_retrieval_date(monkeypatch, tmp_path):
    fake_archives(
        monkeypatch,
        {
            fetch_card.broadstreet_url("4.0.2"): aro_archive(),
            fetch_card.prevalence_url("4.0.1"): prevalence_archive(),
        },
    )
    monkeypatch.setattr(fetch_card, "_today", lambda: "2026-01-02")

    result = fetch_card.main(
        ["--version", "4.0.2", "--prevalence-version", "4.0.1", "--raw-dir", str(tmp_path)]
    )

    assert result == 0
    assert read_version(tmp_path) == {
        "cardVersion": "4.0.2",
        "prevalenceVersion": "4.0.1",
        "retrievedAt": "2026-01-02",
    }


def test_skipped_downloads_leave_existing_version_metadata_untouched(
    monkeypatch, tmp_path, capsys
):
    (tmp_path / "aro_index.tsv").write_text("existing ARO data", encoding="utf-8")
    (tmp_path / "card_prevalence.txt").write_text("existing prevalence", encoding="utf-8")
    version_file = tmp_path / "version.json"
    original = (
        '{"cardVersion": "4.0.1", "prevalenceVersion": "4.0.1", '
        '"retrievedAt": "2025-01-01"}\n'
    )
    version_file.write_text(original, encoding="utf-8")

    def fail(_url, timeout=None):
        raise AssertionError("Network must not be used when outputs exist")

    monkeypatch.setattr(fetch_card.urllib.request, "urlopen", fail)
    monkeypatch.setattr(fetch_card, "_today", lambda: "2026-01-02")

    result = fetch_card.main(
        ["--version", "4.0.2", "--prevalence-version", "4.0.2", "--raw-dir", str(tmp_path)]
    )

    assert result == 0
    assert version_file.read_text(encoding="utf-8") == original
    assert (tmp_path / "aro_index.tsv").read_text(encoding="utf-8") == "existing ARO data"
    assert "--force" in capsys.readouterr().out


def test_existing_files_without_metadata_record_requested_versions_with_warning(
    monkeypatch, tmp_path, capsys
):
    (tmp_path / "aro_index.tsv").write_text("manual ARO data", encoding="utf-8")
    (tmp_path / "card_prevalence.txt").write_text("manual prevalence", encoding="utf-8")

    def fail(_url, timeout=None):
        raise AssertionError("Network must not be used when outputs exist")

    monkeypatch.setattr(fetch_card.urllib.request, "urlopen", fail)
    monkeypatch.setattr(fetch_card, "_today", lambda: "2026-01-02")

    result = fetch_card.main(
        ["--version", "4.0.2", "--prevalence-version", "4.0.1", "--raw-dir", str(tmp_path)]
    )

    assert result == 0
    assert read_version(tmp_path) == {
        "cardVersion": "4.0.2",
        "prevalenceVersion": "4.0.1",
        "retrievedAt": "2026-01-02",
    }
    assert "no recorded cardVersion" in capsys.readouterr().err


def test_mixed_download_updates_only_metadata_for_downloaded_file(
    monkeypatch, tmp_path
):
    (tmp_path / "card_prevalence.txt").write_text("existing prevalence", encoding="utf-8")
    (tmp_path / "version.json").write_text(
        '{"cardVersion": "4.0.1", "prevalenceVersion": "4.0.0", '
        '"retrievedAt": "2025-01-01"}\n',
        encoding="utf-8",
    )
    fake_archives(monkeypatch, {fetch_card.broadstreet_url("4.0.2"): aro_archive()})
    monkeypatch.setattr(fetch_card, "_today", lambda: "2026-01-02")

    result = fetch_card.main(
        ["--version", "4.0.2", "--prevalence-version", "4.0.1", "--raw-dir", str(tmp_path)]
    )

    assert result == 0
    assert read_version(tmp_path) == {
        "cardVersion": "4.0.2",
        "prevalenceVersion": "4.0.0",
        "retrievedAt": "2026-01-02",
    }


def test_partial_failure_records_only_completed_download(monkeypatch, tmp_path, capsys):
    fake_archives(
        monkeypatch,
        {
            fetch_card.broadstreet_url("4.0.2"): aro_archive(),
            fetch_card.prevalence_url("4.0.2"): urllib.error.URLError("offline"),
        },
    )
    monkeypatch.setattr(fetch_card, "_today", lambda: "2026-01-02")

    result = fetch_card.main(
        ["--version", "4.0.2", "--prevalence-version", "4.0.2", "--raw-dir", str(tmp_path)]
    )

    assert result == 1
    assert read_version(tmp_path) == {
        "cardVersion": "4.0.2",
        "retrievedAt": "2026-01-02",
    }
    assert not (tmp_path / "card_prevalence.txt").exists()
    assert "Download and extract the required files manually" in capsys.readouterr().err


def test_network_failure_returns_nonzero_and_prints_manual_instructions(
    monkeypatch, tmp_path, capsys
):
    def fail(_url, timeout=None):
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
    assert str(tmp_path / "version.json") in captured.err
    assert not (tmp_path / "version.json").exists()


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
