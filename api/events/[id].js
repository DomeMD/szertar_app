// Egy kiadási esemény lezárása / elszámolása.
// PUT { action: "settle", lines: [{ consumableId, returned, used }], note }
// PUT { action: "close" }

export default async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "PUT,OPTIONS");
    res.setHeader(
        "Access-Control-Allow-Headers",
        "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version"
    );

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    const eventId = parseInt(req.query?.id, 10);
    if (!eventId) {
        return res.status(400).json({ error: "Hiányzó esemény azonosító." });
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

    // Ha minden fogyóeszköz el van számolva és nincs kint eszköz, lezárja az eseményt.
    async function autoCloseIfDone(eventId) {
        const movementRows = await runSQL(
            "SELECT consumable_id, kind, quantity FROM consumable_movements WHERE event_id = $1",
            [eventId]
        );
        const stats = new Map();
        (movementRows || []).forEach((m) => {
            const key = Number(m.consumable_id);
            if (!stats.has(key)) stats.set(key, { issued: 0, returned: 0, used: 0 });
            const s = stats.get(key);
            const qty = parseFloat(m.quantity) || 0;
            if (m.kind === "kiadas") s.issued += qty;
            else if (m.kind === "visszahozott") s.returned += qty;
            else if (m.kind === "felhasznalt") s.used += qty;
        });

        const stillOpen = [...stats.values()].some(
            (s) => s.issued - s.returned - s.used > 0.0001
        );
        const equipmentRows = await runSQL(
            "SELECT COUNT(*)::int AS open FROM szertar WHERE event_id = $1 AND allapot = 'elvitt'",
            [eventId]
        );
        const openEquipment = parseInt(equipmentRows[0]?.open, 10) || 0;
        const done = !stillOpen && openEquipment === 0;

        if (done) {
            await runSQL(
                "UPDATE events SET closed_at = NOW() WHERE id = $1 AND closed_at IS NULL",
                [eventId]
            );
        }

        return { closed: done, stillOpen, openEquipment };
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
            return res.status(403).json({ error: "Csak menedzserek és adminisztrátorok kezelhetik a kiadásokat." });
        }

        if (req.method !== "PUT") {
            res.setHeader("Allow", ["PUT"]);
            return res.status(405).end(`Method ${req.method} Not Allowed`);
        }

        const eventRows = await runSQL(
            "SELECT id, title, borrower_name, closed_at FROM events WHERE id = $1",
            [eventId]
        );
        const event = eventRows[0];
        if (!event) {
            return res.status(404).json({ error: "Az esemény nem található." });
        }

        const action = req.body?.action;

        if (action === "close") {
            await runSQL("UPDATE events SET closed_at = NOW() WHERE id = $1", [eventId]);
            await logActivity(ecsetKod, userName, `Kiadás lezárva: ${event.title} (${event.borrower_name})`);
            return res.status(200).json({ ok: true, closed: true });
        }

        if (action === "return_item") {
            const itemId = parseInt(req.body?.itemId, 10);
            if (!itemId) {
                return res.status(400).json({ error: "Hiányzó eszköz azonosító." });
            }

            const itemRows = await runSQL(
                "SELECT id, nev, kod, leiras, event_id FROM szertar WHERE id = $1",
                [itemId]
            );
            const item = itemRows[0];
            if (!item) {
                return res.status(404).json({ error: "Az eszköz nem található." });
            }
            if (Number(item.event_id) !== eventId) {
                return res.status(400).json({ error: "Ez az eszköz nem ehhez a kiadáshoz tartozik." });
            }

            const cleanDescription = item.leiras && item.leiras !== "NULL"
                ? item.leiras.replace(/\[Kiadás:.*?\]/g, "").trim().slice(0, 100)
                : "";

            // Az eszköz újra szabad: a kölcsönző adatok és az esemény-link törlődik.
            await runSQL(
                `UPDATE szertar
                 SET allapot = 'szertarban', elvitel = false, elvitte = NULL, datum = NULL,
                     datum_ig = NULL, kiadta = NULL, event_id = NULL, leiras = $1
                 WHERE id = $2`,
                [cleanDescription, itemId]
            );

            // A visszahozott eszköz az esemény kártyáján marad (történet).
            await runSQL(
                `UPDATE events
                 SET equipment_log = COALESCE(equipment_log, '[]'::jsonb) || jsonb_build_array(
                     jsonb_build_object(
                         'id', $1::int,
                         'name', $2::text,
                         'code', $3::text,
                         'returnedAt', to_char(NOW(), 'YYYY-MM-DD"T"HH24:MI:SS')
                     )
                 )
                 WHERE id = $4`,
                [itemId, item.nev || "", item.kod || "", eventId]
            );

            const autoClose = await autoCloseIfDone(eventId);

            await logActivity(
                ecsetKod,
                userName,
                `Visszavétel: ${item.nev} (${event.title} – ${event.borrower_name})`
            );

            return res.status(200).json({ ok: true, closed: autoClose.closed });
        }

        if (action !== "settle") {
            return res.status(400).json({ error: "Ismeretlen művelet." });
        }

        if (event.closed_at) {
            return res.status(409).json({ error: "Ez a kiadás már le van zárva." });
        }

        const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
        if (lines.length === 0) {
            return res.status(400).json({ error: "Nincs rögzíthető tétel." });
        }
        const note = (req.body?.note || "").toString().trim() || null;

        const movementRows = await runSQL(
            "SELECT consumable_id, kind, quantity FROM consumable_movements WHERE event_id = $1",
            [eventId]
        );
        const consumableRows = await runSQL("SELECT id, name, unit FROM consumables");

        const statsByItem = new Map();
        (movementRows || []).forEach((m) => {
            const key = Number(m.consumable_id);
            if (!statsByItem.has(key)) statsByItem.set(key, { issued: 0, returned: 0, used: 0 });
            const stats = statsByItem.get(key);
            const qty = parseFloat(m.quantity) || 0;
            if (m.kind === "kiadas") stats.issued += qty;
            else if (m.kind === "visszahozott") stats.returned += qty;
            else if (m.kind === "felhasznalt") stats.used += qty;
        });

        const nameById = new Map((consumableRows || []).map((c) => [Number(c.id), c.name]));

        // Előzetes ellenőrzés: egy sor sem adhat vissza / használhat el többet a nyitottnál
        const parsedLines = [];
        for (const raw of lines) {
            const consumableId = parseInt(raw.consumableId, 10);
            const returned = parseFloat(raw.returned) || 0;
            const used = parseFloat(raw.used) || 0;
            if (!consumableId) continue;
            if (returned < 0 || used < 0) {
                return res.status(400).json({ error: "A mennyiségek nem lehetnek negatívak." });
            }
            if (returned === 0 && used === 0) continue;

            const stats = statsByItem.get(consumableId);
            if (!stats) {
                return res.status(400).json({ error: `A(z) #${consumableId} tétel nem része ennek a kiadásnak.` });
            }
            const outstanding = Math.max(0, stats.issued - stats.returned - stats.used);
            if (returned + used > outstanding + 0.0001) {
                return res.status(400).json({
                    error: `Túl sok: ${nameById.get(consumableId) || `#${consumableId}`} – nyitott mennyiség: ${outstanding}.`,
                });
            }
            parsedLines.push({ consumableId, returned, used });
        }

        if (parsedLines.length === 0) {
            return res.status(400).json({ error: "Adj meg visszahozott vagy felhasznált mennyiséget." });
        }

        for (const line of parsedLines) {
            if (line.returned > 0) {
                await runSQL(
                    `WITH upd AS (
                        UPDATE consumables
                        SET quantity = quantity + $1::numeric, updated_at = NOW()
                        WHERE id = $2
                        RETURNING id, unit, packaging
                    )
                    INSERT INTO consumable_movements (consumable_id, kind, quantity, unit, packaging, event_id, partner, note, created_by)
                    SELECT id, 'visszahozott', $1::numeric, unit, packaging, $3, $4, $5, $6 FROM upd
                    RETURNING id`,
                    [line.returned, line.consumableId, eventId, event.borrower_name, note, userName]
                );
            }

            if (line.used > 0) {
                await runSQL(
                    `INSERT INTO consumable_movements (consumable_id, kind, quantity, unit, packaging, event_id, partner, note, created_by)
                     SELECT id, 'felhasznalt', $1::numeric, unit, packaging, $2, $3, $4, $5
                     FROM consumables WHERE id = $6`,
                    [line.used, eventId, event.borrower_name, note, userName, line.consumableId]
                );
            }
        }

        // Ha minden fogyóeszköz el van számolva és nincs kint eszköz, automatikusan lezárjuk
        const autoClose = await autoCloseIfDone(eventId);

        const details = parsedLines
            .map((l) => {
                const name = nameById.get(l.consumableId) || `#${l.consumableId}`;
                const parts = [];
                if (l.returned > 0) parts.push(`${l.returned} visszahozva`);
                if (l.used > 0) parts.push(`${l.used} felhasználva`);
                return `${name}: ${parts.join(", ")}`;
            })
            .join("; ");

        await logActivity(
            ecsetKod,
            userName,
            `Elszámolás rögzítve: ${event.title} (${event.borrower_name}) – ${details}`
        );

        return res.status(200).json({ ok: true, closed: autoClose.closed });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: "Hiba történt a szerveren.", details: error.message });
    }
}
