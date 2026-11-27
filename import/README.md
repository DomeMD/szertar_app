# Fogyóeszköz import (CSV → SQL)

A `csv_to_sql.py` egy meglévő fogyóeszköz-listát (Excel, Google Táblázat)
fordít le a `consumables` tábla `INSERT` utasításaivá, így nem kell kézzel
felvinni a készletet a felületen.

## A CSV formátuma

A fájl `;` elválasztós, UTF-8 kódolású, és **első sora a fejléc**. A
`minta.csv` pontosan ezt mutatja: egy fejlécsor és néhány kitöltött példasor.

```
id;name;quantity;unit;packaging;location;description;updated_at;category;subcategory
1;széles metélt;11;g;400;2. arkad;leves;2026.11.22 18:00;elelmiszer;teszta
```

| Oszlop        | Jelentés                                                             |
| ------------- | -------------------------------------------------------------------- |
| `id`          | Kihagyható, a script nem használja (az adatbázis `SERIAL`-ja adja)   |
| `name`        | A fogyóeszköz neve (kötelező; üres név esetén a sor kimarad)         |
| `quantity`    | Mennyiség (a `packaging` kiszerelés egységeiben, pl. 3 üveg)         |
| `unit`        | Mértékegység, pl. `g`, `liter`, `db`, `csomag`                       |
| `packaging`   | Egy kiszerelés mérete, pl. `400` (400 g-os csomag)                   |
| `location`    | Helyszín, a `js/config.js` `inventory.locations` értékei közül       |
| `description` | Megjegyzés (üresen hagyható)                                         |
| `updated_at`  | `2026.11.22 18:00` vagy ISO formátum; üresen hagyható                |
| `category`    | `elelmiszer`, `fuszer`, `vegyszer`, `higiena`, `gyogyszer`, `egyeb`  |
| `subcategory` | A kategória alkategóriája, pl. `teszta`, `konzerv` (üresen hagyható) |

A `category`, `subcategory` és `unit` értékek a `js/config.js`
`APP_CONFIG.consumables` listáiból valók. Ha a saját példányodban más
értékeket használsz, azokat írd a CSV-be – a script a nem ismert értékeket
változatlanul átviszi.

Néhány dolog, amit a script kezel:

- az üres mező `NULL` lesz (a `quantity` viszont `0`);
- a `category` / `unit` értékeket az app értékeire képezi (pl. `l` → `liter`,
  `élelmiszer` → `elelmiszer`);
- az `updated_at` tizedespontos, magyar dátumformátumát is elfogadja;
- a `CHUNK` (50 sor) miatt több, rövidebb `INSERT` készül, így az SQL editor
  is elbírja nagyobb listánál is.

## Futtatás

Python 3 kell hozzá, csomag nem:

```bash
python import/csv_to_sql.py                    # import/minta.csv -> import/minta_import.sql
python import/csv_to_sql.py sajat.csv sajat.sql
```

A script a megadott fájlneveket a futtatás helyéhez képest értelmezi, a
kimenet alapból `<bemenet>_import.sql` néven, a bemenet mellett jön létre.

## Az SQL lefuttatása

Előbb a sémát kell felvinni (`db/schema.sql`), különben nincs `consumables`
tábla. Utána:

```bash
psql "$DATABASE_URL" -f import/minta_import.sql
```

vagy a Neon SQL editorban beillesztve a fájl tartalmát. A generált SQL egy
`BEGIN;` … `COMMIT;` blokkban fut, tehát hiba esetén nem marad félkész
import.

A generált `*_import.sql` fájlok nincsenek verziókövetve (`.gitignore`), mert
gépi úton előállíthatók.
