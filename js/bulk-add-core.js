// Az Adatfelvitel (tömeges felvitel) tiszta segédfüggvényei.
//
// Ez a modul nem nyúl a DOM-hoz és a localStorage-hoz, ezért a Bun
// egységtesztekben közvetlenül importálható.

import { APP_CONFIG, CONSUMABLE_LOCATIONS } from "./config.js";

export const INV_LOCS = APP_CONFIG.inventory.locations;
export const INV_CATS = APP_CONFIG.inventory.categories;
const CONS_UNITS = APP_CONFIG.consumables.units;
export const CONS_CATS = APP_CONFIG.consumables.categories;
const CONS_SUBS = APP_CONFIG.consumables.subcategories;

const CONS_LOCS = CONSUMABLE_LOCATIONS;
const LOCATION_LABELS = Object.fromEntries(
    INV_LOCS.map((l) => [l.value, l.label]),
);

function formatLocation(loc) {
    if (!loc) return "";
    return LOCATION_LABELS[loc] || loc;
}

export const CONS_LOC_OPTS = CONS_LOCS.map((l) => ({
    value: l,
    label: formatLocation(l),
}));
export const UNIT_OPTS = CONS_UNITS.map((u) => ({ value: u, label: u }));

export function esc(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

export function norm(value) {
    return String(value ?? "")
        .trim()
        .toLowerCase();
}

export function toNumberText(value) {
    return String(value ?? "")
        .trim()
        .replace(",", ".");
}

// A beillesztett érték lehet tárolt érték (pl. "sator") vagy felirat
// (pl. "Sátor"); mindkettőt a tárolt értékre képezzük le.
export function resolveOption(input, options) {
    const t = norm(input);
    if (!t) return "";
    const found = options.find(
        (o) => norm(o.value) === t || norm(o.label) === t,
    );
    return found ? found.value : "";
}

export function subcategoriesOf(category) {
    return CONS_SUBS[category] || [];
}

export function splitLine(line) {
    const cells = line.includes("\t") ? line.split("\t") : line.split(";");
    return cells.map((c) => c.trim());
}

export function readPasteLines(text) {
    return String(text || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
}

export function equipmentErrors(r) {
    const errs = [];
    if (!String(r.name || "").trim()) errs.push("hiányzó név");
    if (r.type === "group") {
        const q = Number(toNumberText(r.quantity));
        if (
            String(r.quantity ?? "").trim() === "" ||
            !Number.isInteger(q) ||
            q < 1
        ) {
            errs.push("a darabszám 1 vagy több egész szám legyen");
        }
    }
    if (!String(r.category || "").trim()) errs.push("hiányzó kategória");
    if (!String(r.location || "").trim()) errs.push("hiányzó helyszín");
    return errs;
}

export function consumableErrors(r) {
    const errs = [];
    if (!String(r.name || "").trim()) errs.push("hiányzó név");
    const q = Number(toNumberText(r.quantity));
    if (String(r.quantity ?? "").trim() === "" || Number.isNaN(q) || q < 0) {
        errs.push("a mennyiség 0 vagy több szám legyen");
    }
    if (!r.unit) errs.push("válassz mértékegységet");
    if (!r.category) errs.push("válassz kategóriát");
    if (!r.location) errs.push("válassz helyszínt");
    if (String(r.packaging ?? "").trim() !== "") {
        const p = Number(toNumberText(r.packaging));
        if (Number.isNaN(p) || p <= 0) {
            errs.push("a kiszerelés pozitív szám legyen");
        }
    }
    if (r.subcategory === "__INVALID__") {
        errs.push("az alkategória nem ismert a kategóriához");
    } else if (r.subcategory) {
        const subs = subcategoriesOf(r.category);
        if (!subs.some((s) => s.value === r.subcategory)) {
            errs.push("az alkategória nem tartozik a kategóriához");
        }
    }
    return errs;
}

export function rowErrors(kind, row) {
    return kind === "equipment" ? equipmentErrors(row) : consumableErrors(row);
}

export function parseEquipmentRow(line) {
    const c = splitLine(line);
    const typeRaw = norm(c[2]);
    const isGroup = ["group", "darabszámos", "darab", "db"].includes(typeRaw);
    const categoryRaw = c[4] || "";
    const locationRaw = c[5] || "";
    return {
        name: c[0] || "",
        code: c[1] || "",
        type: isGroup ? "group" : "unique",
        quantity: isGroup ? toNumberText(c[3]) || "1" : "1",
        category: resolveOption(categoryRaw, INV_CATS) || categoryRaw,
        location: resolveOption(locationRaw, INV_LOCS) || locationRaw,
        description: c[6] || "",
    };
}

export function parseConsumableRow(line) {
    const c = splitLine(line);
    const category = resolveOption(c[4], CONS_CATS);
    const rawSubcategory = c[5] || "";
    const resolvedSubcategory = resolveOption(
        rawSubcategory,
        subcategoriesOf(category),
    );
    // Ha volt bemenet de nem ismert -> hiba jelzéshez őrizzük meg az eredetit
    const subcategory =
        resolvedSubcategory || (rawSubcategory ? "__INVALID__" : "");
    const unit = resolveOption(c[2], UNIT_OPTS);
    const locationRaw = c[6] || "";
    return {
        name: c[0] || "",
        quantity: toNumberText(c[1]) || "0",
        unit,
        packaging: toNumberText(c[3]),
        category,
        subcategory,
        location: resolveOption(locationRaw, CONS_LOC_OPTS) || locationRaw,
        description: c[7] || "",
    };
}

// Duplikátumok a beillesztendő sorokban: ismétlés a beillesztésben, már a
// listában lévő vagy már a készletben lévő név.
export function checkDuplicates(newRows, existingInList, existingInDb) {
    const duplicates = [];
    const seenInPaste = new Set();
    for (const row of newRows) {
        const n = norm(row.name);
        if (!n) continue;
        if (seenInPaste.has(n)) {
            duplicates.push(`${row.name} (ismétlés a beillesztésben)`);
        } else if (existingInList.has(n)) {
            duplicates.push(`${row.name} (már a listában van)`);
        } else if (existingInDb.has(n)) {
            duplicates.push(`${row.name} (már létezik a készletben)`);
        }
        seenInPaste.add(n);
    }
    return duplicates;
}

// Csak a nem duplikált sorokat adja vissza. Az üres nevű sorok maradnak
// (azokat a validáció jelzi).
export function filterUniqueRows(newRows, existingNames) {
    const seen = new Set(existingNames);
    const uniqueRows = [];
    for (const row of newRows) {
        const n = norm(row.name);
        if (!n) {
            uniqueRows.push(row);
            continue;
        }
        if (seen.has(n)) continue;
        seen.add(n);
        uniqueRows.push(row);
    }
    return uniqueRows;
}
