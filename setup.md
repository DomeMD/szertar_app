# Telepítési útmutató

Ez az útmutató végigvezeti a saját Szertár App példány beállításán: a repó másolásától a Vercel deployig, a Neon adatbázison és az Ecset OIDC-n át.

## Előfeltételek

- GitHub fiók (a repó saját másolatához)
- Neon fiók (Postgres adatbázis)
- Vercel fiók (hosting + serverless függvények)
- Ecset OIDC kliens (bejelentkezéshez)

---

## 0. A repó saját másolata

Mivel az eredeti repóba (upstream) nem tudsz közvetlenül commitolni, készíts saját másolatot:

**Fork** (ajánlott, ha PR-et is akarsz küldeni később):
1. GitHubon a _Fork_ gomb → a repó a saját fiókodba kerül, historyval együtt.

**Sablon** (tiszta másolat, korábbi commitok nélkül):
1. _Use this template_ → _Create a new repository_.

Utána helyben:

```bash
git clone https://github.com/<sajat-fiokod>/szertar_app.git
cd szertar_app
code .          # vagy bármelyik szerkesztő
```

> **Fontos:** Módosításaidat mindig a saját forkodba/másolatodba commitold. A Vercel a te repódhoz kapcsolódik, onnan fog deployolni.

Ha forkot használsz, az upstream változásait így húzod be:

```bash
git remote add upstream https://github.com/DomeMD/szertar_app.git
git fetch upstream
git merge upstream/main
```

---

## 1. Adatbázis (Neon)

1. Regisztrálj a [Neonon](https://neon.tech), hozz létre egy projektet.
2. Másold ki a connection stringet (`postgresql://...`).
3. Futtasd le a sémát az SQL Editorban (a `db/schema.sql` tartalmát), vagy parancssorból:

```bash
psql "$DATABASE_URL" -f db/schema.sql
```

A séma idempotens (`IF NOT EXISTS`), meglévő adatbázison is futtatható.

> **Első adatok:** Üres adatbázissal az app elindul, a Készlet üres. Az első tárgyakat a „Új tárgy” gombbal (manager/admin) viheted fel.

**CSV import (opcionális):** Ha a készlet már van táblázatban, az `import/csv_to_sql.py` konvertálja a CSV-t `consumables` `INSERT` utasításokká. Formátum: `import/minta.csv`, részletek: `import/README.md`.

---

## 2. Ecset OIDC kliens

A bejelentkezés az Ecset ([https://ecset.cserkesz.hu](https://ecset.cserkesz.hu)) OIDC szolgáltatását használja.

Regisztráld a klienst az [Ecset alkalmazások](https://ecset.cserkesz.hu/o/applications/) oldalon:

| Mező | Beállítás |
|------|-----------|
| Név | A projekted neve, szabadon választott |
| Client ID | Automatikusan generált – **másold ki** |
| Client secret | Automatikusan generált – **másold ki** |
| Client type | Titkos |
| Hash client secret | TRUE |
| Authorization grant type | Engedélyezési kód |
| Redirect URIs | `https://<a-te-domained>/api/auth/callback` |
| Post logout redirect URIs | Maradhat üres |
| Allowed origins | Maradhat üres |
| Algoritmus | RSA with SHA-2 256 |

> A callback URL **pontosan** ez legyen (protokoll + domain + `/api/auth/callback`), mert a kód a kérés `Host` fejlécéből építi fel.
>
> A `Client ID` és `Client secret` csak létrehozáskor másolható ki. Tedd őket azonnal a Vercel környezeti változóiba (`OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`).

---

## 3. Vercel

1. Importáld a repót a Vercelre:
   - Framework Preset: **Other**
   - Build Command: *(üres)*
   - Output Directory: *(üres, a repó gyökere)*
2. Add meg a környezeti változókat (lásd alább).
3. Deploy. A statikus fájlok és az `api/` függvények automatikusan kiszolgálásra kerülnek.
4. Állítsd be a saját domained, és ellenőrizd, hogy az OIDC kliensben a callback URL pontosan egyezik.

---

## 4. Első admin

Az admin jogot kétféleképpen kaphatja meg valaki:

- **Környezeti változó:** Az `ADMIN_ECSET_KOD` változóban megadott Ecset-kód mindig admin. **Kötelező beállítani** (nincs beégetett alapérték).
- **Felületen:** Az admin a „Felhasználók és napló” nézetben adhat `manager`/`admin` jogot bármely felhasználónak.

---

## Környezeti változók

| Változó | Kötelező | Leírás |
|---------|----------|--------|
| `DATABASE_URL` | igen | Neon Postgres connection string |
| `OIDC_CLIENT_ID` | igen | OIDC kliens azonosító |
| `OIDC_CLIENT_SECRET` | igen | OIDC kliens titok |
| `ADMIN_ECSET_KOD` | igen | Az első admin Ecset-kódja (nincs alapérték) |
| `EMAILJS_SERVICE_ID` | nem | EmailJS szolgáltatás (kiadási értesítő) |
| `EMAILJS_TEMPLATE_ID` | nem | EmailJS sablon |
| `EMAILJS_PUBLIC_KEY` | nem | EmailJS public key |
| `EMAILJS_PRIVATE_KEY` | nem | EmailJS private key |
| `CONSUMABLES_TEAM_SCOPE` | nem | Fogyóeszközöket látó csapat (alap: `mcssz/47`) |

Helyi fejlesztéshez másold a `.env.example` fájlt `.env` néven és töltsd ki. A `.env` a `.gitignore` miatt soha nem kerül a repóba.

---

## Csapat és fogyóeszközök

A fogyóeszközök (és a hozzájuk tartozó végpontok, CSV export) **csak a beállított csapatnak** láthatók. A többi (készlet, események) publikus minden bejelentkezettnek.

- A csapat az Ecset `csapat` claimjéből jön (pl. `mcssz/47`), bejelentkezéskor a `user_roles.team` oszlopba kerül.
- Hatókör: `CONSUMABLES_TEAM_SCOPE` (alap: `mcssz/47`).
- Admin mindig látja. Új bejelentkezésig a `team` nélküli felhasználó nem látja a fogyóeszközöket.

---

## Helyi fejlesztés

**Csak a felület** (API 404, login overlay):

```bash
python -m http.server 8000
# http://localhost:8000
```

**Teljes app, működő API-val** (ajánlott):

```bash
npm i -g vercel
vercel dev          # http://localhost:3000
```

A `vercel dev` betölti a `.env`-t és érvényesíti a `vercel.json` átírásokat. Az OIDC callbackhoz regisztráld a `http://localhost:3000/api/auth/callback` címet az Ecset kliensnél.

---

## Testreszabás (js/config.js)

A telepítés-specifikus beállítások **egy helyen** vannak: `js/config.js`. Ezt átírva a felület mindenhol követi a változást.

```js
export const APP_CONFIG = {
    app: {
        title: "Szertár App",
        version: "1.3.0",
        organization: "47. (P.C.F.)",
        brandIcon: "ph ph-package",
        defaultTheme: "dark",
        rootAdminKod: "",
    },
    colors: {
        "--primary-color": "#0d6efd",
        "--manager-color": "#ff9800",
    },
    inventory: {
        locations: [
            { value: "1. arkad", label: "1. árkád" },
        ],
        categories: [
            { value: "sator", label: "Sátor" },
        ],
    },
    consumables: {
        units: ["g", "liter", "db"],
        categories: [{ value: "elelmiszer", label: "Élelmiszer" }],
        subcategories: { elelmiszer: [{ value: "konzerv", label: "Konzerv" }] },
        locations: [],
    },
};
```

**Szabályok:**
- `value` mező megy az adatbázisba → **meglévő értéket ne írj át**, adj hozzá újat.
- Új helyszín → `locations` listába, a szűrők/modálok automatikusan követik.
- Színek: bármely CSS változó neve használható, a `document.documentElement`-en állítódnak be.

> `rootAdminKod` csak megjelenítéshez (admin listában kiemelés). Nyilvános repóban hagyd üresen – a tényleges admin jog a szerver oldalon az `ADMIN_ECSET_KOD` alapján dől el.

**Nem a configban (kód/env):**
- OIDC kliens adatok (`OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`)
- Adatbázis tábla/oszlopnevek (magyar, meglévő adatokhoz igazodnak)
- Szerepkör-nevek (`user`, `manager`, `admin`)
- Admin napló és SQL-jogosultság szabályai (`api/sql.js`)

---

## Telepítés telefonra (PWA)

A `manifest.webmanifest` és az `icons/` mappa teszi lehetővé az app telepítését.

**Android (Chrome):**
1. Nyisd meg az oldalt Chrome-ban.
2. ⋮ menü → **Alkalmazás telepítése** (vagy *Hozzáadás a kezdőképernyőhöz*).
3. Erősítsd meg.

**iPhone/iPad (Safari):**
1. Nyisd meg Safariban.
2. Megosztás ikon → **Főképernyőhöz adás** → **Hozzáadás**.

**Asztali Chrome/Edge:** Címsor végi telepítés ikon, vagy menü → *Alkalmazás telepítése*.

> Ha régi böngészőparancsikon van a kezdőképernyőn, töröld, és telepítsd újra. Service worker nincs, az app internet nélkül nem tölt be.

**Manifest/ikonok frissítése ha megváltoztatod a nevet/színeket:**
- `manifest.webmanifest`: `name`, `short_name`, `theme_color`, `background_color`
- `icons/icon-192.png`, `icon-512.png`, `icon-512-maskable.png`, `apple-touch-icon.png` (ugyanaz a kép, 4 méret; maskable ~80% középső területen)

---

## Módosítások commitolása

```bash
git add js/config.js
git commit -m "config: saját csapat neve és helyszínek"
git push
```

- Vercel automatikusan újradeployol `main` push után.
- GitHubon is szerkeszthető: `js/config.js` → ceruza (Edit) → Commit changes → `main` ágra.
- Egy commit = egy téma (pl. `config: helyszínek`), később visszakereshető.
- Ha nem működik: Vercel _Deployments_ oldal → legutolsó deploy logja.

> **Titkot soha ne commitolj a `js/config.js`-be!** Ez a böngészőben fut, mindenki letöltheti. Titkok (`DATABASE_URL`, `OIDC_CLIENT_SECRET`, `ADMIN_ECSET_KOD`, `EMAILJS_*`) → Vercel Environment Variables. `.env` soha ne a repóba.

---

## Szerepkörök

| Szerepkör | Készlet | Kiadás/visszavétel | Fogyóeszköz | Események | Felhasználók, napló |
|-----------|---------|-------------------|-------------|-----------|---------------------|
| `user`    | olvasás | –                 | olvasás     | –         | –                   |
| `manager` | olvasás + szerkesztés | igen | igen | igen | – |
| `admin`   | minden  | igen              | igen        | igen      | igen                |

A `user`-nál a tiltott nézetek HTML-je bejelentkezés után **ki törlődik a DOM-ból**.

---

## Biztonság

- Nincs beégetett titok a repóban: minden kulcs `process.env.*`-ból, `.env` a `.gitignore`ban.
- Ha valaha bekerült titok a historyba → tekintsd kompromittáltnak, rotáld a szolgáltatónál (Neon connection string, Ecset `client_secret`, EmailJS kulcsok), frissítsd a Vercel env változókat.

---

## Hasznos linkek

- [CHANGELOG.md](CHANGELOG.md) – változáslista
- [GitHub Releases](https://github.com/DomeMD/szertar_app/releases) – kiadások
- [sugo.html](sugo.html) – nézetek, szerepkörök, telefonos telepítés lépései
- [CONTRIBUTING.md](CONTRIBUTING.md) – közreműködési útmutató
- [SECURITY.md](SECURITY.md) – biztonsági hibák bejelentése