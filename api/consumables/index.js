export default async function handler(req, res) {
    // CORS headers
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,POST");
    res.setHeader(
        "Access-Control-Allow-Headers",
        "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version"
    );

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies.split("; ").find(c => c.startsWith("ecset_token="));
    if (!tokenCookie) {
        return res.status(401).json({ error: "Nincs jogosultságod! Kérjük lépj be." });
    }
    const token = tokenCookie.split("=")[1];

    const neonUrl = process.env.DATABASE_URL;
    if (!neonUrl) {
        return res.status(500).json({ error: "DATABASE_URL nincs beállítva." });
    }
    const urlObj = new URL(neonUrl);
    const neonSqlUrl = `https://${urlObj.hostname}/sql`;

    // Helper: fire-and-forget activity log insert
    async function logActivity(ecsetKod, userName, action) {
        try {
            await fetch(neonSqlUrl, {
                method: "POST",
                headers: { "Neon-Connection-String": neonUrl, "Content-Type": "application/json" },
                body: JSON.stringify({
                    query: "INSERT INTO activity_logs (ecset_kod, name, action, timestamp) VALUES ($1, $2, $3, NOW())",
                    params: [ecsetKod, userName, action]
                })
            });
        } catch (e) { console.error("Failed to log activity:", e); }
    }

    try {
        // Verify token & get user info
        const userResponse = await fetch("https://ecset.cserkesz.hu/o/userinfo/", {
            headers: { "Authorization": `Bearer ${token}` }
        });
        if (!userResponse.ok) {
            return res.status(401).json({ error: "Érvénytelen vagy lejárt token." });
        }

        const userData = await userResponse.json();
        const ecsetKod = userData.preferred_username || userData.sub || userData.ecset_kod;
        const userName = userData.name || userData.given_name || ecsetKod;

        // Fetch role from DB
        let role = "user";
        if (ecsetKod === "AA5368-9") {
            role = "admin";
        } else {
            const roleRes = await fetch(neonSqlUrl, {
                method: "POST",
                headers: { "Neon-Connection-String": neonUrl, "Content-Type": "application/json" },
                body: JSON.stringify({ query: "SELECT role FROM user_roles WHERE ecset_kod = $1", params: [ecsetKod] })
            });
            if (roleRes.ok) {
                const roleData = await roleRes.json();
                if (roleData.rows && roleData.rows.length > 0) {
                    role = roleData.rows[0].role;
                }
            }
        }

        // A lista (GET) minden bejelentkezett felhasználónak jár (publikus oldal),
        // írás (POST) viszont kizárólag menedzsernek / adminnak.
        const canManage = role === "admin" || role === "manager";
        if (req.method !== "GET" && !canManage) {
            return res.status(403).json({ error: "Csak menedzserek és adminisztrátorok módosíthatják a fogyóeszközöket." });
        }

        if (req.method === "GET") {
            const response = await fetch(neonSqlUrl, {
                method: "POST",
                headers: { "Neon-Connection-String": neonUrl, "Content-Type": "application/json" },
                body: JSON.stringify({ query: "SELECT id, name, category, subcategory, quantity, unit, packaging, location, description, updated_at FROM consumables ORDER BY name ASC" })
            });
            const data = await response.json();
            if (!response.ok) return res.status(500).json({ error: data });
            return res.status(200).json(data.rows || []);
        }

        if (req.method === "POST") {
            if (!canManage) {
                return res.status(403).json({ error: "Csak menedzserek és adminisztrátorok módosíthatják a fogyóeszközöket." });
            }
            const { name, category, subcategory, quantity, unit, packaging, location, description } = req.body;
            const response = await fetch(neonSqlUrl, {
                method: "POST",
                headers: { "Neon-Connection-String": neonUrl, "Content-Type": "application/json" },
                body: JSON.stringify({
                    query: "INSERT INTO consumables (name, category, subcategory, quantity, unit, packaging, location, description, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW()) RETURNING *",
                    params: [name, category || null, subcategory || null, quantity || 0, unit, (packaging === "" || packaging == null) ? null : packaging, location || null, description || null]
                })
            });
            const data = await response.json();
            if (!response.ok) return res.status(500).json({ error: data });

            await logActivity(ecsetKod, userName, `Fogyóeszköz hozzáadva: ${name} (${quantity || 0} ${unit})`);
            return res.status(201).json(data.rows[0]);
        }

        res.setHeader("Allow", ["GET", "POST"]);
        return res.status(405).end(`Method ${req.method} Not Allowed`);

    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: "Hiba történt a szerveren.", details: error.message });
    }
}
