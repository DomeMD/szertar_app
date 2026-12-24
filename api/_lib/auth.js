// Közös bejelentkezés- és szerepkör-ellenőrzés az API végpontokhoz.
//
// Az `_` előtagú fájlokat a Vercel nem teszi elérhetővé külön függvényként,
// így ezek nem növelik a függvények számát.

// Az első admin Ecset-kódja. Nyilvános repóban nincs beégetett alapérték,
// ezért az ADMIN_ECSET_KOD környezeti változót kötelező beállítani.
export const ADMIN_ECSET_KOD = process.env.ADMIN_ECSET_KOD || "";

// Az OIDC userinfo végpont. Alapértelmezés: Ecset; más szolgáltatónál állítsd
// be az OIDC_USERINFO_URL környezeti változót.
export const OIDC_USERINFO_URL =
    process.env.OIDC_USERINFO_URL || "https://ecset.cserkesz.hu/o/userinfo/";

// Token ellenőrzése az OIDC userinfo végponttal. Érvénytelen token esetén
// null-t ad.
export async function getUserInfo(token) {
    const response = await fetch(OIDC_USERINFO_URL, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    return response.json();
}

// A felhasználó azonosítója és megjelenő neve a userinfo adatokból.
export function getUserIdentity(userData) {
    const ecsetKod =
        userData.preferred_username || userData.sub || userData.ecset_kod;
    const userName = userData.name || userData.given_name || ecsetKod;
    return { ecsetKod, userName };
}

// Szerepkör (és csapat) lekérése a user_roles táblából. A fő admin mindig
// admin, adatbázis-lekérdezés nélkül.
export async function resolveRole(ecsetKod, query, withTeam = false) {
    if (ecsetKod === ADMIN_ECSET_KOD) return { role: "admin", team: "" };
    const rows = await query(
        withTeam
            ? "SELECT role, team FROM user_roles WHERE ecset_kod = $1"
            : "SELECT role FROM user_roles WHERE ecset_kod = $1",
        [ecsetKod],
    );
    if (rows.length > 0) {
        return { role: rows[0].role, team: rows[0].team || "" };
    }
    return { role: "user", team: "" };
}
