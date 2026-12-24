# Közreműködés

Köszönöm, hogy javítanál vagy bővítenéd a projektet! Az alábbi néhány szabály tartja egyben a kódot.

## Hibajelentés és ötlet

- Hibát vagy javaslatot **issue**-ban jelezz (a sablonok kitöltésével).
- Hibánál írd le a lépéseket, a várt és a kapott eredményt, és hogy milyen böngészőn / eszközön történt.
- **Soha ne másolj issue-ba, PR-ba vagy kommentbe kulcsot, jelszót, connection stringet, felhasználói adatot.** Ha biztonsági hibát találtál, ne nyiss rá nyilvános issue-t: lásd a [SECURITY.md](SECURITY.md) fájlt.

## Fejlesztés

- Nincs build lépés és nincs csomagkezelő: a frontend natív ES modulokból áll, az API pedig Vercel serverless függvények (`api/` mappa).
- Az API közös segédei az `api/_lib/` mappában vannak. A Vercel a `_` előtagú fájlokat nem teszi függvénnyé, így nem számítanak a Hobby csomag 12 függvényes korlátjába. Új végpontot a meglévő `[...segments].js` fájlba érdemes felvenni.
- Az egységtesztek Bun-nal futnak: `bun test tests/`.
- Helyi futtatás: `vercel dev` (lásd a [README](README.md) „Helyi fejlesztés” szakaszát). Csak a felülethez elég egy statikus szerver is.
- A felületi szövegek és a kódkommentek **magyarul** vannak – tartsd ezt.
- Ne vezess be keretrendszert vagy build lépést egy-egy javítás kedvéért.

## Kódstílus

- 4 szóköz, pontosvessző, dupla idézőjel a JS-ben (a meglévő fájlokhoz igazodj).
- Az SQL mindig paraméterezve (`$1`, `$2`, …), soha ne fűzz össze stringet.
- A jogosultságot mindig a szerver ellenőrzi; a frontend csak elrejti a felületet, védelmet nem ad.
- Telepítés-specifikus érték (cím, helyszín, kategória, márkanév) a `js/config.js`-be vagy környezeti változóba kerüljön, ne a kódba.

## Adatbázis

- Minden adatbázis-változás a `db/schema.sql`-be kerüljön, idempotensen (`IF NOT EXISTS`), hogy új adatbázison és meglévőn is lefuttatható legyen.
- Meglévő oszlopnevet vagy `value` mezőt ne nevezz át; a régi rekordok elszakadnának.

## Pull request

- Egy PR egy témát javítson; a commitüzenet mondja el, **miért** történt a változás.
- Írd le a PR-ban, hogyan tesztelted (melyik nézet, milyen szerepkör, milyen böngésző). Ha adatbázis-változás van, azt is említsd.
- Új titok soha ne kerüljön a kódba: helyben `.env`, élesben Vercel Environment Variables.

## Licenc

A kód [MIT licenc](LICENSE) alatt érhető el. A közreműködéssel elfogadod, hogy a hozzájárulásod ugyanezen licenc alatt kerül közzétételre.
