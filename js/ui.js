import { APP_CONFIG } from "./config.js";

import { executeSQL, sendEmailNotification, dbUpdateItem } from "./api.js";
import { renderItems } from "./inventory.js";
import { loadConsumables } from "./consumables.js";

// --- HELPERS ---
const LOCATION_LABELS = Object.fromEntries(
    APP_CONFIG.inventory.locations.map((l) => [l.value, l.label]),
);

function formatLocation(loc) {
    if (!loc) return "";
    return LOCATION_LABELS[loc] || loc;
}

function cleanCheckoutNotes(desc) {
    if (!desc || desc === "NULL") return "";
    return desc.replace(/\[Kiadás:.*?\]/g, "").trim();
}

// Eszköz visszavétele. Eseményhez tartozó tételnél a szerver végzi a státusz
// törlését, az esemény naplózását és a szükség eseti lezárást.
async function returnSzertarItem(item) {
    if (item.event_id) {
        const res = await fetch(`/api/events/${item.event_id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                action: "return_item",
                itemId: item.id,
            }),
        });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || "Hiba a visszavétel során.");
        }
        return;
    }

    await dbUpdateItem(item.id, {
        name: item.nev,
        code: item.kod,
        serial: item.sorszam,
        description: cleanCheckoutNotes(item.leiras),
        location: item.helyszin,
        category: item.kategoria,
        status: "szertarban",
        oldStatus: "elvitt",
        repair: Boolean(item.javitas),
        borrowedBy: null,
        borrowedDate: null,
        borrowedEndDate: null,
    });
}

// --- MODAL LOGIC ---
const appModal = document.getElementById("appModal");
const modalTitle = document.getElementById("modalTitle");
const modalDynamicFields = document.getElementById("modalDynamicFields");
const modalForm = document.getElementById("modalForm");
const modalCancelBtn = document.getElementById("modalCancelBtn");

let currentModalAction = null;
let currentModalItem = null;

function setModalState(action, item) {
    currentModalAction = action;
    currentModalItem = item;
}

function closeModal() {
    if (appModal) appModal.classList.remove("show");
}

function resetModalButtons(submitText = "Mentés") {
    const cancelBtn = document.getElementById("modalCancelBtn");
    const submitBtn = document.getElementById("modalSubmitBtn");
    if (cancelBtn) cancelBtn.classList.remove("is-hidden");
    if (submitBtn) {
        submitBtn.classList.remove("is-hidden");
        submitBtn.innerHTML = submitText;
    }
}

if (modalCancelBtn) modalCancelBtn.addEventListener("click", closeModal);

// A modálon kívülre kattintva bezárul (minden nézetben ez a közös modál van).
// A pointerdown-t is nézzük, hogy a modálon belül indított szövegkijelölés
// ne zárja be véletlenül az ablakot.
let modalPressStartedOutside = false;
if (appModal) {
    appModal.addEventListener("pointerdown", (e) => {
        modalPressStartedOutside = e.target === appModal;
    });
    appModal.addEventListener("click", (e) => {
        const shouldClose = modalPressStartedOutside && e.target === appModal;
        modalPressStartedOutside = false;
        if (shouldClose) closeModal();
    });
}

if (modalForm) {
    modalForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const submitBtn = modalForm.querySelector('button[type="submit"]');
        const originalText = submitBtn.innerHTML;
        submitBtn.innerHTML =
            '<i class="ph ph-spinner ph-spin"></i> Folyamatban...';
        submitBtn.disabled = true;

        // Kiszerelés: üres / 0 → null (a megjelenítésnél 1-nek számít)
        const readPackaging = () => {
            const raw = (
                document.getElementById("consPackaging")?.value || ""
            ).trim();
            const n = parseFloat(raw);
            return !raw || isNaN(n) || n <= 0 ? null : n;
        };

        try {
            if (currentModalAction === "checkout") {
                const borrower = document.getElementById("modalBorrower").value;
                const dateVal =
                    document.getElementById("modalBorrowDate").value;
                const endDateVal =
                    document.getElementById("modalBorrowEndDate").value;
                const issuerName =
                    window.loggedInUser?.name ||
                    window.loggedInUser?.preferred_username ||
                    "Ismeretlen";

                const updatedFields = {
                    name: currentModalItem.nev,
                    code: currentModalItem.kod,
                    serial: currentModalItem.sorszam,
                    description: currentModalItem.leiras,
                    location: currentModalItem.helyszin,
                    category: currentModalItem.kategoria,
                    status: "elvitt",
                    repair: Boolean(currentModalItem.javitas),
                    borrowedBy: borrower,
                    borrowedDate: dateVal,
                    borrowedEndDate: endDateVal,
                    issuerName: issuerName,
                };
                await dbUpdateItem(currentModalItem.id, updatedFields);

                // Send Email for single checkout
                const formattedItemForEmail = `${currentModalItem.nev} 1 db, (${currentModalItem.kod || "-"})`;
                await sendEmailNotification(
                    [formattedItemForEmail],
                    borrower,
                    currentModalItem.leiras,
                    `${new Date(dateVal).toLocaleDateString()} - ${new Date(endDateVal).toLocaleDateString()}`,
                );
            } else if (currentModalAction === "edit") {
                const updatedFields = {
                    name: document.getElementById("modalName").value,
                    code: document.getElementById("modalCode").value,
                    serial: currentModalItem.sorszam,
                    description: document.getElementById("modalDesc").value,
                    location: document.getElementById("modalLocation")
                        ? document.getElementById("modalLocation").value
                        : currentModalItem.helyszin,
                    category: currentModalItem.kategoria,
                    status: currentModalItem.allapot,
                    repair: document.getElementById("modalRepair")
                        ? document.getElementById("modalRepair").checked
                        : Boolean(currentModalItem.javitas),
                    borrowedBy: currentModalItem.elvitte,
                    borrowedDate: currentModalItem.datum,
                    borrowedEndDate: currentModalItem.datum_ig,
                    issuerName: currentModalItem.kiadta,
                };
                let newGroupQuantity = null;
                if (currentModalItem.item_type === "group") {
                    const rawQty =
                        document.getElementById("modalQuantity")?.value;
                    const parsedQty = Number(rawQty);
                    if (
                        rawQty === undefined ||
                        String(rawQty).trim() === "" ||
                        !Number.isInteger(parsedQty) ||
                        parsedQty < 0
                    ) {
                        throw new Error(
                            "Adj meg egy nem negatív egész darabszámot.",
                        );
                    }
                    newGroupQuantity = parsedQty;
                }
                await dbUpdateItem(currentModalItem.id, updatedFields);
                if (
                    newGroupQuantity !== null &&
                    newGroupQuantity !==
                        (Number(currentModalItem.quantity) || 0)
                ) {
                    const res = await fetch("/api/equipment/stock", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            itemId: currentModalItem.id,
                            quantity: newGroupQuantity,
                        }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok) {
                        throw new Error(
                            data.error || "Hiba a darabszám módosítása során.",
                        );
                    }
                }
            } else if (currentModalAction === "merge_group") {
                const mergedName = currentModalItem.name;
                const res = await fetch("/api/equipment/merge", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name: mergedName }),
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    throw new Error(data.error || "Hiba az összevonás során.");
                }
                closeModal();
                renderItems();
                setTimeout(
                    () =>
                        openAlertModal(
                            "Siker!",
                            `Összevonva ${data.merged} tétel: <strong>${mergedName}</strong> (${data.quantity} db).`,
                            "var(--success-color)",
                        ),
                    0,
                );
                return;
            } else if (currentModalAction === "checkout_group") {
                const qtyRaw = document.getElementById("modalGroupQty").value;
                const qty = Number(qtyRaw);
                const borrower = document
                    .getElementById("modalBorrower")
                    .value.trim();
                const dateVal =
                    document.getElementById("modalBorrowDate").value;
                const endDateVal =
                    document.getElementById("modalBorrowEndDate").value;
                const available = Number(currentModalItem.quantity) || 0;
                if (!Number.isInteger(qty) || qty <= 0) {
                    throw new Error("Adj meg pozitív egész mennyiséget.");
                }
                if (qty > available) {
                    throw new Error(`Legfeljebb ${available} db adható ki.`);
                }
                if (!borrower) {
                    throw new Error("A kölcsönző neve kötelező.");
                }
                const res = await fetch("/api/events", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        title: borrower,
                        borrowerName: borrower,
                        startDate: dateVal,
                        dueDate: endDateVal,
                        notes: "",
                        items: [],
                        equipmentIds: [],
                        groupItems: [
                            { itemId: currentModalItem.id, quantity: qty },
                        ],
                    }),
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    throw new Error(
                        data.error || "Hiba a kiadás rögzítésekor.",
                    );
                }
                await sendEmailNotification(
                    [
                        `${currentModalItem.nev} ${qty} db, (${currentModalItem.kod || "-"})`,
                    ],
                    borrower,
                    currentModalItem.leiras || "",
                    `${new Date(dateVal).toLocaleDateString()} - ${new Date(endDateVal).toLocaleDateString()}`,
                );
            } else if (currentModalAction === "edit_group") {
                const newName = document.getElementById("modalGroupName").value;
                const newDesc = document.getElementById("modalGroupDesc").value;
                const newLoc = document.getElementById("modalGroupLocation")
                    ? document.getElementById("modalGroupLocation").value
                    : currentModalItem[0].helyszin;

                const updatePromises = currentModalItem.map((item) => {
                    const updatedFields = {
                        name: newName,
                        code: item.kod,
                        serial: item.sorszam,
                        description:
                            newDesc.trim() === "" ? item.leiras : newDesc,
                        location: newLoc,
                        category: item.kategoria,
                        status: item.allapot,
                        repair: Boolean(item.javitas),
                        borrowedBy: item.elvitte,
                        borrowedDate: item.datum,
                        borrowedEndDate: item.datum_ig,
                        issuerName: item.kiadta,
                    };
                    return dbUpdateItem(item.id, updatedFields);
                });
                await Promise.all(updatePromises);
            } else if (currentModalAction === "return") {
                await returnSzertarItem(currentModalItem);
            } else if (currentModalAction === "delete") {
                await executeSQL(
                    "DELETE FROM szertar WHERE id = $1",
                    [currentModalItem.id],
                    `Törölte: ${currentModalItem.nev} (${currentModalItem.kod})`,
                );
            } else if (currentModalAction === "add_item") {
                const name = document.getElementById("itemName").value.trim();
                const code = document.getElementById("itemCode").value.trim();
                const description = document
                    .getElementById("itemDescription")
                    .value.trim();
                const location = document.getElementById("itemLocation").value;
                const category = document.getElementById("itemCategory").value;
                const itemType =
                    document.getElementById("itemType")?.value === "group"
                        ? "group"
                        : "unique";
                let quantity = 1;
                if (itemType === "group") {
                    const rawQty =
                        document.getElementById("itemQuantity")?.value;
                    const parsedQty = Number(rawQty);
                    if (
                        String(rawQty ?? "").trim() === "" ||
                        !Number.isInteger(parsedQty) ||
                        parsedQty < 1
                    ) {
                        throw new Error(
                            "Adj meg legalább 1 darabot a darabszámos tételhez.",
                        );
                    }
                    quantity = parsedQty;
                }
                await executeSQL(
                    `INSERT INTO szertar (nev, kod, sorszam, helyszin, allapot, elvitel, elvitte, datum, datum_ig, leiras, kategoria, item_type, quantity)
                     VALUES ($1, $2, (SELECT COALESCE(MAX(sorszam), 0) + 1 FROM szertar), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
                    [
                        name,
                        code,
                        location,
                        "szertarban",
                        false,
                        null,
                        null,
                        null,
                        description,
                        category,
                        itemType,
                        quantity,
                    ],
                    `Létrehozta: ${name} (${code})`,
                );
                closeModal();
                renderItems();
                setTimeout(
                    () =>
                        openAlertModal(
                            "Siker!",
                            "Új elem sikeresen hozzáadva!",
                            "var(--success-color)",
                        ),
                    0,
                );
                return;
            } else if (currentModalAction === "add_consumable") {
                const newConsumable = {
                    name: document.getElementById("consName").value,
                    category:
                        document.getElementById("consCategory")?.value || null,
                    subcategory:
                        document.getElementById("consSubcategory")?.value ||
                        null,
                    quantity:
                        parseFloat(document.getElementById("consQty").value) ||
                        0,
                    unit: document.getElementById("consUnit").value,
                    packaging: readPackaging(),
                    location: document.getElementById("consLocation").value,
                    description: document.getElementById("consDesc").value,
                };
                const res = await fetch("/api/consumables", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(newConsumable),
                });
                if (res.ok) {
                    loadConsumables();
                } else {
                    throw new Error(await res.text());
                }
            } else if (currentModalAction === "edit_consumable") {
                const updatedConsumable = {
                    ...currentModalItem,
                    name: document.getElementById("consName").value,
                    category:
                        document.getElementById("consCategory")?.value || null,
                    subcategory:
                        document.getElementById("consSubcategory")?.value ||
                        null,
                    quantity:
                        parseFloat(document.getElementById("consQty").value) ||
                        0,
                    unit: document.getElementById("consUnit").value,
                    packaging: readPackaging(),
                    location: document.getElementById("consLocation").value,
                    description: document.getElementById("consDesc").value,
                };
                const res = await fetch(
                    `/api/consumables/${currentModalItem.id}`,
                    {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(updatedConsumable),
                    },
                );
                if (res.ok) {
                    loadConsumables();
                } else {
                    throw new Error(await res.text());
                }
            } else if (currentModalAction === "stock_in") {
                const consumableId = parseInt(
                    document.getElementById("stockInItem").value,
                    10,
                );
                const quantity = parseFloat(
                    document.getElementById("stockInQty").value,
                );
                const note = document
                    .getElementById("stockInNote")
                    .value.trim();

                if (!consumableId || !(quantity > 0)) {
                    throw new Error(
                        "Adj meg egy fogyóeszközt és pozitív mennyiséget.",
                    );
                }

                const res = await fetch("/api/consumables/stock", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ consumableId, quantity, note }),
                });
                if (!res.ok) {
                    const data = await res.json().catch(() => ({}));
                    throw new Error(
                        data.error || "Hiba a beérkezés rögzítésekor.",
                    );
                }
                loadConsumables();
            } else if (currentModalAction === "return_all") {
                const list = Array.isArray(currentModalItem)
                    ? currentModalItem
                    : [currentModalItem];
                const byEvent = new Map();
                const others = [];
                for (const item of list) {
                    if (item.event_id) {
                        const key = String(item.event_id);
                        if (!byEvent.has(key)) byEvent.set(key, []);
                        byEvent.get(key).push(item.id);
                    } else {
                        others.push(item);
                    }
                }
                for (const [eventId, ids] of byEvent) {
                    const res = await fetch(`/api/events/${eventId}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            action: "return_items",
                            itemIds: ids,
                        }),
                    });
                    if (!res.ok) {
                        const data = await res.json().catch(() => ({}));
                        throw new Error(
                            data.error || "Hiba a visszavétel során.",
                        );
                    }
                }
                for (const item of others) await returnSzertarItem(item);
            } else if (currentModalAction === "reopen_item") {
                const res = await fetch(
                    `/api/events/${currentModalItem.eventId}`,
                    {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            action: "reopen_item",
                            itemId: currentModalItem.itemId,
                        }),
                    },
                );
                if (!res.ok) {
                    const data = await res.json().catch(() => ({}));
                    throw new Error(
                        data.error || "Hiba a visszavétel visszavonása során.",
                    );
                }
            } else if (currentModalAction === "close_event") {
                const res = await fetch(`/api/events/${currentModalItem.id}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "close" }),
                });
                if (!res.ok) {
                    const data = await res.json().catch(() => ({}));
                    throw new Error(data.error || "Hiba a lezárás során.");
                }
            } else if (currentModalAction === "reopen_event") {
                const res = await fetch(`/api/events/${currentModalItem.id}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "reopen" }),
                });
                if (!res.ok) {
                    const data = await res.json().catch(() => ({}));
                    throw new Error(data.error || "Hiba az újranyitás során.");
                }
            } else if (currentModalAction === "bulk_add_clear_all") {
                if (window.clearBulkAddRows && currentModalItem?.kind) {
                    window.clearBulkAddRows(currentModalItem.kind);
                }
                closeModal();
                return;
            } else if (currentModalAction === "alert") {
                closeModal();
                return;
            }

            closeModal();
            if (
                document
                    .getElementById("view-manage-loans")
                    ?.classList.contains("active")
            ) {
                import("./events.js")
                    .then((m) => m.renderActiveEvents())
                    .catch(() => {});
            } else {
                renderItems();
            }
        } catch (err) {
            console.error("Modal action error:", err);
            alert(err.message || "Hiba történt a művelet során.");
        } finally {
            submitBtn.innerHTML = originalText;
            submitBtn.disabled = false;
        }
    });
}

function openCheckoutModal(item) {
    resetModalButtons();
    currentModalAction = "checkout";
    currentModalItem = item;
    modalTitle.textContent = `Kiadás: ${item.nev}`;
    modalDynamicFields.innerHTML = `
        <div class="form-group">
            <label for="modalBorrower">Kinek adod ki?</label>
            <input type="text" id="modalBorrower" required placeholder="Név..." />
        </div>
        <div class="form-group">
            <label for="modalBorrowDate">Kiadás Dátuma (Kezdete - Kötelező):</label>
            <input type="date" id="modalBorrowDate" required value="${new Date().toISOString().split("T")[0]}" />
        </div>
        <div class="form-group">
            <label for="modalBorrowEndDate">Kiadás Dátuma (Vége - Kötelező):</label>
            <input type="date" id="modalBorrowEndDate" required />
        </div>
    `;
    appModal.classList.add("show");
    setTimeout(() => document.getElementById("modalBorrower").focus(), 100);
}

// Darabszámos tétel kiadása: mennyiséggel, esemény (Aktív Kiadások) létrehozásával.
function openGroupCheckoutModal(item) {
    resetModalButtons();
    currentModalAction = "checkout_group";
    currentModalItem = item;
    const available = Number(item.quantity) || 0;
    modalTitle.textContent = `Kiadás: ${item.nev} (${available} db elérhető)`;
    modalDynamicFields.innerHTML = `
        <div class="form-group">
            <label for="modalGroupQty">Mennyiség (db):</label>
            <input type="number" id="modalGroupQty" min="1" max="${available}" step="1" value="1" required />
        </div>
        <div class="form-group">
            <label for="modalBorrower">Kinek adod ki?</label>
            <input type="text" id="modalBorrower" required placeholder="Név..." />
        </div>
        <div class="form-group">
            <label for="modalBorrowDate">Kiadás Dátuma (Kezdete - Kötelező):</label>
            <input type="date" id="modalBorrowDate" required value="${new Date().toISOString().split("T")[0]}" />
        </div>
        <div class="form-group">
            <label for="modalBorrowEndDate">Kiadás Dátuma (Vége - Kötelező):</label>
            <input type="date" id="modalBorrowEndDate" required />
        </div>
    `;
    appModal.classList.add("show");
    setTimeout(() => document.getElementById("modalBorrower")?.focus(), 100);
}

// Új tárgy felvitele a Készlet nézetből nyíló modálban.
function openAddItemModal() {
    resetModalButtons("Hozzáadás");
    currentModalAction = "add_item";
    currentModalItem = null;
    modalTitle.textContent = "Új Tárgy";
    const firstLoc = APP_CONFIG.inventory.locations[0];
    const firstCat = APP_CONFIG.inventory.categories[0];
    modalDynamicFields.innerHTML = `
        <div class="form-group">
            <label for="itemName">Név (Kötelező):</label>
            <input
                type="text"
                id="itemName"
                required
                placeholder="Pl. Scout"
            />
        </div>

        <div class="form-group">
            <label for="itemCode">Kód:</label>
            <input type="text" id="itemCode" placeholder="pl. ASO 1" />
        </div>

        <div class="form-group">
            <label>Tétel típusa:</label>
            <div class="location-grid" id="addTypeGrid">
                <div class="loc-card selected" data-val="unique">
                    Egyedi tétel
                </div>
                <div class="loc-card" data-val="group">
                    Darabszámos tétel
                </div>
            </div>
            <input type="hidden" id="itemType" value="unique" />
        </div>

        <div class="form-group is-hidden" id="itemQuantityGroup">
            <label for="itemQuantity">Darabszám (Kötelező):</label>
            <input
                type="number"
                id="itemQuantity"
                min="1"
                step="1"
                value="1"
            />
        </div>

        <div class="form-group">
            <label for="itemDescription">Leírás:</label>
            <textarea
                id="itemDescription"
                rows="3"
                placeholder="Tárgy állapota, jellemzői..."
            ></textarea>
        </div>

        <div class="form-group">
            <label>Kategória:</label>
            <div class="location-grid" id="addCategoryGrid">
                ${categoryCardsHtml(firstCat?.value)}
            </div>
            <input
                type="text"
                id="itemCategory"
                value="${firstCat?.value || ""}"
                class="is-hidden"
            />
        </div>

        <div class="form-group">
            <label>Helyszín:</label>
            <div class="location-grid" id="addLocationGrid">
                ${locationCardsHtml(firstLoc?.value)}
            </div>
            <input
                type="text"
                id="itemLocation"
                value="${firstLoc?.value || ""}"
                class="is-hidden"
            />
        </div>

        <div class="form-group text-center mt-15">
            <button
                type="button"
                class="btn-secondary"
                onclick="closeModal(); switchView('view-bulk-add'); setTimeout(() => setActiveBulkAddTab('equipment'), 50)"
            >
                Tömeges felvitel megnyitása
            </button>
        </div>
    `;
    appModal.classList.add("show");
    setupLocationCards("addLocationGrid", "itemLocation");
    setupLocationCards("addCategoryGrid", "itemCategory");
    setupLocationCards("addTypeGrid", "itemType");
    document.getElementById("addTypeGrid")?.addEventListener("click", () => {
        const isGroup = document.getElementById("itemType")?.value === "group";
        document
            .getElementById("itemQuantityGroup")
            ?.classList.toggle("is-hidden", !isGroup);
    });
    setTimeout(() => document.getElementById("itemName")?.focus(), 100);
}
window.openAddItemModal = openAddItemModal;
window.closeModal = closeModal;

function openEditModal(item) {
    resetModalButtons();
    currentModalAction = "edit";
    currentModalItem = item;
    modalTitle.textContent = "Szerkesztés";
    modalDynamicFields.innerHTML = `
        <div class="form-group">
            <label for="modalName">Név (Kötelező):</label>
            <input type="text" id="modalName" required value="${item.nev || ""}" />
        </div>
        <div class="form-group">
            <label for="modalCode">Kód:</label>
            <input type="text" id="modalCode" value="${item.kod || ""}" />
        </div>
        ${
            item.item_type === "group"
                ? `<div class="form-group">
            <label for="modalQuantity">Darabszám (elérhető készlet):</label>
            <input type="number" id="modalQuantity" min="0" step="1" value="${Number(item.quantity) || 0}" />
        </div>`
                : ""
        }
        <div class="form-group">
            <label for="modalDesc">Leírás:</label>
            <textarea id="modalDesc" rows="3">${item.leiras && item.leiras !== "NULL" ? item.leiras : ""}</textarea>
        </div>
        <div class="form-group">
            <label>Helyszín:</label>
            <div class="location-grid" id="editLocationGrid">
                ${locationCardsHtml(item.helyszin)}
            </div>
            <input type="text" id="modalLocation" value="${item.helyszin || ""}" class="${LOCATION_LABELS[item.helyszin] ? "is-hidden" : ""}" />
        </div>
        <div class="form-group">
            <label class="checkbox-row" for="modalRepair">
                <input type="checkbox" id="modalRepair" ${item.javitas ? "checked" : ""} />
                Javítás alatt (független a kiadás állapotától)
            </label>
        </div>
    `;
    appModal.classList.add("show");
    setupLocationCards("editLocationGrid", "modalLocation");
    setTimeout(() => document.getElementById("modalName").focus(), 100);
}

function openGroupEditModal(nev, group) {
    resetModalButtons();
    currentModalAction = "edit_group";
    currentModalItem = group;

    const firstItem = group[0];

    modalTitle.textContent = `Csoport Szerkesztése (${group.length} db)`;
    modalDynamicFields.innerHTML = `
        <div class="form-group">
            <label for="modalGroupName">Név:</label>
            <input type="text" id="modalGroupName" required value="${nev}" />
        </div>
        <div class="form-group">
            <label for="modalGroupDesc">Leírás (üresen hagyva nem módosítja az eddigieket):</label>
            <textarea id="modalGroupDesc" rows="3" placeholder="Ha ide írsz, minden elem leírását felülírja..."></textarea>
        </div>
        <div class="form-group">
            <label>Helyszín (minden elemre felülíródik):</label>
            <div class="location-grid" id="groupEditLocationGrid">
                ${locationCardsHtml(firstItem.helyszin)}
            </div>
            <input type="text" id="modalGroupLocation" value="${firstItem.helyszin || ""}" class="${LOCATION_LABELS[firstItem.helyszin] ? "is-hidden" : ""}" />
        </div>
    `;
    appModal.classList.add("show");
    setupLocationCards("groupEditLocationGrid", "modalGroupLocation");
    setTimeout(() => document.getElementById("modalGroupName").focus(), 100);
}

function openConfirmModal(
    title,
    text,
    actionType,
    item,
    iconColor,
    submitText = "Mentés",
) {
    resetModalButtons(submitText);
    currentModalAction = actionType;
    currentModalItem = item;
    modalTitle.textContent = title;
    modalDynamicFields.innerHTML = `
        <p class="modal-text">${text}</p>
    `;
    appModal.classList.add("show");
}

function openAlertModal(title, text, iconColor = "var(--primary-color)") {
    resetModalButtons("Rendben");
    currentModalAction = "alert";
    currentModalItem = null;
    modalTitle.textContent = title;
    modalDynamicFields.innerHTML = `
        <p class="modal-text">${text}</p>
    `;
    document.getElementById("modalCancelBtn").classList.add("is-hidden");
    appModal.classList.add("show");
}

// --- UI HELPERS ---
function setupLocationCards(containerId, inputId) {
    const container = document.getElementById(containerId);
    const customInput = document.getElementById(inputId);
    if (!container || !customInput) return;

    const cards = container.querySelectorAll(".loc-card");
    cards.forEach((card) => {
        card.addEventListener("click", () => {
            cards.forEach((c) => c.classList.remove("selected"));
            card.classList.add("selected");
            if (card.dataset.val === "custom") {
                customInput.classList.remove("is-hidden");
                customInput.value = "";
                customInput.focus();
            } else {
                customInput.classList.add("is-hidden");
                customInput.value = card.dataset.val;
            }
        });
    });
}

function locationCardsHtml(selected) {
    const known = APP_CONFIG.inventory.locations.some(
        (l) => l.value === selected,
    );
    const cards = APP_CONFIG.inventory.locations
        .map(
            (l) =>
                `<div class="loc-card ${selected === l.value ? "selected" : ""}" data-val="${l.value}">${l.label}</div>`,
        )
        .join("");
    return `${cards}<div class="loc-card ${known ? "" : "selected"}" data-val="custom">Egyéb...</div>`;
}

function categoryCardsHtml(selected) {
    const known = APP_CONFIG.inventory.categories.some(
        (c) => c.value === selected,
    );
    const cards = APP_CONFIG.inventory.categories
        .map(
            (c) =>
                `<div class="loc-card ${selected === c.value ? "selected" : ""}" data-val="${c.value}">${c.label}</div>`,
        )
        .join("");
    return `${cards}<div class="loc-card ${known ? "" : "selected"}" data-val="custom">Egyéb...</div>`;
}

export {
    appModal,
    modalTitle,
    modalDynamicFields,
    setModalState,
    formatLocation,
    cleanCheckoutNotes,
    closeModal,
    resetModalButtons,
    openCheckoutModal,
    openGroupCheckoutModal,
    openAddItemModal,
    openEditModal,
    openGroupEditModal,
    openConfirmModal,
    openAlertModal,
    setupLocationCards,
};
