"""Download and extract the CARD files required by the AMR ETL."""

import argparse
import gzip
import json
import shutil
import sys
import tarfile
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

CARD_VERSION = "4.0.2"
BASE_URL = "https://card.mcmaster.ca"
BROADSTREET_URL = f"{BASE_URL}/download/0/broadstreet-v{CARD_VERSION}.tar.bz2"
PREVALENCE_URL = f"{BASE_URL}/download/6/prevalence-v{CARD_VERSION}.tar.bz2"
DEFAULT_RAW_DIR = Path(__file__).resolve().parent / "raw_data"
TIMEOUT_SECONDS = 60


def _download_broadstreet(raw_dir, force=False):
    """Extract all available Broad Street inputs in one streaming tar pass."""
    raw_dir = Path(raw_dir)
    required = ("aro_index.tsv", "card.json")
    optional = ("aro.json",)
    pending = {
        member: raw_dir / member
        for member in required + optional
        if force or not (raw_dir / member).exists()
    }
    for member in required + optional:
        output = raw_dir / member
        if member not in pending:
            print(f"Using existing {output}")

    # An absent optional member must not trigger a download on every invocation.
    if not any(member in pending for member in required):
        return False

    partials = {
        member: output.with_name(output.name + ".part")
        for member, output in pending.items()
    }
    for partial in partials.values():
        partial.unlink(missing_ok=True)
    extracted = set()
    try:
        raw_dir.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(
            BROADSTREET_URL, timeout=TIMEOUT_SECONDS
        ) as response:
            with tarfile.open(fileobj=response, mode="r|bz2") as archive:
                for entry in archive:
                    member = Path(entry.name).name
                    if (
                        not entry.isfile()
                        or member not in pending
                        or member in extracted
                    ):
                        continue
                    source = archive.extractfile(entry)
                    if source is None:
                        raise RuntimeError(
                            f"Could not read {member} from {BROADSTREET_URL}"
                        )
                    with source, partials[member].open("wb") as target:
                        shutil.copyfileobj(source, target)
                    extracted.add(member)

        missing = [
            member
            for member in required
            if member in pending and member not in extracted
        ]
        if missing:
            raise RuntimeError(
                f"{', '.join(missing)} not found in {BROADSTREET_URL}"
            )
        for member in required + optional:
            if member in extracted:
                partials[member].replace(pending[member])
                print(f"Extracted {pending[member]}")
    except BaseException:
        for partial in partials.values():
            partial.unlink(missing_ok=True)
        raise
    return bool(extracted)


def _download(url, member, output, transform=None, force=False):
    """Stream one archive member into ``output`` through a ``.part`` file."""
    output = Path(output)
    if output.exists() and not force:
        print(f"Using existing {output}")
        return False

    partial = output.with_name(output.name + ".part")
    partial.unlink(missing_ok=True)
    try:
        output.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(url, timeout=TIMEOUT_SECONDS) as response:
            with tarfile.open(fileobj=response, mode="r|bz2") as archive:
                for entry in archive:
                    if entry.isfile() and Path(entry.name).name == member:
                        source = archive.extractfile(entry)
                        if source is None:
                            raise RuntimeError(f"Could not read {member} from {url}")
                        with source:
                            reader = transform(source) if transform else source
                            with reader, partial.open("wb") as target:
                                shutil.copyfileobj(reader, target)
                        break
                else:
                    raise RuntimeError(f"{member} not found in {url}")
        partial.replace(output)
    except BaseException:
        partial.unlink(missing_ok=True)
        raise
    print(f"Extracted {output}")
    return True


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Download the CARD files required by the AMR ETL."
    )
    parser.add_argument(
        "--raw-dir", type=Path, default=DEFAULT_RAW_DIR, help="Raw data directory"
    )
    parser.add_argument(
        "--force", action="store_true", help="Replace files that already exist"
    )
    args = parser.parse_args(argv)

    try:
        downloaded = _download_broadstreet(args.raw_dir, force=args.force)
        downloaded = _download(
            PREVALENCE_URL,
            "card_prevalence.txt.gz",
            args.raw_dir / "card_prevalence.txt",
            transform=gzip.open,
            force=args.force,
        ) or downloaded
    except (OSError, tarfile.TarError, RuntimeError) as exc:
        print(f"CARD download failed: {exc}", file=sys.stderr)
        return 1

    version_path = args.raw_dir / "version.json"
    if downloaded or not version_path.exists():
        metadata = {
            "cardVersion": CARD_VERSION,
            "prevalenceVersion": CARD_VERSION,
            "retrievedAt": datetime.now(timezone.utc).date().isoformat(),
        }
        version_path.write_text(
            json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
    print(f"Version metadata: {version_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
