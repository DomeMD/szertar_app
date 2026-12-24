import { openAlertModal, openConfirmModal } from "./ui.js";
import { renderItems } from "./inventory.js";
import { loadConsumables } from "./consumables.js";
import { dbGetAllItems } from "./api.js";
import {
    INV_LOCS,
    INV_CATS,
    CONS_CATS,
    CONS_LOC_OPTS,
    UNIT_OPTS,
    esc,
    norm,
    toNumberText,
    resolveOption,
    subcategoriesOf,
    readPasteLines,
    equipmentErrors,
    consumableErrors,
    rowErrors,
    parseEquipmentRow,
    parseConsumableRow,
    checkDuplicates as findDuplicates,
    filterUniqueRows,
} from "./bulk-add-core.js";

// --- ADATFELVITEL (tömeges felvitel) ---
// Két fül: Eszközök és Fogyóeszközök. A sorok táblázatból beilleszthetők
// vagy egyenként felvihetők, a táblázatban szerkeszthetők, ellenőrizhetők,
// majd egy kéréssel menthetők.

const MAX_ROWS = 200;
const STORAGE_KEY = "szertar_bulk_add_draft";

function loadDraft() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed.equipment) state.equipment = parsed.equipment;
            if (parsed.consumable) state.consumable = parsed.consumable;
        }
    } catch (e) {
        console.warn("Could not load bulk add draft:", e);
    }
}

function saveDraft() {
    try {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                equipment: state.equipment,
                consumable: state.consumable,
            }),
        );
    } catch (e) {
        console.warn("Could not save bulk add draft:", e);
    }
}

function clearDraft() {
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
        console.warn("Could not clear bulk add draft:", e);
    }
}

const state = {
    equipment: [],
    consumable: [],
};
const el = {};
let initialized = false;

function optionsHtml(options, selected, emptyLabel = null) {
    const parts = [];
    if (emptyLabel !== null) {
        parts.push(`<option value="">${esc(emptyLabel)}</option>`);
    }
    options.forEach((o) => {
        const isSelected = o.value === (selected || "");
        parts.push(
            `<option value="${esc(o.value)}"${isSelected ? " selected" : ""}>${esc(o.label)}</option>`,
        );
    });
    return parts.join("");
}

function subCategoryOptionsHtml(category, selected) {
    return optionsHtml(subcategoriesOf(category), selected, "-- Nincs --");
}

function newEquipmentRow() {
    return {
        name: "",
        code: "",
        type: "unique",
        quantity: "1",
        category: INV_CATS[0]?.value || "",
        location: INV_LOCS[0]?.value || "",
        description: "",
    };
}

function newConsumableRow() {
    return {
        name: "",
        quantity: "0",
        unit: "",
        packaging: "",
        category: "",
        subcategory: "",
        location: "",
        description: "",
    };
}

function equipmentRowHtml(r, index) {
    const isGroup = r.type === "group";
    const catOptions = optionsHtml(INV_CATS, r.category);
    const locOptions = optionsHtml(INV_LOCS, r.location);
    return `
        <tr data-row="${index}">
            <td><input type="text" data-field="name" value="${esc(r.name)}" placeholder="Név" /></td>
            <td><input type="text" data-field="code" value="${esc(r.code)}" placeholder="Kód" /></td>
            <td>
                <select data-field="type">
                    <option value="unique"${isGroup ? "" : " selected"}>Egyedi</option>
                    <option value="group"${isGroup ? " selected" : ""}>Darabszámos</option>
                </select>
            </td>
            <td><input type="number" data-field="quantity" min="1" step="1" value="${esc(isGroup ? r.quantity : "1")}"${isGroup ? "" : " disabled"} /></td>
            <td><select data-field="category">${catOptions}</select></td>
            <td><select data-field="location">${locOptions}</select></td>
            <td><input type="text" data-field="description" value="${esc(r.description)}" placeholder="Leírás" /></td>
            <td><button type="button" class="btn-secondary btn-xs" data-action="remove">Törlés</button></td>
        </tr>
    `;
}

function consumableRowHtml(r, index) {
    const catOptions = optionsHtml(CONS_CATS, r.category, "-- Nincs --");
    const subOptions = subCategoryOptionsHtml(r.category, r.subcategory);
    const unitOptions = optionsHtml(UNIT_OPTS, r.unit, "-- Válassz --");
    const locOptions = optionsHtml(CONS_LOC_OPTS, r.location, "-- Nincs --");
    return `
        <tr data-row="${index}">
            <td><input type="text" data-field="name" value="${esc(r.name)}" placeholder="Név" /></td>
            <td><input type="number" data-field="quantity" min="0" step="0.01" value="${esc(r.quantity)}" /></td>
            <td><select data-field="unit">${unitOptions}</select></td>
            <td><input type="number" data-field="packaging" min="0" step="0.01" value="${esc(r.packaging)}" placeholder="1" /></td>
            <td><select data-field="category">${catOptions}</select></td>
            <td><select data-field="subcategory">${subOptions}</select></td>
            <td><select data-field="location">${locOptions}</select></td>
            <td><input type="text" data-field="description" value="${esc(r.description)}" placeholder="Leírás" /></td>
            <td><button type="button" class="btn-secondary btn-xs" data-action="remove">Törlés</button></td>
        </tr>
    `;
}

function renderEquipmentTable() {
    if (!el.equipment?.body) return;
    el.equipment.body.innerHTML = state.equipment
        .map((row, index) => equipmentRowHtml(row, index))
        .join("");
}

function renderConsumableTable() {
    if (!el.consumable?.body) return;
    el.consumable.body.innerHTML = state.consumable
        .map((row, index) => consumableRowHtml(row, index))
        .join("");
}

function updateUI(kind) {
    const rows = state[kind];
    const ui = el[kind];
    if (!ui) return;
    let errorCount = 0;
    const messages = [];
    rows.forEach((row, index) => {
        const errs = rowErrors(kind, row);
        if (errs.length > 0) {
            errorCount += 1;
            messages.push(`${index + 1}. sor: ${errs.join("; ")}`);
        }
        const tr = ui.body?.querySelector(`tr[data-row="${index}"]`);
        if (tr) tr.classList.toggle("is-invalid", errs.length > 0);
    });
    if (ui.errors) {
        ui.errors.innerHTML = messages.map((m) => `<p>${esc(m)}</p>`).join("");
    }
    if (ui.count) {
        ui.count.textContent =
            rows.length === 0
                ? "Nincs sor."
                : `${rows.length} sor${errorCount ? ` · ${errorCount} hibás sor` : " · mentésre kész"}`;
    }
    if (ui.save) ui.save.disabled = rows.length === 0 || errorCount > 0;
}

function warn(text) {
    openAlertModal("Figyelem", text, "var(--warning-color)");
}

// --- Duplicate detection ---
// Visszaadja a normalizált nevek Set-jét az adatbázisból (eszközök).
async function fetchExistingEquipmentNames() {
    try {
        const items = await dbGetAllItems();
        return new Set(items.map((i) => norm(i.nev)).filter(Boolean));
    } catch (e) {
        console.warn("Could not fetch existing equipment names:", e);
        return new Set();
    }
}

// Visszaadja a normalizált nevek Set-jét a memóriában lévő fogyóeszközökből.
function getExistingConsumableNames() {
    return new Set(
        (window.consumablesData || []).map((c) => norm(c.name)).filter(Boolean),
    );
}

// Ellenőrzi a duplikátumokat a beillesztendő sorokban.
// Visszaadja a duplikált nevek listát (amelyek már a listában vagy az adatbázisban vannak).
async function checkDuplicates(kind, newRows) {
    const existingInList = new Set(
        state[kind].map((r) => norm(r.name)).filter(Boolean),
    );
    let existingInDb = new Set();
    if (kind === "equipment") {
        existingInDb = await fetchExistingEquipmentNames();
    } else {
        existingInDb = getExistingConsumableNames();
    }

    return findDuplicates(newRows, existingInList, existingInDb);
}

function renderTable(kind) {
    if (kind === "equipment") renderEquipmentTable();
    else renderConsumableTable();
}

async function appendPastedRows(kind, mapRow) {
    const lines = readPasteLines(el[kind]?.paste?.value);
    if (lines.length === 0) {
        warn("Illessz be legalább egy sort.");
        return;
    }
    const room = MAX_ROWS - state[kind].length;
    if (room <= 0) {
        warn(`Legfeljebb ${MAX_ROWS} sor vehető fel egyszerre.`);
        return;
    }
    const newRows = lines.slice(0, room).map(mapRow);

    // Duplikátum-ellenőrzés
    const duplicates = await checkDuplicates(kind, newRows);
    if (duplicates.length > 0) {
        const msg =
            `A következő tételek duplikáltak és nem lettek hozzáadva:\n` +
            duplicates.map((d) => `• ${d}`).join("\n") +
            `\n\nA többi tétel hozzáadva.`;
        warn(msg);
    }

    // Csak a nem duplikált sorokat adjuk hozzá
    const existingNames = new Set(
        state[kind].map((r) => norm(r.name)).filter(Boolean),
    );
    const uniqueRows = filterUniqueRows(newRows, existingNames);

    state[kind].push(...uniqueRows);
    if (el[kind]?.paste) el[kind].paste.value = "";
    renderTable(kind);
    updateUI(kind);
    saveDraft();
    if (lines.length > room) {
        warn(
            `Csak az első ${room} sor került be (legfeljebb ${MAX_ROWS} sor).`,
        );
    }
}

async function parseEquipmentPaste() {
    await appendPastedRows("equipment", parseEquipmentRow);
}

async function parseConsumablePaste() {
    await appendPastedRows("consumable", parseConsumableRow);
}

async function submitBulk(kind, url, items, refresh, successText) {
    const btn = el[kind]?.save;
    if (!btn) return;
    const original = btn.innerHTML;
    btn.innerHTML = '<i class="ph ph-spinner ph-spin"></i> Mentés...';
    btn.disabled = true;
    try {
        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ items }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || "Hiba a mentés során.");
        }
        state[kind] = [];
        clearDraft();
        refresh();
        openAlertModal(
            "Siker!",
            `${data.count ?? items.length} ${successText}`,
            "var(--success-color)",
        );
    } catch (err) {
        console.error("Bulk save error:", err);
        // Scroll to and highlight the failing row if error message contains row number
        // API message: "Hiba a 1. sornél (\"Név\"): ..." or "Hiba a 1. sornál..."
        const match = err.message?.match(/a (\d+)\. sorn[áé]l/);
        if (match) {
            const rowIndex = parseInt(match[1], 10) - 1;
            const tr = el[kind]?.body?.querySelector(
                `tr[data-row="${rowIndex}"]`,
            );
            if (tr) {
                tr.classList.add("is-invalid");
                tr.scrollIntoView({ behavior: "smooth", block: "center" });
            }
        }
        openAlertModal(
            "Hiba",
            err.message || "Hiba a mentés során.",
            "var(--danger-color)",
        );
    } finally {
        btn.innerHTML = original;
        renderTable(kind);
        updateUI(kind);
    }
}

async function saveEquipment() {
    const rows = state.equipment;
    if (rows.length === 0 || rows.some((r) => equipmentErrors(r).length > 0)) {
        updateUI("equipment");
        return;
    }
    const items = rows.map((r) => ({
        name: String(r.name || "").trim(),
        code: String(r.code || "").trim(),
        type: r.type === "group" ? "group" : "unique",
        quantity: r.type === "group" ? Number(toNumberText(r.quantity)) : 1,
        category:
            resolveOption(r.category, INV_CATS) ||
            String(r.category || "").trim(),
        location:
            resolveOption(r.location, INV_LOCS) ||
            String(r.location || "").trim(),
        description: String(r.description || "").trim(),
    }));
    await submitBulk(
        "equipment",
        "/api/equipment/bulk",
        items,
        renderItems,
        "eszköz hozzáadva.",
    );
}

async function saveConsumable() {
    const rows = state.consumable;
    if (rows.length === 0 || rows.some((r) => consumableErrors(r).length > 0)) {
        updateUI("consumable");
        return;
    }
    const items = rows.map((r) => {
        const packagingText = String(r.packaging ?? "").trim();
        const locationRaw = String(r.location || "").trim();
        return {
            name: String(r.name || "").trim(),
            quantity: Number(toNumberText(r.quantity)),
            unit: r.unit,
            packaging:
                packagingText === "" ? null : Number(toNumberText(r.packaging)),
            category: r.category || null,
            subcategory: r.subcategory || null,
            location:
                resolveOption(locationRaw, CONS_LOC_OPTS) ||
                locationRaw ||
                null,
            description: String(r.description || "").trim() || null,
        };
    });
    await submitBulk(
        "consumable",
        "/api/consumables/bulk",
        items,
        loadConsumables,
        "fogyóeszköz hozzáadva.",
    );
}

function setActiveKind(kind) {
    el.tabs?.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.kind === kind);
    });
    document
        .getElementById("bulkAddEquipmentPanel")
        ?.classList.toggle("is-hidden", kind !== "equipment");
    document
        .getElementById("bulkAddConsumablePanel")
        ?.classList.toggle("is-hidden", kind !== "consumable");
}

function bindTableEvents(kind) {
    const ui = el[kind];
    const body = ui?.body;
    if (!body) return;
    body.addEventListener("input", (e) => {
        const target = e.target;
        const field = target?.dataset?.field;
        if (!field) return;
        const tr = target.closest("tr[data-row]");
        if (!tr) return;
        const row = state[kind][Number(tr.dataset.row)];
        if (!row) return;
        row[field] = target.value;
        updateUI(kind);
    });
    body.addEventListener("change", (e) => {
        const target = e.target;
        const field = target?.dataset?.field;
        if (!field || target.tagName !== "SELECT") return;
        const tr = target.closest("tr[data-row]");
        if (!tr) return;
        const row = state[kind][Number(tr.dataset.row)];
        if (!row) return;
        row[field] = target.value;
        if (kind === "equipment" && field === "type") {
            const qty = tr.querySelector('input[data-field="quantity"]');
            const isGroup = row.type === "group";
            if (qty) {
                qty.disabled = !isGroup;
                if (!isGroup) {
                    row.quantity = "1";
                    qty.value = "1";
                }
            }
        }
        if (kind === "consumable" && field === "category") {
            row.subcategory = "";
            const subSelect = tr.querySelector(
                'select[data-field="subcategory"]',
            );
            if (subSelect) {
                subSelect.innerHTML = subCategoryOptionsHtml(row.category, "");
            }
        }
        updateUI(kind);
    });
    body.addEventListener("click", (e) => {
        const btn = e.target.closest?.('button[data-action="remove"]');
        if (!btn) return;
        const tr = btn.closest("tr[data-row]");
        if (!tr) return;
        state[kind].splice(Number(tr.dataset.row), 1);
        renderTable(kind);
        updateUI(kind);
        saveDraft();
    });
}

function addManualRow(kind) {
    const rows = state[kind];
    if (rows.length >= MAX_ROWS) {
        warn(`Legfeljebb ${MAX_ROWS} sor vehető fel egyszerre.`);
        return;
    }
    rows.push(kind === "equipment" ? newEquipmentRow() : newConsumableRow());
    renderTable(kind);
    updateUI(kind);
    saveDraft();
}

function doClearAllRows(kind) {
    if (!state[kind] || state[kind].length === 0) return;
    state[kind] = [];
    if (kind === "equipment") {
        renderEquipmentTable();
    } else {
        renderConsumableTable();
    }
    updateUI(kind);
    saveDraft();
}

function clearAllRows(kind) {
    if (state[kind].length === 0) return;
    openConfirmModal(
        "Mindent törölni?",
        `Biztosan törölni szeretnéd az összes <strong>${kind === "equipment" ? "eszközt" : "fogyóeszközt"}</strong> a listából?`,
        "bulk_add_clear_all",
        { kind },
        "var(--danger-color)",
        "Törlés",
    );
}

function initBulkAdd() {
    if (initialized) return;
    initialized = true;

    loadDraft();

    el.tabs = document.getElementById("bulkAddTabs");
    el.equipment = {
        paste: document.getElementById("bulkAddEquipmentPaste"),
        parse: document.getElementById("bulkAddEquipmentParse"),
        add: document.getElementById("bulkAddEquipmentAdd"),
        clear: document.getElementById("bulkAddEquipmentClear"),
        body: document.getElementById("bulkAddEquipmentBody"),
        errors: document.getElementById("bulkAddEquipmentErrors"),
        count: document.getElementById("bulkAddEquipmentCount"),
        save: document.getElementById("bulkAddEquipmentSave"),
    };
    el.consumable = {
        paste: document.getElementById("bulkAddConsumablePaste"),
        parse: document.getElementById("bulkAddConsumableParse"),
        add: document.getElementById("bulkAddConsumableAdd"),
        clear: document.getElementById("bulkAddConsumableClear"),
        body: document.getElementById("bulkAddConsumableBody"),
        errors: document.getElementById("bulkAddConsumableErrors"),
        count: document.getElementById("bulkAddConsumableCount"),
        save: document.getElementById("bulkAddConsumableSave"),
    };
    if (!el.equipment.body || !el.consumable.body) return;

    el.tabs?.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => setActiveKind(btn.dataset.kind));
    });

    el.equipment.add?.addEventListener("click", () =>
        addManualRow("equipment"),
    );
    el.consumable.add?.addEventListener("click", () =>
        addManualRow("consumable"),
    );
    el.equipment.clear?.addEventListener("click", () =>
        clearAllRows("equipment"),
    );
    el.consumable.clear?.addEventListener("click", () =>
        clearAllRows("consumable"),
    );
    el.equipment.parse?.addEventListener("click", parseEquipmentPaste);
    el.consumable.parse?.addEventListener("click", parseConsumablePaste);
    el.equipment.save?.addEventListener("click", saveEquipment);
    el.consumable.save?.addEventListener("click", saveConsumable);

    bindTableEvents("equipment");
    bindTableEvents("consumable");

    renderEquipmentTable();
    renderConsumableTable();
    updateUI("equipment");
    updateUI("consumable");

    // A megerősítő modálból hívható (js/ui.js).
    window.clearBulkAddRows = doClearAllRows;
}

export { initBulkAdd, setActiveKind };
