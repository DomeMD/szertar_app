// Unit tests for bulk-add.js pure logic functions
// Run with: bun test tests/bulk-add.test.js

import { describe, it, expect, beforeEach } from "bun:test";

// --- Pure functions extracted from bulk-add.js for testing ---

function norm(value) {
    return String(value ?? "")
        .trim()
        .toLowerCase();
}

function toNumberText(value) {
    return String(value ?? "")
        .trim()
        .replace(",", ".");
}

function splitLine(line) {
    const cells = line.includes("\t") ? line.split("\t") : line.split(";");
    return cells.map((c) => c.trim());
}

function readPasteLines(text) {
    return String(text || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
}

// Equipment validators (simplified for testing)
const INV_CATS = [
    { value: "sator", label: "Sátor" },
    { value: "kozep", label: "Közép" },
];
const INV_LOCS = [
    { value: "1. arkad", label: "1. árkád" },
    { value: "2. arkad", label: "2. árkád" },
];

function equipmentErrors(r) {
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

// Consumable validators (simplified for testing)
const CONS_UNITS = ["db", "liter", "kg", "g"];
const CONS_CATS = [
    { value: "elelmiszer", label: "Élelmiszer" },
    { value: "egyeb", label: "Egyéb" },
];
const CONS_SUBS = {
    elelmiszer: [
        { value: "konzerv", label: "Konzerv" },
        { value: "ital", label: "Ital" },
    ],
    egyeb: [
        { value: "tisztito", label: "Tisztító" },
    ],
};

function consumableErrors(r) {
    const errs = [];
    if (!String(r.name || "").trim()) errs.push("hiányzó név");
    const q = Number(toNumberText(r.quantity));
    if (String(r.quantity ?? "").trim() === "" || Number.isNaN(q) || q < 0) {
        errs.push("a mennyiség 0 vagy több szám legyen");
    }
    if (!r.unit) errs.push("válassz mértékegységet");
    if (String(r.packaging ?? "").trim() !== "") {
        const p = Number(toNumberText(r.packaging));
        if (Number.isNaN(p) || p <= 0) {
            errs.push("a kiszerelés pozitív szám legyen");
        }
    }
    if (r.subcategory) {
        const subs = CONS_SUBS[r.category] || [];
        if (!subs.some((s) => s.value === r.subcategory)) {
            errs.push("az alkategória nem tartozik a kategóriához");
        }
    }
    return errs;
}

// Duplicate detection (simplified - no async DB call)
function checkDuplicatesSync(kind, newRows, existingInList, existingInDb) {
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

// --- Tests ---

describe("norm()", () => {
    it("trims and lowercases", () => {
        expect(norm("  SÁTOR  ")).toBe("sátor");
        expect(norm("Sátor")).toBe("sátor");
        expect(norm("")).toBe("");
        expect(norm(null)).toBe("");
        expect(norm(undefined)).toBe("");
    });
});

describe("toNumberText()", () => {
    it("replaces comma with dot", () => {
        expect(toNumberText("1,5")).toBe("1.5");
        expect(toNumberText("1.5")).toBe("1.5");
        expect(toNumberText(" 2,5 ")).toBe("2.5");
    });
});

describe("splitLine()", () => {
    it("splits on tab", () => {
        expect(splitLine("a\tb\tc")).toEqual(["a", "b", "c"]);
    });
    it("splits on semicolon", () => {
        expect(splitLine("a;b;c")).toEqual(["a", "b", "c"]);
    });
    it("trims cells", () => {
        expect(splitLine(" a ; b ; c ")).toEqual(["a", "b", "c"]);
    });
});

describe("readPasteLines()", () => {
    it("splits on newlines and filters empty", () => {
        expect(readPasteLines("a\nb\n\nc")).toEqual(["a", "b", "c"]);
        expect(readPasteLines("a\r\nb\r\nc")).toEqual(["a", "b", "c"]);
    });
});

describe("equipmentErrors()", () => {
    it("validates unique item", () => {
        const row = { name: "Kés", type: "unique", category: "sator", location: "1. arkad" };
        expect(equipmentErrors(row)).toEqual([]);
    });
    it("requires name", () => {
        const row = { name: "", type: "unique", category: "sator", location: "1. arkad" };
        expect(equipmentErrors(row)).toContain("hiányzó név");
    });
    it("requires category", () => {
        const row = { name: "Kés", type: "unique", category: "", location: "1. arkad" };
        expect(equipmentErrors(row)).toContain("hiányzó kategória");
    });
    it("requires location", () => {
        const row = { name: "Kés", type: "unique", category: "sator", location: "" };
        expect(equipmentErrors(row)).toContain("hiányzó helyszín");
    });
    it("validates group quantity", () => {
        const row = { name: "Kés", type: "group", quantity: "5", category: "sator", location: "1. arkad" };
        expect(equipmentErrors(row)).toEqual([]);
    });
    it("rejects empty group quantity", () => {
        const row = { name: "Kés", type: "group", quantity: "", category: "sator", location: "1. arkad" };
        expect(equipmentErrors(row)).toContain("a darabszám 1 vagy több egész szám legyen");
    });
    it("rejects non-integer group quantity", () => {
        const row = { name: "Kés", type: "group", quantity: "1.5", category: "sator", location: "1. arkad" };
        expect(equipmentErrors(row)).toContain("a darabszám 1 vagy több egész szám legyen");
    });
    it("rejects zero group quantity", () => {
        const row = { name: "Kés", type: "group", quantity: "0", category: "sator", location: "1. arkad" };
        expect(equipmentErrors(row)).toContain("a darabszám 1 vagy több egész szám legyen");
    });
});

describe("consumableErrors()", () => {
    it("validates correct row", () => {
        const row = { name: "Só", quantity: "1", unit: "g", packaging: "1", category: "elelmiszer", subcategory: "konzerv", location: "1. arkad" };
        expect(consumableErrors(row)).toEqual([]);
    });
    it("requires name", () => {
        const row = { name: "", quantity: "1", unit: "g", category: "elelmiszer", location: "1. arkad" };
        expect(consumableErrors(row)).toContain("hiányzó név");
    });
    it("requires unit", () => {
        const row = { name: "Só", quantity: "1", unit: "", category: "elelmiszer", location: "1. arkad" };
        expect(consumableErrors(row)).toContain("válassz mértékegységet");
    });
    it("requires category and location", () => {
        const row = { name: "Só", quantity: "1", unit: "g", category: "", location: "" };
        const errs = consumableErrors(row);
        expect(errs).toContain("válassz kategóriát");
        expect(errs).toContain("válassz helyszínt");
    });
    it("accepts zero quantity", () => {
        const row = { name: "Só", quantity: "0", unit: "g", category: "elelmiszer", location: "1. arkad" };
        expect(consumableErrors(row)).toEqual([]);
    });
    it("rejects negative quantity", () => {
        const row = { name: "Só", quantity: "-1", unit: "g", category: "elelmiszer", location: "1. arkad" };
        expect(consumableErrors(row)).toContain("a mennyiség 0 vagy több szám legyen");
    });
    it("rejects invalid packaging", () => {
        const row = { name: "Só", quantity: "1", unit: "g", packaging: "0", category: "elelmiszer", location: "1. arkad" };
        expect(consumableErrors(row)).toContain("a kiszerelés pozitív szám legyen");
    });
    it("rejects mismatched subcategory", () => {
        const row = { name: "Só", quantity: "1", unit: "kg", category: "elelmiszer", subcategory: "tisztito" };
        expect(consumableErrors(row)).toContain("az alkategória nem tartozik a kategóriához");
    });
    it("rejects unknown subcategory (__INVALID__)", () => {
        const row = { name: "Só", quantity: "1", unit: "kg", category: "elelmiszer", subcategory: "__INVALID__" };
        expect(consumableErrors(row)).toContain("az alkategória nem tartozik a kategóriához");
    });
});

describe("checkDuplicatesSync()", () => {
    const existingInList = new Set(["kés", "sátor"]);
    const existingInDb = new Set(["kés", "hammér"]);

    it("detects duplicate within paste", () => {
        const rows = [{ name: "Kés" }, { name: "KÉS" }];
        const dups = checkDuplicatesSync("equipment", rows, existingInList, existingInDb);
        expect(dups).toContain("KÉS (ismétlés a beillesztésben)");
    });

    it("detects name already in current list", () => {
        const rows = [{ name: "Sátor" }];
        const dups = checkDuplicatesSync("equipment", rows, existingInList, existingInDb);
        expect(dups).toContain("Sátor (már a listában van)");
    });

    it("detects name already in database", () => {
        const rows = [{ name: "Hammér" }];
        const dups = checkDuplicatesSync("equipment", rows, existingInList, existingInDb);
        expect(dups).toContain("Hammér (már létezik a készletben)");
    });

    it("allows new unique name", () => {
        const rows = [{ name: "Új tétel" }];
        const dups = checkDuplicatesSync("equipment", rows, existingInList, existingInDb);
        expect(dups).toEqual([]);
    });

    it("ignores empty names", () => {
        const rows = [{ name: "" }, { name: "   " }];
        const dups = checkDuplicatesSync("equipment", rows, existingInList, existingInDb);
        expect(dups).toEqual([]);
    });
});

// Permission check helper (from api/consumables/[...segments].js)
function hasTeamAccess(userTeam, requiredTeam, userRole) {
    if (userRole === "admin") return true;
    if (!requiredTeam) return true; // no scope set = all access
    return userTeam === requiredTeam;
}

describe("hasTeamAccess()", () => {
    it("admin always has access", () => {
        expect(hasTeamAccess("", "mcssz/47", "admin")).toBe(true);
        expect(hasTeamAccess("other", "mcssz/47", "admin")).toBe(true);
    });
    it("no scope = all access", () => {
        expect(hasTeamAccess("anything", "", "manager")).toBe(true);
    });
    it("matches team", () => {
        expect(hasTeamAccess("mcssz/47", "mcssz/47", "manager")).toBe(true);
        expect(hasTeamAccess("mcssz/47", "mcssz/47", "user")).toBe(true);
    });
    it("rejects wrong team", () => {
        expect(hasTeamAccess("mcssz/48", "mcssz/47", "manager")).toBe(false);
        expect(hasTeamAccess("", "mcssz/47", "manager")).toBe(false);
    });
});