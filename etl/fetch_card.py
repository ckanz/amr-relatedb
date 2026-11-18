import argparse
import gzip
import http.client
import json
import os
from datetime import datetime, timezone
from pathlib import Path
import re
import shutil
import sys
import tarfile
from typing import Optional, Sequence
import urllib.error
import urllib.request

BASE_URL = "https://card.mcmaster.ca"
DOWNLOAD_PAGE_URL = f"{BASE_URL}/download"
DEFAULT_VERSION = "4.0.2"
DEFAULT_RAW_DIR = Path(__file__).resolve().parent / "raw_data"
TIMEOUT_SECONDS = 60
ARCHIVE_PREFIXES = {
    "cardVersion": "broadstreet",
    "prevalenceVersion": "prevalence",
}


class FetchError(Exception):
    pass


def broadstreet_url(version):
    return f"{BASE_URL}/download/0/broadstreet-v{version}.tar.bz2"


def prevalence_url(version):
    return f"{BASE_URL}/download/6/prevalence-v{version}.tar.bz2"


def _open(url):
    return urllib.request.urlopen(url, timeout=TIMEOUT_SECONDS)


def _version_key(version):
    return tuple(int(part) for part in version.split("."))


def _latest_version_from_html(html, prefix):
    versions = re.findall(rf"{prefix}-v(\d+(?:\.\d+)+)\.tar\.bz2", html)
    if not versions:
        raise ValueError(f"No CARD {prefix} archive version found")
    return max(versions, key=_version_key)


def _fetch_download_page():
    try:
        response = _open(DOWNLOAD_PAGE_URL)
        try:
            return response.read().decode("utf-8", errors="replace")
        finally:
            response.close()
    except (OSError, http.client.HTTPException) as exc:
        print(
            f"Could not read the CARD download page ({exc}); "
            f"using pinned version {DEFAULT_VERSION}.",
            file=sys.stderr,
        )
        return None


def discover_latest_versions(html=None):
    if html is None:
        html = _fetch_download_page()
    versions = {}
    for field, prefix in ARCHIVE_PREFIXES.items():
        if html is None:
            versions[field] = DEFAULT_VERSION
            continue
        try:
            versions[field] = _latest_version_from_html(html, prefix)
        except ValueError as exc:
            print(
                f"Could not discover the latest CARD {prefix} version ({exc}); "
                f"using pinned version {DEFAULT_VERSION}.",
                file=sys.stderr,
            )
            versions[field] = DEFAULT_VERSION
    return versions


def _extract_member(url, member_name, output, transform=None):
    output.parent.mkdir(parents=True, exist_ok=True)
    partial = output.with_name(output.name + ".part")
    partial.unlink(missing_ok=True)
    response = _open(url)
    try:
        extracted = False
        with tarfile.open(fileobj=response, mode="r|bz2") as archive:
            for member in archive:
                if not member.isfile() or os.path.basename(member.name) != member_name:
                    continue
                source = archive.extractfile(member)
                if source is None:
                    raise FetchError(f"Could not read {member_name} from {url}")
                with source:
                    reader = transform(source) if transform else source
                    with reader, partial.open("wb") as target:
                        shutil.copyfileobj(reader, target)
                extracted = True
                break
        if not extracted:
            raise FetchError(f"{member_name} was not found in {url}")
        partial.replace(output)
    except Exception:
        partial.unlink(missing_ok=True)
        raise
    finally:
        response.close()


def download_aro_index(version, raw_dir, force=False):
    output = Path(raw_dir) / "aro_index.tsv"
    if output.exists() and not force:
        print(f"Using existing {output}")
        return output, False
    _extract_member(broadstreet_url(version), "aro_index.tsv", output)
    print(f"Extracted {output}")
    return output, True


def download_prevalence(version, raw_dir, force=False):
    output = Path(raw_dir) / "card_prevalence.txt"
    if output.exists() and not force:
        print(f"Using existing {output}")
        return output, False
    _extract_member(
        prevalence_url(version),
        "card_prevalence.txt.gz",
        output,
        transform=lambda source: gzip.open(source, "rb"),
    )
    print(f"Extracted {output}")
    return output, True


def _today():
    return datetime.now(timezone.utc).date().isoformat()


def _read_version_metadata(raw_dir):
    path = Path(raw_dir) / "version.json"
    if not path.exists():
        return {}
    try:
        metadata = json.loads(path.read_text(encoding="utf-8"))
    except ValueError:
        print(f"Ignoring unreadable {path}", file=sys.stderr)
        return {}
    return metadata if isinstance(metadata, dict) else {}


def _write_version_metadata(raw_dir, metadata):
    output = Path(raw_dir) / "version.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    return output


def _record_existing(metadata, field, version, path):
    recorded = metadata.get(field)
    if recorded is None:
        print(
            f"Warning: no recorded {field} for existing {path}; recording {version}. "
            "Run with --force to re-download if this is not the file's version.",
            file=sys.stderr,
        )
        metadata[field] = version
        metadata.setdefault("retrievedAt", _today())
        return True
    if recorded != version:
        print(
            f"Existing {path} is CARD {recorded}; {version} is available. "
            "Run with --force to update it."
        )
    return False


def _print_manual_instructions(card_version, prevalence_version, raw_dir, error):
    raw_dir = Path(raw_dir)
    print(f"CARD download failed: {error}", file=sys.stderr)
    print("Download and extract the required files manually:", file=sys.stderr)
    print(f"  {broadstreet_url(card_version)}", file=sys.stderr)
    print(f"    Extract aro_index.tsv to {raw_dir / 'aro_index.tsv'}", file=sys.stderr)
    print(f"  {prevalence_url(prevalence_version)}", file=sys.stderr)
    print(
        "    Extract card_prevalence.txt.gz and decompress it to "
        f"{raw_dir / 'card_prevalence.txt'}",
        file=sys.stderr,
    )
    print(
        "  Then rerun this script with --version and --prevalence-version set to "
        f"the downloaded versions to record them in {raw_dir / 'version.json'}",
        file=sys.stderr,
    )


def main(argv: Optional[Sequence[str]] = None):
    parser = argparse.ArgumentParser(description="Download the CARD files required by the AMR ETL.")
    parser.add_argument("--version", help="CARD Broad Street archive version")
    parser.add_argument("--prevalence-version", help="CARD prevalence archive version")
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR, help="Raw data output directory")
    parser.add_argument("--force", action="store_true", help="Replace files that already exist")
    args = parser.parse_args(argv)

    versions = {"cardVersion": args.version, "prevalenceVersion": args.prevalence_version}
    if None in versions.values():
        latest = discover_latest_versions()
        versions = {field: value or latest[field] for field, value in versions.items()}

    downloads = (
        ("cardVersion", download_aro_index),
        ("prevalenceVersion", download_prevalence),
    )
    metadata_path = Path(args.raw_dir) / "version.json"
    try:
        for field, download in downloads:
            path, downloaded = download(versions[field], args.raw_dir, force=args.force)
            metadata = _read_version_metadata(args.raw_dir)
            if downloaded:
                metadata[field] = versions[field]
                metadata["retrievedAt"] = _today()
                changed = True
            else:
                changed = _record_existing(metadata, field, versions[field], path)
            if changed:
                _write_version_metadata(args.raw_dir, metadata)
    except (OSError, tarfile.TarError, EOFError, FetchError, http.client.HTTPException) as exc:
        _print_manual_instructions(
            versions["cardVersion"], versions["prevalenceVersion"], args.raw_dir, exc
        )
        return 1

    print(f"Version metadata: {metadata_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
