// Az első admin Ecset-kódja. Nyilvános repóban nincs beégetett alapérték,
// ezért az ADMIN_ECSET_KOD környezeti változót kötelező beállítani.
const ADMIN_ECSET_KOD = process.env.ADMIN_ECSET_KOD || "";

// Az OIDC userinfo végpont. Alapértelmezés: Ecset; más szolgáltatónál állítsd
// be az OIDC_USERINFO_URL környezeti változót.
const OIDC_USERINFO_URL =
    process.env.OIDC_USERINFO_URL || "https://ecset.cserkesz.hu/o/userinfo/";

export default async function handler(req, res) {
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
        // Verify token & get user info
        const userResponse = await fetch(OIDC_USERINFO_URL, {
            headers: { Authorization: `Bearer ${token}` },
        });

        if (!userResponse.ok) {
            return res
                .status(401)
                .json({ error: "Érvénytelen vagy lejárt token." });
        }

        const userData = await userResponse.json();
        const ecsetKod =
            userData.preferred_username || userData.sub || userData.ecset_kod;

        // Fetch role from DB
        let role = "user";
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
                    query: "SELECT role FROM user_roles WHERE ecset_kod = $1",
                    params: [ecsetKod],
                }),
            });
            if (roleRes.ok) {
                const roleData = await roleRes.json();
                if (roleData.rows && roleData.rows.length > 0) {
                    role = roleData.rows[0].role;
                }
            }
        }

        if (role !== "admin") {
            return res
                .status(403)
                .json({
                    error: "Csak adminisztrátorok férhetnek hozzá ehhez a végponthoz.",
                });
        }

        // Handle Admin requests
        if (req.method === "GET") {
            const response = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "SELECT ecset_kod, role, name, team, last_login FROM user_roles ORDER BY last_login DESC NULLS LAST, ecset_kod",
                }),
            });
            const data = await response.json();
            return res.status(200).json(data.rows || []);
        } else if (req.method === "POST") {
            const { targetEcsetKod, targetRole } = req.body;
            if (!targetEcsetKod || !targetRole)
                return res.status(400).json({ error: "Hiányzó adatok" });

            const query = `
                INSERT INTO user_roles (ecset_kod, role) VALUES ($1, $2)
                ON CONFLICT (ecset_kod) DO UPDATE SET role = $2
            `;
            const response = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query,
                    params: [targetEcsetKod, targetRole],
                }),
            });

            if (!response.ok) {
                const err = await response.text();
                return res.status(400).json({ error: err });
            }

            // Log activity
            try {
                const userName =
                    userData.name || userData.given_name || ecsetKod;
                await fetch(neonSqlUrl, {
                    method: "POST",
                    headers: {
                        "Neon-Connection-String": neonUrl,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        query: "INSERT INTO activity_logs (ecset_kod, name, action, timestamp) VALUES ($1, $2, $3, NOW())",
                        params: [
                            ecsetKod,
                            userName,
                            `Jogosultság módosítva: ${targetEcsetKod} -> ${targetRole}`,
                        ],
                    }),
                });
            } catch (e) {}

            return res.status(200).json({ success: true });
        } else if (req.method === "DELETE") {
            const { targetEcsetKod } = req.body;
            if (!targetEcsetKod)
                return res.status(400).json({ error: "Hiányzó adatok" });

            if (targetEcsetKod === ADMIN_ECSET_KOD) {
                return res
                    .status(400)
                    .json({ error: "A fő admint nem lehet törölni." });
            }

            const response = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "DELETE FROM user_roles WHERE ecset_kod = $1",
                    params: [targetEcsetKod],
                }),
            });
            if (!response.ok) {
                const err = await response.text();
                return res.status(400).json({ error: err });
            }

            // Log activity
            try {
                const userName =
                    userData.name || userData.given_name || ecsetKod;
                await fetch(neonSqlUrl, {
                    method: "POST",
                    headers: {
                        "Neon-Connection-String": neonUrl,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        query: "INSERT INTO activity_logs (ecset_kod, name, action, timestamp) VALUES ($1, $2, $3, NOW())",
                        params: [
                            ecsetKod,
                            userName,
                            `Jogosultság törölve: ${targetEcsetKod}`,
                        ],
                    }),
                });
            } catch (e) {}

            return res.status(200).json({ success: true });
        }

        return res.status(405).end();
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
}
