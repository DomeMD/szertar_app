// --- BACKEND API ENDPOINT ---
// (A backend biztonságosan végzi a kapcsolódást az /api/sql végponton keresztül)

// --- EMAIL SETUP ---
async function sendEmailNotification(items, borrower, reason, duration) {
    const itemsListHtml = items.map((name) => `<li>${name}</li>`).join("");

    try {
        const res = await fetch("/api/email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                borrower: borrower || "Ismeretlen",
                reason: reason || "Nincs megadva",
                duration: duration || "Ismeretlen",
                itemsListHtml: itemsListHtml,
            }),
        });
        if (!res.ok) throw new Error(await res.text());
        console.log("Email: Sikeres email küldés!");
    } catch (err) {
        console.error("Email hiba:", err);
    }
}

// --- CORE DATABASE ENGINE ---
async function executeSQL(query, params = [], logMessage = null) {
    try {
        const uniqueQuery = `/* ${Date.now()} */ ${query}`;
        const bodyData = { query: uniqueQuery, params };
        if (logMessage) bodyData.logMessage = logMessage;

        const response = await fetch("/api/sql", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(bodyData),
        });

        if (response.status === 401) {
            // Not logged in, handled by checkAuth overlay
            throw new Error("Unauthorized");
        }
        if (response.status === 403) {
            alert("Nincs megfelelő jogosultságod ehhez a művelethez!");
            throw new Error("Forbidden");
        }

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`DB Error: ${response.status} - ${errText}`);
        }

        const result = await response.json();
        return result.rows || [];
    } catch (error) {
        console.error("SQL Execution Error:", error);
        throw error;
    }
}

async function dbGetAllItems() {
    return await executeSQL(
        `SELECT s.id, s.nev, s.kod, s.sorszam, s.helyszin, s.kategoria, s.allapot, s.javitas, s.elvitel, s.elvitte, s.datum, s.datum_ig, s.leiras, s.kiadta, s.event_id,
                COALESCE(s.item_type, 'unique') AS item_type, COALESCE(s.quantity, 1) AS quantity,
                COALESCE((
                    SELECT SUM(CASE WHEN i.kind = 'kiadas' THEN i.quantity WHEN i.kind = 'visszahozott' THEN -i.quantity ELSE 0 END)
                    FROM szertar_issues i WHERE i.szertar_id = s.id
                ), 0) AS out_quantity
         FROM szertar s ORDER BY s.nev ASC, s.sorszam ASC`,
    );
}

async function dbUpdateItem(id, updatedFields) {
    const elvitel = updatedFields.status === "elvitt";
    const elvitte =
        updatedFields.status === "elvitt" ? updatedFields.borrowedBy : null;
    const datum =
        updatedFields.status === "elvitt" ? updatedFields.borrowedDate : null;
    const datum_ig =
        updatedFields.status === "elvitt"
            ? updatedFields.borrowedEndDate
            : null;
    const kiadta =
        updatedFields.status === "elvitt" ? updatedFields.issuerName : null;

    let logMsg = `Módosította: ${updatedFields.name}`;
    if (elvitel) logMsg = `Kiadta: ${updatedFields.name} -> ${elvitte}-nak`;
    if (
        updatedFields.status === "szertarban" &&
        updatedFields.oldStatus === "elvitt"
    )
        logMsg = `Visszavette: ${updatedFields.name}`;

    return await executeSQL(
        `UPDATE szertar 
         SET nev = $1, kod = $2, sorszam = $3, leiras = $4, helyszin = $5, kategoria = $6, allapot = $7, elvitel = $8, elvitte = $9, datum = $10, datum_ig = $11, kiadta = $12, javitas = $13
         WHERE id = $14`,
        [
            updatedFields.name,
            updatedFields.code,
            updatedFields.serial,
            updatedFields.description,
            updatedFields.location,
            updatedFields.category,
            updatedFields.status,
            elvitel,
            elvitte,
            datum,
            datum_ig,
            kiadta,
            Boolean(updatedFields.repair),
            id,
        ],
        logMsg,
    );
}

export { executeSQL, sendEmailNotification, dbGetAllItems, dbUpdateItem };
