#!/usr/bin/env python3
"""Verziókezelő segédszkript.

Használat:
    py -3 scripts/bump-version.py --check          # aktuális verzió + ellenőrzések
    py -3 scripts/bump-version.py 1.1.4            # verzió növelése, CHANGELOG marad
    py -3 scripts/bump-version.py 1.2.0 --release  # kiadás: CHANGELOG szakasz + dátum

A verziószám egyetlen helyen, a `js/config.js` `app.version` értékében él. A
lábléc az `index.html` üres `#appVersion` span-ját tölti fel belőle, ezért a
HTML-ben nem szabad verziószámot beégetni.
"""

import argparse
import datetime
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_FILE = ROOT / "js" / "config.js"
CHANGELOG_FILE = ROOT / "CHANGELOG.md"
INDEX_FILE = ROOT / "index.html"
SUGO_FILE = ROOT / "sugo.html"

SEMVER = re.compile(r"^\d+\.\d+\.\d+$")
VERSION_LINE = re.compile(r'(version:\s*")([^"]+)(")')
SPAN = re.compile(r'id="appVersion"[^>]*>([^<]*)<')
RELEASED = re.compile(r"^## \[(\d+\.\d+\.\d+)\]", re.MULTILINE)
UNRELEASED = "## [Nem kiadott]"
PLACEHOLDERS = {"", "...", "&hellip;", "\u2026"}


def fail(message):
    print(f"hiba: {message}", file=sys.stderr)
    return 1


def read_text(path):
    # newline="" : a CRLF sorvégéket nem írjuk át
    with open(path, encoding="utf-8", newline="") as handle:
        return handle.read()


def write_text(path, text):
    with open(path, "w", encoding="utf-8", newline="") as handle:
        handle.write(text)


def read_version():
    if not CONFIG_FILE.exists():
        return None
    match = VERSION_LINE.search(read_text(CONFIG_FILE))
    return match.group(2) if match else None


def write_version(version):
    text = read_text(CONFIG_FILE)
    new_text, count = VERSION_LINE.subn(rf"\g<1>{version}\g<3>", text, count=1)
    if count != 1:
        raise SystemExit("hiba: nem találom a version sort a js/config.js-ben")
    write_text(CONFIG_FILE, new_text)


def check():
    current = read_version()
    if not current:
        return fail("nincs `version` érték a js/config.js-ben")
    print(f"js/config.js: {current}")

    if not SEMVER.match(current):
        return fail(f"a verzió ({current}) nem MAJOR.MINOR.PATCH formátum")

    if INDEX_FILE.exists():
        baked = [
            f"  index.html: {value!r}"
            for value in SPAN.findall(read_text(INDEX_FILE))
            if value.strip() not in PLACEHOLDERS
        ]
        if baked:
            print("beégetett verziószám a HTML-ben (a #appVersion span üres legyen):")
            print("\n".join(baked))
            return 1
        print("index.html: #appVersion üres - rendben")
    
    if SUGO_FILE.exists():
        baked = [
            f"  sugo.html: {value!r}"
            for value in SPAN.findall(read_text(SUGO_FILE))
            if value.strip() not in PLACEHOLDERS
        ]
        if baked:
            print("beégetett verziószám a HTML-ben (a #appVersion span üres legyen):")
            print("\n".join(baked))
            return 1
        print("sugo.html: #appVersion üres - rendben")

    if CHANGELOG_FILE.exists():
        text = read_text(CHANGELOG_FILE)
        if UNRELEASED not in text:
            print("figyelem: nincs `## [Nem kiadott]` szakasz a CHANGELOG.md-ben")
        released = RELEASED.findall(text)
        if released and tuple(map(int, released[0].split("."))) > tuple(
            map(int, current.split("."))
        ):
            return fail(
                f"a CHANGELOG legfrissebb kiadása ({released[0]}) nagyobb, "
                f"mint a config verziója ({current})"
            )
        if released:
            print(f"CHANGELOG: legfrissebb kiadás {released[0]} - rendben")

    return 0


def bump(version, date, release):
    current = read_version()
    if current is None:
        return fail("nincs `version` érték a js/config.js-ben")
    if not SEMVER.match(version):
        return fail(f"'{version}' nem MAJOR.MINOR.PATCH formátum")
    if tuple(map(int, version.split("."))) <= tuple(map(int, current.split("."))):
        return fail(f"az új verziónak ({version}) nagyobbnak kell lennie a jelenleginél ({current})")

    write_version(version)
    print(f"js/config.js: {current} -> {version}")

    heading = f"## [{version}] - {date}"
    if release:
        if not CHANGELOG_FILE.exists():
            return fail("nincs CHANGELOG.md")
        text = read_text(CHANGELOG_FILE)
        newline = "\r\n" if "\r\n" in text else "\n"
        if UNRELEASED not in text:
            return fail("nincs `## [Nem kiadott]` szakasz a CHANGELOG.md-ben")
        text = text.replace(
            UNRELEASED,
            f"{UNRELEASED}{newline}{newline}{heading}",
            1,
        )
        write_text(CHANGELOG_FILE, text)
        print(f"CHANGELOG.md: új szakasz -> {heading}")

    print("\nKövetkező lépések:")
    print("  git add js/config.js CHANGELOG.md")
    if release:
        print(f'  git commit -m "release: v{version}"')
        print(f'  git tag -a v{version} -m "v{version}"')
    else:
        print(f'  git commit -m "chore: verzió {version}"')
    print("  # a push és a tag a te dolgod")
    return 0


def main():
    parser = argparse.ArgumentParser(description="Verziószám és CHANGELOG frissítése")
    parser.add_argument("version", nargs="?", help="új verzió, pl. 1.1.4")
    parser.add_argument("--check", action="store_true", help="csak ellenőrzés")
    parser.add_argument(
        "--release",
        action="store_true",
        help="a `Nem kiadott` szakaszt kiadottá alakítja (dátummal)",
    )
    parser.add_argument(
        "--date",
        default=datetime.date.today().isoformat(),
        help="kiadás dátuma (alapértelmezés: mai nap)",
    )
    args = parser.parse_args()

    if args.check or not args.version:
        return check()
    return bump(args.version, args.date, args.release)


if __name__ == "__main__":
    sys.exit(main())
