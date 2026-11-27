// Az első admin Ecset-kódja. Nyilvános repóban nincs beégetett alapérték,
// ezért az ADMIN_ECSET_KOD környezeti változót kötelező beállítani.
const ADMIN_ECSET_KOD = process.env.ADMIN_ECSET_KOD || "";

// Az OIDC userinfo végpont. Alapértelmezés: Ecset; más szolgáltatónál állítsd
// be az OIDC_USERINFO_URL környezeti változót.
const OIDC_USERINFO_URL =
    process.env.OIDC_USERINFO_URL || "https://ecset.cserkesz.hu/o/userinfo/";

export default async function handler(req, res) {
    if (req.method !== "GET") return res.status(405).end();

    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies
        .split("; ")
        .find((c) => c.startsWith("ecset_token="));
    if (!tokenCookie) {
        return res.status(401).json({ error: "Nincs jogosultságod!" });
    }

    const token = tokenCookie.split("=")[1];

    const neonUrl = process.env.DATABASE_URL;
    if (!neonUrl) {
        return res.status(500).json({ error: "DATABASE_URL hiányzik." });
    }
    const urlObj = new URL(neonUrl);
    const neonSqlUrl = `https://${urlObj.hostname}/sql`;

    try {
        const userResponse = await fetch(OIDC_USERINFO_URL, {
            headers: { Authorization: `Bearer ${token}` },
        });

        if (!userResponse.ok)
            return res.status(401).json({ error: "Érvénytelen token." });

        const userData = await userResponse.json();
        const ecsetKod =
            userData.preferred_username || userData.sub || userData.ecset_kod;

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

        if (role !== "admin" && role !== "manager") {
            return res
                .status(403)
                .json({
                    error: "Nincs jogosultságod a logok megtekintéséhez.",
                });
        }

        const response = await fetch(neonSqlUrl, {
            method: "POST",
            headers: {
                "Neon-Connection-String": neonUrl,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                query: "SELECT ecset_kod, name, action, timestamp FROM activity_logs ORDER BY timestamp DESC LIMIT 100",
            }),
        });

        const data = await response.json();
        return res.status(200).json(data.rows || []);
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
}
