// Az első admin Ecset-kódja. Nyilvános repóban nincs beégetett alapérték,
// ezért az ADMIN_ECSET_KOD környezeti változót kötelező beállítani.
const ADMIN_ECSET_KOD = process.env.ADMIN_ECSET_KOD || "";

// Az OIDC userinfo végpont. Alapértelmezés: Ecset; más szolgáltatónál állítsd
// be az OIDC_USERINFO_URL környezeti változót.
const OIDC_USERINFO_URL =
    process.env.OIDC_USERINFO_URL || "https://ecset.cserkesz.hu/o/userinfo/";

import { insertAllOrNothing } from "../_lib/bulk.js";

// Darabszámos (nem egyedi) eszközök műveletei:
//   POST /api/equipment/merge  { name }
//     -> az azonos nevű, szertárban lévő egyedi tételek összevonása egy
//        darabszámos tétellé (ha már van ilyen, ahhoz adja hozzá őket).
//   POST /api/equipment/stock  { itemId, quantity, note }
//     -> darabszámos tétel elérhető készletének javítása naplózott mozgással.

async function handle(req, res) {
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
    res.setHeader(
        "Access-Control-Allow-Headers",
        "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version",
    );

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    if (req.method !== "POST") {
        res.setHeader("Allow", ["POST"]);
        return res.status(405).end(`Method ${req.method} Not Allowed`);
    }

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
        return res.status(500).json({ error: "DATABASE_URL nincs beállítva." });
    }
    const sqlUrl = `https://${new URL(neonUrl).hostname}/sql`;

    async function runSQL(query, params = []) {
        const r = await fetch(sqlUrl, {
            method: "POST",
            headers: {
                "Neon-Connection-String": neonUrl,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(
                params.length > 0 ? { query, params } : { query },
            ),
        });
        const text = await r.text();
        let data = {};
        try {
            data = text ? JSON.parse(text) : {};
        } catch (e) {
            data = { raw: text };
        }
        if (!r.ok) {
            const err = new Error(
                data.message || data.raw || `SQL hiba (${r.status})`,
            );
            err.status = r.status;
            throw err;
        }
        return data.rows || [];
    }

    // Több utasítás egy tranzakcióban (a Neon SQL-over-HTTP batch módja).
    async function runBatch(queries) {
        const r = await fetch(sqlUrl, {
            method: "POST",
            headers: {
                "Neon-Connection-String": neonUrl,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ queries }),
        });
        const text = await r.text();
        let data = {};
        try {
            data = text ? JSON.parse(text) : {};
        } catch (e) {
            data = { raw: text };
        }
        if (!r.ok) {
            const err = new Error(
                data.message || data.raw || `SQL hiba (${r.status})`,
            );
            err.status = r.status;
            err.code = data.code;
            throw err;
        }
        return data.results || [];
    }

    async function logActivity(ecsetKod, userName, action) {
        try {
            await runSQL(
                "INSERT INTO activity_logs (ecset_kod, name, action, timestamp) VALUES ($1, $2, $3, NOW())",
                [ecsetKod, userName, action],
            );
        } catch (e) {
            console.error("Failed to log activity:", e);
        }
    }

    try {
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
        const userName = userData.name || userData.given_name || ecsetKod;

        let role = "user";
        if (ecsetKod === ADMIN_ECSET_KOD) {
            role = "admin";
        } else {
            const roleRows = await runSQL(
                "SELECT role FROM user_roles WHERE ecset_kod = $1",
                [ecsetKod],
            );
            if (roleRows.length > 0) role = roleRows[0].role;
        }

        if (role !== "admin" && role !== "manager") {
            return res.status(403).json({
                error: "Csak menedzserek és adminisztrátorok módosíthatják a készletet.",
            });
        }

        const segments = getSegments(req);
        const action = segments[0];

        if (action === "merge") {
            const name = (req.body?.name || "").toString().trim();
            if (!name) {
                return res
                    .status(400)
                    .json({ error: "Hiányzó tételnév az összevonáshoz." });
            }

            const rows = await runSQL(
                "SELECT id, nev, kod, item_type, quantity, allapot, event_id FROM szertar WHERE nev = $1 ORDER BY id ASC",
                [name],
            );
            const uniqueInStock = (rows || []).filter(
                (row) =>
                    (row.item_type || "unique") === "unique" &&
                    row.allapot === "szertarban" &&
                    !row.event_id,
            );
            if (uniqueInStock.length < 2) {
                return res.status(400).json({
                    error: "Legalább két szertárban lévő egyedi tétel kell az összevonáshoz.",
                });
            }

            const existingGroup = (rows || []).find(
                (row) => row.item_type === "group",
            );
            const count = uniqueInStock.length;
            let targetId;
            let newQuantity;
            if (existingGroup) {
                targetId = Number(existingGroup.id);
                newQuantity =
                    (parseInt(existingGroup.quantity, 10) || 0) + count;
                await runSQL("UPDATE szertar SET quantity = $1 WHERE id = $2", [
                    newQuantity,
                    targetId,
                ]);
            } else {
                targetId = Number(uniqueInStock[0].id);
                newQuantity = count;
                await runSQL(
                    "UPDATE szertar SET item_type = 'group', quantity = $1, allapot = 'szertarban', elvitel = FALSE, elvitte = NULL, datum = NULL, datum_ig = NULL, kiadta = NULL WHERE id = $2",
                    [newQuantity, targetId],
                );
            }

            const mergedIds = uniqueInStock
                .map((row) => Number(row.id))
                .filter((id) => id !== targetId);
            const codes = uniqueInStock.map((row) => row.kod).filter(Boolean);
            const note = `Összevonva ${count} egyedi tételből${
                codes.length ? ` (${codes.join(", ")})` : ""
            }`;
            for (const id of mergedIds) {
                await runSQL("DELETE FROM szertar WHERE id = $1", [id]);
            }
            await runSQL(
                "INSERT INTO szertar_issues (szertar_id, event_id, kind, quantity, note, created_by) VALUES ($1, NULL, 'korrekcio', $2, $3, $4)",
                [targetId, count, note, userName],
            );

            await logActivity(
                ecsetKod,
                userName,
                `Egyedi tételek összevonva: ${name} (${count} db)`,
            );

            return res.status(200).json({
                ok: true,
                groupId: targetId,
                quantity: newQuantity,
                merged: count,
            });
        }

        if (action === "stock") {
            const itemId = parseInt(req.body?.itemId, 10);
            const rawQuantity = req.body?.quantity;
            const quantity = Number(rawQuantity);
            if (
                !itemId ||
                rawQuantity === null ||
                rawQuantity === undefined ||
                String(rawQuantity).trim() === "" ||
                !Number.isInteger(quantity) ||
                quantity < 0
            ) {
                return res.status(400).json({
                    error: "Adj meg egy nem negatív egész darabszámot.",
                });
            }

            const rows = await runSQL(
                "SELECT id, nev, item_type, quantity FROM szertar WHERE id = $1",
                [itemId],
            );
            const item = rows[0];
            if (!item) {
                return res
                    .status(404)
                    .json({ error: "Az eszköz nem található." });
            }
            if (item.item_type !== "group") {
                return res.status(400).json({
                    error: "Csak darabszámos tétel készlete módosítható.",
                });
            }

            const oldQuantity = parseInt(item.quantity, 10) || 0;
            const delta = quantity - oldQuantity;
            if (delta === 0) {
                return res.status(200).json({ ok: true, quantity });
            }

            await runSQL("UPDATE szertar SET quantity = $1 WHERE id = $2", [
                quantity,
                itemId,
            ]);
            const note =
                (req.body?.note || "").toString().trim() ||
                `Készlet módosítva: ${oldQuantity} → ${quantity} db`;
            await runSQL(
                "INSERT INTO szertar_issues (szertar_id, event_id, kind, quantity, note, created_by) VALUES ($1, NULL, 'korrekcio', $2, $3, $4)",
                [itemId, delta, note, userName],
            );

            await logActivity(
                ecsetKod,
                userName,
                `Darabszámos tétel készlete módosítva: ${item.nev} (${oldQuantity} → ${quantity} db)`,
            );

            return res.status(200).json({ ok: true, quantity });
        }

        // Tömeges felvitel: POST /api/equipment/bulk { items: [...] }
        if (action === "bulk") {
            const rawItems = Array.isArray(req.body?.items)
                ? req.body.items
                : [];
            if (rawItems.length === 0) {
                return res.status(400).json({ error: "Nincs menthető tétel." });
            }
            if (rawItems.length > 200) {
                return res.status(400).json({
                    error: "Egyszerre legfeljebb 200 tétel adható hozzá.",
                });
            }
            const cleaned = [];
            for (const raw of rawItems) {
                const name = (raw?.name || "").toString().trim();
                const code = (raw?.code || "").toString().trim();
                const type = raw?.type === "group" ? "group" : "unique";
                const quantity = type === "group" ? Number(raw?.quantity) : 1;
                const category = (raw?.category || "").toString().trim();
                const location = (raw?.location || "").toString().trim();
                const description = (raw?.description || "").toString().trim();
                if (!name) {
                    return res
                        .status(400)
                        .json({ error: "Minden tételnek kell neve legyen." });
                }
                if (!Number.isInteger(quantity) || quantity < 1) {
                    return res.status(400).json({
                        error: `Hibás darabszám: ${name}.`,
                    });
                }
                cleaned.push({
                    name,
                    code,
                    category,
                    location,
                    description,
                    type,
                    quantity,
                });
            }
            try {
                // Ensure sorszam sequence exists (idempotent)
                await runSQL(`
                    DO $$ BEGIN
                        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'szertar_sorszam_seq') THEN
                            CREATE SEQUENCE szertar_sorszam_seq;
                        END IF;
                    END $$;
                `);
                await insertAllOrNothing(
                    runBatch,
                    cleaned.map((item) => ({
                        query: `INSERT INTO szertar (nev, kod, sorszam, helyszin, allapot, elvitel, elvitte, datum, datum_ig, leiras, kategoria, item_type, quantity)
                     VALUES ($1, $2, nextval('szertar_sorszam_seq'), $3, 'szertarban', FALSE, NULL, NULL, NULL, $4, $5, $6, $7)`,
                        params: [
                            item.name,
                            item.code,
                            item.location,
                            item.description,
                            item.category,
                            item.type,
                            item.quantity,
                        ],
                    })),
                    cleaned.map((item) => item.name),
                );
            } catch (error) {
                return res.status(error.status || 500).json({
                    error: error.message,
                });
            }
            const names = cleaned.map((i) => i.name);
            const shown = names.slice(0, 10).join(", ");
            const more =
                names.length > 10 ? ` és ${names.length - 10} további` : "";
            await logActivity(
                ecsetKod,
                userName,
                `Tömeges felvitel: ${cleaned.length} eszköz hozzáadva (${shown}${more})`,
            );
            return res.status(200).json({ ok: true, count: cleaned.length });
        }

        return res.status(404).json({ error: "Ismeretlen végpont." });
    } catch (error) {
        console.error(error);
        return res.status(500).json({
            error: "Hiba történt a szerveren.",
            details: error.message,
        });
    }
}

// A Vercel nem minden futásidőben tölti ki a req.query.segments mezőt, ezért az
// útvonalat a kérés URL-jéből is kiolvassuk.
function getSegments(req) {
    const fromQuery = [].concat(req.query?.segments || []);
    if (fromQuery.length > 0) return fromQuery;

    const path = (req.url || "").split("?")[0];
    const prefix = "/api/equipment";
    if (!path.startsWith(prefix)) return fromQuery;

    return path
        .slice(prefix.length)
        .split("/")
        .filter(Boolean)
        .map((part) => decodeURIComponent(part));
}

export default function handler(req, res) {
    return handle(req, res);
}
