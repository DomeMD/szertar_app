// Unit tests for js/bulk-add-core.js and api/_lib/team.js
// Run with: bun test tests/bulk-add.test.js

import { describe, it, expect } from "bun:test";
import {
    norm,
    toNumberText,
    splitLine,
    readPasteLines,
    equipmentErrors,
    consumableErrors,
    parseEquipmentRow,
    parseConsumableRow,
    checkDuplicates,
    filterUniqueRows,
} from "../js/bulk-add-core.js";
import {
    ALLOWED_TEAM_SCOPE,
    hasTeamAccess,
} from "../api/_lib/team.js";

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
        expect(consumableErrors(row)).toContain("az alkategória nem ismert a kategóriához");
    });
});

describe("parseEquipmentRow()", () => {
    it("maps labels to stored values", () => {
        const row = parseEquipmentRow("Sátor;SAT-1;darabszámos;5;Sátor;1. árkád;Nagy sátor");
        expect(row).toEqual({
            name: "Sátor",
            code: "SAT-1",
            type: "group",
            quantity: "5",
            category: "sator",
            location: "1. arkad",
            description: "Nagy sátor",
        });
    });
    it("defaults to unique item with quantity 1", () => {
        const row = parseEquipmentRow("Kés;KES-1;;3;sator;1. arkad;");
        expect(row.type).toBe("unique");
        expect(row.quantity).toBe("1");
    });
});

describe("parseConsumableRow()", () => {
    it("maps labels to stored values", () => {
        const row = parseConsumableRow("Só;2,5;g;1;Élelmiszer;Konzerv;1. árkád;Konyhasó");
        expect(row).toEqual({
            name: "Só",
            quantity: "2.5",
            unit: "g",
            packaging: "1",
            category: "elelmiszer",
            subcategory: "konzerv",
            location: "1. arkad",
            description: "Konyhasó",
        });
    });
    it("marks unknown subcategory as __INVALID__", () => {
        const row = parseConsumableRow("Só;1;g;;elelmiszer;Ismeretlen;1. arkad;");
        expect(row.subcategory).toBe("__INVALID__");
    });
});

describe("checkDuplicates()", () => {
    const existingInList = new Set(["kés", "sátor"]);
    const existingInDb = new Set(["kés", "hammér"]);

    it("detects duplicate within paste", () => {
        const rows = [{ name: "Kés" }, { name: "KÉS" }];
        const dups = checkDuplicates(rows, existingInList, existingInDb);
        expect(dups).toContain("KÉS (ismétlés a beillesztésben)");
    });

    it("detects name already in current list", () => {
        const rows = [{ name: "Sátor" }];
        const dups = checkDuplicates(rows, existingInList, existingInDb);
        expect(dups).toContain("Sátor (már a listában van)");
    });

    it("detects name already in database", () => {
        const rows = [{ name: "Hammér" }];
        const dups = checkDuplicates(rows, existingInList, existingInDb);
        expect(dups).toContain("Hammér (már létezik a készletben)");
    });

    it("allows new unique name", () => {
        const rows = [{ name: "Új tétel" }];
        const dups = checkDuplicates(rows, existingInList, existingInDb);
        expect(dups).toEqual([]);
    });

    it("ignores empty names", () => {
        const rows = [{ name: "" }, { name: "   " }];
        const dups = checkDuplicates(rows, existingInList, existingInDb);
        expect(dups).toEqual([]);
    });
});

describe("filterUniqueRows()", () => {
    it("keeps only the first occurrence of a name", () => {
        const rows = [{ name: "Kés" }, { name: "KÉS" }, { name: "Új" }];
        const result = filterUniqueRows(rows, new Set(["sátor", "kés"]));
        expect(result).toEqual([{ name: "Új" }]);
    });

    it("keeps rows with empty names", () => {
        const rows = [{ name: "" }, { name: "Új" }];
        const result = filterUniqueRows(rows, new Set());
        expect(result).toEqual([{ name: "" }, { name: "Új" }]);
    });

    it("does not change the given set", () => {
        const existing = new Set();
        filterUniqueRows([{ name: "Kés" }], existing);
        expect(existing.size).toBe(0);
    });
});

describe("hasTeamAccess()", () => {
    it("admin always has access", () => {
        expect(hasTeamAccess("", "admin")).toBe(true);
        expect(hasTeamAccess("other", "admin")).toBe(true);
    });
    it("allows the configured team", () => {
        expect(hasTeamAccess(ALLOWED_TEAM_SCOPE, "manager")).toBe(true);
        expect(hasTeamAccess(ALLOWED_TEAM_SCOPE, "user")).toBe(true);
    });
    it("rejects another team", () => {
        expect(hasTeamAccess("mcssz/999", "manager")).toBe(false);
        expect(hasTeamAccess("", "manager")).toBe(false);
    });
});
