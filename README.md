# Szertár App

Egy cserkészcsapat (alapértelmezésben a 47. (P.C.F.)) szertárának nyilvántartó webalkalmazása: eszközök kiadása és visszavétele, fogyóeszköz-készlet mozgással, kiadási események, szerepkörök és admin napló.

Az alkalmazás statikus frontendből (HTML + natív JavaScript modulok) és Vercel serverless függvényekből áll, az adatokat Neon Postgres tárolja. Bejelentkezés az Ecset OIDC szolgáltatásán keresztül történik. A kód [MIT licenc](LICENSE) alatt érhető el.

## Tartalom

- [Szertár App](#szertár-app)
    - [Tartalom](#tartalom)
    - [Mit tud](#mit-tud)
    - [Felépítés](#felépítés)
    - [Saját példány telepítése](#saját-példány-telepítése)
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
- **Adatfelvitel**: tömeges felvitel menedzsernek és adminnak. Két fül: Eszközök és Fogyóeszközök. A sorok Excelből vagy Google Táblázatból (tabulátor- vagy pontosvesszővel tagolt) beilleszthetők atextarea mezőbe, vagy egyenként vihetők fel az „Új sor” gombbal. A beillesztett sorok táblázatban szerkeszthetők, a hibás sorok pirossal jelölve, a hibalista mutatja, mi a gond (hiányzó név, üres kategória/helyszín, nem létező alkategória stb.). A mentés egy kérésben, tranzakciósan történik: vagy minden sor bekerül, vagy egy sem. Hiba esetén az üzenet megmondja, melyik sor hibázott. Legfeljebb 200 sor vehető fel egyszerre. A nézet a sima felhasználónál nem látszik (a menüpont és a Készlet fejlécbeli „Új tárgy” gomb is eltűnik).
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
  bulk-add.js         Adatfelvitel nézet (táblázat, események, mentés)
  bulk-add-core.js    Adatfelvitel tiszta segédfüggvényei (DOM nélkül, tesztelhető)
api/                  Vercel serverless függvények (ESM)
  auth/[action].js    login / callback / logout / me
  sql.js              általános, jogosultság-ellenőrzött SQL kapu
  consumables/        fogyóeszköz műveletek
  events/             esemény műveletek
  equipment/          darabszámos tétel műveletek (összevonás, készletjavítás)
  roles.js            szerepkör kezelés (admin)
  logs.js             admin napló (admin)
  email.js            EmailJS értesítő (opcionális)
  _lib/               közös segédek (CORS, token, SQL, napló, csapat) – nem függvény
db/schema.sql         teljes adatbázis séma (idempotens)
tests/                Bun egységtesztek (bun test tests/)
import/               CSV → SQL import fogyóeszközökhöz
scripts/bump-version.py  verziószám (és kiadásnál a CHANGELOG) frissítése
vercel.json           URL átírások (pl. /api/consumables → _index)
```

Az `api/` mappa fájljai Vercel serverless függvények: mindegyik ellenőrzi az `ecset_token` cookie-t, lekéri a felhasználót az Ecset userinfo végpontjáról, majd az adatbázisban tárolt szerepkör alapján dönt a jogosultságról.

A `_lib/` mappa fájljai a `_` előtag miatt nem válnak külön függvénnyé, így a Vercel Hobby csomagjának 12 függvényes korlátjából nem foglalnak helyet. Jelenleg 8 függvény van a mappában.

## Saját példány telepítése

Részletes telepítési útmutató: **[setup.md](setup.md)** – repó másolása, Neon adatbázis, Ecset OIDC, Vercel, környezeti változók, csapat beállítása, helyi fejlesztés, testreszabás (`js/config.js`), PWA telepítés, commit workflow, biztonsági szabályok.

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

- Nincs `package.json` és build lépés; a frontend natív ES modulokból áll. Az egységtesztek Bun-nal futtathatók: `bun test tests/`.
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
