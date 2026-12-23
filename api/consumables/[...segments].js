// Az első admin Ecset-kódja. Nyilvános repóban nincs beégetett alapérték,
// ezért az ADMIN_ECSET_KOD környezeti változót kötelező beállítani.
const ADMIN_ECSET_KOD = process.env.ADMIN_ECSET_KOD || "";

// Az OIDC userinfo végpont. Alapértelmezés: Ecset; más szolgáltatónál állítsd
// be az OIDC_USERINFO_URL környezeti változót.
const OIDC_USERINFO_URL =
    process.env.OIDC_USERINFO_URL || "https://ecset.cserkesz.hu/o/userinfo/";

// Csapat-hatókör: a fogyóeszközök csak a beállított csapatnak (alapból a 47.)
// érhetők el, a user_roles.team oszlop alapján.
import { hasTeamAccess, teamDeniedMessage } from "../_lib/team.js";
import { insertAllOrNothing } from "../_lib/bulk.js";

// A csapat-ellenőrzés mindhárom végponton ugyanaz: admin mindig, más csak
// egyező csapattal.
function denyIfWrongTeam(res, team, role) {
    if (hasTeamAccess(team, role)) return false;
    res.status(403).json({ error: teamDeniedMessage() });
    return true;
}

async function handleCollection(req, res) {
    // CORS headers
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,POST");
    res.setHeader(
        "Access-Control-Allow-Headers",
        "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version",
    );

    if (req.method === "OPTIONS") {
        return res.status(200).end();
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
    const urlObj = new URL(neonUrl);
    const neonSqlUrl = `https://${urlObj.hostname}/sql`;

    // Helper: fire-and-forget activity log insert
    async function logActivity(ecsetKod, userName, action) {
        try {
            await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "INSERT INTO activity_logs (ecset_kod, name, action, timestamp) VALUES ($1, $2, $3, NOW())",
                    params: [ecsetKod, userName, action],
                }),
            });
        } catch (e) {
            console.error("Failed to log activity:", e);
        }
    }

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
        const userName = userData.name || userData.given_name || ecsetKod;

        // Fetch role from DB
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

        // A fogyóeszközök csak a beállított csapat tagjainak láthatók.
        if (denyIfWrongTeam(res, team, role)) return;

        // A lista (GET) minden bejelentkezett felhasználónak jár (publikus oldal),
        // írás (POST) viszont kizárólag menedzsernek / adminnak.
        const canManage = role === "admin" || role === "manager";
        if (req.method !== "GET" && !canManage) {
            return res
                .status(403)
                .json({
                    error: "Csak menedzserek és adminisztrátorok módosíthatják a fogyóeszközöket.",
                });
        }

        if (req.method === "GET") {
            const response = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "SELECT id, name, category, subcategory, quantity, unit, packaging, location, description, updated_at FROM consumables ORDER BY name ASC",
                }),
            });
            const data = await response.json();
            if (!response.ok) return res.status(500).json({ error: data });
            return res.status(200).json(data.rows || []);
        }

        if (req.method === "POST") {
            if (!canManage) {
                return res
                    .status(403)
                    .json({
                        error: "Csak menedzserek és adminisztrátorok módosíthatják a fogyóeszközöket.",
                    });
            }
            const {
                name,
                category,
                subcategory,
                quantity,
                unit,
                packaging,
                location,
                description,
            } = req.body;
            const response = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "INSERT INTO consumables (name, category, subcategory, quantity, unit, packaging, location, description, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW()) RETURNING *",
                    params: [
                        name,
                        category || null,
                        subcategory || null,
                        quantity || 0,
                        unit,
                        packaging === "" || packaging == null
                            ? null
                            : packaging,
                        location || null,
                        description || null,
                    ],
                }),
            });
            const data = await response.json();
            if (!response.ok) return res.status(500).json({ error: data });

            await logActivity(
                ecsetKod,
                userName,
                `Fogyóeszköz hozzáadva: ${name} (${quantity || 0} ${unit})`,
            );
            return res.status(201).json(data.rows[0]);
        }

        res.setHeader("Allow", ["GET", "POST"]);
        return res.status(405).end(`Method ${req.method} Not Allowed`);
    } catch (error) {
        console.error(error);
        return res
            .status(500)
            .json({
                error: "Hiba történt a szerveren.",
                details: error.message,
            });
    }
}

// Közös előkészítés a fogyóeszköz módosító végpontokhoz (készlet, tömeges
// felvitel): token és Neon SQL segédek, bejelentkezett felhasználó, majd
// csapat- és szerepkör-ellenőrzés. Hiba esetén már válaszolt, és null-t ad.
async function prepareManagerRequest(req, res, forbiddenError) {
    const cookies = req.headers.cookie || "";
    const tokenCookie = cookies
        .split("; ")
        .find((c) => c.startsWith("ecset_token="));
    if (!tokenCookie) {
        res.status(401).json({
            error: "Nincs jogosultságod! Kérjük lépj be.",
        });
        return null;
    }
    const token = tokenCookie.split("=")[1];

    const neonUrl = process.env.DATABASE_URL;
    if (!neonUrl) {
        res.status(500).json({ error: "DATABASE_URL nincs beállítva." });
        return null;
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

    const userResponse = await fetch(OIDC_USERINFO_URL, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!userResponse.ok) {
        res.status(401).json({ error: "Érvénytelen vagy lejárt token." });
        return null;
    }

    const userData = await userResponse.json();
    const ecsetKod =
        userData.preferred_username || userData.sub || userData.ecset_kod;
    const userName = userData.name || userData.given_name || ecsetKod;

    let role = "user";
    let team = "";
    if (ecsetKod === ADMIN_ECSET_KOD) {
        role = "admin";
    } else {
        const roleRows = await runSQL(
            "SELECT role, team FROM user_roles WHERE ecset_kod = $1",
            [ecsetKod],
        );
        if (roleRows.length > 0) {
            role = roleRows[0].role;
            team = roleRows[0].team || "";
        }
    }

    // A fogyóeszközök csak a beállított csapat tagjainak láthatók.
    if (denyIfWrongTeam(res, team, role)) return null;
    if (role !== "admin" && role !== "manager") {
        res.status(403).json({ error: forbiddenError });
        return null;
    }
    return { ecsetKod, userName, runSQL, runBatch, logActivity };
}

// Fogyóeszköz beérkezés (új készlet: vásárlás, adomány, visszahozott áru).
// POST { consumableId, quantity, note, partner }
async function handleStock(req, res) {
    // CORS headers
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

    try {
        const ctx = await prepareManagerRequest(
            req,
            res,
            "Csak menedzserek és adminisztrátorok módosíthatják a készletet.",
        );
        if (!ctx) return;
        const { ecsetKod, userName, runSQL, logActivity } = ctx;

        const consumableId = parseInt(req.body?.consumableId, 10);
        const quantity = parseFloat(req.body?.quantity);
        const note = (req.body?.note || "").toString().trim() || null;
        const partner = (req.body?.partner || "").toString().trim() || null;

        if (!consumableId || !(quantity > 0)) {
            return res
                .status(400)
                .json({
                    error: "Adj meg egy fogyóeszközt és pozitív mennyiséget.",
                });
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
            [quantity, consumableId, partner, note, userName],
        );

        if (rows.length === 0) {
            return res
                .status(404)
                .json({ error: "A fogyóeszköz nem található." });
        }

        const itemRows = await runSQL(
            "SELECT name, unit, quantity FROM consumables WHERE id = $1",
            [consumableId],
        );
        const item = itemRows[0];
        await logActivity(
            ecsetKod,
            userName,
            `Beérkezés: ${item?.name || `#${consumableId}`} +${quantity} ${item?.unit || ""}`.trim(),
        );

        return res.status(200).json({ ok: true, item });
    } catch (error) {
        console.error(error);
        return res
            .status(500)
            .json({
                error: "Hiba történt a szerveren.",
                details: error.message,
            });
    }
}

// Tömeges felvitel: POST /api/consumables/bulk { items: [...] }
async function handleBulk(req, res) {
    // CORS headers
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

    try {
        const ctx = await prepareManagerRequest(
            req,
            res,
            "Csak menedzserek és adminisztrátorok módosíthatják a fogyóeszközöket.",
        );
        if (!ctx) return;
        const { ecsetKod, userName, runBatch, logActivity } = ctx;

        const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
        if (rawItems.length === 0) {
            return res.status(400).json({ error: "Nincs menthető tétel." });
        }
        if (rawItems.length > 200) {
            return res.status(400).json({
                error: "Egyszerre legfeljebb 200 fogyóeszköz adható hozzá.",
            });
        }

        const cleaned = [];
        for (const raw of rawItems) {
            const name = (raw?.name || "").toString().trim();
            const category = (raw?.category || "").toString().trim() || null;
            const subcategory =
                (raw?.subcategory || "").toString().trim() || null;
            const quantity = Number(raw?.quantity ?? 0);
            const unit = (raw?.unit || "").toString().trim();
            const packaging =
                raw?.packaging === "" || raw?.packaging == null
                    ? null
                    : Number(raw.packaging);
            const location = (raw?.location || "").toString().trim() || null;
            const description =
                (raw?.description || "").toString().trim() || null;
            if (!name) {
                return res
                    .status(400)
                    .json({ error: "Minden fogyóeszköznek kell neve legyen." });
            }
            if (!unit) {
                return res
                    .status(400)
                    .json({ error: `Hiányzó mértékegység: ${name}.` });
            }
            if (!Number.isFinite(quantity) || quantity < 0) {
                return res
                    .status(400)
                    .json({ error: `Hibás mennyiség: ${name}.` });
            }
            if (
                packaging !== null &&
                (!Number.isFinite(packaging) || packaging <= 0)
            ) {
                return res
                    .status(400)
                    .json({ error: `Hibás kiszerelés: ${name}.` });
            }
            cleaned.push({
                name,
                category,
                subcategory,
                quantity,
                unit,
                packaging,
                location,
                description,
            });
        }

        try {
            await insertAllOrNothing(
                runBatch,
                cleaned.map((item) => ({
                    query: "INSERT INTO consumables (name, category, subcategory, quantity, unit, packaging, location, description, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())",
                    params: [
                        item.name,
                        item.category,
                        item.subcategory,
                        item.quantity,
                        item.unit,
                        item.packaging,
                        item.location,
                        item.description,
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
            `Tömeges felvitel: ${cleaned.length} fogyóeszköz hozzáadva (${shown}${more})`,
        );

        return res.status(200).json({ ok: true, count: cleaned.length });
    } catch (error) {
        console.error(error);
        return res.status(500).json({
            error: "Hiba történt a szerveren.",
            details: error.message,
        });
    }
}

async function handleItem(req, res) {
    // CORS headers
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "PUT,DELETE,OPTIONS");
    res.setHeader(
        "Access-Control-Allow-Headers",
        "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version",
    );

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    const { id } = req.query;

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
    const urlObj = new URL(neonUrl);
    const neonSqlUrl = `https://${urlObj.hostname}/sql`;

    // Helper: fire-and-forget activity log insert
    async function logActivity(ecsetKod, userName, action) {
        try {
            await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "INSERT INTO activity_logs (ecset_kod, name, action, timestamp) VALUES ($1, $2, $3, NOW())",
                    params: [ecsetKod, userName, action],
                }),
            });
        } catch (e) {
            console.error("Failed to log activity:", e);
        }
    }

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
        const userName = userData.name || userData.given_name || ecsetKod;

        // Fetch role from DB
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

        // A fogyóeszközök csak a beállított csapat tagjainak láthatók.
        if (denyIfWrongTeam(res, team, role)) return;

        // Módosítás (PUT) és törlés (DELETE) csak menedzsernek / adminnak.
        const canManage = role === "admin" || role === "manager";
        if (!canManage) {
            return res
                .status(403)
                .json({
                    error: "Csak menedzserek és adminisztrátorok módosíthatják a fogyóeszközöket.",
                });
        }

        if (req.method === "PUT") {
            const {
                name,
                category,
                subcategory,
                quantity,
                unit,
                packaging,
                location,
                description,
                _logAction,
                _eventLabel,
            } = req.body;

            // Fetch the old record first so we can produce a meaningful log message
            const oldRes = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "SELECT name, quantity, unit FROM consumables WHERE id = $1",
                    params: [id],
                }),
            });
            const oldData = oldRes.ok ? await oldRes.json() : null;
            const oldItem = oldData?.rows?.[0];

            const response = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "UPDATE consumables SET name = $1, category = $2, subcategory = $3, quantity = $4, unit = $5, packaging = $6, location = $7, description = $8, updated_at = NOW() WHERE id = $9 RETURNING *",
                    params: [
                        name,
                        category || null,
                        subcategory || null,
                        quantity,
                        unit,
                        packaging === "" || packaging == null
                            ? null
                            : packaging,
                        location || null,
                        description || null,
                        id,
                    ],
                }),
            });
            const data = await response.json();
            if (!response.ok) return res.status(500).json({ error: data });

            // Build a descriptive log message
            const eventSuffix = _eventLabel || "";
            let logMsg;
            if (_logAction === "qty_change" && oldItem) {
                const diff =
                    parseFloat(quantity) - parseFloat(oldItem.quantity);
                const sign = diff >= 0 ? "+" : "";
                logMsg = `Fogyóeszköz mennyiség módosítva${eventSuffix}: ${name} (${oldItem.quantity} → ${quantity} ${unit}, ${sign}${diff})`;
            } else {
                logMsg = `Fogyóeszköz szerkesztve: ${name} (${quantity} ${unit})`;
                if (oldItem && oldItem.name !== name) {
                    logMsg = `Fogyóeszköz átnevezve: ${oldItem.name} → ${name} (${quantity} ${unit})`;
                }
            }
            await logActivity(ecsetKod, userName, logMsg);

            return res.status(200).json(data.rows[0]);
        }

        if (req.method === "DELETE") {
            // Fetch name before deleting for the log
            const oldRes = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "SELECT name, quantity, unit FROM consumables WHERE id = $1",
                    params: [id],
                }),
            });
            const oldData = oldRes.ok ? await oldRes.json() : null;
            const oldItem = oldData?.rows?.[0];

            const response = await fetch(neonSqlUrl, {
                method: "POST",
                headers: {
                    "Neon-Connection-String": neonUrl,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    query: "DELETE FROM consumables WHERE id = $1",
                    params: [id],
                }),
            });
            if (!response.ok) {
                const err = await response.text();
                return res.status(400).json({ error: err });
            }

            const itemDesc = oldItem
                ? `${oldItem.name} (${oldItem.quantity} ${oldItem.unit})`
                : `ID: ${id}`;
            await logActivity(
                ecsetKod,
                userName,
                `Fogyóeszköz törölve: ${itemDesc}`,
            );

            return res.status(204).end();
        }

        res.setHeader("Allow", ["PUT", "DELETE"]);
        return res.status(405).end(`Method ${req.method} Not Allowed`);
    } catch (error) {
        console.error(error);
        return res
            .status(500)
            .json({
                error: "Hiba történt a szerveren.",
                details: error.message,
            });
    }
}

const COLLECTION_SEGMENT = "_index";

// A Vercel nem minden futásidőben tölti ki a req.query.segments mezőt, ezért az
// útvonalat a kérés URL-jéből is kiolvassuk. Üres útvonal (/api/consumables) és a
// vercel.json rewrite (_index) egyaránt a gyűjtemény végpontot jelenti.
function getSegments(req, base) {
    const fromQuery = [].concat(req.query.segments || []);
    if (fromQuery.length > 0) return fromQuery;

    const path = (req.url || "").split("?")[0];
    const prefix = `/api/${base}`;
    if (!path.startsWith(prefix)) return fromQuery;

    return path
        .slice(prefix.length)
        .split("/")
        .filter(Boolean)
        .map((part) => decodeURIComponent(part));
}

// Egy Vercel Function a fogyóeszköz végpontokra:
//   /api/consumables        -> lista / létrehozás (vercel.json rewrite: _index)
//   /api/consumables/stock  -> beérkezés
//   /api/consumables/:id    -> módosítás / törlés
export default function handler(req, res) {
    const segments = getSegments(req, "consumables");

    if (segments.length === 0) {
        return handleCollection(req, res);
    }

    const first = segments[0];
    if (first === COLLECTION_SEGMENT) {
        return handleCollection(req, res);
    }
    if (first === "stock") {
        return handleStock(req, res);
    }
    if (first === "bulk") {
        return handleBulk(req, res);
    }
    if (segments.length > 1) {
        return res.status(404).json({ error: "Ismeretlen végpont." });
    }

    req.query.id = first;
    return handleItem(req, res);
}
