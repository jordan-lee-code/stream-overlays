"""Builds the release files for the song request app: a zip of the app, and the SHA-256 digest the app checks it
against. The same files always give the same zip, byte for byte, so anyone can rebuild it and compare.

    python3 tools/song-requests/release/build.py [output folder]

It writes song-requests-<version>.zip and song-requests-<version>.zip.sha256, and prints the version."""
import hashlib
import sys
import zipfile
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))

import updater  # noqa: E402

LICENSE = APP.parent.parent / "LICENSE"


def build(out):
    version = updater.read_version(APP)
    if version == "0.0.0":
        raise SystemExit("VERSION must hold a plain version such as 1.2.3.")
    # Every plain file in the app's folder that an update is allowed to write, so a new file is shipped without a list to keep up to date.
    # package.json is only for the website's build, and the person's own files are never allowed.
    sources = {path.name: path for path in sorted(APP.iterdir()) if path.is_file() and updater.allowed_name(path.name) and path.name != "package.json"}
    sources["LICENSE"] = LICENSE
    missing = sorted(name for name in updater.REQUIRED + ("LICENSE",) if not sources.get(name) or not sources[name].is_file())
    if missing:
        raise SystemExit("Missing from the app folder: " + ", ".join(missing))
    out.mkdir(parents=True, exist_ok=True)
    target = out / f"song-requests-{version}.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(sources):
            info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))       # a fixed date, so the zip does not change between builds
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (0o755 if name == "start.sh" else 0o644) << 16
            archive.writestr(info, sources[name].read_bytes())
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    (out / (target.name + ".sha256")).write_text(f"{digest}  {target.name}\n", encoding="ascii")
    return version, target, digest


if __name__ == "__main__":
    version, target, digest = build(Path(sys.argv[1]) if len(sys.argv) > 1 else APP.parent.parent / "dist")
    print(version)
    print(f"{target}  {digest}", file=sys.stderr)
