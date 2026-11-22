// Fogyóeszköz beérkezés (új készlet: vásárlás, adomány, visszahozott áru).
// POST { consumableId, quantity, note, partner }

export default async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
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
    const sqlUrl = `https://${new URL(neonUrl).hostname}/sql`;

    async function runSQL(query, params = []) {
        const r = await fetch(sqlUrl, {
            method: "POST",
            headers: { "Neon-Connection-String": neonUrl, "Content-Type": "application/json" },
            body: JSON.stringify(
                params.length > 0 ? { query, params } : { query }
            ),
        });
        const text = await r.text();
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { raw: text }; }
        if (!r.ok) {
            const err = new Error(data.message || data.raw || `SQL hiba (${r.status})`);
            err.status = r.status;
            throw err;
        }
        return data.rows || [];
    }

    async function logActivity(ecsetKod, userName, action) {
        try {
            await runSQL(
                "INSERT INTO activity_logs (ecset_kod, name, action, timestamp) VALUES ($1, $2, $3, NOW())",
                [ecsetKod, userName, action]
            );
        } catch (e) { console.error("Failed to log activity:", e); }
    }

    try {
        const userResponse = await fetch("https://ecset.cserkesz.hu/o/userinfo/", {
            headers: { "Authorization": `Bearer ${token}` }
        });
        if (!userResponse.ok) {
            return res.status(401).json({ error: "Érvénytelen vagy lejárt token." });
        }

        const userData = await userResponse.json();
        const ecsetKod = userData.preferred_username || userData.sub || userData.ecset_kod;
        const userName = userData.name || userData.given_name || ecsetKod;

        let role = "user";
        if (ecsetKod === "AA5368-9") {
            role = "admin";
        } else {
            const roleRows = await runSQL("SELECT role FROM user_roles WHERE ecset_kod = $1", [ecsetKod]);
            if (roleRows.length > 0) role = roleRows[0].role;
        }

        if (role !== "admin" && role !== "manager") {
            return res.status(403).json({ error: "Csak menedzserek és adminisztrátorok módosíthatják a készletet." });
        }

        if (req.method !== "POST") {
            res.setHeader("Allow", ["POST"]);
            return res.status(405).end(`Method ${req.method} Not Allowed`);
        }

        const consumableId = parseInt(req.body?.consumableId, 10);
        const quantity = parseFloat(req.body?.quantity);
        const note = (req.body?.note || "").toString().trim() || null;
        const partner = (req.body?.partner || "").toString().trim() || null;

        if (!consumableId || !(quantity > 0)) {
            return res.status(400).json({ error: "Adj meg egy fogyóeszközt és pozitív mennyiséget." });
        }

        const rows = await runSQL(
            `WITH upd AS (
                UPDATE consumables
                SET quantity = quantity + $1::numeric, updated_at = NOW()
                WHERE id = $2
                RETURNING id, name, unit, packaging, quantity
            )
            INSERT INTO consumable_movements (consumable_id, kind, quantity, unit, packaging, partner, note, created_by)
            SELECT id, 'beerkezes', $1::numeric, unit, packaging, $3, $4, $5 FROM upd
            RETURNING consumable_id`,
            [quantity, consumableId, partner, note, userName]
        );

        if (rows.length === 0) {
            return res.status(404).json({ error: "A fogyóeszköz nem található." });
        }

        const itemRows = await runSQL("SELECT name, unit, quantity FROM consumables WHERE id = $1", [consumableId]);
        const item = itemRows[0];
        await logActivity(
            ecsetKod,
            userName,
            `Beérkezés: ${item?.name || `#${consumableId}`} +${quantity} ${item?.unit || ""}`.trim()
        );

        return res.status(200).json({ ok: true, item });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: "Hiba történt a szerveren.", details: error.message });
    }
}
