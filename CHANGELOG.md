# Változások

Minden jelentős változás ebben a fájlban szerepel. A formátum a [Keep a Changelog](https://keepachangelog.com/hu/1.1.0/) szerinti, a verziószámok pedig a [sematikus verziózást](https://semver.org/lang/hu/) követik (`vMAJOR.MINOR.PATCH`).

- **MAJOR**: a meglévő telepítést elrontó változás (átnevezett vagy törölt oszlop/tábla, megváltozott API útvonal, session/cookie csere).
- **MINOR**: új funkció, új nézet, új (hozzáadó) adatbázis-oszlop vagy tábla.
- **PATCH**: hibajavítás, stílus, dokumentáció.

## [Nem kiadott]

## [1.5.0] - 2026-12-24

### Hozzáadva

- Adatfelvitel: új nézet menedzsernek és adminnak, ahol egyszerre sok eszköz vagy fogyóeszköz vehető fel. A sorok táblázatból (Excel, Google Sheets) illeszthetők be vagy egyenként is felvihetők, a táblázatban szerkeszthetők és ellenőrizhetők, majd egy kéréssel menthetők (egyszerre legfeljebb 200 sor).
- Adatfelvitel: „Tömeges felvitel megnyitása” gomb az „Új Tárgy” (eszközök) és „Új Fogyóeszköz” modálokban, ami bezárja a modált és megnyitja a megfelelő fület a Tömeges felvitel nézetben.
- Adatfelvitel: „Törlés” gomb a Tömeges felvitel nézetben mindkét fülhöz (Eszközök/Fogyóeszközök), megerősítés kérdez.
- Adatfelvitel: lokális piszkozat-mentés (localStorage) – a beillesztett/kézzel felvett sorok visszamaradnak böngésző-frissítés, kilépés, telefon alvás után.
- Adatfelvitel: egységtesztek a validációs logikához, duplikátum-ellenőrzéshez és csapat-jogosultsághoz (`tests/bulk-add.test.js`, futtatható Bun-nal).

### Módosítva

- Darabszámos tétel sorszám generálása: `MAX(sorszam)+1` helyett `nextval('szertar_sorszam_seq')` sequence, elkerüli a primary key race condition-t tömeges mentésnél.
- Új tárgy mentése: a sorszám szintén a `szertar_sorszam_seq` sequence-ből jön, mint a tömeges felvitelnél. A tömeges mentés már nem hozza létre a sequence-t minden alkalommal, azt a `db/schema.sql` állítja be.
- Adatfelvitel hibaüzenetből kinyert sorszám: regex most támogatja mindkét ékezetes változatot (`sornál` / `sornél`).
- Fogyóeszköz alkategória és kötelező mezők validációja: ismeretlen alkategória, valamint hiányzó kategória vagy helyszín most hibát jelez a táblázatban, nem engedi a mentést.

### Javítva

- Menü: a fülek sorrendje Készlet, Fogyóeszközök, Új Kiadás, Aktív Kiadások, Adatfelvitel, Admin. Az „Új Tárgy” nézet megszűnt: a Készlet nézet fejlécében az „Új tárgy” gomb nyitja meg a felviteli űrlapot, ugyanúgy, mint a fogyóeszközöknél.
- Készlet: az „Összevonás” gomb nem a csoport fejlécében, hanem a csoporton belül, az utolsó tétel után jelenik meg.
- Aktív Kiadások: a kiadás csak akkor zárható le, ha minden eszköz visszakerült, és a kiadott fogyóeszközök és darabszámos tételek el vannak számolva (a visszahozott és a felhasznált mennyiség együtt kiadja a kiadottat). A szerver 409-et ad, a felület pedig figyelmeztet, ha még van nyitott tétel.
- Aktív Kiadások: a fogyóeszköz elszámolás tizedes mennyiségeket is elfogad (pl. 1 kg sóból 0,2 visszahozva, 0,8 felhasználva), a vessző és a pont is használható.
- Aktív Kiadások: a kiadás kártyájának sorrendje az Új Kiadáséval egyezik (előbb az eszközök, utána a fogyóeszközök), és a szakaszok címei, feliratai egységesek.
- Aktív Kiadások: az egyedi eszközök visszavétele a kiadás kártyájáról történik, a tétel melletti gombbal vagy az „Összes visszavétele” gombbal. A külön „Kijelölt eszközök visszavétele” lista megszűnt, így egy kiadás nem törik két csoportra.
- Új Kiadás: a nézet külső elemei egységesek a többi fülével (egy soros cím, a helyzet fülek és a szűrők a szűrősorban, a fogyóeszközöknél Név (A-Z)/(Z-A) rendezés), és a feliratok egységesek („Kiadás mentése”, „Kiadás adatai”, „(kötelező)” / „(nem kötelező)”).
- Szűrősávok (Készlet, Új Kiadás, Fogyóeszközök): a helyszín fülek külön sorban jelennek meg, alattuk egy sorban a keresőmező, a szűrők és a kijelölést törlő gomb.
- Aktív Kiadások: az eszközök a fogyóeszköz sorokhoz hasonlóan teljes szélességű sorokban jelennek meg, bal oldalon a név és a kód, jobb oldalon a státusz szöveg és a nagyobb visszavétel gomb. A visszavétel és a visszavonás gomb ugyanolyan, mint a fogyóeszköz „Rögzítés” gomb („Visszavétel”, illetve „Visszavonás” felirattal).
- Felület: kevesebb díszítőikon (szöveges gombok, szakaszcímek, státuszok, modálcímek, kártyák); ikon csak ott maradt, ahol nincs mellette szöveg (menü, téma, bezárás, pörgő, nyilak, állapotjelzők), valamint a navigációs menüben.

### Javítva

- Ecset téma: az Aktív Kiadások kártyái látható keretet kapnak, így elválnak a háttértől.
- Új kiadás: telefonon az alsó sáv „Kiadás Mentése” gombja mentés közben ugyanúgy pörgő ikont és „Feldolgozás...” szöveget mutat, mint a felül lévő gomb.
- Adatfelvitel: a mentés hibaüzenete a saját figyelmeztető ablakban jelenik meg, nem böngésző-riasztásban.
- Adatfelvitel: a mentés egyetlen tranzakcióban fut, így vagy minden sor bekerül, vagy egy sem. Hiba esetén az üzenet megmondja, melyik sor hibázott.
- Adatfelvitel: a modálok „Tömeges felvitel megnyitása” gombja hiba nélkül átvált a Tömeges felvitel nézetre, és a „Törlés” gomb megerősítése is működik.
- Adatfelvitel: a „Törlés” gomb megerősítése után a sorok tényleg eltűnnek a táblázatból, és a piszkozat is frissül. Korábban a megerősítés újra megnyitotta a kérdő ablakot, és a sorok a helyükön maradtak.

## [1.4.0] - 2026-12-17

### Hozzáadva

- Készlet: új darabszámos (nem egyedi) tétel típus az „Új tárgy” űrlapon; az azonos tárgyak (pl. 5 kés) egy sorban, közös elérhető és kint lévő darabszámmal jelennek meg. Kiadásnál mennyiség adható meg, a tétel az Aktív Kiadásokban részlegesen is elszámolható (visszahozott mennyiség rögzítése és javítása), az esemény pedig automatikusan lezárul, ha minden tétel el van számolva. A készletjavítás naplózott mozgásként (`szertar_issues`) kerül be.
- Készlet: a csoport „Összevonás” gombja az azonos nevű, szertárban lévő egyedi tételeket egy darabszámos tétellé alakítja (ha már van ilyen, ahhoz adja hozzá); az összevont kódok a naplóba kerülnek. A darabszámos tétel csak akkor törölhető, ha nincs kiadva belőle darab.
- Több tétel kiadása: a darabszámos tételek jelölőnégyzet helyett mennyiség mezővel jelennek meg, és a kiadásuk az esemény részeként történik.
- Adatbázis: a `szertar` tábla új `item_type` és `quantity` oszlopa, valamint az új `szertar_issues` tábla (a `db/schema.sql` idempotensen hozzáadja a meglévő adatbázishoz is). A korábbi sorok egyedi tételként működnek tovább, adatmigráció nélkül.
- Aktív Kiadások: az eszköz „Adatok módosítása” gombbal a kiadás kölcsönzője, dátuma és megjegyzése javítható; a szerver az eseményt és a még kint lévő eszközöket együtt frissíti.
- Aktív Kiadások: a visszahozott eszköz „Visszavétel visszavonása” gombbal újra kint lévőnek jelölhető; a szerver a naplóból előkeresi a kölcsön adatait, és visszaállítja az eszközre (csak nyitott kiadásnál).
- Több tétel kiadása / Aktív Kiadások: az „Összes visszavétele” egyetlen kéréssel adja vissza a kiadás összes kint lévő eszközét, nem eszközönként külön kérésekkel.
- Aktív Kiadások: a lezárt kiadás „Újranyitás” gombbal visszakerül a nyitottak közé, így később is elszámolható vagy módosítható.
- Aktív Kiadások: a már rögzített fogyóeszköz-mennyiségek „Módosítás” gombbal javíthatók; a szerver a régi visszahozott/felhasznált mozgást lecseréli, és a készletet a különbözettel igazítja (0 értékkel az elszámolás törölhető).
- Aktív Kiadások: „Összes rögzítése” gomb a nyitott kiadás kártyáján; ha minden nyitott tételnél ki van töltve a mennyiség, egy kéréssel rögzíti az összeset (a folyamatjelző pl. „2 / 3 tétel kitöltve” mutatja az állást).
- Fogyóeszközök: új „CSV export” gomb minden bejelentkezett felhasználónak (nem csak menedzsernek). A fájl a képernyőn beállított szűrést követi, pontosvesszővel tagolt, UTF-8 kódolású, így az Excel nyitásnál jól mutatja az ékezeteket, és a kategóriák magyar néven szerepelnek benne.
- Csapat: a bejelentkezéskor az Ecset `csapat` claimje (pl. `mcssz/47`) bekerül a `user_roles.team` oszlopba, és az admin felhasználói táblázat új „Csapat” oszloppal mutatja a csapatszámot.
- Fogyóeszközök: a nézet, a szerkesztés és a CSV export csak a beállított csapatnak (`CONSUMABLES_TEAM_SCOPE`, alapból `mcssz/47`) érhető el. Admin mindig látja; más csapat felhasználója 403-at kap, és a menüpontot sem látja. A készlet és az események továbbra is publikusak.
- Több tétel kiadása: a fogyóeszközök listája kategória és alkategória szerint is szűrhető; az azonos nevű, különböző kiszerelésű tételek egy csoportba kerülnek, mindegyiknek saját kiadás mezőjével.
- Aktív Kiadások: a fogyóeszköz elszámolásnál a „visszahozva” vagy „felhasználva” mezőbe írt szám után a másik mező automatikusan kitöltődik a fennmaradó mennyiséggel.

### Javítva

- Aktív Kiadások: lezárt kiadás eszközének visszavétele csak a kiadás újranyitása után lehetséges; a szerver 409-et ad, ha a kiadás le van zárva.
- Aktív Kiadások: az „Összes rögzítése” folyamatjelzője csak azokat a sorokat számolja kitöltöttnek, amelyeknél a visszahozott és a felhasznált mennyiség összege kiadja a nyitott mennyiséget.
- Admin: a felhasználói táblázat töltés és hiba sora a „Csapat” oszloppal együtt teljes szélességű (6 oszlop).
- Dokumentáció: a README és a Súgó leírja az új Aktív Kiadások műveleteket és a fogyóeszközök csapat-hatókörét; a Súgó fejléce a configból veszi a nevet; a CHANGELOG `[Nem kiadott]` hivatkozása a v1.3.0-tól számol.
- Aktív Kiadások: az „Adatok módosítása” a már visszahozott eszközök naplóbejegyzéseiben is frissíti a kölcsönzőt és a dátumokat, így a „Visszavétel visszavonása” a módosított adatokat állítja vissza. Ha a kiadás címe a kölcsönző nevéből származott, a cím is követi az új nevet.
- Aktív Kiadások: a „Visszavétel visszavonása” a kiadás aktuális adatait (kölcsönző, dátumok, megjegyzés) használja a visszavételkor elmentett, esetleg elavult adatok helyett; korábban a megjegyzés a tárgy leírásából származhatott.
- Új kiadás: a szerver csak a raktárban lévő eszközöket adja ki (a más kiadásban lévő eszközre hibát ad), és ha a fogyóeszköz készlete időközben elfogy, visszavonja a létrehozott eseményt és a korábbi levonásokat.
- Több tétel kiadása: a kijelölések törlése gomb újra működik; eddig hibát dobott, mert a kijelölési lista nem volt elérhető a nézetváltóból.
- Bejelentkezés: az `ADMIN_ECSET_KOD` környezeti változóban megadott fő admin a felületen is admin szerepkört kap, nem csak a szerveroldali végpontokon (korábban az első belépés `user` szerepkörrel mentette el, és a felület sima felhasználóként kezelte).
- Biztonság: a fogyóeszközök és a mozgásaik a `/api/sql` végponton is csak a beállított csapatnak (vagy adminnak) érhetők el, így más csapat menedzsere nem tudja megkerülni a csapat-hatókört.
- App fejléc: a `mobile-web-app-capable` meta tag bekerült az `apple-mobile-web-app-capable` mellé, így a Chrome nem ír deprecated figyelmeztetést; az iOS-es tag megmarad az Apple eszközökhöz.
- Új kiadás: a fogyóeszközök listája nem mutatja a 0 készleten lévő tételeket, mert azokból nem lehet kiadni; ha nincs kiadható fogyóeszköz, a „Nincs kiadható fogyóeszköz.” szöveg jelenik meg.
- Új kiadás: a „Fogyóeszközök (opcionális)” rész nem látszik annak, akinek nincs hozzáférése a fogyóeszközökhöz (eddig csak a sima felhasználóknál tűnt el).
- Több tétel kiadása: a beírt fogyóeszköz-mennyiségek megmaradnak keresés és szűrés közben; a „Kiválasztott tételek” számláló az eszközöket és a fogyóeszközöket együtt számolja (bármelyik lehet üres, de legalább az egyik kell); mentés után a gomb a tényleges kijelölés szerint áll; a „Csoport kijelölése/törlése” gomb felirata kattintásra frissül; a fogyóeszköz-lista a fogyóeszköz nézet nélkül is betölt; a mentés utáni visszajelző ablak hibát dobott (`openAlertModal` hiányzó import miatt).

## [1.3.0] - 2026-12-14

### Hozzáadva

- Fogyóeszközök: új „Befőtt / Lekvár / Szörp” alkategória az Élelmiszer kategóriában.
- Nevek: az „Új tárgy” és a fogyóeszköz űrlap név mezője gépelés közben kisbetűre váltja az első betűt (pl. „Zsír” → „zsír”).
- Karbantartás: `.github/dependabot.yml`, hogy a GitHub Actions verzióit Dependabot havonta frissítse (az alkalmazást nem érinti).

### Javítva

- Fogyóeszköz felvétele: a mennyiség mező üresen indul, így telefonon a beírt szám elé nem kerül kezdő nulla (pl. nem 05 lesz az 5-ből).
- Telefon: nyitott billentyűzetnél az oldal összemegy, az ablak és a lap alja a látható területhez igazodik, így a legalsó mező és a Mentés gomb is elérhető. Bezárva nincs plusz görgethető rész.

## [1.2.0] - 2026-11-27

### Hozzáadva

- Készlet: a fő lista tetején „Készlet" címsor, a szűrősorban pedig új „Javítás alatt" szűrő, amely a `javitas` jelzőre szűr (függetlenül attól, hogy a tárgy ki van-e adva).
- Fejléc: a fejléc címére kattintva bármelyik nézetből visszatér a készlethez (közben a mobil menü bezárul).
- Eszközök: `scripts/bump-version.py` a verziószámhoz (kiadásnál a CHANGELOG szakaszhoz is), `--check` módban azt is kiszúrja, ha a HTML-be verziószám került; a CRLF sorvégéket megtartja.
- Súgó (`sugo.html`): külön oldal a felület nézeteiről, a szerepkörökről és a telefonos telepítés lépéseiről (Android, iPhone/iPad, asztali böngésző); a láblécből érhető el, és az appból örökli a témát.
- Súgó: GitHub-hivatkozás a láblécben a projekt tárolójára, a GYIK „Hiba vagy ötlet” pontja pedig közvetlenül az új issue nyitásához visz.

### Javítva

- Keresőmezők: a készlet és a fogyóeszközök keresője a szűrősorok alá került, így szűk képernyőn is teljes szélességben látszik.
- Mobil elrendezés: a menüsor jobbra igazodik (a hamburger gomb a legszélre került), a lábléc rövid tartalomnál is a lap aljára tapad, a szakaszok alsó margója pedig 48-ról 20 pixelre csökkent. A tömeges kiadás nézetében a lábléc helyet hagy a lebegő sávnak, hogy ne takarja el.
- App ikonok: a doboz glifje a hivatalos Phosphor `package` SVG-ből, célonként eltérő arányban készült újra (maskable 58%, any 70%, apple-touch-icon 68%), így a kezdőképernyőn és indításkor nem vész el a kép a háttérben. A `manifest.webmanifest` `short_name` és az `apple-mobile-web-app-title` is „Szertár App" lett, hogy a launcher és az iOS felirat egyezzen.

### Változtatva

- Lábléc: a verziószám a legutóbbi minor kiadás óta patch számként nő, tehát a lap a még ki nem adott állapotot is jelzi, nem kell megvárni a következő taget.
- Dokumentáció: a `README.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md` és `import/README.md` bekezdései egy sorba kerültek, mert a kézi sortörések csak a forrásban tördelték a szöveget; a kódblokkok, a listák szerkezete és a táblázatok változatlanok.
- Kódformázás: az egész projekt (CSS, JS, SQL, YAML, Markdown) egységes formázást kapott; érdemi működés nem változott.

## [1.1.0] - 2026-11-26

### Hozzáadva

- Lábléc: a lap alján kis méretben megjelenik a verziószám, a `js/config.js` `app.version` értékéből.
- Telepíthető app (PWA): a `manifest.webmanifest` és a fejlécben is használt Phosphor `ph-package` jelet ábrázoló `icons/` ikonkészlet miatt Androidon a kezdőképernyőre téve saját ablakban, ugyanazzal az ikonnal indul az oldal.
- Mobil menü: keskeny képernyőn a vízszintesen görgethető sáv helyett hamburger gomb és jobbról beúszó menü; a két nézetet látó felhasználóknál a fülek a fejléc második sorában maradnak.
- Készlet: a fő lista keresőmezővel szűrhető név, kód, kategória, helyszín és megjegyzés szerint.
- Fogyóeszközök: a lista felső sávjában keresőmező szűri a tételeket név, kategória, alkategória, helyszín, mértékegység és megjegyzés szerint.
- Fogyóeszköz import: az `import/csv_to_sql.py` a CSV-t a `consumables` tábla `INSERT` utasításaivá fordítja, az `import/minta.csv` mutatja a várt oszlopokat, az `import/README.md` pedig a használatot.

### Javítva

- Több tétel kiadása: a fogyóeszközök szakasz fejléce, szűrősora és összecsukása ugyanúgy néz ki, mint az eszközök szakaszé (a cím előtti ikon eltűnt, a kártyakeret pedig nem hagy üres sávot csukott állapotban). A fogyóeszköz sorok mennyiség-oszlopa soronként egy vonalban áll, szűk képernyőn pedig a sorok tördelhetők, így semmi nem lóg ki a szakaszból.

### Eltávolítva

- A generált `fogyo_import.sql` kikerült a verziókövetésből (a `.gitignore` zárja ki); a scripttel bármikor újra előállítható.

## [1.0.0] - 2026-11-24

Az első kiadás: a teljes készlet- és fogyóeszköz-kezelés, eseményekhez kötött kiadással, Ecset-bejelentkezéssel és szerepkör-alapú jogosultságokkal.

### Hozzáadva

- Készletkezelés: tárgyak listája, helyszín/kategória/állapot szerinti szűrés, helyszínenkénti csoportosítás (összes kinyitása/csukása), felvétel, szerkesztés és törlés.
- Kiadás és visszavétel: egy tárgy kiadható és visszavehető, a kiadás dátuma, határideje és a kiadó személye tárolva.
- Több tétel kiadása: eszközök és fogyóeszközök egy űrlapon, közös kiadással, helyszín fülekkel, kereséssel, rendezéssel és kijelöléssel.
- Fogyóeszközök: készlet nyilvántartása kiszereléssel és egységgel, alcsoport-szűrővel.
- Fogyóeszköz-mozgások naplója (`beerkezes`, `kiadas`, `visszahozott`, `felhasznalt`, `korrekcio`), eseményhez kötve.
- Kiadási események („Aktív Kiadások” nézet): egy kivitel egy esemény, több tétellel, opcionális eseménynévvel és kezdő/végdátummal; lezárás és fogyóeszköz-elszámolás (visszahozott / felhasznált) eseményenként. A visszavett eszközök naplója (`events.equipment_log`) megmarad a lezárt esemény kártyáján.
- „Javítás alatt” jelző a tárgyakon (`szertar.javitas`), a kiadás állapotától függetlenül; jelvényként jelenik meg a listában és bekapcsolható a szerkesztő modálban, a kiadást nem tiltja.
- Ecset OIDC bejelentkezés (`ecset_token` cookie), kijelentkezéssel.
- Szerepkörök (`user`, `manager`, `admin`) az adatbázisban, szerveroldali ellenőrzéssel; a tiltott nézetek HTML-je bejelentkezés után törlődik a DOM-ból.
- Admin nézet: napló (`activity_logs`), felhasználónkénti szerepkör hozzáadása és törlése, kereshető felhasználói lista és összesítő számok.
- Opcionális értesítő email a kiadásról EmailJS-en keresztül, szerveroldalról.
- Mobil nézet, összecsukható szakaszok a kiadási űrlapon.
- Dokumentáció: `README.md` (telepítés, környezeti változók, testreszabás), `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, issue- és PR-sablonok, MIT licenc.

### Biztonság

- A repóban nincs beégetett titok: minden kulcs `process.env` változókból jön, a `.env` fájlt a `.gitignore` zárja ki.
- A git historyból a korábban bekerült Neon connection string és EmailJS kulcsok eltávolítva, a kulcsok rotálva.
- Az általános SQL-hívások a jogosultság-ellenőrzött `api/sql.js` kapun mennek át (szerepkör adatbázisból, nem adminnak tilos a `user_roles` és a többszörös parancs); a fogyóeszköz-, esemény-, szerepkör- és napló-végpontok saját, szintén szerepkör-ellenőrzött és paraméterezett lekérdezéseket használnak.

### Megjegyzés

- Nincs `package.json` és build lépés: statikus frontend ES modulokból, Vercel serverless függvényekből és Neon Postgresből áll.
- Az adatbázis-séma (`db/schema.sql`) idempotens, ezért friss telepítésnél és meglévő adatbázison is ugyanaz a fájl futtatható.

[Nem kiadott]: https://github.com/DomeMD/szertar_app/compare/v1.4.0...HEAD
[1.4.0]: https://github.com/DomeMD/szertar_app/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/DomeMD/szertar_app/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/DomeMD/szertar_app/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/DomeMD/szertar_app/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/DomeMD/szertar_app/releases/tag/v1.0.0
