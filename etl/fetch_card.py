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


class FetchError(Exception):
    pass


def broadstreet_url(version):
    return f"{BASE_URL}/download/0/broadstreet-v{version}.tar.bz2"


def prevalence_url(version):
    return f"{BASE_URL}/download/6/prevalence-v{version}.tar.bz2"


def _version_key(version):
    return tuple(int(part) for part in version.split("."))


def _latest_version_from_html(html):
    versions = re.findall(r"broadstreet-v(\d+(?:\.\d+)+)\.tar\.bz2", html)
    if not versions:
        raise ValueError("No CARD Broad Street archive version found")
    return max(versions, key=_version_key)


def discover_latest_version(html=None):
    try:
        if html is None:
            response = urllib.request.urlopen(DOWNLOAD_PAGE_URL)
            try:
                html = response.read().decode("utf-8", errors="replace")
            finally:
                response.close()
        return _latest_version_from_html(html)
    except (OSError, ValueError, http.client.HTTPException) as exc:
        print(
            f"Could not discover the latest CARD version ({exc}); "
            f"using pinned version {DEFAULT_VERSION}.",
            file=sys.stderr,
        )
        return DEFAULT_VERSION


def download_aro_index(version, raw_dir, force=False):
    raw_dir = Path(raw_dir)
    output = raw_dir / "aro_index.tsv"
    if output.exists() and not force:
        print(f"Using existing {output}")
        return output

    raw_dir.mkdir(parents=True, exist_ok=True)
    partial = output.with_name(output.name + ".part")
    partial.unlink(missing_ok=True)
    url = broadstreet_url(version)
    response = urllib.request.urlopen(url)
    try:
        extracted = False
        with tarfile.open(fileobj=response, mode="r|bz2") as archive:
            for member in archive:
                if not member.isfile() or os.path.basename(member.name) != "aro_index.tsv":
                    continue
                source = archive.extractfile(member)
                if source is None:
                    raise FetchError(f"Could not read aro_index.tsv from {url}")
                with source, partial.open("wb") as target:
                    shutil.copyfileobj(source, target)
                extracted = True
                break
        if not extracted:
            raise FetchError(f"aro_index.tsv was not found in {url}")
        partial.replace(output)
    except Exception:
        partial.unlink(missing_ok=True)
        raise
    finally:
        response.close()

    print(f"Extracted {output}")
    return output


def download_prevalence(version, raw_dir, force=False):
    raw_dir = Path(raw_dir)
    output = raw_dir / "card_prevalence.txt"
    if output.exists() and not force:
        print(f"Using existing {output}")
        return output

    raw_dir.mkdir(parents=True, exist_ok=True)
    partial = output.with_name(output.name + ".part")
    partial.unlink(missing_ok=True)
    url = prevalence_url(version)
    response = urllib.request.urlopen(url)
    try:
        extracted = False
        with tarfile.open(fileobj=response, mode="r|bz2") as archive:
            for member in archive:
                if (
                    not member.isfile()
                    or os.path.basename(member.name) != "card_prevalence.txt.gz"
                ):
                    continue
                source = archive.extractfile(member)
                if source is None:
                    raise FetchError(f"Could not read card_prevalence.txt.gz from {url}")
                with source, gzip.open(source, "rb") as compressed, partial.open("wb") as target:
                    shutil.copyfileobj(compressed, target)
                extracted = True
                break
        if not extracted:
            raise FetchError(f"card_prevalence.txt.gz was not found in {url}")
        partial.replace(output)
    except Exception:
        partial.unlink(missing_ok=True)
        raise
    finally:
        response.close()

    print(f"Extracted {output}")
    return output


def _write_version_metadata(raw_dir, card_version, prevalence_version):
    metadata = {
        "cardVersion": card_version,
        "prevalenceVersion": prevalence_version,
        "retrievedAt": datetime.now(timezone.utc).date().isoformat(),
    }
    output = Path(raw_dir) / "version.json"
    output.write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return output


def _print_manual_instructions(card_version, prevalence_version, raw_dir, error):
    print(f"CARD download failed: {error}", file=sys.stderr)
    print("Download and extract the required files manually:", file=sys.stderr)
    print(f"  {broadstreet_url(card_version)}", file=sys.stderr)
    print(f"    Extract aro_index.tsv to {Path(raw_dir) / 'aro_index.tsv'}", file=sys.stderr)
    print(f"  {prevalence_url(prevalence_version)}", file=sys.stderr)
    print(
        "    Extract card_prevalence.txt.gz and decompress it to "
        f"{Path(raw_dir) / 'card_prevalence.txt'}",
        file=sys.stderr,
    )


def main(argv: Optional[Sequence[str]] = None):
    parser = argparse.ArgumentParser(description="Download the CARD files required by the AMR ETL.")
    parser.add_argument("--version", help="CARD Broad Street archive version")
    parser.add_argument("--prevalence-version", help="CARD prevalence archive version")
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR, help="Raw data output directory")
    parser.add_argument("--force", action="store_true", help="Replace files that already exist")
    args = parser.parse_args(argv)

    latest_version = None
    if args.version is None or args.prevalence_version is None:
        latest_version = discover_latest_version()
    card_version = args.version or latest_version
    prevalence_version = args.prevalence_version or latest_version

    try:
        download_aro_index(card_version, args.raw_dir, force=args.force)
        download_prevalence(prevalence_version, args.raw_dir, force=args.force)
        metadata_path = _write_version_metadata(
            args.raw_dir, card_version, prevalence_version
        )
    except (OSError, tarfile.TarError, EOFError, FetchError, http.client.HTTPException) as exc:
        _print_manual_instructions(
            card_version, prevalence_version, args.raw_dir, exc
        )
        return 1

    print(f"Wrote {metadata_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
