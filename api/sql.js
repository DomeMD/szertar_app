// Az első admin Ecset-kódja. Nyilvános repóban nincs beégetett alapérték,
// ezért az ADMIN_ECSET_KOD környezeti változót kötelező beállítani.
const ADMIN_ECSET_KOD = process.env.ADMIN_ECSET_KOD || "";

// Az OIDC userinfo végpont. Alapértelmezés: Ecset; más szolgáltatónál állítsd
// be az OIDC_USERINFO_URL környezeti változót.
const OIDC_USERINFO_URL =
    process.env.OIDC_USERINFO_URL || "https://ecset.cserkesz.hu/o/userinfo/";

import { hasTeamAccess, teamDeniedMessage } from "./_lib/team.js";

export default async function handler(req, res) {
    if (req.method !== "POST") return res.status(405).end();

    const { query, params = [] } = req.body;
    if (!query) return res.status(400).json({ error: "No query provided" });

    // Variables will be declared later

    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies
        .split("; ")
        .find((c) => c.startsWith("ecset_token="));
    if (!tokenCookie) {
        return res
            .status(401)
            .json({ error: "Nincs jogosultságod! Kérjük lépj be." });
    }

    const token = tokenCookie.split("=")[1];

    const neonUrl = process.env.DATABASE_URL;
    if (!neonUrl) {
        return res
            .status(500)
            .json({ error: "DATABASE_URL nincs beállítva a Vercelen." });
    }
    const urlObj = new URL(neonUrl);
    const neonSqlUrl = `https://${urlObj.hostname}/sql`;

    try {
        // 1. Verify token & get user info
        const userResponse = await fetch(OIDC_USERINFO_URL, {
            headers: { Authorization: `Bearer ${token}` },
        });

        if (!userResponse.ok) {
            return res
                .status(401)
                .json({
                    error: "Érvénytelen vagy lejárt token. Kérjük lépj be újra.",
                });
        }

        const userData = await userResponse.json();
        const ecsetKod =
            userData.preferred_username || userData.sub || userData.ecset_kod;

        // 2. Fetch role from DB
        let role = "user";
        let team = "";
        if (ecsetKod === ADMIN_ECSET_KOD) {
            role = "admin";
        } else {
            const roleRes = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "SELECT role, team FROM user_roles WHERE ecset_kod = $1",
                    params: [ecsetKod],
                }),
            });
            if (roleRes.ok) {
                const roleData = await roleRes.json();
                if (roleData.rows && roleData.rows.length > 0) {
                    role = roleData.rows[0].role;
                    team = roleData.rows[0].team || "";
                }
            }
        }

        // Clean up the query string to prevent comment tricks
        const cleanQuery = query
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/--.*$/gm, "")
            .trim()
            .toUpperCase();
        const checkQuery = cleanQuery.replace(/;$/, ""); // Remove trailing semicolon

        // Prevent stacked queries (SQL Injection) for non-admins
        if (role !== "admin" && checkQuery.includes(";")) {
            return res
                .status(403)
                .json({
                    error: "Érvénytelen lekérdezés. (Többszörös parancs nem engedélyezett)",
                });
        }

        // Fogyóeszközök és mozgásaik csak a beállított csapatnak (admin mindig).
        if (
            role !== "admin" &&
            /\b(CONSUMABLES|CONSUMABLE_MOVEMENTS)\b/.test(cleanQuery) &&
            !hasTeamAccess(team, role)
        ) {
            return res.status(403).json({ error: teamDeniedMessage() });
        }

        // Strictly forbid querying user_roles for non-admins
        if (role !== "admin" && cleanQuery.includes("USER_ROLES")) {
            return res
                .status(403)
                .json({ error: "Nincs jogosultságod ehhez a táblához." });
        }

        // Enforce RBAC rules
        if (role === "user") {
            if (!cleanQuery.startsWith("SELECT")) {
                return res
                    .status(403)
                    .json({ error: "Csak olvasási jogosultságod van." });
            }
            if (!cleanQuery.includes("FROM SZERTAR")) {
                return res
                    .status(403)
                    .json({ error: "Érvénytelen tábla lekérdezés." });
            }
            // A fogyóeszközök / jogosultságok / napló csak a saját, „role”-
            // ellenőrzött végpontjaikon érhetők el (akár subquery-ben is tilos).
            if (/\b(CONSUMABLES|USER_ROLES|ACTIVITY_LOGS)\b/.test(cleanQuery)) {
                return res
                    .status(403)
                    .json({ error: "Nincs jogosultságod ehhez a táblához." });
            }
        } else if (role === "manager") {
            const allowedPrefixes = ["SELECT", "INSERT", "UPDATE", "DELETE"];
            const isAllowed = allowedPrefixes.some((prefix) =>
                cleanQuery.startsWith(prefix),
            );
            if (!isAllowed) {
                return res
                    .status(403)
                    .json({ error: "Nincs jogosultságod ehhez a parancshoz." });
            }
            if (!cleanQuery.includes("SZERTAR")) {
                return res
                    .status(403)
                    .json({
                        error: "Csak a szertár táblához van hozzáférésed.",
                    });
            }
        }

        // 4. Execute actual query
        const response = await fetch(neonSqlUrl, {
            method: "POST",
            headers: {
                "Neon-Connection-String": neonUrl,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ query, params }),
        });

        if (!response.ok) {
            const errText = await response.text();
            return res.status(response.status).json({ error: errText });
        }

        const data = await response.json();

        // 5. Log the action if logMessage is provided
        const { logMessage } = req.body;
        if (logMessage && (role === "admin" || role === "manager")) {
            const userName = userData.name || userData.given_name || ecsetKod;
            try {
                await fetch(neonSqlUrl, {
                    method: "POST",
                    headers: {
                        "Neon-Connection-String": neonUrl,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        query: "INSERT INTO activity_logs (ecset_kod, name, action, timestamp) VALUES ($1, $2, $3, NOW())",
                        params: [ecsetKod, userName, logMessage],
                    }),
                });
            } catch (e) {
                console.error("Failed to log activity:", e);
            }
        }

        return res.status(200).json(data);
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
}
