// Csapat-hatókör a fogyóeszközökhöz.
//
// A csapat az Ecset userinfo "csapat" claimjéből (pl. "mcssz/47") kerül a
// user_roles.team oszlopba bejelentkezéskor. Itt csak összehasonlítjuk a
// beállított hatókörrel, hogy a fogyóeszközök (és a hozzájuk tartozó végpontok)
// csak a megfelelő csapatnak legyenek elérhetők. Az `_` előtagú fájlokat a
// Vercel nem teszi elérhetővé külön függvényként, így ez nem növeli a
// függvények számát.

// A fogyóeszközöket látó csapat. Alapértelmezés: a 47. csapat.
export const ALLOWED_TEAM_SCOPE =
    process.env.CONSUMABLES_TEAM_SCOPE || "mcssz/47";

// A claim értéke: "mcssz/47" -> "mcssz/47"; üres, ha nincs ilyen claim.
export function getTeamScope(userData) {
    return String(userData?.csapat || "").trim();
}

// Csak a csapatszám a felületnek: "mcssz/47" -> "47".
export function getTeamNumber(scope) {
    const value = String(scope || "").trim();
    if (!value) return "";
    const parts = value.split("/");
    return parts[parts.length - 1] || value;
}

// Admin mindig láthatja (így nem lehet kizárni magát); mindenki másnak
// egyeznie kell a beállított hatókörrel.
export function hasTeamAccess(team, role) {
    if (role === "admin") return true;
    return String(team || "").trim() === ALLOWED_TEAM_SCOPE;
}

// Egységes magyar hibaüzenet a megtagadott kéréshez.
export function teamDeniedMessage() {
    const number = getTeamNumber(ALLOWED_TEAM_SCOPE);
    return `A fogyóeszközök csak a ${number}. csapat tagjainak láthatók.`;
}
