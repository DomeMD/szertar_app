# Szertár App

Egy cserkészcsapat (alapértelmezésben a 47. (P.C.F.)) szertárának nyilvántartó
webalkalmazása: eszközök kiadása és visszavétele, fogyóeszköz-készlet
mozgással, kiadási események, szerepkörök és admin napló.

Az alkalmazás statikus frontendből (HTML + natív JavaScript modulok) és
Vercel serverless függvényekből áll, az adatokat Neon Postgres tárolja.
Bejelentkezés az Ecset OIDC szolgáltatásán keresztül történik (más OIDC
szolgáltató is beállítható). A kód [MIT licenc](LICENSE) alatt érhető el.

## Tartalom

- [Szertár App](#szertár-app)
    - [Tartalom](#tartalom)
    - [Mit tud](#mit-tud)
    - [Felépítés](#felépítés)
    - [Saját példány telepítése](#saját-példány-telepítése)
        - [1. Adatbázis (Neon)](#1-adatbázis-neon)
        - [2. Ecset OIDC kliens](#2-ecset-oidc-kliens)
        - [3. Vercel](#3-vercel)
        - [4. Első admin](#4-első-admin)
    - [Környezeti változók](#környezeti-változók)
    - [Helyi fejlesztés](#helyi-fejlesztés)
    - [Testreszabás](#testreszabás)
    - [Szerepkörök](#szerepkörök)
    - [Adatbázis és migrációk](#adatbázis-és-migrációk)
    - [Biztonság: kulcsok és git history](#biztonság-kulcsok-és-git-history)
        - [Amit a kód tartalmaz](#amit-a-kód-tartalmaz)
        - [„A múltban lehet, hogy beírtam kulcsot a kódba" – így derítsd ki](#a-múltban-lehet-hogy-beírtam-kulcsot-a-kódba--így-derítsd-ki)
        - [Amit érdemes betartani](#amit-érdemes-betartani)
    - [Ismert korlátok](#ismert-korlátok)
    - [Licenc](#licenc)
    - [Közreműködés](#közreműködés)

## Mit tud

- **Készlet**: eszközök név szerinti csoportosítva, szűrés helyszín,
  kategória és állapot szerint, darabszám- és állapotjelzéssel. A kiadás
  állapotától független **„javítás alatt”** jelző is bekapcsolható
  eszközönként (a szerkesztő modálban).
- **Kiadás**: egy tárgy kiadása vagy több tárgy kötelező egyszerre (kötegelt
  kiadás), határidővel, kiadó és átvevő nevével.
- **Aktív kiadások**: lejárt és aktuális kiadások, visszavétel egy mozdulattal.
- **Események**: egy kivitelhez több eszköz és fogyóeszköz rendelhető,
  beérkezés rögzíthető, az esemény lezárható; a lezárt esemény naplózza a
  visszahozott eszközöket.
- **Fogyóeszközök**: készlet nyilvántartás kiszereléssel (pl. 1 doboz = 12 db),
  beérkezés, kiadás, felhasználás, korrekció, mozgástörténet.
- **Szerepkörök**: `user` (csak olvasás), `manager` (kiadás/visszavétel,
  eszköz- és fogyóeszköz-kezelés), `admin` (minden + felhasználók és napló).
- **Admin napló**: minden módosítás naplózva (ki, mikor, mit).
- **Megjelenés**: sötét, világos és „ecset" téma; mobilra optimalizált
  elrendezés (sticky navigáció, görgethető szűrők, teljes képernyős modálok).

## Felépítés

```
index.html            a teljes felület (egyoldalas, nézetváltással)
style.css             minden stílus, témák és a mobil réteg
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
  roles.js            szerepkör kezelés (admin)
  logs.js             admin napló (admin)
  email.js            EmailJS értesítő (opcionális)
db/schema.sql         teljes séma új adatbázishoz
migrations/           inkrementális migrációk meglévő adatbázishoz
vercel.json           URL átírások (pl. /api/consumables → _index)
```

Az `api/` mappa fájljai Vercel serverless függvények: mindegyik ellenőrzi az
`ecset_token` cookie-t, lekéri a felhasználót az Ecset userinfo végpontjáról,
majd az adatbázisban tárolt szerepkör alapján dönt a jogosultságról.

## Saját példány telepítése

A saját példányhoz három dolog kell: egy Neon adatbázis, egy Ecset OIDC kliens
és egy Vercel projekt. A kód nem igényel build lépést és nem használ
`package.json`-t.

### 1. Adatbázis (Neon)

1. Regisztrálj a [Neonon](https://neon.tech), és hozz létre egy projektet.
2. Másold ki a connection stringet (`postgresql://...`).
3. Futtasd le a teljes sémát az SQL Editorban (a `db/schema.sql` tartalmát
   beillesztve), vagy parancssorból:

    ```bash
    psql "$DATABASE_URL" -f db/schema.sql
    ```

4. Ha már van adatbázisod egy korábbi verzióból, ne a `db/schema.sql`-t
   futtasd, hanem csak a hiányzó migrációkat (lásd lentebb).

Üres adatbázissal az alkalmazás elindul, de a készlet üres lesz. Az első
tárgyakat az „Új tárgy" nézetben (manager/admin) lehet felvenni.

### 2. Ecset OIDC kliens

A bejelentkezés az Ecset (`https://ecset.cserkesz.hu`) OIDC szolgáltatását
használja. Regisztráltatni kell egy klienst, amelynek a visszairányító címe:

```
https://<a-te-domained>/api/auth/callback
```

A klienshez tartozó `OIDC_CLIENT_ID` és `OIDC_CLIENT_SECRET` kerül a környezeti
változók közé. Helyi fejlesztéshez a `http://localhost:3000/api/auth/callback`
címet is regisztrálni kell (a `vercel dev` alapból a 3000-es portot használja).

> A jelenlegi kód az Ecset végpontjait (`/o/authorize/`, `/o/token/`,
> `/o/userinfo/`) közvetlenül tartalmazza. Más SSO szolgáltató használatához
> ezeket a `api/auth/[action].js`, `api/sql.js` és a többi API fájlban kell
> átírni – ez tudatosan nincs még kiemelve konfigurációba.

### 3. Vercel

1. Importáld a repót a Vercelre (Framework Preset: **Other**, nincs build
   parancs, a kimeneti könyvtár a repó gyökere).
2. Add meg a környezeti változókat (lásd a következő szakaszt).
3. Deploy. A statikus fájlok és az `api/` függvények automatikusan kiszolgálásra
   kerülnek; a `vercel.json` átírásai teszik elérhetővé a
   `/api/consumables` és `/api/events` végpontokat.
4. Állítsd be a saját domained, és ellenőrizd, hogy az OIDC kliensben a
   callback URL pontosan egyezik.

### 4. Első admin

Az admin jogot kétféleképpen kaphatja meg valaki:

- Az `ADMIN_ECSET_KOD` környezeti változóban megadott Ecset-kód mindig admin.
  A kódban **nincs beégetett alapérték**, ezért az első adminhoz ezt kötelező
  beállítani (Vercel → Settings → Environment Variables).
- Minden más felhasználó a `user_roles` táblából kap szerepkört; az admin a
  felületen tud `manager`/`admin` jogot adni.

## Környezeti változók

| Változó               | Kötelező | Leírás                                       |
| --------------------- | -------- | -------------------------------------------- |
| `DATABASE_URL`        | igen     | Neon Postgres connection string              |
| `OIDC_CLIENT_ID`      | igen     | OIDC kliens azonosító                        |
| `OIDC_CLIENT_SECRET`  | igen     | OIDC kliens titok                            |
| `ADMIN_ECSET_KOD`     | igen     | Az első admin azonosítója (nincs alapérték)  |
| `OIDC_AUTHORIZE_URL`  | nem      | Alapértelmezés: Ecset `/o/authorize/`        |
| `OIDC_TOKEN_URL`      | nem      | Alapértelmezés: Ecset `/o/token/`            |
| `OIDC_USERINFO_URL`   | nem      | Alapértelmezés: Ecset `/o/userinfo/`         |
| `OIDC_SCOPE`          | nem      | Alapértelmezés: `openid email profile cserkesz` |
| `OIDC_USERNAME_CLAIM` | nem      | Melyik claim legyen a felhasználó azonosítója |
| `EMAILJS_SERVICE_ID`  | nem      | EmailJS szolgáltatás (kiadási értesítő)      |
| `EMAILJS_TEMPLATE_ID` | nem      | EmailJS sablon                               |
| `EMAILJS_PUBLIC_KEY`  | nem      | EmailJS public key                           |
| `EMAILJS_PRIVATE_KEY` | nem      | EmailJS private key                          |

Helyi fejlesztéshez másold a `.env.example` fájlt `.env` néven, és töltsd ki.
A `.env` a `.gitignore` miatt soha nem kerül a repóba.

## Helyi fejlesztés

Az alkalmazás statikus, ezért kétféleképpen lehet nézni:

**Csak a felület** (az API-hívások 404-et adnak, bejelentkezés nélkül a
login overlay jelenik meg):

```bash
python -m http.server 8000
# majd: http://localhost:8000
```

**Teljes app, működő API-val** (ajánlott):

```bash
npm i -g vercel
vercel dev          # http://localhost:3000
```

A `vercel dev` a `vercel.json` átírásait is érvényesíti, és a `.env` fájlt
automatikusan betölti. Az OIDC callbackhez a `localhost:3000` címet regisztrálni
kell az Ecset kliensnél.

## Testreszabás

A telepítés-specifikus dolgok **egy helyen**, a `js/config.js` fájlban vannak.
Ezt átírva a felület mindenhol követi a változást – nem kell a HTML/CSS/JS
fájlokban keresgélni.

```js
export const APP_CONFIG = {
    app: {
        title: "Szertár App", // böngészőfül + fejléc + login kártya
        organization: "47. (P.C.F.)", // a fejlécben a név után
        brandIcon: "ph-bold ph-package", // Phosphor ikon osztály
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

- A `value` mező kerül az adatbázisba, ezért **meglévő értéket ne írj át**
  (helyette adj hozzá újat), különben a régi rekordok „ismeretlen" címkét
  kapnak.
- Új helyszín felvételekor a `locations` listába vedd fel; a szűrők, a
  szerkesztő modálok és az „Új tárgy" űrlap automatikusan követik.
- A színek bármely CSS változó nevét használhatják; a felület a
  `document.documentElement` stílusán állítja be őket, így minden témára
  érvényesek.

A `rootAdminKod` csak megjelenítéshez kell (az admin listában kiemeli a
tulajdonost). Nyilvános repóban hagyd üresen – a tényleges admin jogot a
szerver az `ADMIN_ECSET_KOD` környezeti változó alapján adja.

Ami **nem** a `js/config.js`-ben van, és tudatosan kód vagy env változó:

- az OIDC szolgáltató végpontjai (`OIDC_*` env változók, lásd lentebb),
- az adatbázis tábla- és oszlopnevek (magyar, a meglévő adatokhoz igazodnak),
- a szerepkör-nevek (`user`, `manager`, `admin`),
- az admin napló és az SQL-jogosultság szabályai (`api/sql.js`).

### Más identity provider (OIDC)

Az `api/auth/[action].js` alapértelmezésben a cserkész Ecset végpontjait
használja. Más szolgáltatóhoz (Keycloak, Google, Auth0, saját) elég a
környezeti változókat beállítani, kódot nem kell módosítani:

```bash
OIDC_AUTHORIZE_URL=https://sajat-idp.example.com/authorize
OIDC_TOKEN_URL=https://sajat-idp.example.com/token
OIDC_USERINFO_URL=https://sajat-idp.example.com/userinfo
OIDC_SCOPE="openid email profile"
OIDC_USERNAME_CLAIM=preferred_username
```

A regisztrálandó callback URL: `https://<domain>/api/auth/callback`.
A felhasználó azonosítója a `user_roles.ecset_kod` oszlopba kerül (a név
történelmi okból maradt), és egyben a szerepkör kulcsa – szolgáltatóváltásnál
ezért a szerepköröket újra ki kell osztani.

## Szerepkörök

| Szerepkör | Készlet               | Kiadás / visszavétel | Fogyóeszköz kezelés | Események | Felhasználók, napló |
| --------- | --------------------- | -------------------- | ------------------- | --------- | ------------------- |
| `user`    | olvasás               | –                    | olvasás             | –         | –                   |
| `manager` | olvasás + szerkesztés | igen                 | igen                | igen      | –                   |
| `admin`   | minden                | igen                 | igen                | igen      | igen                |

A `user` szerepkörnél a tiltott nézetek HTML-je a bejelentkezés után ki is
törlődik a DOM-ból, nem csak elrejtődik.

## Adatbázis és migrációk

- **Új adatbázis**: `db/schema.sql` (teljes, idempotens séma).
- **Meglévő adatbázis**: csak a `migrations/` mappában lévő, még nem futtatott
  fájlok, növekvő sorrendben.

| Fájl                          | Mit ad hozzá                                           |
| ----------------------------- | ------------------------------------------------------ |
| `003_consumable_events.sql`   | `events`, `consumable_movements`, `szertar.event_id`   |
| `004_event_equipment_log.sql` | `events.equipment_log` (visszahozott eszközök naplója) |
| `005_szertar_javitas.sql`     | `szertar.javitas` („javítás alatt” jelző)              |

```bash
psql "$DATABASE_URL" -f migrations/003_consumable_events.sql
psql "$DATABASE_URL" -f migrations/004_event_equipment_log.sql
```

Új migrációt mindig új, sorszámozott fájlba írj, és a `db/schema.sql`-be is
vedd át, hogy a friss telepítés naprakész legyen.

## Biztonság: kulcsok és git history

### Amit a kód tartalmaz

A repóban jelenleg **nincs beégetett titok**: minden kulcs a
`process.env.*` változókon keresztül jön (`DATABASE_URL`, `OIDC_CLIENT_SECRET`,
`EMAILJS_*`). A `.gitignore` kizárja a `.env` fájlokat és a helyi adatmentéseket
(`szert.sql`, `fogyo.csv`, `update_sql.js`, `csv_to_sql.py`).

### „A múltban lehet, hogy beírtam kulcsot a kódba" – így derítsd ki

A git history nem tűnik el attól, hogy egy fájlt később átírtál vagy
töröltél. Sorrendben ezt érdemes csinálni:

1. **GitHub oldali ellenőrzés**: a repóban _Settings → Code security_ alatt
   kapcsold be a **Secret scanning**-t és a **Push protection**-öt. A GitHub a
   teljes history-t átvizsgálja, a találatokat a _Security → Secret scanning
   alerts_ alatt listázza. Nyilvános repóknál ez ingyenes és alapból fut;
   privát repóhoz a fizetős GitHub Secret Protection (Advanced Security) kell,
   ezért privát repónál a helyi szkennelés a biztos út.
2. **Helyi szkennelés** a teljes history-n:

    ```bash
    # gitleaks: https://github.com/gitleaks/gitleaks
    gitleaks detect --source . --report-format json --report-path leaks.json

    # vagy titok-kulcsszavakra keresve a history-ban
    git log -S "DATABASE_URL" --all --oneline
    git log -S "client_secret" --all --oneline
    git grep -I "postgres://" $(git rev-list --all) -- "*.js" "*.html" "*.json"
    ```

3. **Kulcs rotálása minden találatnál.** Ez a lényeg: ha egy kulcs valaha
   bekerült a repóba (akár privát, akár megosztott), tekintsd kompromittáltnak.
    - Neon: a szerepkör jelszavának resetje / új connection string.
    - Ecset OIDC: új `client_secret` a kliensnél.
    - EmailJS: új kulcsok generálása.
    - Utána frissítsd a Vercel env változókat, és deployolj újra.
4. **History tisztítása (opcionális, rotálás után).** A régi commitokban maradt
   érték eltüntethető, de ez átírja a history-t, ezért csak friss
   klónokkal/koordináltan csináld:

    ```bash
    # git-filter-repo: https://github.com/newren/git-filter-repo
    git filter-repo --replace-text <(echo 'REGI_KULCS==>REDACTED')
    ```

    Erősebb, de kockázatosabb alternatíva a BFG Repo-Cleaner. Utána a régi
    commit-hash-ek megváltoznak, mindenkinek újra kell klónoznia.

Rotálás nélkül a history tisztítása nem elég: a kulcs a forkokban, a
Vercel-logokban és a letöltött klónokban is megmaradhat. Ha a kulcs csak a
helyi gépen, commit nélkül élt, nincs teendő.

### Amit érdemes betartani

- Titkot soha ne írj a kódba, commitba, issue-ba vagy chatbe. Használj
  `.env` fájlt helyben és Vercel Environment Variables-t élesben.
- Az `api/` végpontok minden kérése a szerveren ellenőrzi a tokent és a
  szerepkört; a frontend csak a felületet rejti el, védelmet nem ad.
- Az SQL-t mindig paraméterezve kell küldeni (`$1`, `$2`, ...), sosem
  string-összefűzéssel.

## Ismert korlátok

- Az OIDC szolgáltató állítható (`OIDC_*` env változók), de a bejelentkezés
  profil-claimjei az Ecset mezőire épülnek; egzotikus szolgáltatónál a
  `getSubjectCode` és a megjelenített név igazítást kérhet.
- Nincs `package.json`, build lépés vagy automatizált teszt; a frontend natív
  ES modulokból áll, a visszajelzést a böngésző adja.
- Az adatbázis-séma magyar oszlopneveket használ; ez a meglévő adatok miatt
  szándékos, átnevezés migrációt igényelne.
- Az értesítő email az EmailJS-re épül, és csak akkor megy ki, ha mind a négy
  `EMAILJS_*` változó be van állítva.

## Licenc

A projekt [MIT licenc](LICENSE) alatt érhető el. Röviden: bárki szabadon
használhatja, módosíthatja és üzemeltetheti (akár kereskedelmi céllal is),
feltéve, hogy megtartja a szerzői jogi megjegyzést és a licencszöveget. A kód
garancia nélkül kerül kiadásra: a telepítésért és az üzemeltetésért a
telepítő felel.

Cserkészcsapatoknak készült: ha a saját csapatodnak állítod be, nem kell külön
engedélyt kérned. Ha továbbfejleszted, a módosított kód közzététele nem
kötelező (MIT), de szívesen látjuk PR-ként.

Ha később szigorúbb licencre váltanál (pl. AGPL-3.0), az csak a jövőbeli
kiadásokra vonatkozik: a már MIT alatt kiadott verziók MIT alatt maradnak.

## Közreműködés

A részletes útmutató a [CONTRIBUTING.md](CONTRIBUTING.md) fájlban van, a
viselkedési szabályok a [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)-ban, a
biztonsági hibák bejelentése pedig a [SECURITY.md](SECURITY.md)-ban.

Röviden:

- Hibát vagy javaslatot issue-ban jelezz, a lépésekkel, amivel
  reprodukálható. **Kulcsot, jelszót, connection stringet vagy személyes
  adatot ne írj issue-ba.**
- Kódmódosításnál tartsd a magyar felületi szövegeket és a magyar
  kommenteket.
- Új adatbázis-oszlop vagy tábla esetén új migrációs fájl és a
  `db/schema.sql` frissítése is kell.
