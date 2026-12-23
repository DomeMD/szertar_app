import { APP_CONFIG, CONSUMABLE_LOCATIONS } from "./config.js";
import {
    openAlertModal,
    formatLocation,
    openConfirmModal,
    appModal,
    modalTitle,
    modalDynamicFields,
    setModalState,
    resetModalButtons,
} from "./ui.js";

// --- CONSUMABLES LOGIC ---
let consumablesData = [];
let consumablesError = "";
let consCurrentLocation = "All";
let consGrouped = true; // group by category by default

const CONS_UNITS = APP_CONFIG.consumables.units;
const CONS_CATEGORIES = APP_CONFIG.consumables.categories;
const CONS_LOCATIONS = CONSUMABLE_LOCATIONS;

// Amelyik kategóriánál üres a lista, ott a modal csak "Nincs" opciót mutat.
const CONS_SUBCATEGORIES = APP_CONFIG.consumables.subcategories;

function getCategoryLabel(val) {
    const found = CONS_CATEGORIES.find((c) => c.value === val);
    return found ? found.label : val || "Egyéb";
}

// Kezelő gombok (kiadás / +/- / szerkesztés / törlés) csak menedzsernek és
// adminnak; a sima felhasználó csak a listát és a szűrőket látja.
function canManageConsumables() {
    return window.userRole === "manager" || window.userRole === "admin";
}

function getSubcategories(category) {
    return CONS_SUBCATEGORIES[category] || [];
}

function getSubcategoryLabel(category, value) {
    if (!value) return "";
    const found = getSubcategories(category).find((s) => s.value === value);
    return found ? found.label : value;
}

// "Élelmiszer › Konzerv" – kategória + alkategória egy címkében
function getCategoryPath(c) {
    const parts = [];
    if (c.category) parts.push(getCategoryLabel(c.category));
    if (c.subcategory)
        parts.push(getSubcategoryLabel(c.category, c.subcategory));
    return parts.join(" › ");
}

// Kiszerelés: üres / null / 0 → 1-nek számít
function getPackaging(c) {
    const p = parseFloat(c?.packaging);
    return !p || p <= 0 ? 1 : p;
}

function formatQty(v) {
    const n = parseFloat(v) || 0;
    return n % 1 === 0 ? parseInt(n) : n;
}

// Összes mennyiség = mennyiség × kiszerelés
function getTotalAmount(c) {
    return (parseFloat(c?.quantity) || 0) * getPackaging(c);
}

// Ezeknél az egységnél a kiszerelés gramm / egység (pl. 450 g/üveg), ezért az összmennyiség grammban jelenik meg
const CONS_GRAM_UNITS = ["üveg", "konzerv", "csomag"];

function isGramUnit(unit) {
    return CONS_GRAM_UNITS.includes((unit || "").trim().toLowerCase());
}

// A kiszámolt összmennyiség (mennyiség × kiszerelés) mértékegysége
function getAmountUnit(c) {
    return isGramUnit(c.unit) && getPackaging(c) !== 1 ? "g" : c.unit || "";
}

// A mennyiség a kiszerelések darabszáma. Ha a kiszerelés ugyanabban az egységben van
// megadva, mint a mennyiség (pl. 4000 g-os pakk, egység: g), akkor a darabszám mellé
// nem írjuk ki az egységet: "1 × 4000 g" és nem "1 g × 4000 g".
function getQtyUnitLabel(c) {
    const unit = c.unit || "";
    if (getPackaging(c) === 1) return unit;
    return getAmountUnit(c).trim().toLowerCase() === unit.trim().toLowerCase()
        ? ""
        : unit;
}

// Darabszám felirata: "1" (kiszerelés esetén) vagy "1 g"
function getQtyLabel(c) {
    const unitLabel = getQtyUnitLabel(c);
    return `${formatQty(c.quantity)}${unitLabel ? ` ${unitLabel}` : ""}`;
}

// Kiszerelés bontása: "1 × 4000 g" (üres, ha nincs kiszerelés)
function buildPackBreakdown(c) {
    const packaging = getPackaging(c);
    if (packaging === 1) return "";
    const amountUnit = getAmountUnit(c);
    return `${getQtyLabel(c)} × ${formatQty(packaging)}${amountUnit ? ` ${amountUnit}` : ""}`;
}

// Összevont lista sora: "× 4000 g = 4000 g"
function buildAmountDetail(c) {
    const packaging = getPackaging(c);
    if (packaging === 1) return "";
    const amountUnit = getAmountUnit(c);
    const suffix = amountUnit ? ` ${amountUnit}` : "";
    return `× ${formatQty(packaging)}${suffix} = ${formatQty(getTotalAmount(c))}${suffix}`;
}

// Kártya fejléc: "1 × 4000 g" kiszerelésnél, egyébként "1 g"
function getStockLabel(c) {
    return buildPackBreakdown(c) || getQtyLabel(c);
}

// Kiadás beviteli mező felirata: a beírt szám a kiszerelések száma, ezért
// kiszerelésnél a kiszerelés méretét mutatjuk ("× 4000 g"), egyébként az egységet.
function getIssueUnitLabel(c) {
    const packaging = getPackaging(c);
    if (packaging === 1) return c.unit || "";
    const amountUnit = getAmountUnit(c);
    return `× ${formatQty(packaging)}${amountUnit ? ` ${amountUnit}` : ""}`;
}

// Nagy badge tartalma: összes mennyiség + (darabszám × kiszerelés) bontás
function buildTotalBadge(c) {
    const detail = buildPackBreakdown(c);
    return `${formatQty(getTotalAmount(c))} ${getAmountUnit(c)}${detail ? `<small>${detail}</small>` : ""}`;
}

// Ugyanaz a tétel (név + mértékegység) egy csoportba kerül, akárhány kiszereléssel
function mergeConsumables(items) {
    const map = new Map();
    items.forEach((c) => {
        const key = `${(c.name || "").trim().toLowerCase().replace(/\s+/g, " ")}|${(c.unit || "").trim().toLowerCase()}`;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(c);
    });
    return [...map.values()];
}

// Egy csoport összes mennyisége (a tagok mennyiség × kiszerelés összege)
function getGroupTotal(members) {
    return members.reduce((sum, m) => sum + getTotalAmount(m), 0);
}

// Build unit selector HTML (for modals)
function buildUnitSelector(selectedUnit) {
    const isCustom = selectedUnit && !CONS_UNITS.includes(selectedUnit);
    return `
        <div class="location-grid unit-grid" id="consUnitGrid">
            ${CONS_UNITS.map((u) => `<div class="loc-card${selectedUnit === u ? " selected" : ""}" data-val="${u}">${u}</div>`).join("")}
            <div class="loc-card${isCustom ? " selected" : ""}" data-val="custom">Egyéb...</div>
        </div>
        <input type="text" id="consUnit" value="${isCustom ? selectedUnit : selectedUnit || ""}"
               class="sub-field ${isCustom ? "" : "is-hidden"}"
               placeholder="Egyéb mértékegység..." required />
    `;
}

// Build location card picker HTML (for modals)
function buildLocationPicker(selectedLoc) {
    const isCustom = selectedLoc && !CONS_LOCATIONS.includes(selectedLoc);

    return `
        <div class="location-grid" id="consLocationGrid">
            ${CONS_LOCATIONS.map((l) => `<div class="loc-card${selectedLoc === l ? " selected" : ""}" data-val="${l}">${formatLocation(l)}</div>`).join("")}
            <div class="loc-card${isCustom ? " selected" : ""}" data-val="custom">Egyéb...</div>
        </div>
        <input type="text" id="consLocation" value="${isCustom ? selectedLoc : selectedLoc || ""}"
               class="sub-field ${isCustom ? "" : "is-hidden"}"
               placeholder="Egyéb helyszín..." />
    `;
}

// Build category selector HTML (for modals)
function buildCategorySelector(selectedCat) {
    return `
        <select id="consCategory" class="status-filter field-block">
            <option value="">-- Nincs --</option>
            ${CONS_CATEGORIES.map((c) => `<option value="${c.value}"${selectedCat === c.value ? " selected" : ""}>${c.label}</option>`).join("")}
        </select>
    `;
}

// Build subcategory selector HTML (for modals)
function buildSubcategorySelector(category, selectedSub) {
    const subs = getSubcategories(category);
    const known = subs.some((s) => s.value === selectedSub);
    return `
        <select id="consSubcategory" class="status-filter field-block">
            <option value="">-- Nincs --</option>
            ${subs.map((s) => `<option value="${s.value}"${known && selectedSub === s.value ? " selected" : ""}>${s.label}</option>`).join("")}
            ${selectedSub && !known ? `<option value="${selectedSub}" selected>${selectedSub}</option>` : ""}
        </select>
        ${subs.length === 0 ? `<p class="field-hint">Ehhez a kategóriához még nincs alkategória.</p>` : ""}
    `;
}

// Hook up subcategory select: kategóriaváltáskor újratölti az alkategória-listát
function setupConsSubcategory() {
    const catSelect = document.getElementById("consCategory");
    const wrap = document.getElementById("consSubcatWrap");
    if (!catSelect || !wrap) return;
    catSelect.addEventListener("change", () => {
        wrap.innerHTML = buildSubcategorySelector(catSelect.value, "");
    });
}

// Hook up unit card picker logic after modal renders
function setupConsUnitCards() {
    const grid = document.getElementById("consUnitGrid");
    const input = document.getElementById("consUnit");
    if (!grid || !input) return;
    grid.querySelectorAll(".loc-card").forEach((card) => {
        card.addEventListener("click", () => {
            grid.querySelectorAll(".loc-card").forEach((c) =>
                c.classList.remove("selected"),
            );
            card.classList.add("selected");
            if (card.dataset.val === "custom") {
                input.classList.remove("is-hidden");
                input.value = "";
                input.focus();
            } else {
                input.classList.add("is-hidden");
                input.value = card.dataset.val;
            }
        });
    });
}

function setupConsLocationCards() {
    const grid = document.getElementById("consLocationGrid");
    const input = document.getElementById("consLocation");
    if (!grid || !input) return;
    grid.querySelectorAll(".loc-card").forEach((card) => {
        card.addEventListener("click", () => {
            grid.querySelectorAll(".loc-card").forEach((c) =>
                c.classList.remove("selected"),
            );
            card.classList.add("selected");
            if (card.dataset.val === "custom") {
                input.classList.remove("is-hidden");
                input.value = "";
                input.focus();
            } else {
                input.classList.add("is-hidden");
                input.value = card.dataset.val;
            }
        });
    });
}

// Location tabs for consumables view
function renderConsLocationTabs() {
    const container = document.getElementById("consLocationTabs");
    if (!container) return;
    const locs = [
        "All",
        ...new Set([
            ...CONS_LOCATIONS,
            ...consumablesData.map((c) => c.location).filter(Boolean),
        ]),
    ];
    if (!locs.includes(consCurrentLocation)) consCurrentLocation = "All";
    container.innerHTML = "";

    locs.forEach((loc) => {
        const btn = document.createElement("button");
        btn.className = `tab-btn${loc === consCurrentLocation ? " active" : ""}`;
        btn.textContent = loc === "All" ? "Összes" : formatLocation(loc);
        btn.onclick = () => {
            consCurrentLocation = loc;
            renderConsumables();
        };
        container.appendChild(btn);
    });
}

function updateConsToggleBtn() {
    const btn = document.getElementById("consToggleAllBtn");
    const text = document.getElementById("consToggleAllText");
    const list = document.getElementById("consumablesList");
    if (!btn || !text || !list) return;
    const all = list.querySelectorAll(".group-content");
    const open = list.querySelectorAll(".group-content.expanded");
    const icon = btn.querySelector("i");
    if (all.length === 0) return;
    const shouldOpen = open.length <= all.length / 2;
    text.textContent = shouldOpen ? "Összes kinyitása" : "Összes bezárása";
    if (icon)
        icon.className = shouldOpen
            ? "ph ph-arrows-out-line-vertical"
            : "ph ph-arrows-in-line-vertical";
}

// --- CSV EXPORT ---
// A lista minden bejelentkezett felhasználónak jár, ezért az export gombot
// mindenki látja (nincs szerepkör-ellenőrzés). A fájl a képernyőn beállított
// szűrést követi.
const CONS_CSV_COLUMNS = [
    "Név",
    "Kategória",
    "Alkategória",
    "Mennyiség",
    "Mértékegység",
    "Kiszerelés",
    "Helyszín",
    "Megjegyzés",
    "Utolsó módosítás",
];

function updateConsExportBtn() {
    const btn = document.getElementById("consExportBtn");
    if (btn) btn.disabled = consumablesData.length === 0;
}

// Egy cella: pontosvessző, idézőjel vagy sortörés esetén idézőjelbe kerül.
function csvCell(value) {
    const text = value == null ? "" : String(value);
    return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatCsvDate(value) {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function exportConsumablesCsv() {
    const merged = sortConsumableGroups(
        getFilteredConsumableGroups(),
        "name_asc",
    );
    if (merged.length === 0) {
        alert("Nincs exportálható fogyóeszköz a jelenlegi szűréssel.");
        return;
    }

    const lines = [CONS_CSV_COLUMNS.join(";")];
    merged.forEach((members) => {
        const first = members[0];
        const packaging = members
            .map((m) =>
                getPackaging(m) === 1
                    ? ""
                    : `${formatQty(getPackaging(m))} ${getAmountUnit(m)}`.trim(),
            )
            .filter(Boolean)
            .join(" + ");
        const locations = [
            ...new Set(
                members.map((m) => formatLocation(m.location)).filter(Boolean),
            ),
        ].join(", ");
        const description = [
            ...new Set(members.map((m) => m.description).filter(Boolean)),
        ].join(" | ");

        lines.push(
            [
                first.name || "",
                first.category ? getCategoryLabel(first.category) : "",
                first.subcategory
                    ? getSubcategoryLabel(first.category, first.subcategory)
                    : "",
                formatQty(getGroupTotal(members)),
                getAmountUnit(first),
                packaging,
                locations,
                description,
                formatCsvDate(first.updated_at),
            ]
                .map(csvCell)
                .join(";"),
        );
    });

    // UTF-8 BOM, hogy az Excel a magyar ékezeteket helyesen mutassa.
    const csv = `\uFEFF${lines.join("\r\n")}\r\n`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `fogyoeszkozok-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function loadConsumables() {
    const list = document.getElementById("consumablesList");
    if (list) {
        list.innerHTML = `<p class="cons-status text-muted"><i class="ph ph-spinner ph-spin"></i> Töltés...</p>`;
    }
    consumablesError = "";
    try {
        const res = await fetch("/api/consumables");
        if (!res.ok) {
            let errMsg = "Hiba a letöltés során.";
            try {
                const d = await res.json();
                // Szerveroldali üzenet (pl. csapathoz kötött hozzáférés).
                if (d.error) errMsg = d.error;
                else if (d.details) errMsg += ` Részletek: ${d.details}`;
            } catch (e) {}
            consumablesData = [];
            consumablesError = errMsg;
            if (list)
                list.innerHTML = `<p class="cons-status text-danger">${errMsg}</p>`;
            return;
        }
        consumablesData = await res.json();
        renderConsLocationTabs();
        renderConsumables();
    } catch (e) {
        consumablesError = `Hiba: ${e.message}`;
        if (list)
            list.innerHTML = `<p class="cons-status text-danger">Hiba: ${e.message}</p>`;
    }
}

// Alkategória szűrő feltöltése: a kiválasztott kategória alkategóriái,
// "Minden kategória" esetén az összes ismert + az adatokban előforduló érték.
// A fogyóeszköz nézet és a több tételes kiadás is ezt használja.
function fillSubcategoryFilterOptions(subSelect, catSelect, sourceData) {
    if (!subSelect) return;
    const cat = catSelect?.value || "all";

    let options;
    if (cat === "all") {
        const seen = new Map();
        CONS_CATEGORIES.forEach((c) =>
            getSubcategories(c.value).forEach((s) => {
                if (s.value && !seen.has(s.value)) seen.set(s.value, s.label);
            }),
        );
        (sourceData || []).forEach((c) => {
            if (c.subcategory && !seen.has(c.subcategory))
                seen.set(c.subcategory, c.subcategory);
        });
        options = [...seen.entries()].map(([value, label]) => ({
            value,
            label,
        }));
    } else {
        options = getSubcategories(cat).filter((s) => s.value);
    }

    const previous = subSelect.value;
    subSelect.innerHTML =
        `<option value="all">Minden alkategória</option>` +
        options
            .map((o) => `<option value="${o.value}">${o.label}</option>`)
            .join("");
    // A korábbi választás megmarad, ha még létezik
    subSelect.value = options.some((o) => o.value === previous)
        ? previous
        : "all";
}

function buildSubcategoryFilterOptions() {
    fillSubcategoryFilterOptions(
        document.getElementById("consSubcategoryFilter"),
        document.getElementById("consCategoryFilter"),
        consumablesData,
    );
}

// Keresés a listában: név, kategória, alkategória, helyszín, mértékegység
// és megjegyzés alapján (a normál tételek keresőjéhez hasonlóan).
function matchesConsumableSearch(c, term) {
    return [
        c.name,
        c.category ? getCategoryLabel(c.category) : "",
        c.category,
        getSubcategoryLabel(c.category, c.subcategory),
        c.subcategory,
        c.location,
        c.unit,
        c.description,
    ].some((v) => v && String(v).toLowerCase().includes(term));
}

// Közös szűrés (kategória, alkategória, keresés) a fogyóeszköz nézethez és a
// több tételes kiadáshoz.
function filterConsumablesByControls(items, catFilter, subFilter, searchVal) {
    let result = [...items];
    if (catFilter && catFilter !== "all")
        result = result.filter((c) => c.category === catFilter);
    if (subFilter && subFilter !== "all")
        result = result.filter((c) => c.subcategory === subFilter);
    if (searchVal)
        result = result.filter((c) => matchesConsumableSearch(c, searchVal));
    return result;
}

// Az aktuális szűrők (helyszín, kategória, alkategória, keresés) szerinti
// lista. A nézet és a CSV export ugyanezt használja, így a letöltött fájl
// pontosan azt tartalmazza, ami a képernyőn látszik.
function getFilteredConsumables() {
    const catFilter =
        document.getElementById("consCategoryFilter")?.value || "all";
    const subFilter =
        document.getElementById("consSubcategoryFilter")?.value || "all";
    const searchVal = (document.getElementById("consSearchInput")?.value || "")
        .trim()
        .toLowerCase();

    const items =
        consCurrentLocation === "All"
            ? consumablesData
            : consumablesData.filter((c) => c.location === consCurrentLocation);

    return filterConsumablesByControls(items, catFilter, subFilter, searchVal);
}

function getFilteredConsumableGroups() {
    // Ugyanaz a tétel különböző kiszereléssel → egy kártyába vonva
    return mergeConsumables(getFilteredConsumables());
}

// Rendezés a kártyák (azaz csoportok) szerint
function sortConsumableGroups(groups, sortVal) {
    groups.sort((a, b) => {
        const nameA = a[0].name || "";
        const nameB = b[0].name || "";
        if (sortVal === "name_desc") return nameB.localeCompare(nameA, "hu");
        if (sortVal === "qty_asc") return getGroupTotal(a) - getGroupTotal(b);
        if (sortVal === "qty_desc") return getGroupTotal(b) - getGroupTotal(a);
        return nameA.localeCompare(nameB, "hu");
    });
    return groups;
}

function renderConsumables() {
    const list = document.getElementById("consumablesList");
    if (!list) return;
    renderConsLocationTabs();
    buildSubcategoryFilterOptions();
    updateConsExportBtn();

    const sortVal =
        document.getElementById("consSortSelect")?.value || "name_asc";
    const searchVal = (document.getElementById("consSearchInput")?.value || "")
        .trim()
        .toLowerCase();

    const merged = getFilteredConsumableGroups();
    sortConsumableGroups(merged, sortVal);

    if (merged.length === 0) {
        list.innerHTML = searchVal
            ? `<p class="cons-status text-muted">Nincs a keresésnek megfelelő fogyóeszköz.</p>`
            : `<p class="cons-status text-muted">Nincs megjeleníthető fogyóeszköz.</p>`;
        return;
    }

    if (consGrouped) {
        // Group by category
        const groups = {};
        merged.forEach((members) => {
            const key = members[0].category || "__none__";
            if (!groups[key]) groups[key] = [];
            groups[key].push(members);
        });

        list.innerHTML = "";
        for (const [groupKey, groupItems] of Object.entries(groups)) {
            const groupCard = document.createElement("div");
            groupCard.className = "item-card";
            groupCard.classList.add("grid-full");

            const header = document.createElement("div");
            header.className = "group-header";
            header.innerHTML = `
                <h3 class="group-title group-title--sm">
                    ${groupKey === "__none__" ? "Nincs kategória" : getCategoryLabel(groupKey)}
                    <span class="badge-pill">${groupItems.reduce((s, m) => s + m.length, 0)} tétel</span>
                </h3>
                <i class="ph-bold ph-caret-down dropdown-icon"></i>
            `;

            const subContainer = document.createElement("div");
            subContainer.className = "group-content";

            const subGrid = document.createElement("div");
            subGrid.className = "item-grid group-subgrid";

            groupItems.forEach((members) => {
                subGrid.appendChild(makeConsumableCard(members));
            });

            subContainer.appendChild(subGrid);

            header.addEventListener("click", () => {
                subContainer.classList.toggle("expanded");
                header
                    .querySelector(".dropdown-icon")
                    .classList.toggle(
                        "is-open",
                        subContainer.classList.contains("expanded"),
                    );
                updateConsToggleBtn();
            });

            groupCard.appendChild(header);
            groupCard.appendChild(subContainer);
            list.appendChild(groupCard);
        }
    } else {
        // Flat list
        list.innerHTML = "";
        merged.forEach((members) =>
            list.appendChild(makeConsumableCard(members)),
        );
    }

    updateConsToggleBtn();
}

function buildConsumableCard(c) {
    const catLabel = getCategoryPath(c)
        ? `<span class="badge-pill badge-pill--inline">${getCategoryPath(c)}</span>`
        : "";
    return `
        <div class="item-header">
            <h3>${c.name}${catLabel}</h3>
            <span class="status szertarban status--stock">${getStockLabel(c)}</span>
        </div>
        <div class="cons-total-badge" title="Mennyiség × kiszerelés">${buildTotalBadge(c)}</div>
        <div class="item-details">
            ${c.location ? `<p><strong>Helyszín:</strong> ${c.location}</p>` : ""}
            ${c.description ? `<p>${c.description}</p>` : ""}
        </div>
        ${
            canManageConsumables()
                ? `<div class="cons-actions">
            <div class="cons-actions-group cons-actions-group--grow">
                <button class="btn-secondary btn-qty" onclick="updateConsumableQty(${c.id}, -1)" title="Csökkentés"><i class="ph ph-minus"></i></button>
                <button class="btn-secondary btn-qty" onclick="updateConsumableQty(${c.id}, 1)"  title="Növelés"><i class="ph ph-plus"></i></button>
            </div>
            <div class="cons-actions-group">
                <button class="btn-secondary" onclick="openEditConsumableModal(${c.id})" title="Szerkesztés"><i class="ph ph-pencil-simple"></i></button>
                <button class="btn-secondary text-danger" onclick="deleteConsumable(${c.id})" title="Törlés"><i class="ph ph-trash"></i></button>
            </div>
        </div>`
                : ""
        }
    `;
}

// Egy kártya: 1 tétel → sima kártya, több kiszerelés → összevont kártya listával
function makeConsumableCard(members) {
    const card = document.createElement("div");
    card.className = "item-card";
    if (members.length === 1) {
        const c = members[0];
        card.dataset.itemId = c.id;
        card.dataset.merged = "0";
        card.dataset.total = String(getTotalAmount(c));
        card.innerHTML = buildConsumableCard(c);
    } else {
        card.dataset.merged = "1";
        card.dataset.unit = getAmountUnit(members[0]);
        card.innerHTML = buildConsumableGroupCard(members);
    }
    return card;
}

function buildConsumableGroupCard(members) {
    const first = members[0];
    // Ha a tagok eltérő alkategóriában (vagy kategóriában) vannak, a fejléc
    // címkéje félrevezető lenne, ezért a sorokon jelenik meg a saját helyük.
    const paths = [...new Set(members.map(getCategoryPath).filter(Boolean))];
    const mixedPaths = paths.length > 1;
    const categories = [...new Set(members.map((m) => m.category || ""))];
    const mixedCategories = categories.length > 1;
    const catLabel = mixedPaths
        ? categories.length === 1 && categories[0]
            ? `<span class="badge-pill badge-pill--inline">${getCategoryLabel(categories[0])}</span>`
            : ""
        : getCategoryPath(first)
          ? `<span class="badge-pill badge-pill--inline">${getCategoryPath(first)}</span>`
          : "";

    // Soronkénti hely: teljes útvonal, ha a kategória is más, eltérő helynél
    // elég az alkategória, azonos helynél pedig nem kell semmi.
    const memberPlace = (m) => {
        if (!mixedPaths) return "";
        const text = mixedCategories
            ? getCategoryPath(m)
            : m.subcategory
              ? getSubcategoryLabel(m.category, m.subcategory)
              : "Nincs alkategória";
        if (!text) return "";
        return `<span class="cons-member-cat cons-member-cat--card">${text}</span>`;
    };

    const rows = members
        .map((m) => {
            const packaging = getPackaging(m);
            const total = getTotalAmount(m);
            const packInfo =
                packaging !== 1
                    ? `<span class="cons-member-total">${buildAmountDetail(m)}</span>`
                    : "";
            return `
            <div class="cons-member" data-item-id="${m.id}" data-total="${total}">
                <span class="cons-member-qty">${getQtyLabel(m)}</span>
                ${memberPlace(m)}
                ${packInfo}
                ${m.location ? `<span class="cons-member-place">${m.location}</span>` : ""}
                ${m.description ? `<span class="cons-member-desc" title="${m.description}">${m.description}</span>` : ""}
                <span class="cons-member-spacer"></span>
                ${
                    canManageConsumables()
                        ? `<div class="cons-actions-group">
                    <button class="btn-secondary btn-xs" onclick="updateConsumableQty(${m.id}, -1)" title="Csökkentés"><i class="ph ph-minus"></i></button>
                    <button class="btn-secondary btn-xs" onclick="updateConsumableQty(${m.id}, 1)" title="Növelés"><i class="ph ph-plus"></i></button>
                    <button class="btn-secondary btn-xs" onclick="openEditConsumableModal(${m.id})" title="Szerkesztés"><i class="ph ph-pencil-simple"></i></button>
                    <button class="btn-secondary btn-xs text-danger" onclick="deleteConsumable(${m.id})" title="Törlés"><i class="ph ph-trash"></i></button>
                </div>`
                        : ""
                }
            </div>
        `;
        })
        .join("");
    return `
        <div class="item-header">
            <h3>${first.name}${catLabel}</h3>
        </div>
        <div class="cons-total-badge" title="A tétel összes mennyisége">${formatQty(getGroupTotal(members))} ${getAmountUnit(first)}<small>${members.length} kiszerelés</small></div>
        <div class="cons-member-list">${rows}</div>
    `;
}

// Mennyiség-változás után a DOM frissítése (a kártya és a nyitott csoport megmarad)
function patchConsumableQty(c) {
    document.querySelectorAll(`[data-item-id="${c.id}"]`).forEach((row) => {
        row.dataset.total = String(getTotalAmount(c));
        const qtyEl = row.querySelector(".cons-member-qty");
        if (qtyEl) qtyEl.textContent = getQtyLabel(c);
        const stockEl = row.querySelector(".status.szertarban");
        if (stockEl) stockEl.textContent = getStockLabel(c);
        const totalEl = row.querySelector(".cons-member-total");
        if (totalEl) totalEl.textContent = buildAmountDetail(c);
        const card = row.closest(".item-card");
        if (!card) return;
        if (card.dataset.merged === "1") {
            refreshGroupTotal(card);
        } else {
            const badge = card.querySelector(".cons-total-badge");
            if (badge) badge.innerHTML = buildTotalBadge(c);
        }
    });
}

function refreshGroupTotal(card) {
    const badge = card.querySelector(".cons-total-badge");
    if (!badge) return;
    const rows = card.querySelectorAll(".cons-member");
    let sum = 0;
    rows.forEach((r) => {
        sum += parseFloat(r.dataset.total) || 0;
    });
    badge.innerHTML = `${formatQty(sum)} ${card.dataset.unit || ""}<small>${rows.length} kiszerelés</small>`;
}

async function updateConsumableQty(id, change) {
    const c = consumablesData.find((x) => x.id === id);
    if (!c) return;
    const newQty = Math.max(0, parseFloat(c.quantity) + change);
    try {
        const res = await fetch(`/api/consumables/${id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                ...c,
                quantity: newQty,
                _logAction: "qty_change",
            }),
        });
        if (res.ok) {
            c.quantity = newQty;
            patchConsumableQty(c);
        } else {
            alert("Hiba a frissítés során.");
        }
    } catch (e) {
        alert("Hiba: " + e.message);
    }
}

function buildConsumableModalFields(c) {
    const name = c?.name || "";
    // Új tételnél üresen indul a mező: telefonon a beírt szám elé nem
    // kerül kezdő nulla (pl. 05 helyett 5).
    const qty = c ? (c.quantity ?? 0) : "";
    const desc = c?.description || "";
    return `
        <div class="form-group">
            <label>Név (Kötelező):</label>
            <input type="text" id="consName" value="${name}" required placeholder="Pl. Cukor" />
        </div>
        <div class="form-group">
            <label>Kategória:</label>
            ${buildCategorySelector(c?.category)}
        </div>
        <div class="form-group">
            <label>Alkategória:</label>
            <div id="consSubcatWrap">${buildSubcategorySelector(c?.category || "", c?.subcategory || "")}</div>
        </div>
        <div class="modal-inline-row">
            <div class="form-group flex-1">
                <label>Mennyiség:</label>
                <input type="number" id="consQty" step="0.01" value="${qty}" min="0" placeholder="0" required />
            </div>
            <div class="form-group flex-1">
                <label>Kiszerelés:</label>
                <input type="number" id="consPackaging" step="0.01" min="0" value="${c?.packaging ?? ""}" placeholder="Üresen = 1" />
            </div>
            <div class="form-group flex-2">
                <label>Mértékegység:</label>
                ${buildUnitSelector(c?.unit || "")}
            </div>
        </div>
        <p class="field-hint field-hint-tight">
            Kiszerelés: egy egységnyi mennyiség hány mértékegységet tartalmaz (pl. 1 doboz = 12 db). Üresen hagyva 1-nek számít.
        </p>
        <div class="form-group">
            <label>Helyszín:</label>
            ${buildLocationPicker(c?.location || "")}
        </div>
        <div class="form-group">
            <label>Megjegyzés:</label>
            <textarea id="consDesc" rows="2" placeholder="Opcionális...">${desc}</textarea>
        </div>
        ${
            !c
                ? `
        <div class="form-group text-center mt-15">
            <button
                type="button"
                class="btn-secondary"
                onclick="closeModal(); switchView('view-bulk-add'); setTimeout(() => setActiveBulkAddTab('consumable'), 50)"
            >
                Tömeges felvitel megnyitása
            </button>
        </div>
        `
                : ""
        }
    `;
}

function openAddConsumableModal() {
    setModalState("add_consumable", null);
    modalTitle.textContent = "Új Fogyóeszköz";
    modalDynamicFields.innerHTML = buildConsumableModalFields(null);
    resetModalButtons("Hozzáadás");
    appModal.classList.add("show");
    setupConsUnitCards();
    setupConsLocationCards();
    setupConsSubcategory();
    setTimeout(() => document.getElementById("consName")?.focus(), 100);
}

function openEditConsumableModal(id) {
    const c = consumablesData.find((x) => x.id === id);
    if (!c) return;
    setModalState("edit_consumable", c);
    modalTitle.textContent = `Szerkesztés: ${c.name}`;
    modalDynamicFields.innerHTML = buildConsumableModalFields(c);
    resetModalButtons("Mentés");
    appModal.classList.add("show");
    setupConsUnitCards();
    setupConsLocationCards();
    setupConsSubcategory();
    setTimeout(() => document.getElementById("consName")?.focus(), 100);
}

async function deleteConsumable(id) {
    if (!confirm("Biztosan törölni szeretnéd ezt a fogyóeszközt?")) return;
    try {
        const res = await fetch(`/api/consumables/${id}`, { method: "DELETE" });
        if (res.ok) {
            consumablesData = consumablesData.filter((x) => x.id !== id);
            renderConsumables();
        } else {
            alert("Hiba a törlés során.");
        }
    } catch (e) {
        alert("Hiba: " + e.message);
    }
}

// A kategória szűrő opcióit a configból töltjük (a HTML-ben csak alap van).
function initConsumableCategoryFilter() {
    const select = document.getElementById("consCategoryFilter");
    if (!select) return;
    select.innerHTML =
        `<option value="all">Minden kategória</option>` +
        CONS_CATEGORIES.map(
            (c) => `<option value="${c.value}">${c.label}</option>`,
        ).join("");
}

initConsumableCategoryFilter();

// Consumables filter/sort/group event listeners
document
    .getElementById("consSearchInput")
    ?.addEventListener("input", renderConsumables);
document
    .getElementById("consCategoryFilter")
    ?.addEventListener("change", renderConsumables);
document
    .getElementById("consSubcategoryFilter")
    ?.addEventListener("change", renderConsumables);
document
    .getElementById("consSortSelect")
    ?.addEventListener("change", renderConsumables);

const consGroupByBtn = document.getElementById("consGroupByBtn");
const consGroupByText = document.getElementById("consGroupByText");
if (consGroupByBtn) {
    consGroupByBtn.addEventListener("click", () => {
        consGrouped = !consGrouped;
        const icon = consGroupByBtn.querySelector("i");
        if (consGrouped) {
            consGroupByText.textContent = "Kategória szerint";
            if (icon) icon.className = "ph ph-rows";
        } else {
            consGroupByText.textContent = "Lista nézet";
            if (icon) icon.className = "ph ph-list";
        }
        renderConsumables();
    });
}

const consToggleAllBtn = document.getElementById("consToggleAllBtn");
if (consToggleAllBtn) {
    consToggleAllBtn.addEventListener("click", () => {
        const list = document.getElementById("consumablesList");
        if (!list) return;
        const all = list.querySelectorAll(".group-content");
        const open = list.querySelectorAll(".group-content.expanded");
        const shouldOpen = open.length <= all.length / 2;
        all.forEach((group) => {
            const header = group.previousElementSibling;
            const icon = header?.querySelector(".dropdown-icon");
            if (shouldOpen) {
                group.classList.add("expanded");
                if (icon) icon.classList.add("is-open");
            } else {
                group.classList.remove("expanded");
                if (icon) icon.classList.remove("is-open");
            }
        });
        updateConsToggleBtn();
    });
}

const consExportBtn = document.getElementById("consExportBtn");
if (consExportBtn) {
    consExportBtn.addEventListener("click", exportConsumablesCsv);
}

// --- BULK ISSUE LOGIC ---
// A kiadás az "Új Kiadás" űrlapból indul: eszközök + fogyóeszközök egy
// eseményben. A beírt mennyiségek a listán kívül, memóriában maradnak meg,
// így keresés vagy szűrés után sem vesznek el.
const bulkIssueDraft = new Map(); // fogyóeszköz id -> beírt mennyiség

function getBulkIssueSelection() {
    const selected = [];
    bulkIssueDraft.forEach((rawValue, consumableId) => {
        const amount = parseFloat(rawValue);
        if (!amount || amount <= 0) return;
        const c = consumablesData.find((x) => x.id === consumableId);
        if (!c) return;
        selected.push({
            consumableId,
            quantity: amount,
            name: c.name,
            unitLabel: getIssueUnitLabel(c),
        });
    });
    return selected;
}

function resetBulkIssuePanel() {
    clearBulkIssueInputs();
}

function getBulkIssueFilterState() {
    return {
        search: (document.getElementById("bulkIssueSearch")?.value || "")
            .trim()
            .toLowerCase(),
        category:
            document.getElementById("bulkIssueCategoryFilter")?.value || "all",
        subcategory:
            document.getElementById("bulkIssueSubcategoryFilter")?.value ||
            "all",
        sort:
            document.getElementById("bulkIssueSortSelect")?.value || "name_asc",
    };
}

function bulkIssueDraftValue(id) {
    const value = bulkIssueDraft.get(id);
    return value == null
        ? ""
        : String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function buildBulkIssueInput(c) {
    const qty = formatQty(c.quantity);
    return `
                <div class="bulk-issue-input">
                    <label>Kiadás:</label>
                    <input
                        type="number"
                        id="bulk-input-${c.id}"
                        min="0"
                        max="${qty}"
                        step="0.01"
                        value="${bulkIssueDraftValue(c.id)}"
                        placeholder="0"
                    />
                    <span>${getIssueUnitLabel(c)}</span>
                </div>`;
}

function buildBulkIssueRow(c) {
    const meta = [getCategoryPath(c), c.location].filter(Boolean).join(" · ");
    return `
            <div class="bulk-issue-row" data-id="${c.id}">
                <div class="bulk-issue-info">
                    <div class="bulk-issue-name">${c.name}</div>
                    <div class="bulk-issue-meta">${meta}</div>
                </div>
                <span class="status szertarban status--qty" id="bulk-stock-${c.id}">${getStockLabel(c)}</span>
                ${buildBulkIssueInput(c)}
            </div>
        `;
}

// Ugyanaz a fogyóeszköz több kiszereléssel: közös csoport fejléc, de minden
// kiszerelésnek saját kiadás mezője van.
function buildBulkIssueGroup(members) {
    const rows = members
        .map((c) => {
            const meta = [getCategoryPath(c), c.location, c.description]
                .filter(Boolean)
                .join(" · ");
            return `
            <div class="bulk-issue-row bulk-issue-row--member" data-id="${c.id}">
                <div class="bulk-issue-info">
                    <div class="bulk-issue-meta">${meta}</div>
                </div>
                <span class="status szertarban status--qty" id="bulk-stock-${c.id}">${getStockLabel(c)}</span>
                ${buildBulkIssueInput(c)}
            </div>
        `;
        })
        .join("");
    return `
        <div class="bulk-issue-group">
            <div class="bulk-issue-group-head">
                <span class="bulk-issue-name">${members[0].name}</span>
                <span class="bulk-issue-meta">${members.length} kiszerelés</span>
            </div>
            ${rows}
        </div>
    `;
}

function renderBulkIssueList() {
    const container = document.getElementById("bulkIssueList");
    if (!container) return;

    // 0 készleten lévő tétel nem adható ki, ezért nem is jelenik meg.
    consumablesData.forEach((c) => {
        if ((parseFloat(c.quantity) || 0) <= 0) bulkIssueDraft.delete(c.id);
    });
    const issueable = consumablesData.filter(
        (c) => (parseFloat(c.quantity) || 0) > 0,
    );

    fillSubcategoryFilterOptions(
        document.getElementById("bulkIssueSubcategoryFilter"),
        document.getElementById("bulkIssueCategoryFilter"),
        issueable,
    );

    if (consumablesError) {
        container.innerHTML = `<p class="cons-status--sm text-danger">${consumablesError}</p>`;
        window.updateBulkCounter?.();
        return;
    }

    const { search, category, subcategory, sort } = getBulkIssueFilterState();
    const dir = sort === "name_desc" ? -1 : 1;
    const filtered = filterConsumablesByControls(
        issueable,
        category,
        subcategory,
        search,
    ).sort((a, b) => dir * a.name.localeCompare(b.name, "hu"));
    const groups = mergeConsumables(filtered);

    if (groups.length === 0) {
        const hasFilter = search || category !== "all" || subcategory !== "all";
        container.innerHTML = `<p class="cons-status--sm text-muted">${hasFilter ? "Nincs találat." : consumablesData.length ? "Nincs kiadható fogyóeszköz." : "Nincs fogyóeszköz."}</p>`;
        window.updateBulkCounter?.();
        return;
    }

    container.innerHTML = groups
        .map((members) =>
            members.length === 1
                ? buildBulkIssueRow(members[0])
                : buildBulkIssueGroup(members),
        )
        .join("");

    window.updateBulkCounter?.();
}

function filterBulkIssueList() {
    renderBulkIssueList();
}

function clearBulkIssueInputs() {
    bulkIssueDraft.clear();
    document
        .querySelectorAll("[id^='bulk-input-']")
        .forEach((inp) => (inp.value = ""));
    window.updateBulkCounter?.();
}

// A beírt mennyiséget azonnal eltároljuk, így a lista újrarajzolása után is
// megmarad.
const bulkIssueListEl = document.getElementById("bulkIssueList");
if (bulkIssueListEl) {
    bulkIssueListEl.addEventListener("input", (e) => {
        const inp = e.target.closest?.("input[id^='bulk-input-']");
        if (!inp) return;
        const id = parseInt(inp.id.replace("bulk-input-", ""), 10);
        const value = inp.value.trim();
        if (value && parseFloat(value) > 0) bulkIssueDraft.set(id, value);
        else bulkIssueDraft.delete(id);
        window.updateBulkCounter?.();
    });
}

const bulkIssueCategoryFilter = document.getElementById(
    "bulkIssueCategoryFilter",
);
if (bulkIssueCategoryFilter) {
    bulkIssueCategoryFilter.innerHTML =
        `<option value="all">Minden kategória</option>` +
        CONS_CATEGORIES.map(
            (c) => `<option value="${c.value}">${c.label}</option>`,
        ).join("");
    bulkIssueCategoryFilter.addEventListener("change", renderBulkIssueList);
}
document
    .getElementById("bulkIssueSubcategoryFilter")
    ?.addEventListener("change", renderBulkIssueList);

// --- BEÉRKEZÉS (új készlet: vásárlás, adomány, visszahozott áru) ---
function buildStockInFields() {
    const options = [...consumablesData]
        .sort((a, b) => a.name.localeCompare(b.name, "hu"))
        .map(
            (c) =>
                `<option value="${c.id}">${c.name} – ${getStockLabel(c)}</option>`,
        )
        .join("");
    return `
        <div class="form-group">
            <label>Fogyóeszköz:</label>
            <select id="stockInItem" class="status-filter field-block">
                ${options}
            </select>
        </div>
        <div class="form-group">
            <label>Beérkező mennyiség:</label>
            <input type="number" id="stockInQty" step="0.01" min="0.01" required placeholder="Pl. 6" />
        </div>
        <div class="form-group">
            <label>Forrás / megjegyzés:</label>
            <input type="text" id="stockInNote" placeholder="Pl. vásárlás, adomány, visszahozott áru" />
        </div>
        <p class="field-hint field-hint-tight">
            A mennyiséget a kiszerelések számában add meg (pl. 6 üveg), a készlet ezzel nő.
        </p>
    `;
}

function openStockInModal() {
    if (!consumablesData.length) {
        alert("Még nincs fogyóeszköz a listában.");
        return;
    }
    setModalState("stock_in", null);
    modalTitle.textContent = "Fogyóeszköz beérkezés";
    modalDynamicFields.innerHTML = buildStockInFields();
    resetModalButtons("Beérkezés rögzítése");
    appModal.classList.add("show");
}

export {
    loadConsumables,
    renderConsumables,
    getCategoryLabel,
    renderBulkIssueList,
};
window.openAddConsumableModal = openAddConsumableModal;
window.openEditConsumableModal = openEditConsumableModal;
window.updateConsumableQty = updateConsumableQty;
window.deleteConsumable = deleteConsumable;
window.openStockInModal = openStockInModal;
window.filterBulkIssueList = filterBulkIssueList;
window.clearBulkIssueInputs = clearBulkIssueInputs;
window.getBulkIssueSelection = getBulkIssueSelection;
window.resetBulkIssuePanel = resetBulkIssuePanel;
window.renderBulkIssueList = renderBulkIssueList;
window.exportConsumablesCsv = exportConsumablesCsv;
