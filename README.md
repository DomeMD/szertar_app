# Szertár App

Egy cserkészcsapat (alapértelmezésben a 47. (P.C.F.)) szertárának nyilvántartó webalkalmazása: eszközök kiadása és visszavétele, fogyóeszköz-készlet mozgással, kiadási események, szerepkörök és admin napló.

Az alkalmazás statikus frontendből (HTML + natív JavaScript modulok) és Vercel serverless függvényekből áll, az adatokat Neon Postgres tárolja. Bejelentkezés az Ecset OIDC szolgáltatásán keresztül történik. A kód [MIT licenc](LICENSE) alatt érhető el.

## Tartalom

- [Szertár App](#szertár-app)
    - [Tartalom](#tartalom)
    - [Mit tud](#mit-tud)
    - [Felépítés](#felépítés)
    - [Saját példány telepítése](#saját-példány-telepítése)
        - [0. A repó lemásolása](#0-a-repó-lemásolása)
        - [1. Adatbázis (Neon)](#1-adatbázis-neon)
        - [2. Ecset OIDC kliens](#2-ecset-oidc-kliens)
        - [3. Vercel](#3-vercel)
        - [4. Első admin](#4-első-admin)
    - [Környezeti változók](#környezeti-változók)
    - [Helyi fejlesztés](#helyi-fejlesztés)
    - [Testreszabás](#testreszabás)
        - [Telepítés telefonra (PWA)](#telepítés-telefonra-pwa)
        - [Módosítások commitolása](#módosítások-commitolása)
    - [Szerepkörök](#szerepkörök)
    - [Biztonság](#biztonság)
    - [Ismert korlátok](#ismert-korlátok)
    - [Kiadások](#kiadások)
    - [Licenc](#licenc)
    - [Közreműködés](#közreműködés)

## Mit tud

- **Készlet**: eszközök név szerinti csoportosítva, szűrés helyszín, kategória és állapot szerint, darabszám- és állapotjelzéssel. A kiadás állapotától független **„javítás alatt”** jelző is bekapcsolható eszközönként (a szerkesztő modálban). Az „Új tárgy” űrlapon választható **darabszámos tétel** (pl. 5 kés egy sorban, közös készlettel); a készlet elérhető és kint lévő darabszámát mutatja, kiadásnál mennyiség adható meg. Az azonos nevű, szertárban lévő egyedi tételek a csoport „Összevonás” gombjával darabszámos tétellé alakíthatók, a darabszám pedig naplózott korrekcióval javítható.
- **Kiadás**: egy tárgy kiadása vagy több tárgy kötelező egyszerre (kötegelt kiadás), határidővel, kiadó és átvevő nevével.
- **Aktív kiadások**: lejárt és aktuális kiadások, visszavétel egy mozdulattal. A nyitott kiadás fogyóeszköz-elszámolása és adatai (kölcsönző, dátumok, megjegyzés) módosíthatók, „Összes rögzítése” gombbal az összes nyitott tétel egyszerre rögzíthető, a visszavett eszköz visszavétele visszavonható, a lezárt kiadás pedig újranyitható.
- **Események**: egy kivitelhez több eszköz, darabszámos tétel és fogyóeszköz rendelhető, beérkezés rögzíthető, az esemény lezárható, ha minden tétel visszakerült vagy el van számolva; a lezárt esemény naplózza a visszahozott eszközöket. Egy kiadás csak a raktárban lévő eszközöket tartalmazhatja. A darabszámos tételeknél a kiadás és a visszahozás mennyiséggel történik, az Aktív Kiadásokban részlegesen is elszámolhatók és javíthatók.
- **Fogyóeszközök**: készlet nyilvántartás kiszereléssel (pl. 1 doboz = 12 db), beérkezés, kiadás, felhasználás, korrekció, mozgástörténet. A látható lista minden bejelentkezett felhasználónak letölthető CSV fájlban („CSV export” gomb); a fájl a beállított szűrést követi.
- **Szerepkörök**: `user` (csak olvasás), `manager` (kiadás/visszavétel, eszköz- és fogyóeszköz-kezelés), `admin` (minden + felhasználók és napló).
- **Admin napló**: minden módosítás naplózva (ki, mikor, mit).
- **Megjelenés**: sötét, világos és „ecset" téma; mobilra optimalizált elrendezés (sticky navigáció, görgethető szűrők, teljes képernyős modálok).

## Felépítés

```
index.html            a teljes felület (egyoldalas, nézetváltással)
sugo.html             súgó: nézetek, szerepkörök, telefonos telepítés
style.css             minden stílus, témák és a mobil réteg
manifest.webmanifest  web app manifest (telepíthető app neve, ikonjai)
icons/                kezdőképernyő-ikonok (192, 512, maskable, Apple)
js/
  config.js           ★ testreszabható beállítások (név, helyszínek, színek)
  main.js             nézetváltó + márkanév betöltése a configból
  api.js              adatbázis-hívások a /api/sql végponton át
  auth.js             bejelentkezés, szerepkör, témaváltás
  inventory.js        készlet és kiadás nézetek
  consumables.js      fogyóeszközök
  events.js           események
  admin.js            felhasználók és napló
  ui.js               modálok, közös felületi elemek
api/                  Vercel serverless függvények (ESM)
  auth/[action].js    login / callback / logout / me
  sql.js              általános, jogosultság-ellenőrzött SQL kapu
  consumables/        fogyóeszköz műveletek
  events/             esemény műveletek
  equipment/          darabszámos tétel műveletek (összevonás, készletjavítás)
  roles.js            szerepkör kezelés (admin)
  logs.js             admin napló (admin)
  email.js            EmailJS értesítő (opcionális)
db/schema.sql         teljes adatbázis séma (idempotens)
import/               CSV → SQL import fogyóeszközökhöz
scripts/bump-version.py  verziószám (és kiadásnál a CHANGELOG) frissítése
vercel.json           URL átírások (pl. /api/consumables → _index)
```

Az `api/` mappa fájljai Vercel serverless függvények: mindegyik ellenőrzi az `ecset_token` cookie-t, lekéri a felhasználót az Ecset userinfo végpontjáról, majd az adatbázisban tárolt szerepkör alapján dönt a jogosultságról.

## Saját példány telepítése

A saját példányhoz négy dolog kell: a repó saját másolata, egy Neon adatbázis, egy Ecset OIDC kliens és egy Vercel projekt. A kód nem igényel build lépést és nem használ `package.json`-t.

### 0. A repó lemásolása

Először a kódot a saját fiókodba kell másolnod, mert a fenti repóba (upstream) közvetlenül nem tudsz commitolni. Két út van:

- **Fork** – a GitHub oldalán a _Fork_ gomb: a repó a saját fiókodba kerül, a teljes historyval együtt. Így később pull requestet is tudsz küldeni.
- **Sablon** – _Use this template_ → _Create a new repository_: tiszta másolat, a korábbi commitok nélkül. Egy saját, testreszabott példánynál ez az egyszerűbb.

Utána helyben:

```bash
git clone https://github.com/<sajat-fiokod>/szertar_app.git
cd szertar_app
code .          # vagy bármelyik szerkesztő
```

A módosításaidat **mindig a saját forkodba vagy másolatodba** commitold, ne az eredeti repóba: oda csak pull requesten keresztül kerül be kód. A Vercel is a te repódhoz kapcsolódik, ezért a saját commitjaidból fog deployolni.

Ha forkot használsz, az eredeti repó változásait így tudod behúzni:

```bash
git remote add upstream https://github.com/DomeMD/szertar_app.git
git fetch upstream
git merge upstream/main
```

### 1. Adatbázis (Neon)

1. Regisztrálj a [Neonon](https://neon.tech), és hozz létre egy projektet.
2. Másold ki a connection stringet (`postgresql://...`).
3. Futtasd le a teljes sémát az SQL Editorban (a `db/schema.sql` tartalmát beillesztve), vagy parancssorból:

    ```bash
    psql "$DATABASE_URL" -f db/schema.sql
    ```

    A séma idempotens (`IF NOT EXISTS`), így egy korábbi verzió adatbázisán is nyugodtan lefuttatható.

Üres adatbázissal az alkalmazás elindul, de a készlet üres lesz. Az első tárgyakat az „Új tárgy" nézetben (manager/admin) lehet felvenni.

Ha a készlet már megvan táblázatban (Excel, Google Táblázat), nem kell kézzel felvinni: az `import/csv_to_sql.py` a CSV-t a `consumables` tábla `INSERT` utasításaivá fordítja. A várt oszlopokat az `import/minta.csv` mutatja, a részletek az [import/README.md](import/README.md)-ben vannak.

### 2. Ecset OIDC kliens

A bejelentkezés az Ecset (`https://ecset.cserkesz.hu`) [OIDC](https://ecset.cserkesz.hu/szolgaltatas/ecset/oldalak/fejlesztes/oidc-hitelesites/) szolgáltatását használja. A klienst az [Ecset alkalmazások](https://ecset.cserkesz.hu/o/applications/) oldalon kell regisztrálni, az alábbi mezőkkel:

| Mező                      | Beállítás                                   |
| ------------------------- | ------------------------------------------- |
| Név                       | A projekted neve, szabadon választott       |
| Client ID                 | Automatikusan generált – másold ki          |
| Client secret             | Automatikusan generált – másold ki          |
| Client type               | Titkos                                      |
| Hash client secret        | TRUE                                        |
| Authorization grant type  | Engedélyezési kód                           |
| Redirect URIs             | `https://<a-te-domained>/api/auth/callback` |
| Post logout redirect URIs | Maradhat **üres**                           |
| Allowed origins           | Maradhat **üres**                           |
| Algoritmus                | RSA with SHA-2 256                          |

A visszairányító cím **pontosan** ez legyen – protokollal, elérési úttal együtt, mert a kód a kérés `Host` fejlécéből építi fel:

```
https://<a-te-domained>/api/auth/callback
```

> A `Client ID` és a `Client secret` csak a létrehozáskor másolható ki, később már nem jelenik meg. Tedd őket azonnal a Vercel környezeti változói közé (`OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`).

### 3. Vercel

1. Importáld a repót a Vercelre (Framework Preset: **Other**, nincs build parancs, a kimeneti könyvtár a repó gyökere).
2. Add meg a környezeti változókat (lásd a következő szakaszt).
3. Deploy. A statikus fájlok és az `api/` függvények automatikusan kiszolgálásra kerülnek; a `vercel.json` átírásai teszik elérhetővé a `/api/consumables` és `/api/events` végpontokat.
4. Állítsd be a saját domained, és ellenőrizd, hogy az OIDC kliensben a callback URL pontosan egyezik.

### 4. Első admin

Az admin jogot kétféleképpen kaphatja meg valaki:

- Az `ADMIN_ECSET_KOD` környezeti változóban megadott Ecset-kód mindig admin. A kódban **nincs beégetett alapérték**, ezért az első adminhoz ezt kötelező beállítani (Vercel → Settings → Environment Variables).
- Minden más felhasználó a `user_roles` táblából kap szerepkört; az admin a felületen tud `manager`/`admin` jogot adni.

## Csapat és fogyóeszközök

A fogyóeszközök (és a hozzájuk tartozó végpontok, valamint a CSV export) csak a beállított csapatnak láthatók: a többi tétel (készlet, események) továbbra is publikus minden bejelentkezett felhasználónak.

- A csapat az Ecset `csapat` claimjéből jön (pl. `mcssz/47`), és bejelentkezéskor a `user_roles.team` oszlopba kerül.
- A hozzáférést a `CONSUMABLES_TEAM_SCOPE` környezeti változó dönti el; ha nincs beállítva, az alapérték `mcssz/47`.
- Admin mindig látja a fogyóeszközöket. Aki még nem lépett be (nincs `team` értéke), az a következő bejelentkezésig nem látja őket.

## Környezeti változók

| Változó               | Kötelező | Leírás                                      |
| --------------------- | -------- | ------------------------------------------- |
| `DATABASE_URL`        | igen     | Neon Postgres connection string             |
| `OIDC_CLIENT_ID`      | igen     | OIDC kliens azonosító                       |
| `OIDC_CLIENT_SECRET`  | igen     | OIDC kliens titok                           |
| `ADMIN_ECSET_KOD`     | igen     | Az első admin azonosítója (nincs alapérték) |
| `EMAILJS_SERVICE_ID`  | nem      | EmailJS szolgáltatás (kiadási értesítő)     |
| `EMAILJS_TEMPLATE_ID` | nem      | EmailJS sablon                              |
| `EMAILJS_PUBLIC_KEY`  | nem      | EmailJS public key                          |
| `EMAILJS_PRIVATE_KEY` | nem      | EmailJS private key                         |
| `CONSUMABLES_TEAM_SCOPE` | nem   | A fogyóeszközöket látó csapat (alapból `mcssz/47`) |

Helyi fejlesztéshez másold a `.env.example` fájlt `.env` néven, és töltsd ki. A `.env` a `.gitignore` miatt soha nem kerül a repóba.

## Helyi fejlesztés

Az alkalmazás statikus, ezért kétféleképpen lehet nézni:

**Csak a felület** (az API-hívások 404-et adnak, bejelentkezés nélkül a login overlay jelenik meg):

```bash
python -m http.server 8000
# majd: http://localhost:8000
```

**Teljes app, működő API-val** (ajánlott):

```bash
npm i -g vercel
vercel dev          # http://localhost:3000
```

A `vercel dev` a `vercel.json` átírásait is érvényesíti, és a `.env` fájlt automatikusan betölti. Az OIDC callbackhez a `localhost:3000` címet regisztrálni kell az Ecset kliensnél.

## Testreszabás

A telepítés-specifikus dolgok **egy helyen**, a `js/config.js` fájlban vannak. Ezt átírva a felület mindenhol követi a változást – nem kell a HTML/CSS/JS fájlokban keresgélni.

```js
export const APP_CONFIG = {
    app: {
        title: "Szertár App", // böngészőfül + fejléc + login kártya
        version: "1.3.0", // a láblécben jelenik meg
        organization: "47. (P.C.F.)", // a fejlécben a név után
        brandIcon: "ph ph-package", // Phosphor ikon osztály
        defaultTheme: "dark", // "dark" | "light" | "ecset"
        rootAdminKod: "", // csak megjelenítéshez; nyilvános repóban üresen
    },
    colors: {
        "--primary-color": "#0d6efd", // bármely CSS változó felülírható
        "--manager-color": "#ff9800",
    },
    inventory: {
        locations: [
            // value = adatbázis, label = felület
            { value: "1. arkad", label: "1. árkád" },
            // ...
        ],
        categories: [
            { value: "sator", label: "Sátor" },
            // ...
        ],
    },
    consumables: {
        units: ["g", "liter", "db" /* ... */],
        categories: [{ value: "elelmiszer", label: "Élelmiszer" } /* ... */],
        subcategories: { elelmiszer: [{ value: "konzerv", label: "Konzerv" }] },
        locations: [], // üresen = a szertár helyszínei
    },
};
```

Fontos szabályok:

- A `value` mező kerül az adatbázisba, ezért **meglévő értéket ne írj át** (helyette adj hozzá újat), különben a régi rekordok „ismeretlen" címkét kapnak.
- Új helyszín felvételekor a `locations` listába vedd fel; a szűrők, a szerkesztő modálok és az „Új tárgy" űrlap automatikusan követik.
- A színek bármely CSS változó nevét használhatják; a felület a `document.documentElement` stílusán állítja be őket, így minden témára érvényesek.

A `rootAdminKod` csak megjelenítéshez kell (az admin listában kiemeli a tulajdonost). Nyilvános repóban hagyd üresen – a tényleges admin jogot a szerver az `ADMIN_ECSET_KOD` környezeti változó alapján adja.

Ami **nem** a `js/config.js`-ben van, és tudatosan kód vagy env változó:

- az OIDC kliens adatai (`OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` env változók),
- az adatbázis tábla- és oszlopnevek (magyar, a meglévő adatokhoz igazodnak),
- a szerepkör-nevek (`user`, `manager`, `admin`),
- az admin napló és az SQL-jogosultság szabályai (`api/sql.js`).

### Telepítés telefonra (PWA)

A `manifest.webmanifest` és az `icons/` mappa teszi lehetővé, hogy a telefon saját alkalmazásként (nem böngészőfülben) nyissa meg az oldalt. Androidon a Chrome menüjében (⋮) ilyenkor a **Hozzáadás a kezdőképernyőhöz** / **Alkalmazás telepítése** már külön ablakban induló appot készít, a saját ikonjával. A böngésző csak akkor ajánlja fel, ha az oldal HTTPS-en fut, a manifest elérhető, és tartalmaz nevet, `start_url`-t, `display: standalone`-t, valamint 192 és 512 pixeles ikont.

A telepítés lépései a lap alján lévő **Súgó** oldalon is megtalálhatók (`/sugo.html`), platformonként (Android, iPhone/iPad, asztali böngésző).

Ha a csapat nevét vagy a színeket átírod, ezeket is igazítsd hozzá:

- `manifest.webmanifest`: `name`, `short_name`, `theme_color`, `background_color` (a `start_url` és a `scope` maradjon `/`),
- `icons/icon-192.png`, `icons/icon-512.png`, `icons/icon-512-maskable.png`, `icons/apple-touch-icon.png`: ugyanaz a kép négy méretben (a maskable változatnál a minta a kép középső ~80%-án belül legyen).

Az ikonok a fejlécben is használt Phosphor `ph-package` (regular) jelet ábrázolják a fejléc sötét színén (`#212529`).

Telepítés után a kezdőképernyőn maradt régi parancsikont töröld, és telepítsd újra az appot, különben továbbra is böngészőben nyílik meg. Service worker nincs a projektben, ezért az app internet nélkül nem tölt be (az adatok amúgy is a szerverről jönnek).

### Módosítások commitolása

A `js/config.js` (vagy bármely más fájl) átírása után a szokásos git lépések jönnek, a saját másolatodban:

```bash
git add js/config.js
git commit -m "config: saját csapat neve és helyszínek"
git push
```

- A Vercel a `main` ágra pusholt commitból automatikusan újra deployol, külön lépés nem kell.
- Helyi szerkesztés nélkül is működik: a forkodban nyisd meg a `js/config.js`-t a GitHubon → ceruza ikon (_Edit_) → módosítás → _Commit changes_ → a `main` ágra. Ugyanaz az eredmény, és a Vercel ezt is kiszolgálja.
- Egy commit egy témát vigyen (pl. „config: helyszínek”, „config: színek”), így később visszakereshető, mi változott és miért.
- Ha a beállítások sokáig nem működnek, nézd meg a Vercel _Deployments_ oldalát: a legutolsó deploy állapota és logja megmutatja, elindult-e a build a commit után.

> **Titkot soha ne commitolj a `js/config.js`-be.** Ez a fájl a böngészőben fut, minden látogató letöltheti. Az érzékeny értékek (`DATABASE_URL`, `OIDC_CLIENT_SECRET`, `ADMIN_ECSET_KOD`, `EMAILJS_*`) a Vercel környezeti változóiba valók, a `.env` fájl pedig soha nem kerül a repóba.

## Szerepkörök

| Szerepkör | Készlet               | Kiadás / visszavétel | Fogyóeszköz kezelés | Események | Felhasználók, napló |
| --------- | --------------------- | -------------------- | ------------------- | --------- | ------------------- |
| `user`    | olvasás               | –                    | olvasás             | –         | –                   |
| `manager` | olvasás + szerkesztés | igen                 | igen                | igen      | –                   |
| `admin`   | minden                | igen                 | igen                | igen      | igen                |

A `user` szerepkörnél a tiltott nézetek HTML-je a bejelentkezés után ki is törlődik a DOM-ból, nem csak elrejtődik.

## Biztonság

A repóban nincs beégetett titok: minden kulcs a `process.env.*` változókon keresztül jön (`DATABASE_URL`, `OIDC_CLIENT_SECRET`, `EMAILJS_*`), a `.env` fájlt pedig a `.gitignore` zárja ki. Ha egy kulcs valaha bekerült a repóba (akár csak a git history-ba), tekintsd kompromittáltnak, és rotáld a szolgáltatónál: Neon connection string, Ecset `client_secret`, EmailJS kulcsok. Utána frissítsd a Vercel környezeti változókat.

## Ismert korlátok

- Nincs `package.json`, build lépés vagy automatizált teszt; a frontend natív ES modulokból áll, a visszajelzést a böngésző adja.
- Az adatbázis-séma magyar oszlopneveket használ; ez a meglévő adatok miatt szándékos, és nem érdemes átnevezni.
- Az értesítő email az EmailJS-re épül, és csak akkor megy ki, ha mind a négy `EMAILJS_*` változó be van állítva.

## Kiadások

A verziókat [sematikus verziózás](https://semver.org/lang/hu/) szerint számozzuk (`vMAJOR.MINOR.PATCH`), és annotált git tag jelöli őket a `main` ágon.

- A változások listája: [CHANGELOG.md](CHANGELOG.md)
- Kiadási jegyzetek és letölthető állapotok: [GitHub Releases](https://github.com/DomeMD/szertar_app/releases)

Új kiadásnál a CHANGELOG `Nem kiadott` szakasza kap verziószámot és dátumot, ez kerül commitba, és erre a commitra kerül a tag. Ilyenkor a `js/config.js` `app.version` értéke is kapja meg ugyanezt a számot, mert azt mutatja a lábléc. Minor kiadások között minden javító commit eggyel növeli a patch számot (v1.1.0 után v1.1.1, v1.1.2, v1.1.3), így a lábléc a kiadás előtti állapotot is jelzi, a git taggel nem kell egyeznie.

A verziószámot és a CHANGELOG szakaszt a `scripts/bump-version.py` is kezeli (Python 3, külön csomag nélkül):

```bash
py -3 scripts/bump-version.py --check          # aktuális verzió + ellenőrzések
py -3 scripts/bump-version.py 1.1.5            # patch szám növelése (kiadás nélkül)
py -3 scripts/bump-version.py 1.2.0 --release  # kiadás: CHANGELOG szakasz + dátum
```

```bash
git tag -a v1.1.0 -m "1.1.0 – rövid összefoglaló"
git push origin main --tags
```

## Licenc

A projekt [MIT licenc](LICENSE) alatt érhető el. Röviden: bárki szabadon használhatja, módosíthatja és üzemeltetheti, feltéve, hogy megtartja a szerzői jogi megjegyzést és a licencszöveget. A kód garancia nélkül kerül kiadásra: a telepítésért és az üzemeltetésért a telepítő felel.

Cserkészcsapatoknak készült: ha a saját csapatodnak állítod be, nem kell külön engedélyt kérned. Ha továbbfejleszted, a módosított kód közzététele nem kötelező (MIT), de szívesen látjuk PR-ként.

## Közreműködés

A részletes útmutató a [CONTRIBUTING.md](CONTRIBUTING.md) fájlban van, a viselkedési szabályok a [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)-ban, a biztonsági hibák bejelentése pedig a [SECURITY.md](SECURITY.md)-ban.

Röviden:

- Hibát vagy javaslatot issue-ban jelezz, a lépésekkel, amivel reprodukálható. **Kulcsot, jelszót, connection stringet vagy személyes adatot ne írj issue-ba.**
- Kódmódosításnál tartsd a magyar felületi szövegeket és a magyar kommenteket.
- Új adatbázis-oszlop vagy tábla esetén a `db/schema.sql`-t is frissíteni kell.
