# Biztonsági irányelvek

## Hogyan jelezz biztonsági hibát

**Ne nyiss nyilvános issue-t** olyan hibára, ami visszaélést tesz lehetővé
(bejelentkezés megkerülése, jogosultság-emelés, adatszivárgás, SQL-injekció,
nyitott admin felület, kiszivárgott kulcs).

Helyette:

1. GitHubon a repó **Security → Report a vulnerability** (privát advisory)
   funkcióját használd, vagy
2. írj közvetlenül a karbantartónak (a repó tulajdonosának).

Írd bele: mit tapasztaltál, hogyan reprodukálható, milyen szerepkörrel, és mi
a lehetséges hatás. Ha teheted, ne használj valódi személyes adatot a
leírásban.

## Mire számíthatsz

- Válasz: igyekszem néhány napon belül.
- A javítás és a közzététel ideje a súlyosságtól függ; a részleteket a
  javítás megjelenéséig privátban tartom.
- Ha a hiba egy általad üzemeltetett példányt érint, a kulcsok rotálása a
  te dolgod (lásd lentebb) – a kód javítása önmagában nem semmisíti meg a
  kiszivárgott értéket.

## Amit a projekt elvár a telepítőtől

- Minden titok környezeti változóban legyen (`DATABASE_URL`,
  `OIDC_CLIENT_SECRET`, `EMAILJS_PRIVATE_KEY`, `ADMIN_ECSET_KOD`), ne a
  kódban.
- Az `ADMIN_ECSET_KOD` beállítása kötelező, ha az első admint ezzel a kóddal
  akarod létrehozni – a kódban nincs beégetett alapérték.
- Ha egy kulcs valaha bekerült a repóba (vagy egy issue-ba, logba,
  képernyőképre), tekintsd kompromittáltnak, és cseréld le: Neon szerepkör
  jelszava, Ecset `client_secret`, EmailJS kulcsok.
- A `.env` fájl soha ne kerüljön commitba; a `.gitignore` kizárja.

## Támogatott verzió

Ez a projekt nem ad ki verziószámozott release-eket: mindig a `main` ág
legfrissebb állapota a támogatott. Ha saját példányt üzemeltetsz, kövesd a
`main`-t és a `migrations/` mappát.
