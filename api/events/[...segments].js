// Az első admin Ecset-kódja. Nyilvános repóban nincs beégetett alapérték,
// ezért az ADMIN_ECSET_KOD környezeti változót kötelező beállítani.
const ADMIN_ECSET_KOD = process.env.ADMIN_ECSET_KOD || "";

// Az OIDC userinfo végpont. Alapértelmezés: Ecset; más szolgáltatónál állítsd
// be az OIDC_USERINFO_URL környezeti változót.
const OIDC_USERINFO_URL =
    process.env.OIDC_USERINFO_URL || "https://ecset.cserkesz.hu/o/userinfo/";

// Kiadási események: sátrak + fogyóeszközök közös kiadása.
// GET  -> események listája (fogyóeszköz sorokkal és eszközökkel)
// POST -> új kiadás rögzítése (készlet csökkentés + mozgások + eszköz státusz)

async function handleList(req, res) {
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

        const canManage = role === "admin" || role === "manager";
        if (!canManage) {
            return res
                .status(403)
                .json({
                    error: "Csak menedzserek és adminisztrátorok kezelhetik a kiadásokat.",
                });
        }

        if (req.method === "GET") {
            const eventRows = await runSQL(
                `SELECT id, title, borrower_name, start_date, due_date, notes, created_by, created_at, closed_at, equipment_log
                 FROM events ORDER BY created_at DESC LIMIT 200`,
            );

            const movementRows = await runSQL(
                `SELECT m.event_id, m.consumable_id, m.kind, m.quantity, m.unit, m.packaging, m.note, m.created_at,
                        COALESCE(c.name, 'Törölt tétel') AS name
                 FROM consumable_movements m
                 LEFT JOIN consumables c ON c.id = m.consumable_id
                 WHERE m.event_id IS NOT NULL
                 ORDER BY m.id ASC`,
            );

            const equipmentRows = await runSQL(
                `SELECT id, nev, kod, allapot, event_id FROM szertar WHERE event_id IS NOT NULL`,
            );

            const issueRows = await runSQL(
                `SELECT i.event_id, i.szertar_id, i.kind, i.quantity, i.note, i.created_at,
                        COALESCE(s.nev, 'Törölt tétel') AS name, s.kod
                 FROM szertar_issues i
                 LEFT JOIN szertar s ON s.id = i.szertar_id
                 WHERE i.event_id IS NOT NULL
                 ORDER BY i.id ASC`,
            );

            const movementsByEvent = new Map();
            (movementRows || []).forEach((m) => {
                if (!movementsByEvent.has(m.event_id))
                    movementsByEvent.set(m.event_id, []);
                movementsByEvent.get(m.event_id).push(m);
            });

            const equipmentByEvent = new Map();
            (equipmentRows || []).forEach((item) => {
                if (!equipmentByEvent.has(item.event_id))
                    equipmentByEvent.set(item.event_id, []);
                equipmentByEvent.get(item.event_id).push({
                    id: Number(item.id),
                    nev: item.nev,
                    kod: item.kod,
                    returned: item.allapot !== "elvitt",
                });
            });

            // Darabszámos eszközök: eseményenként és tételenként összesítve.
            const groupLinesByEvent = new Map();
            (issueRows || []).forEach((m) => {
                if (m.kind !== "kiadas" && m.kind !== "visszahozott") return;
                if (!groupLinesByEvent.has(m.event_id))
                    groupLinesByEvent.set(m.event_id, new Map());
                const lines = groupLinesByEvent.get(m.event_id);
                const key = Number(m.szertar_id);
                if (!lines.has(key)) {
                    lines.set(key, {
                        itemId: key,
                        name: m.name,
                        code: m.kod,
                        issued: 0,
                        returned: 0,
                        movements: [],
                    });
                }
                const line = lines.get(key);
                const qty = Number(m.quantity) || 0;
                if (m.kind === "kiadas") line.issued += qty;
                else line.returned += qty;
                line.movements.push({
                    kind: m.kind,
                    quantity: qty,
                    note: m.note,
                    createdAt: m.created_at,
                });
            });

            const events = (eventRows || []).map((e) => {
                const lines = new Map();
                (movementsByEvent.get(e.id) || []).forEach((m) => {
                    if (!lines.has(m.consumable_id)) {
                        lines.set(m.consumable_id, {
                            consumableId: m.consumable_id,
                            name: m.name,
                            unit: m.unit,
                            packaging: m.packaging,
                            issued: 0,
                            returned: 0,
                            used: 0,
                            movements: [],
                        });
                    }
                    const line = lines.get(m.consumable_id);
                    const qty = parseFloat(m.quantity) || 0;
                    if (m.kind === "kiadas") line.issued += qty;
                    else if (m.kind === "visszahozott") line.returned += qty;
                    else if (m.kind === "felhasznalt") line.used += qty;
                    line.movements.push({
                        kind: m.kind,
                        quantity: qty,
                        note: m.note,
                        createdAt: m.created_at,
                    });
                });

                const items = [...lines.values()].map((l) => ({
                    ...l,
                    outstanding: Math.max(0, l.issued - l.returned - l.used),
                }));

                // Visszavett eszközök: a szertarból már leváltak, ezért az
                // esemény naplójából (equipment_log) kerülnek a kártyára.
                const logged = Array.isArray(e.equipment_log)
                    ? e.equipment_log
                    : [];
                const loggedIds = new Set(
                    logged.map((entry) => Number(entry.id)),
                );
                const equipment = [
                    ...(equipmentByEvent.get(e.id) || []).filter(
                        (item) => !loggedIds.has(item.id),
                    ),
                    ...logged.map((entry) => ({
                        id: Number(entry.id),
                        nev: entry.name,
                        kod: entry.code,
                        returned: true,
                        returnedAt: entry.returnedAt,
                        borrower: entry.borrower || e.borrower_name,
                        startDate: entry.startDate || e.start_date,
                        dueDate: entry.dueDate || e.due_date,
                        issuer: entry.issuer || e.created_by,
                        note: entry.note || "",
                    })),
                ];

                return {
                    ...e,
                    items,
                    equipment,
                    groupItems: [
                        ...(groupLinesByEvent.get(e.id) || new Map()).values(),
                    ].map((l) => ({
                        ...l,
                        outstanding: Math.max(0, l.issued - l.returned),
                    })),
                };
            });

            return res.status(200).json(events);
        }

        if (req.method === "POST") {
            const {
                title,
                borrowerName,
                startDate,
                dueDate,
                notes,
                items,
                szertarIds,
                equipmentIds,
                groupItems: rawGroupItems,
            } = req.body || {};

            const cleanTitle = (title || borrowerName || "").toString().trim();
            const cleanBorrower = (borrowerName || "").toString().trim();
            const cleanNotes = (notes || "").toString().trim() || null;

            if (!cleanTitle) {
                return res
                    .status(400)
                    .json({
                        error: "Adj nevet az eseménynek vagy a kölcsönzőnek.",
                    });
            }
            if (!cleanBorrower) {
                return res
                    .status(400)
                    .json({ error: "A kölcsönző neve kötelező." });
            }

            const consItems = (Array.isArray(items) ? items : [])
                .map((i) => ({
                    consumableId: parseInt(i.consumableId, 10),
                    quantity: parseFloat(i.quantity),
                }))
                .filter((i) => i.consumableId && i.quantity > 0);

            const equipIds = [
                ...new Set(
                    (
                        Array.isArray(equipmentIds)
                            ? equipmentIds
                            : Array.isArray(szertarIds)
                              ? szertarIds
                              : []
                    )
                        .map((id) => parseInt(id, 10))
                        .filter(Boolean),
                ),
            ];

            // Darabszámos tételek: { itemId, quantity } sorok, azonos tétel
            // többszöri szereplése esetén összeadva.
            const groupMap = new Map();
            (Array.isArray(rawGroupItems) ? rawGroupItems : []).forEach((g) => {
                const itemId = parseInt(g?.itemId, 10);
                const quantity = Number(g?.quantity);
                if (!itemId || !Number.isInteger(quantity) || quantity <= 0)
                    return;
                groupMap.set(itemId, (groupMap.get(itemId) || 0) + quantity);
            });
            const groupItems = [...groupMap.entries()].map(
                ([itemId, quantity]) => ({ itemId, quantity }),
            );

            if (
                consItems.length === 0 &&
                equipIds.length === 0 &&
                groupItems.length === 0
            ) {
                return res
                    .status(400)
                    .json({
                        error: "Válassz ki legalább egy eszközt vagy fogyóeszközt.",
                    });
            }

            const consumableRows = await runSQL(
                "SELECT id, name, unit, packaging, quantity FROM consumables",
            );
            const consumablesById = new Map(
                (consumableRows || []).map((c) => [Number(c.id), c]),
            );

            for (const item of consItems) {
                const c = consumablesById.get(item.consumableId);
                if (!c) {
                    return res
                        .status(400)
                        .json({
                            error: `Ismeretlen fogyóeszköz (#${item.consumableId}).`,
                        });
                }
                if (item.quantity > (parseFloat(c.quantity) || 0)) {
                    return res.status(409).json({
                        error: `Nincs elég készlet: ${c.name} (elérhető: ${c.quantity} ${c.unit}).`,
                    });
                }
            }

            // Csak a raktárban lévő eszköz adható ki; a már kint lévő eszközre
            // hibát adunk, hogy ne kerülhessen át másik kiadásba.
            const wantedEquipment = [];
            if (equipIds.length > 0) {
                const allItems = await runSQL(
                    "SELECT id, nev, leiras, allapot, item_type FROM szertar",
                );
                const byId = new Map(
                    (allItems || []).map((row) => [Number(row.id), row]),
                );
                for (const id of equipIds) {
                    const row = byId.get(Number(id));
                    if (!row) {
                        return res
                            .status(400)
                            .json({ error: `Ismeretlen eszköz (#${id}).` });
                    }
                    if (row.item_type === "group") {
                        return res.status(400).json({
                            error: `A darabszámos tétel csak mennyiséggel adható ki: ${row.nev || `#${id}`}.`,
                        });
                    }
                    if (row.allapot !== "szertarban") {
                        return res.status(409).json({
                            error: `Az eszköz nincs raktáron: ${row.nev || `#${id}`}.`,
                        });
                    }
                    wantedEquipment.push(row);
                }
            }

            // Darabszámos tételek ellenőrzése: csak csoportos tétel adható ki,
            // legfeljebb a raktáron lévő darabszámig.
            const wantedGroups = [];
            if (groupItems.length > 0) {
                const allItems = await runSQL(
                    "SELECT id, nev, kod, item_type, quantity FROM szertar",
                );
                const byId = new Map(
                    (allItems || []).map((row) => [Number(row.id), row]),
                );
                for (const g of groupItems) {
                    const row = byId.get(Number(g.itemId));
                    if (!row) {
                        return res.status(400).json({
                            error: `Ismeretlen eszköz (#${g.itemId}).`,
                        });
                    }
                    if (row.item_type !== "group") {
                        return res.status(400).json({
                            error: `Ez az eszköz nem darabszámos tétel: ${row.nev || `#${g.itemId}`}.`,
                        });
                    }
                    const available = parseInt(row.quantity, 10) || 0;
                    if (g.quantity > available) {
                        return res.status(409).json({
                            error: `Nincs elég készlet: ${row.nev || `#${g.itemId}`} (elérhető: ${available} db).`,
                        });
                    }
                    wantedGroups.push({ row, requested: g.quantity });
                }
            }

            const eventRows = await runSQL(
                `INSERT INTO events (title, borrower_name, start_date, due_date, notes, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
                [
                    cleanTitle,
                    cleanBorrower,
                    startDate || null,
                    dueDate || null,
                    cleanNotes,
                    userName,
                ],
            );
            const eventId = eventRows[0]?.id;
            if (!eventId) {
                return res
                    .status(500)
                    .json({ error: "Nem sikerült létrehozni az eseményt." });
            }

            const appliedConsumables = [];
            let failedConsumable = null;
            for (const item of consItems) {
                const moved = await runSQL(
                    `WITH upd AS (
                        UPDATE consumables
                        SET quantity = quantity - $1::numeric, updated_at = NOW()
                        WHERE id = $2 AND quantity >= $1::numeric
                        RETURNING id, unit, packaging
                    )
                    INSERT INTO consumable_movements (consumable_id, kind, quantity, unit, packaging, event_id, partner, note, created_by)
                    SELECT id, 'kiadas', $1::numeric, unit, packaging, $3, $4, $5, $6 FROM upd
                    RETURNING id`,
                    [
                        item.quantity,
                        item.consumableId,
                        eventId,
                        cleanBorrower,
                        cleanNotes,
                        userName,
                    ],
                );
                if (!moved || moved.length === 0) {
                    failedConsumable = item;
                    break;
                }
                appliedConsumables.push(item);
            }

            const appliedGroups = [];
            // Visszavonás: a korábbi fogyóeszköz- és darabszámos levonásokat,
            // valamint a létrehozott eseményt törli.
            const rollbackEvent = async () => {
                for (const item of appliedConsumables) {
                    await runSQL(
                        "DELETE FROM consumable_movements WHERE event_id = $1 AND consumable_id = $2 AND kind = 'kiadas'",
                        [eventId, item.consumableId],
                    );
                    await runSQL(
                        "UPDATE consumables SET quantity = quantity + $1::numeric, updated_at = NOW() WHERE id = $2",
                        [item.quantity, item.consumableId],
                    );
                }
                for (const g of appliedGroups) {
                    await runSQL(
                        "DELETE FROM szertar_issues WHERE event_id = $1 AND szertar_id = $2 AND kind = 'kiadas'",
                        [eventId, g.row.id],
                    );
                    await runSQL(
                        "UPDATE szertar SET quantity = quantity + $1::int WHERE id = $2",
                        [g.requested, g.row.id],
                    );
                }
                await runSQL("DELETE FROM events WHERE id = $1", [eventId]);
            };

            // Ha időközben elfogyott a készlet, a korábbi levonásokat és a
            // létrehozott eseményt visszavonjuk.
            if (failedConsumable) {
                await rollbackEvent();
                const c = consumablesById.get(failedConsumable.consumableId);
                return res.status(409).json({
                    error: `Nincs elég készlet: ${c ? c.name : `#${failedConsumable.consumableId}`} (időközben elfogyott).`,
                });
            }

            let failedGroup = null;
            for (const g of wantedGroups) {
                const moved = await runSQL(
                    `WITH upd AS (
                        UPDATE szertar
                        SET quantity = quantity - $1::int
                        WHERE id = $2 AND item_type = 'group' AND quantity >= $1::int
                        RETURNING id
                    )
                    INSERT INTO szertar_issues (szertar_id, event_id, kind, quantity, note, created_by)
                    SELECT id, $3, 'kiadas', $1::int, $4, $5 FROM upd
                    RETURNING id`,
                    [g.requested, g.row.id, eventId, cleanNotes, userName],
                );
                if (!moved || moved.length === 0) {
                    failedGroup = g;
                    break;
                }
                appliedGroups.push(g);
            }

            if (failedGroup) {
                await rollbackEvent();
                return res.status(409).json({
                    error: `Nincs elég készlet: ${failedGroup.row.nev || `#${failedGroup.row.id}`} (időközben elfogyott).`,
                });
            }

            const equipment = [];
            if (wantedEquipment.length > 0) {
                for (const item of wantedEquipment) {
                    const base =
                        item.leiras && item.leiras !== "NULL"
                            ? item.leiras.replace(/\[Kiadás:.*?\]/g, "").trim()
                            : "";
                    const description = cleanNotes
                        ? (base
                              ? `${base} [Kiadás: ${cleanNotes}]`
                              : `[Kiadás: ${cleanNotes}]`
                          ).slice(0, 100)
                        : base.slice(0, 100);

                    await runSQL(
                        `UPDATE szertar
                         SET allapot = 'elvitt', elvitel = true, elvitte = $1, datum = $2, datum_ig = $3,
                             kiadta = $4, event_id = $5, leiras = $6
                         WHERE id = $7`,
                        [
                            cleanBorrower,
                            startDate || null,
                            dueDate || null,
                            userName,
                            eventId,
                            description,
                            item.id,
                        ],
                    );
                    equipment.push({ id: item.id, nev: item.nev });
                }
            }

            await logActivity(
                ecsetKod,
                userName,
                `Kiadás rögzítve: ${cleanTitle} (${cleanBorrower}) – ${consItems.length} fogyóeszköz, ${equipment.length} eszköz, ${appliedGroups.length} darabszámos tétel`,
            );

            return res.status(201).json({
                id: eventId,
                title: cleanTitle,
                borrowerName: cleanBorrower,
                consumables: consItems.length,
                equipment: equipment.length,
                groupItems: appliedGroups.length,
            });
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

// Egy kiadási esemény lezárása / elszámolása.
// PUT { action: "settle", lines: [{ consumableId, returned, used }], note }
// PUT { action: "close" }

async function handleEvent(req, res) {
    res.setHeader("Access-Control-Allow-Credentials", true);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "PUT,OPTIONS");
    res.setHeader(
        "Access-Control-Allow-Headers",
        "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version",
    );

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    const eventId = parseInt(req.query?.id, 10);
    if (!eventId) {
        return res.status(400).json({ error: "Hiányzó esemény azonosító." });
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

    // Nyitott tételek: kint lévő eszközök, el nem számolt fogyóeszközök és
    // darabszámos tételek. Az esemény csak akkor zárható le, ha minden tétel
    // visszakerült vagy el lett számolva.
    async function getOpenState(eventId) {
        const movementRows = await runSQL(
            "SELECT consumable_id, kind, quantity FROM consumable_movements WHERE event_id = $1",
            [eventId],
        );
        const stats = new Map();
        (movementRows || []).forEach((m) => {
            const key = Number(m.consumable_id);
            if (!stats.has(key))
                stats.set(key, { issued: 0, returned: 0, used: 0 });
            const s = stats.get(key);
            const qty = parseFloat(m.quantity) || 0;
            if (m.kind === "kiadas") s.issued += qty;
            else if (m.kind === "visszahozott") s.returned += qty;
            else if (m.kind === "felhasznalt") s.used += qty;
        });
        const openConsumables = [...stats.values()].filter(
            (s) => s.issued - s.returned - s.used > 0.0001,
        ).length;

        const equipmentRows = await runSQL(
            "SELECT COUNT(*)::int AS open FROM szertar WHERE event_id = $1 AND allapot = 'elvitt'",
            [eventId],
        );
        const openEquipment = parseInt(equipmentRows[0]?.open, 10) || 0;

        const issueRows = await runSQL(
            "SELECT szertar_id, kind, quantity FROM szertar_issues WHERE event_id = $1",
            [eventId],
        );
        const groupStats = new Map();
        (issueRows || []).forEach((m) => {
            if (m.kind !== "kiadas" && m.kind !== "visszahozott") return;
            const key = Number(m.szertar_id);
            if (!groupStats.has(key))
                groupStats.set(key, { issued: 0, returned: 0 });
            const s = groupStats.get(key);
            const qty = Number(m.quantity) || 0;
            if (m.kind === "kiadas") s.issued += qty;
            else s.returned += qty;
        });
        const openGroups = [...groupStats.values()].filter(
            (s) => s.issued - s.returned > 0.0001,
        ).length;

        return { openEquipment, openConsumables, openGroups };
    }

    // Ha minden tétel el van számolva, lezárja az eseményt.
    async function autoCloseIfDone(eventId) {
        const state = await getOpenState(eventId);
        const done =
            state.openEquipment === 0 &&
            state.openConsumables === 0 &&
            state.openGroups === 0;

        if (done) {
            await runSQL(
                "UPDATE events SET closed_at = NOW() WHERE id = $1 AND closed_at IS NULL",
                [eventId],
            );
        }

        return {
            closed: done,
            stillOpen: state.openConsumables > 0,
            openEquipment: state.openEquipment,
        };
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
            return res
                .status(403)
                .json({
                    error: "Csak menedzserek és adminisztrátorok kezelhetik a kiadásokat.",
                });
        }

        if (req.method !== "PUT") {
            res.setHeader("Allow", ["PUT"]);
            return res.status(405).end(`Method ${req.method} Not Allowed`);
        }

        const eventRows = await runSQL(
            "SELECT id, title, borrower_name, notes, closed_at FROM events WHERE id = $1",
            [eventId],
        );
        const event = eventRows[0];
        if (!event) {
            return res.status(404).json({ error: "Az esemény nem található." });
        }

        const action = req.body?.action;

        if (action === "close") {
            const state = await getOpenState(eventId);
            const openParts = [];
            if (state.openEquipment > 0)
                openParts.push(`${state.openEquipment} eszköz még kint van`);
            if (state.openConsumables > 0)
                openParts.push(
                    `${state.openConsumables} fogyóeszköz nincs elszámolva`,
                );
            if (state.openGroups > 0)
                openParts.push(
                    `${state.openGroups} darabszámos tétel nincs elszámolva`,
                );
            if (openParts.length > 0) {
                return res.status(409).json({
                    error: `A kiadás nem zárható le: ${openParts.join(", ")}.`,
                });
            }
            await runSQL("UPDATE events SET closed_at = NOW() WHERE id = $1", [
                eventId,
            ]);
            await logActivity(
                ecsetKod,
                userName,
                `Kiadás lezárva: ${event.title} (${event.borrower_name})`,
            );
            return res.status(200).json({ ok: true, closed: true });
        }

        if (action === "reopen") {
            if (!event.closed_at) {
                return res
                    .status(409)
                    .json({ error: "Ez a kiadás nincs lezárva." });
            }
            await runSQL("UPDATE events SET closed_at = NULL WHERE id = $1", [
                eventId,
            ]);
            await logActivity(
                ecsetKod,
                userName,
                `Kiadás újranyitva: ${event.title} (${event.borrower_name})`,
            );
            return res.status(200).json({ ok: true, closed: false });
        }

        if (action === "return_item") {
            if (event.closed_at) {
                return res.status(409).json({
                    error: "Ez a kiadás már le van zárva. Előbb nyisd újra.",
                });
            }
            const itemId = parseInt(req.body?.itemId, 10);
            if (!itemId) {
                return res
                    .status(400)
                    .json({ error: "Hiányzó eszköz azonosító." });
            }

            const itemRows = await runSQL(
                "SELECT id, nev, kod, leiras, event_id, elvitte, datum, datum_ig, kiadta, item_type FROM szertar WHERE id = $1",
                [itemId],
            );
            const item = itemRows[0];
            if (!item) {
                return res
                    .status(404)
                    .json({ error: "Az eszköz nem található." });
            }
            if (item.item_type === "group") {
                return res.status(400).json({
                    error: "A darabszámos tétel visszavétele az Aktív Kiadásokban, mennyiséggel történik.",
                });
            }
            if (Number(item.event_id) !== eventId) {
                return res
                    .status(400)
                    .json({
                        error: "Ez az eszköz nem ehhez a kiadáshoz tartozik.",
                    });
            }

            const cleanDescription =
                item.leiras && item.leiras !== "NULL"
                    ? item.leiras
                          .replace(/\[Kiadás:.*?\]/g, "")
                          .trim()
                          .slice(0, 100)
                    : "";

            // Az eszköz újra szabad: a kölcsönző adatok és az esemény-link törlődik.
            await runSQL(
                `UPDATE szertar
                 SET allapot = 'szertarban', elvitel = false, elvitte = NULL, datum = NULL,
                     datum_ig = NULL, kiadta = NULL, event_id = NULL, leiras = $1
                 WHERE id = $2`,
                [cleanDescription, itemId],
            );

            // A visszahozott eszköz az esemény kártyáján marad (történet).
            // A kölcsön adatait is eltároljuk, hogy visszavonható legyen.
            const dateOnly = (v) => (v ? String(v).slice(0, 10) : null);
            await runSQL(
                `UPDATE events
                 SET equipment_log = COALESCE(equipment_log, '[]'::jsonb) || jsonb_build_array(
                     jsonb_build_object(
                         'id', $1::int,
                         'name', $2::text,
                         'code', $3::text,
                         'returnedAt', to_char(NOW(), 'YYYY-MM-DD"T"HH24:MI:SS'),
                         'borrower', $4::text,
                         'startDate', $5::text,
                         'dueDate', $6::text,
                         'issuer', $7::text,
                         'note', $8::text
                     )
                 )
                 WHERE id = $9`,
                [
                    itemId,
                    item.nev || "",
                    item.kod || "",
                    item.elvitte || event.borrower_name || "",
                    dateOnly(item.datum),
                    dateOnly(item.datum_ig),
                    item.kiadta || "",
                    cleanDescription || "",
                    eventId,
                ],
            );

            const autoClose = await autoCloseIfDone(eventId);

            await logActivity(
                ecsetKod,
                userName,
                `Visszavétel: ${item.nev} (${event.title} – ${event.borrower_name})`,
            );

            return res.status(200).json({ ok: true, closed: autoClose.closed });
        }

        if (action === "return_items") {
            if (event.closed_at) {
                return res.status(409).json({
                    error: "Ez a kiadás már le van zárva. Előbb nyisd újra.",
                });
            }
            const itemIds = (Array.isArray(req.body?.itemIds)
                ? req.body.itemIds
                : []
            )
                .map((id) => parseInt(id, 10))
                .filter(Boolean);
            if (itemIds.length === 0) {
                return res
                    .status(400)
                    .json({ error: "Nincs visszavehető eszköz." });
            }

            const rows = await runSQL(
                "SELECT id, nev, kod, leiras, event_id, elvitte, datum, datum_ig, kiadta FROM szertar WHERE event_id = $1 AND allapot = 'elvitt'",
                [eventId],
            );
            const byId = new Map(
                (rows || []).map((row) => [Number(row.id), row]),
            );
            for (const id of itemIds) {
                if (!byId.has(Number(id))) {
                    return res.status(400).json({
                        error: `A(z) #${id} eszköz nem ehhez a kiadáshoz tartozik, vagy már visszakerült.`,
                    });
                }
            }

            const dateOnly = (v) => (v ? String(v).slice(0, 10) : null);
            const names = [];
            for (const id of itemIds) {
                const item = byId.get(Number(id));
                const cleanDescription =
                    item.leiras && item.leiras !== "NULL"
                        ? item.leiras
                              .replace(/\[Kiadás:.*?\]/g, "")
                              .trim()
                              .slice(0, 100)
                        : "";

                await runSQL(
                    `UPDATE szertar
                     SET allapot = 'szertarban', elvitel = false, elvitte = NULL, datum = NULL,
                         datum_ig = NULL, kiadta = NULL, event_id = NULL, leiras = $1
                     WHERE id = $2`,
                    [cleanDescription, item.id],
                );

                await runSQL(
                    `UPDATE events
                     SET equipment_log = COALESCE(equipment_log, '[]'::jsonb) || jsonb_build_array(
                         jsonb_build_object(
                             'id', $1::int,
                             'name', $2::text,
                             'code', $3::text,
                             'returnedAt', to_char(NOW(), 'YYYY-MM-DD"T"HH24:MI:SS'),
                             'borrower', $4::text,
                             'startDate', $5::text,
                             'dueDate', $6::text,
                             'issuer', $7::text,
                             'note', $8::text
                         )
                     )
                     WHERE id = $9`,
                    [
                        item.id,
                        item.nev || "",
                        item.kod || "",
                        item.elvitte || event.borrower_name || "",
                        dateOnly(item.datum),
                        dateOnly(item.datum_ig),
                        item.kiadta || "",
                        cleanDescription || "",
                        eventId,
                    ],
                );
                names.push(item.nev || `#${item.id}`);
            }

            const autoClose = await autoCloseIfDone(eventId);
            await logActivity(
                ecsetKod,
                userName,
                `Visszavétel (${names.length} eszköz): ${event.title} (${event.borrower_name}) – ${names.join(", ")}`,
            );

            return res.status(200).json({
                ok: true,
                closed: autoClose.closed,
                returned: names.length,
            });
        }

        if (action === "reopen_item") {
            if (event.closed_at) {
                return res
                    .status(409)
                    .json({ error: "Előbb nyisd újra a kiadást." });
            }
            const itemId = parseInt(req.body?.itemId, 10);
            if (!itemId) {
                return res
                    .status(400)
                    .json({ error: "Hiányzó eszköz azonosító." });
            }

            const eventRows = await runSQL(
                "SELECT equipment_log FROM events WHERE id = $1",
                [eventId],
            );
            const logged = Array.isArray(eventRows[0]?.equipment_log)
                ? eventRows[0].equipment_log
                : [];
            const entry = logged.find(
                (e) => Number(e.id) === Number(itemId),
            );
            if (!entry) {
                return res.status(400).json({
                    error: "Ez az eszköz nem szerepel a kiadás visszavett tételi között.",
                });
            }

            const itemRows = await runSQL(
                "SELECT id, nev, allapot, event_id, leiras, item_type FROM szertar WHERE id = $1",
                [itemId],
            );
            const item = itemRows[0];
            if (!item) {
                return res
                    .status(404)
                    .json({ error: "Az eszköz nem található." });
            }
            if (item.item_type === "group") {
                return res.status(400).json({
                    error: "A darabszámos tétel nem egyedi eszközként kerül vissza.",
                });
            }
            if (item.allapot === "elvitt" && Number(item.event_id) === eventId) {
                return res
                    .status(409)
                    .json({ error: "Ez az eszköz már ki van adva ehhez a kiadáshoz." });
            }
            if (item.allapot === "elvitt") {
                return res
                    .status(409)
                    .json({ error: "Az eszköz jelenleg más kiadásban van kint." });
            }

            const base =
                item.leiras && item.leiras !== "NULL"
                    ? item.leiras
                          .replace(/\[Kiadás:.*?\]/g, "")
                          .trim()
                    : "";
            // A kiadás aktuális adatai az irányadók (az „Adatok módosítása”
            // után is), nem a visszavételkor elmentett régi értékek.
            const note = (event.notes || "").toString().trim();
            const description = note
                ? (base
                      ? `${base} [Kiadás: ${note}]`
                      : `[Kiadás: ${note}]`
                  ).slice(0, 100)
                : base.slice(0, 100);

            await runSQL(
                `UPDATE szertar
                 SET allapot = 'elvitt', elvitel = true, elvitte = $1, datum = $2, datum_ig = $3,
                     kiadta = $4, event_id = $5, leiras = $6
                 WHERE id = $7`,
                [
                    event.borrower_name || entry.borrower || null,
                    event.start_date || null,
                    event.due_date || null,
                    entry.issuer || null,
                    eventId,
                    description,
                    itemId,
                ],
            );

            await runSQL(
                `UPDATE events
                 SET equipment_log = COALESCE((
                     SELECT jsonb_agg(x)
                     FROM jsonb_array_elements(COALESCE(equipment_log, '[]'::jsonb)) x
                     WHERE COALESCE((x->>'id')::int, -1) <> $1
                 ), '[]'::jsonb)
                 WHERE id = $2`,
                [itemId, eventId],
            );

            await logActivity(
                ecsetKod,
                userName,
                `Visszavétel visszavonva: ${item.nev} (${event.title} – ${event.borrower_name})`,
            );

            return res.status(200).json({ ok: true });
        }

        if (action === "edit_loan") {
            if (event.closed_at) {
                return res
                    .status(409)
                    .json({ error: "Ez a kiadás már le van zárva." });
            }
            const borrowerName = (req.body?.borrowerName || "")
                .toString()
                .trim();
            const startDate = req.body?.startDate || null;
            const dueDate = req.body?.dueDate || null;
            const notes = (req.body?.notes || "").toString().trim();
            const cleanNotes = notes || null;
            if (!borrowerName) {
                return res
                    .status(400)
                    .json({ error: "A kölcsönző neve kötelező." });
            }

            // Ha a cím a kölcsönző nevéből származott, kövesse az új nevet.
            const nextTitle =
                event.title === event.borrower_name ? borrowerName : event.title;
            const dateOnly = (v) => (v ? String(v).slice(0, 10) : null);

            await runSQL(
                `UPDATE events
                 SET title = $1, borrower_name = $2, start_date = $3, due_date = $4, notes = $5
                 WHERE id = $6`,
                [nextTitle, borrowerName, startDate, dueDate, cleanNotes, eventId],
            );

            // A már visszahozott eszközök naplóbejegyzéseiben is frissülnek a
            // kölcsön adatai, hogy a visszavétel visszavonása a módosított
            // adatokat állítsa vissza.
            await runSQL(
                `UPDATE events
                 SET equipment_log = COALESCE((
                     SELECT jsonb_agg(
                         x || jsonb_build_object(
                             'borrower', $1::text,
                             'startDate', $2::text,
                             'dueDate', $3::text
                         )
                     )
                     FROM jsonb_array_elements(COALESCE(equipment_log, '[]'::jsonb)) x
                 ), '[]'::jsonb)
                 WHERE id = $4 AND equipment_log IS NOT NULL`,
                [borrowerName, dateOnly(startDate), dateOnly(dueDate), eventId],
            );

            await runSQL(
                `UPDATE szertar
                 SET elvitte = $1, datum = $2, datum_ig = $3,
                     leiras = CASE
                         WHEN $4::text IS NULL THEN NULLIF(TRIM(REGEXP_REPLACE(COALESCE(leiras, ''), '\\[Kiadás:.*?\\]', '', 'g')), '')
                         ELSE LEFT(TRIM(REGEXP_REPLACE(COALESCE(leiras, ''), '\\[Kiadás:.*?\\]', '', 'g')) || ' [Kiadás: ' || $4 || ']', 100)
                     END
                 WHERE event_id = $5 AND allapot = 'elvitt'`,
                [borrowerName, startDate, dueDate, cleanNotes, eventId],
            );

            await logActivity(
                ecsetKod,
                userName,
                `Kiadás adatai módosítva: ${nextTitle} (${event.borrower_name} → ${borrowerName})`,
            );

            return res.status(200).json({ ok: true });
        }

        // Darabszámos tétel elszámolása / visszahozott mennyiségének javítása.
        // PUT { action: "settle_group", lines: [{ itemId, returned }], replace }
        if (action === "settle_group") {
            if (event.closed_at) {
                return res
                    .status(409)
                    .json({ error: "Ez a kiadás már le van zárva." });
            }
            const lines = Array.isArray(req.body?.lines)
                ? req.body.lines
                : [];
            if (lines.length === 0) {
                return res
                    .status(400)
                    .json({ error: "Nincs rögzíthető tétel." });
            }
            const note = (req.body?.note || "").toString().trim() || null;
            const replace = req.body?.replace === true;

            const issueRows = await runSQL(
                "SELECT szertar_id, kind, quantity FROM szertar_issues WHERE event_id = $1",
                [eventId],
            );
            const statsByItem = new Map();
            (issueRows || []).forEach((m) => {
                if (m.kind !== "kiadas" && m.kind !== "visszahozott") return;
                const key = Number(m.szertar_id);
                if (!statsByItem.has(key))
                    statsByItem.set(key, { issued: 0, returned: 0 });
                const s = statsByItem.get(key);
                const qty = Number(m.quantity) || 0;
                if (m.kind === "kiadas") s.issued += qty;
                else s.returned += qty;
            });

            const itemRows = await runSQL(
                "SELECT id, nev, quantity FROM szertar WHERE item_type = 'group'",
            );
            const nameById = new Map(
                (itemRows || []).map((row) => [Number(row.id), row.nev]),
            );
            const stockById = new Map(
                (itemRows || []).map((row) => [
                    Number(row.id),
                    parseInt(row.quantity, 10) || 0,
                ]),
            );

            const parsedLines = [];
            const seenIds = new Set();
            for (const raw of lines) {
                const itemId = parseInt(raw?.itemId, 10);
                const rawReturned = raw?.returned;
                const returned =
                    rawReturned === "" || rawReturned === null ||
                    rawReturned === undefined
                        ? NaN
                        : Number(rawReturned);
                if (!itemId) continue;
                if (replace && seenIds.has(itemId)) {
                    return res.status(400).json({
                        error: "Egy tétel csak egyszer szerepelhet.",
                    });
                }
                if (
                    !Number.isInteger(returned) ||
                    returned < 0
                ) {
                    return res.status(400).json({
                        error: "A visszahozott mennyiség nem negatív egész szám legyen.",
                    });
                }
                if (returned === 0 && !replace) continue;

                const stats = statsByItem.get(itemId);
                if (!stats) {
                    return res.status(400).json({
                        error: `A(z) #${itemId} tétel nem része ennek a kiadásnak.`,
                    });
                }
                const limit = replace
                    ? stats.issued
                    : Math.max(0, stats.issued - stats.returned);
                if (returned > limit) {
                    return res.status(400).json({
                        error: replace
                            ? `Túl sok: ${nameById.get(itemId) || `#${itemId}`} – kiadott mennyiség: ${limit} db.`
                            : `Túl sok: ${nameById.get(itemId) || `#${itemId}`} – nyitott mennyiség: ${limit} db.`,
                    });
                }
                seenIds.add(itemId);
                parsedLines.push({ itemId, returned });
            }

            if (parsedLines.length === 0) {
                return res.status(400).json({
                    error: "Adj meg visszahozott mennyiséget.",
                });
            }

            // Módosításnál a visszahozott mennyiség csökkenése a készletet is
            // csökkenti: előre ellenőrizzük, hogy ne lehessen negatív.
            if (replace) {
                for (const line of parsedLines) {
                    const stats = statsByItem.get(line.itemId);
                    const delta = line.returned - (stats ? stats.returned : 0);
                    if (delta < 0) {
                        const currentQty = stockById.get(line.itemId) || 0;
                        if (currentQty + delta < 0) {
                            return res.status(400).json({
                                error: `Nincs elég készlet a módosításhoz: ${nameById.get(line.itemId) || `#${line.itemId}`} (elérhető: ${currentQty} db).`,
                            });
                        }
                    }
                }
            }

            for (const line of parsedLines) {
                const stats = statsByItem.get(line.itemId);
                if (replace) {
                    const delta = line.returned - (stats ? stats.returned : 0);
                    await runSQL(
                        "DELETE FROM szertar_issues WHERE event_id = $1 AND szertar_id = $2 AND kind = 'visszahozott'",
                        [eventId, line.itemId],
                    );
                    if (delta !== 0) {
                        await runSQL(
                            "UPDATE szertar SET quantity = quantity + $1::int WHERE id = $2",
                            [delta, line.itemId],
                        );
                    }
                    if (line.returned > 0) {
                        await runSQL(
                            "INSERT INTO szertar_issues (szertar_id, event_id, kind, quantity, note, created_by) VALUES ($1, $2, 'visszahozott', $3, $4, $5)",
                            [
                                line.itemId,
                                eventId,
                                line.returned,
                                note,
                                userName,
                            ],
                        );
                    }
                } else {
                    const updated = await runSQL(
                        `WITH upd AS (
                            UPDATE szertar
                            SET quantity = quantity + $1::int
                            WHERE id = $2 AND item_type = 'group'
                            RETURNING id
                        )
                        INSERT INTO szertar_issues (szertar_id, event_id, kind, quantity, note, created_by)
                        SELECT id, $3, 'visszahozott', $1::int, $4, $5 FROM upd
                        RETURNING id`,
                        [
                            line.returned,
                            line.itemId,
                            eventId,
                            note,
                            userName,
                        ],
                    );
                    if (!updated || updated.length === 0) {
                        return res.status(409).json({
                            error: `A(z) ${nameById.get(line.itemId) || `#${line.itemId}`} tétel már nem darabszámos, nem rögzíthető a visszahozatal.`,
                        });
                    }
                }
            }

            const autoClose = await autoCloseIfDone(eventId);
            const details = parsedLines
                .map(
                    (l) =>
                        `${nameById.get(l.itemId) || `#${l.itemId}`}: ${l.returned} db visszahozva`,
                )
                .join("; ");
            await logActivity(
                ecsetKod,
                userName,
                `Elszámolás ${replace ? "módosítva" : "rögzítve"}: ${event.title} (${event.borrower_name}) – ${details}`,
            );

            return res
                .status(200)
                .json({ ok: true, closed: autoClose.closed });
        }

        if (action !== "settle") {
            return res.status(400).json({ error: "Ismeretlen művelet." });
        }

        if (event.closed_at) {
            return res
                .status(409)
                .json({ error: "Ez a kiadás már le van zárva." });
        }

        const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
        if (lines.length === 0) {
            return res.status(400).json({ error: "Nincs rögzíthető tétel." });
        }
        const note = (req.body?.note || "").toString().trim() || null;
        // replace: true -> a tétel korábban rögzített visszahozott/felhasznált
        // mennyiségét lecseréli (javítás), nem hozzáad.
        const replace = req.body?.replace === true;

        const movementRows = await runSQL(
            "SELECT consumable_id, kind, quantity FROM consumable_movements WHERE event_id = $1",
            [eventId],
        );
        const consumableRows = await runSQL(
            "SELECT id, name, unit FROM consumables",
        );

        const statsByItem = new Map();
        (movementRows || []).forEach((m) => {
            const key = Number(m.consumable_id);
            if (!statsByItem.has(key))
                statsByItem.set(key, { issued: 0, returned: 0, used: 0 });
            const stats = statsByItem.get(key);
            const qty = parseFloat(m.quantity) || 0;
            if (m.kind === "kiadas") stats.issued += qty;
            else if (m.kind === "visszahozott") stats.returned += qty;
            else if (m.kind === "felhasznalt") stats.used += qty;
        });

        const nameById = new Map(
            (consumableRows || []).map((c) => [Number(c.id), c.name]),
        );

        // Előzetes ellenőrzés: egy sor sem adhat vissza / használhat el többet a nyitottnál
        // (replace esetén a régi érték törlődik, ezért a kiadott a felső határ).
        const parsedLines = [];
        const seenIds = new Set();
        for (const raw of lines) {
            const consumableId = parseInt(raw.consumableId, 10);
            const returned =
                parseFloat(String(raw.returned ?? "").replace(",", ".")) || 0;
            const used =
                parseFloat(String(raw.used ?? "").replace(",", ".")) || 0;
            if (!consumableId) continue;
            if (replace && seenIds.has(consumableId)) {
                return res
                    .status(400)
                    .json({ error: "Egy tétel csak egyszer szerepelhet." });
            }
            if (returned < 0 || used < 0) {
                return res
                    .status(400)
                    .json({ error: "A mennyiségek nem lehetnek negatívak." });
            }
            if (returned === 0 && used === 0 && !replace) continue;

            const stats = statsByItem.get(consumableId);
            if (!stats) {
                return res
                    .status(400)
                    .json({
                        error: `A(z) #${consumableId} tétel nem része ennek a kiadásnak.`,
                    });
            }
            const limit = replace
                ? stats.issued
                : Math.max(0, stats.issued - stats.returned - stats.used);
            if (returned + used > limit + 0.0001) {
                return res.status(400).json({
                    error: replace
                        ? `Túl sok: ${nameById.get(consumableId) || `#${consumableId}`} – kiadott mennyiség: ${limit}.`
                        : `Túl sok: ${nameById.get(consumableId) || `#${consumableId}`} – nyitott mennyiség: ${limit}.`,
                });
            }
            seenIds.add(consumableId);
            parsedLines.push({ consumableId, returned, used });
        }

        if (parsedLines.length === 0) {
            return res
                .status(400)
                .json({
                    error: "Adj meg visszahozott vagy felhasznált mennyiséget.",
                });
        }

        // Módosításnál a visszahozott mennyiség csökkenése a készletet is csökkenti:
        // előre ellenőrizzük, hogy ne lehessen negatív a készlet.
        if (replace) {
            for (const line of parsedLines) {
                const stats = statsByItem.get(line.consumableId);
                const delta = line.returned - (stats ? stats.returned : 0);
                if (delta < 0) {
                    const stockRows = await runSQL(
                        "SELECT quantity FROM consumables WHERE id = $1",
                        [line.consumableId],
                    );
                    const currentQty = parseFloat(stockRows[0]?.quantity) || 0;
                    if (currentQty + delta < 0) {
                        return res.status(400).json({
                            error: `Nincs elég készlet a módosításhoz: ${nameById.get(line.consumableId) || `#${line.consumableId}`} (elérhető: ${currentQty}).`,
                        });
                    }
                }
            }
        }

        for (const line of parsedLines) {
            if (replace) {
                const stats = statsByItem.get(line.consumableId);
                const delta = line.returned - (stats ? stats.returned : 0);

                // A tétel régi visszahozott/felhasznált mozgásai törlődnek, majd
                // az új értékek kerülnek be; a kiadás mozgása érintetlen marad.
                await runSQL(
                    "DELETE FROM consumable_movements WHERE event_id = $1 AND consumable_id = $2 AND kind IN ('visszahozott', 'felhasznalt')",
                    [eventId, line.consumableId],
                );

                if (Math.abs(delta) > 0.0001) {
                    await runSQL(
                        "UPDATE consumables SET quantity = quantity + $1::numeric, updated_at = NOW() WHERE id = $2",
                        [delta, line.consumableId],
                    );
                }
            }

            if (line.returned > 0) {
                if (replace) {
                    await runSQL(
                        `INSERT INTO consumable_movements (consumable_id, kind, quantity, unit, packaging, event_id, partner, note, created_by)
                         SELECT id, 'visszahozott', $1::numeric, unit, packaging, $2, $3, $4, $5
                         FROM consumables WHERE id = $6`,
                        [
                            line.returned,
                            eventId,
                            event.borrower_name,
                            note,
                            userName,
                            line.consumableId,
                        ],
                    );
                } else {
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
                        [
                            line.returned,
                            line.consumableId,
                            eventId,
                            event.borrower_name,
                            note,
                            userName,
                        ],
                    );
                }
            }

            if (line.used > 0) {
                await runSQL(
                    `INSERT INTO consumable_movements (consumable_id, kind, quantity, unit, packaging, event_id, partner, note, created_by)
                     SELECT id, 'felhasznalt', $1::numeric, unit, packaging, $2, $3, $4, $5
                     FROM consumables WHERE id = $6`,
                    [
                        line.used,
                        eventId,
                        event.borrower_name,
                        note,
                        userName,
                        line.consumableId,
                    ],
                );
            }
        }

        // Ha minden fogyóeszköz el van számolva és nincs kint eszköz, automatikusan lezárjuk
        const autoClose = await autoCloseIfDone(eventId);

        const details = parsedLines
            .map((l) => {
                const name =
                    nameById.get(l.consumableId) || `#${l.consumableId}`;
                const parts = [];
                if (l.returned > 0) parts.push(`${l.returned} visszahozva`);
                if (l.used > 0) parts.push(`${l.used} felhasználva`);
                return `${name}: ${parts.length ? parts.join(", ") : "elszámolás törölve"}`;
            })
            .join("; ");

        await logActivity(
            ecsetKod,
            userName,
            `Elszámolás ${replace ? "módosítva" : "rögzítve"}: ${event.title} (${event.borrower_name}) – ${details}`,
        );

        return res.status(200).json({ ok: true, closed: autoClose.closed });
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

const LIST_SEGMENT = "_list";

// A Vercel nem minden futásidőben tölti ki a req.query.segments mezőt, ezért az
// útvonalat a kérés URL-jéből is kiolvassuk. Üres útvonal (/api/events) és a
// vercel.json rewrite (_list) egyaránt a lista végpontot jelenti.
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

// Egy Vercel Function a kiadási esemény végpontokra:
//   /api/events      -> lista / kiadás létrehozása (vercel.json rewrite: _list)
//   /api/events/:id  -> elszámolás / visszavétel / lezárás
export default function handler(req, res) {
    const segments = getSegments(req, "events");

    if (segments.length === 0) {
        return handleList(req, res);
    }

    const first = segments[0];
    if (first === LIST_SEGMENT) {
        return handleList(req, res);
    }
    if (segments.length > 1) {
        return res.status(404).json({ error: "Ismeretlen végpont." });
    }

    req.query.id = first;
    return handleEvent(req, res);
}
