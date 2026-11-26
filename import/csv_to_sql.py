#!/usr/bin/env python3
"""
fogyóeszköz CSV -> SQL import (consumables tábla)

Használat:
    python import/csv_to_sql.py                   # import/minta.csv -> import/minta_import.sql
    python import/csv_to_sql.py be.csv ki.sql     # saját fájlnevek

A CSV `;` elválasztós, UTF-8 (BOM-mal), fejléces. Az oszlopok sorrendje:
    id;name;quantity;unit;packaging;location;description;updated_at;category;subcategory

A formátumra példa a minta.csv (a fejlécsor a lényeg, az adatsorok csak
kitöltött példák). A kategória-, alkategória- és mértékegység-értékeket a
js/config.js `APP_CONFIG.consumables` listái adják.

- az `id`-t kihagyjuk, a Neon SERIAL állítja
- üres mező -> NULL
- a kategória / mértékegység értékeket az app értékeire képezzük (lásd a MAP-okat)
- az updated_at "2026.11.22 18:00" formátumból SQL timestamp lesz

A kész SQL-t a Neon SQL editorba beillesztve vagy psql-lel kell lefuttatni
(lásd README.md ugyanebben a mappában).
"""

import csv
import sys
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
CSV_NAME = "minta.csv"  # a parancssori argumentum hiányában ezt dolgozza fel
TABLE = "consumables"

# CSV érték -> az app által használt érték (js/config.js consumables.categories / units)
CATEGORY_MAP = {
    # a CSV kategóriaértékei megegyeznek az app értékeivel (elelmiszer, fuszer, vegyszer, higiena, egyeb)
    "élelmiszer": "elelmiszer",
    "fűszer": "fuszer",
    "kemikalia": "vegyszer",   # régi app-érték
}
UNIT_MAP = {
    "l": "liter",
    "l ": "liter",
    "liter ": "liter",
}

COLUMNS = [
    "name", "category", "subcategory", "quantity",
    "unit", "packaging", "location", "description", "updated_at",
]
CHUNK = 50  # ennyi sorból áll egy INSERT utasítás


def sql_text(value):
    """SQL string literál, üres értékből NULL."""
    if value is None:
        return "NULL"
    v = str(value).strip()
    if not v:
        return "NULL"
    return "'" + v.replace("'", "''") + "'"


def sql_number(value, default=None):
    """Szám literál (quantity / packaging); üres vagy hibás -> default."""
    v = (value or "").strip().replace(",", ".")
    if not v:
        return "NULL" if default is None else str(default)
    try:
        n = float(v)
    except ValueError:
        return "NULL" if default is None else str(default)
    return str(int(n)) if n == int(n) else repr(n)


def sql_timestamp(value):
    """'2026.11.22 18:00' vagy ISO -> 'YYYY-MM-DD HH:MM:SS', üres -> NULL."""
    v = (value or "").strip()
    if not v:
        return "NULL"
    for fmt in ("%Y.%m.%d %H:%M", "%Y.%m.%d %H:%M:%S", "%Y. %m. %d. %H:%M",
                "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            return "'" + datetime.strptime(v, fmt).strftime("%Y-%m-%d %H:%M:%S") + "'"
        except ValueError:
            continue
    return "NULL"


def mapped(value, mapping):
    v = (value or "").strip()
    return mapping.get(v, v)


def row_values(row):
    return [
        sql_text(row.get("name")),
        sql_text(mapped(row.get("category"), CATEGORY_MAP)),
        sql_text(row.get("subcategory")),
        sql_number(row.get("quantity"), default=0),
        sql_text(mapped(row.get("unit"), UNIT_MAP)),
        sql_number(row.get("packaging")),
        sql_text(row.get("location")),
        sql_text(row.get("description")),
        sql_timestamp(row.get("updated_at")),
    ]


def main(argv):
    csv_path = Path(argv[1]) if len(argv) > 1 else BASE_DIR / CSV_NAME
    out_path = Path(argv[2]) if len(argv) > 2 else csv_path.with_name(csv_path.stem + "_import.sql")

    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        rows = [r for r in csv.DictReader(f, delimiter=";")]

    skipped = 0
    data = []
    for row in rows:
        if not (row.get("name") or "").strip():
            skipped += 1
            continue
        data.append([v for v in row_values(row)])

    if not data:
        print("Nincs importálható sor.", file=sys.stderr)
        return 1

    lines = [
        "-- Fogyóeszköz import a Neon adatbázisba",
        # csak a fájlnevek, hogy a generált SQL-ben ne legyen helyi útvonal
        f"-- Forrás: {csv_path.name}",
        "-- Futtatás: másold be a Neon SQL editorba, vagy: psql \"$DATABASE_URL\" -f "
        + out_path.name,
        "BEGIN;",
        "",
    ]
    for start in range(0, len(data), CHUNK):
        chunk = data[start:start + CHUNK]
        values = ",\n".join("    (" + ", ".join(vals) + ")" for vals in chunk)
        lines.append(f"INSERT INTO {TABLE} ({', '.join(COLUMNS)}) VALUES")
        lines.append(values + ";")
        lines.append("")
    lines.append("COMMIT;")
    lines.append("")

    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines))

    print(f"{out_path}: {len(data)} sor, {skipped} üres sor kihagyva.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
