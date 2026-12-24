// Közös Neon SQL-over-HTTP segédek.
//
// Az `_` előtagú fájlokat a Vercel nem teszi elérhetővé külön függvényként,
// így ezek nem növelik a függvények számát.

export function getSqlUrl(neonUrl) {
    return `https://${new URL(neonUrl).hostname}/sql`;
}

// Egy kérés a Neon SQL-over-HTTP végpontra. A választ szövegként olvassuk,
// hogy hiba esetén a nyers szöveg is megjelenhessen.
async function postSql(sqlUrl, neonUrl, payload) {
    const r = await fetch(sqlUrl, {
        method: "POST",
        headers: {
            "Neon-Connection-String": neonUrl,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });
    const text = await r.text();
    let data = {};
    try {
        data = text ? JSON.parse(text) : {};
    } catch (e) {
        data = { raw: text };
    }
    return { r, data };
}

function sqlError(r, data) {
    const err = new Error(
        data.message || data.raw || `SQL hiba (${r.status})`,
    );
    err.status = r.status;
    return err;
}

// runSQL: egy utasítás, hibánál a HTTP státusszal dob.
// runBatch: több utasítás egy tranzakcióban (a Neon SQL-over-HTTP batch módja).
// safeQuery: lekérdezés, amely hibánál üres listát ad (pl. szerepkörhöz).
export function createSqlClient(neonUrl) {
    const sqlUrl = getSqlUrl(neonUrl);

    function post(payload) {
        return postSql(sqlUrl, neonUrl, payload);
    }

    async function runSQL(query, params = []) {
        const { r, data } = await post(
            params.length > 0 ? { query, params } : { query },
        );
        if (!r.ok) throw sqlError(r, data);
        return data.rows || [];
    }

    async function runBatch(queries) {
        const { r, data } = await post({ queries });
        if (!r.ok) {
            const err = sqlError(r, data);
            err.code = data.code;
            throw err;
        }
        return data.results || [];
    }

    async function safeQuery(query, params = []) {
        const { r, data } = await post(
            params.length > 0 ? { query, params } : { query },
        );
        if (!r.ok) return [];
        return data.rows || [];
    }

    return { runSQL, runBatch, safeQuery };
}

// Tevékenység naplózása; a naplózás hibája nem akasztja meg a kérést.
export function createLogActivity(runSQL) {
    return async function logActivity(ecsetKod, userName, action) {
        try {
            await runSQL(
                "INSERT INTO activity_logs (ecset_kod, name, action, timestamp) VALUES ($1, $2, $3, NOW())",
                [ecsetKod, userName, action],
            );
        } catch (e) {
            console.error("Failed to log activity:", e);
        }
    };
}
