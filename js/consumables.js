import {
    openAlertModal,
    openConfirmModal,
    appModal,
    modalTitle,
    modalDynamicFields,
    setModalState,
    resetModalButtons,
} from "./ui.js";

// --- CONSUMABLES LOGIC ---
let consumablesData = [];
let consCurrentLocation = "All";
let consGrouped = true; // group by category by default

const CONS_UNITS = [
    "g",
    "liter",
    "ml",
    "db",
    "csomag",
    "zacskó",
    "üveg",
    "konzerv",
    "doboz",
    "guriga",
];
const CONS_CATEGORIES = [
    { value: "elelmiszer", label: "Élelmiszer" },
    { value: "fuszer", label: "Fűszer" },
    { value: "vegyszer", label: "Vegyszer" },
    { value: "higiena", label: "Higiéniai" },
    { value: "gyogyszer", label: "Gyógyszer" },
    { value: "egyeb", label: "Egyéb" },
];
const CONS_LOCATIONS = ["1. arkad", "2. arkad", "3. arkad", "folyoso"];

// Amelyik kategóriánál üres a lista, ott a modal csak "Nincs" opciót mutat.
const CONS_SUBCATEGORIES = {
    elelmiszer: [
        { value: "teszta", label: "Tészta" },
        { value: "krem", label: "Májkrém / Pástétom" },
        { value: "savanyu", label: "Savanyúság" },
        { value: "konzerv", label: "Konzerv" },
        { value: "muzli", label: "Műzli" },
        { value: "", label: "" },
        { value: "", label: "" },
    ],
    fuszer: [
        { value: "bontatlan", label: "Bontatlan" },
        { value: "bontott", label: "Bontott" },
        { value: "edes", label: "Cukor / Puding / Kakaó" },
    ],
    egyeb: [{ value: "nyakkendo", label: "Nyakkendő" }],
};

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
        <div class="location-grid" id="consUnitGrid" style="grid-template-columns: repeat(auto-fill, minmax(80px, 1fr)); gap: 6px;">
            ${CONS_UNITS.map((u) => `<div class="loc-card${selectedUnit === u ? " selected" : ""}" data-val="${u}">${u}</div>`).join("")}
            <div class="loc-card${isCustom ? " selected" : ""}" data-val="custom">Egyéb...</div>
        </div>
        <input type="text" id="consUnit" value="${isCustom ? selectedUnit : selectedUnit || ""}"
               style="${isCustom ? "display:block;" : "display:none;"} margin-top: 6px;"
               placeholder="Egyéb mértékegység..." required />
    `;
}

// Build location card picker HTML (for modals)
function buildLocationPicker(selectedLoc) {
    const isCustom = selectedLoc && !CONS_LOCATIONS.includes(selectedLoc);
    const locLabels = {
        "1. arkad": "1. árkád",
        "2. arkad": "2. árkád",
        "3. arkad": "3. árkád",
        folyoso: "Folyosó",
    };
    return `
        <div class="location-grid" id="consLocationGrid">
            ${CONS_LOCATIONS.map((l) => `<div class="loc-card${selectedLoc === l ? " selected" : ""}" data-val="${l}">${locLabels[l]}</div>`).join("")}
            <div class="loc-card${isCustom ? " selected" : ""}" data-val="custom">Egyéb...</div>
        </div>
        <input type="text" id="consLocation" value="${isCustom ? selectedLoc : selectedLoc || ""}"
               style="${isCustom ? "display:block;" : "display:none;"} margin-top: 6px;"
               placeholder="Egyéb helyszín..." />
    `;
}

// Build category selector HTML (for modals)
function buildCategorySelector(selectedCat) {
    return `
        <select id="consCategory" class="status-filter" style="width: 100%; margin-top: 5px;">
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
        <select id="consSubcategory" class="status-filter" style="width: 100%; margin-top: 5px;">
            <option value="">-- Nincs --</option>
            ${subs.map((s) => `<option value="${s.value}"${known && selectedSub === s.value ? " selected" : ""}>${s.label}</option>`).join("")}
            ${selectedSub && !known ? `<option value="${selectedSub}" selected>${selectedSub}</option>` : ""}
        </select>
        ${subs.length === 0 ? `<p style="margin:4px 0 0; font-size:0.8em; color:var(--text-muted);">Ehhez a kategóriához még nincs alkategória.</p>` : ""}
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
                input.style.display = "block";
                input.value = "";
                input.focus();
            } else {
                input.style.display = "none";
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
                input.style.display = "block";
                input.value = "";
                input.focus();
            } else {
                input.style.display = "none";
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
    const locLabels = {
        All: "Összes",
        "1. arkad": "1. árkád",
        "2. arkad": "2. árkád",
        "3. arkad": "3. árkád",
        folyoso: "Folyosó",
    };
    locs.forEach((loc) => {
        const btn = document.createElement("button");
        btn.className = `tab-btn${loc === consCurrentLocation ? " active" : ""}`;
        btn.textContent = locLabels[loc] || loc;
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

async function loadConsumables() {
    const list = document.getElementById("consumablesList");
    if (!list) return;
    list.innerHTML = `<p style="text-align: center; color: var(--text-muted); width: 100%; grid-column: 1 / -1; padding: 40px 0;"><i class="ph ph-spinner ph-spin"></i> Töltés...</p>`;
    try {
        const res = await fetch("/api/consumables");
        if (!res.ok) {
            let errMsg = "Hiba a letöltés során.";
            try {
                const d = await res.json();
                if (d.details) errMsg += ` Részletek: ${d.details}`;
            } catch (e) {}
            list.innerHTML = `<p style="text-align: center; color: var(--danger-color); width: 100%; grid-column: 1 / -1; padding: 40px 0;">${errMsg}</p>`;
            return;
        }
        consumablesData = await res.json();
        renderConsLocationTabs();
        renderConsumables();
    } catch (e) {
        list.innerHTML = `<p style="text-align: center; color: var(--danger-color); width: 100%; grid-column: 1 / -1; padding: 40px 0;">Hiba: ${e.message}</p>`;
    }
}

// Alkategória szűrő feltöltése: a kiválasztott kategória alkategóriái,
// "Minden kategória" esetén az összes ismert + az adatokban előforduló érték
function buildSubcategoryFilterOptions() {
    const subSelect = document.getElementById("consSubcategoryFilter");
    if (!subSelect) return;
    const cat = document.getElementById("consCategoryFilter")?.value || "all";

    let options;
    if (cat === "all") {
        const seen = new Map();
        CONS_CATEGORIES.forEach((c) =>
            getSubcategories(c.value).forEach((s) => {
                if (s.value && !seen.has(s.value)) seen.set(s.value, s.label);
            }),
        );
        consumablesData.forEach((c) => {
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
            .map(
                (o) =>
                    `<option value="${o.value}">${o.label}</option>`,
            )
            .join("");
    // A korábbi választás megmarad, ha még létezik
    subSelect.value = options.some((o) => o.value === previous)
        ? previous
        : "all";
}

function renderConsumables() {
    const list = document.getElementById("consumablesList");
    if (!list) return;
    renderConsLocationTabs();
    buildSubcategoryFilterOptions();

    const catFilter =
        document.getElementById("consCategoryFilter")?.value || "all";
    const subFilter =
        document.getElementById("consSubcategoryFilter")?.value || "all";
    const sortVal =
        document.getElementById("consSortSelect")?.value || "name_asc";

    // Filter
    let items =
        consCurrentLocation === "All"
            ? [...consumablesData]
            : consumablesData.filter((c) => c.location === consCurrentLocation);

    if (catFilter !== "all")
        items = items.filter((c) => c.category === catFilter);

    if (subFilter !== "all")
        items = items.filter((c) => c.subcategory === subFilter);

    // Ugyanaz a tétel különböző kiszereléssel → egy kártyába vonva
    const merged = mergeConsumables(items);

    // Sort (kártyák, azaz csoportok szerint)
    merged.sort((a, b) => {
        const nameA = a[0].name || "";
        const nameB = b[0].name || "";
        if (sortVal === "name_asc") return nameA.localeCompare(nameB, "hu");
        if (sortVal === "name_desc") return nameB.localeCompare(nameA, "hu");
        if (sortVal === "qty_asc") return getGroupTotal(a) - getGroupTotal(b);
        if (sortVal === "qty_desc") return getGroupTotal(b) - getGroupTotal(a);
        return 0;
    });

    if (merged.length === 0) {
        list.innerHTML = `<p style="text-align: center; color: var(--text-muted); width: 100%; grid-column: 1 / -1; padding: 40px 0;">Nincs megjeleníthető fogyóeszköz.</p>`;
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
            groupCard.style.gridColumn = "1 / -1";

            const header = document.createElement("div");
            header.className = "group-header";
            header.style.cursor = "pointer";
            header.innerHTML = `
                <h3 style="margin:0; font-size:1.2rem; display:flex; align-items:center; gap:8px;">
                    <i class="ph ph-folder" style="color:var(--primary-color);"></i>
                    ${groupKey === "__none__" ? "Nincs kategória" : getCategoryLabel(groupKey)}
                    <span style="color:var(--text-muted);font-size:0.8em;background:var(--nav-bg);padding:2px 8px;border-radius:12px;">${groupItems.reduce((s, m) => s + m.length, 0)} tétel</span>
                </h3>
                <i class="ph-bold ph-caret-down dropdown-icon" style="font-size:1.2em;transition:transform 0.3s;color:var(--text-muted);"></i>
            `;

            const subContainer = document.createElement("div");
            subContainer.className = "group-content";

            const subGrid = document.createElement("div");
            subGrid.className = "item-grid";
            subGrid.style.margin = "12px 0 0 0";
            subGrid.style.width = "100%";

            groupItems.forEach((members) => {
                subGrid.appendChild(makeConsumableCard(members));
            });

            subContainer.appendChild(subGrid);

            header.addEventListener("click", () => {
                const isOpen = subContainer.classList.toggle("expanded");
                header.querySelector(".dropdown-icon").style.transform = isOpen
                    ? "rotate(180deg)"
                    : "rotate(0deg)";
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
        ? `<span style="font-size:0.8em;color:var(--text-muted);background:var(--nav-bg);padding:2px 8px;border-radius:12px;margin-left:5px;">${getCategoryPath(c)}</span>`
        : "";
    return `
        <div class="item-header">
            <h3 style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">${c.name}${catLabel}</h3>
            <span class="status szertarban" style="white-space:nowrap;font-size:1.1em;">${getStockLabel(c)}</span>
        </div>
        <div class="cons-total-badge" title="Mennyiség × kiszerelés">${buildTotalBadge(c)}</div>
        <div class="item-details" style="margin-top:8px;">
            ${c.location ? `<p><i class="ph ph-map-pin"></i> <strong>Helyszín:</strong> ${c.location}</p>` : ""}
            ${c.description ? `<p><i class="ph ph-text-align-left"></i> ${c.description}</p>` : ""}
        </div>
        ${canManageConsumables()
            ? `<div style="display:flex;gap:8px;margin-top:12px;align-items:center;flex-wrap:wrap;">
            <div style="display:flex;gap:4px;flex:1;">
                <button class="btn-secondary" onclick="updateConsumableQty(${c.id}, -1)" title="Csökkentés" style="padding:6px 12px;"><i class="ph ph-minus"></i></button>
                <button class="btn-secondary" onclick="updateConsumableQty(${c.id}, 1)"  title="Növelés"   style="padding:6px 12px;"><i class="ph ph-plus"></i></button>
            </div>
            <div style="display:flex;gap:4px;">
                <button class="btn-secondary" onclick="openEditConsumableModal(${c.id})" title="Szerkesztés"><i class="ph ph-pencil-simple"></i></button>
                <button class="btn-secondary" onclick="deleteConsumable(${c.id})" style="color:var(--danger-color);" title="Törlés"><i class="ph ph-trash"></i></button>
            </div>
        </div>`
            : ""}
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
            ? `<span style="font-size:0.8em;color:var(--text-muted);background:var(--nav-bg);padding:2px 8px;border-radius:12px;margin-left:5px;">${getCategoryLabel(categories[0])}</span>`
            : ""
        : getCategoryPath(first)
          ? `<span style="font-size:0.8em;color:var(--text-muted);background:var(--nav-bg);padding:2px 8px;border-radius:12px;margin-left:5px;">${getCategoryPath(first)}</span>`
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
        return `<span class="cons-member-cat" style="font-size:0.8em;color:var(--text-muted);background:var(--card-bg);padding:2px 8px;border-radius:12px;white-space:nowrap;">${text}</span>`;
    };

    const rows = members
        .map((m) => {
            const packaging = getPackaging(m);
            const total = getTotalAmount(m);
            const packInfo = packaging !== 1
                ? `<span class="cons-member-total" style="font-size:0.85em;color:var(--text-muted);">${buildAmountDetail(m)}</span>`
                : "";
            return `
            <div class="cons-member" data-item-id="${m.id}" data-total="${total}" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border-radius:10px;background:var(--nav-bg);">
                <span class="cons-member-qty" style="font-weight:700;min-width:60px;">${getQtyLabel(m)}</span>
                ${memberPlace(m)}
                ${packInfo}
                ${m.location ? `<span style="font-size:0.8em;color:var(--text-muted);"><i class="ph ph-map-pin"></i> ${m.location}</span>` : ""}
                ${m.description ? `<span style="font-size:0.8em;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:150px;" title="${m.description}">${m.description}</span>` : ""}
                <span style="flex:1;"></span>
                ${canManageConsumables()
                    ? `<div style="display:flex;gap:4px;">
                    <button class="btn-secondary" onclick="updateConsumableQty(${m.id}, -1)" title="Csökkentés" style="padding:4px 8px;"><i class="ph ph-minus"></i></button>
                    <button class="btn-secondary" onclick="updateConsumableQty(${m.id}, 1)" title="Növelés" style="padding:4px 8px;"><i class="ph ph-plus"></i></button>
                    <button class="btn-secondary" onclick="openEditConsumableModal(${m.id})" title="Szerkesztés" style="padding:4px 8px;"><i class="ph ph-pencil-simple"></i></button>
                    <button class="btn-secondary" onclick="deleteConsumable(${m.id})" style="color:var(--danger-color);padding:4px 8px;" title="Törlés"><i class="ph ph-trash"></i></button>
                </div>`
                    : ""}
            </div>
        `;
        })
        .join("");
    return `
        <div class="item-header">
            <h3 style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">${first.name}${catLabel}</h3>
        </div>
        <div class="cons-total-badge" title="A tétel összes mennyisége">${formatQty(getGroupTotal(members))} ${getAmountUnit(first)}<small>${members.length} kiszerelés</small></div>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:12px;">${rows}</div>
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
    const qty = c?.quantity ?? 0;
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
        <div style="display:flex;gap:10px;">
            <div class="form-group" style="flex:1;">
                <label>Mennyiség:</label>
                <input type="number" id="consQty" step="0.01" value="${qty}" min="0" required />
            </div>
            <div class="form-group" style="flex:1;">
                <label>Kiszerelés:</label>
                <input type="number" id="consPackaging" step="0.01" min="0" value="${c?.packaging ?? ""}" placeholder="Üresen = 1" />
            </div>
            <div class="form-group" style="flex:2;">
                <label>Mértékegység:</label>
                ${buildUnitSelector(c?.unit || "")}
            </div>
        </div>
        <p style="margin:-4px 0 10px; font-size:0.85em; color: var(--text-muted);">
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
    `;
}

function openAddConsumableModal() {
    setModalState("add_consumable", null);
    modalTitle.innerHTML = '<i class="ph ph-drop"></i> Új Fogyóeszköz';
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
    modalTitle.innerHTML = `<i class="ph ph-pencil-simple"></i> Szerkesztés: ${c.name}`;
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

// Consumables filter/sort/group event listeners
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
                if (icon) icon.style.transform = "rotate(180deg)";
            } else {
                group.classList.remove("expanded");
                if (icon) icon.style.transform = "rotate(0deg)";
            }
        });
        updateConsToggleBtn();
    });
}

// --- BULK ISSUE LOGIC ---
function openBulkIssue() {
    const panel = document.getElementById("bulkIssuePanel");
    if (!panel) return;
    panel.style.display = "block";
    renderBulkIssueList();
    document.getElementById("bulkIssueSearch")?.focus();
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeBulkIssue() {
    const panel = document.getElementById("bulkIssuePanel");
    if (panel) panel.style.display = "none";
}

function renderBulkIssueList(filter = "") {
    const container = document.getElementById("bulkIssueList");
    if (!container) return;

    const sorted = [...consumablesData].sort((a, b) =>
        a.name.localeCompare(b.name, "hu"),
    );
    const filtered = filter
        ? sorted.filter(
              (c) =>
                  c.name.toLowerCase().includes(filter.toLowerCase()) ||
                  (c.category &&
                      c.category.toLowerCase().includes(filter.toLowerCase())),
          )
        : sorted;

    if (filtered.length === 0) {
        container.innerHTML = `<p style="text-align:center; color:var(--text-muted); padding: 20px 0;">Nincs találat.</p>`;
        return;
    }

    container.innerHTML = filtered
        .map((c) => {
            const catLabel = getCategoryPath(c);
            const qty = formatQty(c.quantity);
            return `
            <div class="bulk-issue-row" data-id="${c.id}" style="display:flex; align-items:center; gap:10px; padding: 8px 12px; border-radius:10px; background: var(--nav-bg); transition: background 0.15s;">
                <div style="flex:1; min-width:0;">
                    <div style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${c.name}</div>
                    <div style="font-size:0.8em; color:var(--text-muted);">${catLabel}${catLabel && c.location ? " · " : ""}${c.location || ""}</div>
                </div>
                <span class="status szertarban" style="white-space:nowrap; font-size:0.95em;" id="bulk-stock-${c.id}">${getStockLabel(c)}</span>
                <div style="display:flex; align-items:center; gap:6px; width:150px; flex-shrink:0;">
                    <label style="font-size:0.8em; color:var(--text-muted); white-space:nowrap;">Kiadás:</label>
                    <input
                        type="number"
                        id="bulk-input-${c.id}"
                        min="0"
                        max="${qty}"
                        step="0.01"
                        value=""
                        placeholder="0"
                        style="width:70px; padding:5px 8px; border-radius:8px; border:1px solid var(--container-border); background:var(--input-bg); color:var(--text-main); font-size:0.95em; text-align:right;"
                        oninput="updateBulkIssueCount()"
                    />
                    <span style="font-size:0.85em; color:var(--text-muted);">${getIssueUnitLabel(c)}</span>
                </div>
            </div>
        `;
        })
        .join("");

    updateBulkIssueCount();
}

function filterBulkIssueList() {
    const term = document.getElementById("bulkIssueSearch")?.value || "";
    renderBulkIssueList(term);
}

function clearBulkIssueInputs() {
    document
        .querySelectorAll("[id^='bulk-input-']")
        .forEach((inp) => (inp.value = ""));
    updateBulkIssueCount();
}

function updateBulkIssueCount() {
    const inputs = document.querySelectorAll("[id^='bulk-input-']");
    let count = 0;
    inputs.forEach((inp) => {
        if (parseFloat(inp.value) > 0) count++;
    });
    const span = document.getElementById("bulkIssueSelectedCount");
    if (span) span.textContent = count > 0 ? `${count} tétel érintett` : "";
}

async function submitBulkIssue() {
    const inputs = document.querySelectorAll("[id^='bulk-input-']");
    const eventName = document.getElementById("bulkIssueEvent")?.value.trim();
    const toUpdate = [];

    inputs.forEach((inp) => {
        const amount = parseFloat(inp.value);
        if (!amount || amount <= 0) return;
        const id = parseInt(inp.id.replace("bulk-input-", ""));
        const c = consumablesData.find((x) => x.id === id);
        if (!c) return;
        const newQty = Math.max(0, parseFloat(c.quantity) - amount);
        toUpdate.push({ item: c, amount, newQty });
    });

    if (toUpdate.length === 0) {
        alert("Nem adtál meg kiadandó mennyiséget egy tételnél sem.");
        return;
    }

    const btn = document.getElementById("bulkIssueSubmitBtn");
    btn.disabled = true;
    btn.innerHTML = `<i class="ph ph-spinner ph-spin"></i> Folyamatban...`;

    const eventLabel = eventName ? ` [${eventName}]` : "";
    const failures = [];

    for (const { item, amount, newQty } of toUpdate) {
        try {
            const res = await fetch(`/api/consumables/${item.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ...item,
                    quantity: newQty,
                    _logAction: "qty_change",
                    _eventLabel: eventLabel,
                }),
            });
            if (res.ok) {
                item.quantity = newQty;
                // Update stock badge in both the bulk panel and the main list in-place
                const panelBadge = document.getElementById(
                    `bulk-stock-${item.id}`,
                );
                if (panelBadge) panelBadge.textContent = getStockLabel(item);
                patchConsumableQty(item);
                // Clear the input
                const inp = document.getElementById(`bulk-input-${item.id}`);
                if (inp) inp.value = "";
            } else {
                failures.push(item.name);
            }
        } catch (e) {
            failures.push(item.name);
        }
    }

    btn.disabled = false;
    btn.innerHTML = `<i class="ph ph-check-circle"></i> Kiadás jóváhagyása`;
    updateBulkIssueCount();

    if (failures.length > 0) {
        alert(`A következő tételeknél hiba történt:\n${failures.join(", ")}`);
    } else {
        const summary = toUpdate
            .map(({ item, amount }) => `${item.name}: -${formatQty(amount)} ${getIssueUnitLabel(item)}`.trim())
            .join("\n");
        openAlertModal(
            "Kiadás rögzítve",
            `${toUpdate.length} tétel sikeresen frissítve${eventLabel}:\n<br><br><small style="line-height:1.8;">${summary.replace(/\n/g, "<br>")}</small>`,
            "var(--success-color, var(--primary-color))",
        );
    }
}
export { loadConsumables, renderConsumables, getCategoryLabel };
window.openAddConsumableModal = openAddConsumableModal;
window.openEditConsumableModal = openEditConsumableModal;
window.updateConsumableQty = updateConsumableQty;
window.deleteConsumable = deleteConsumable;
window.openBulkIssue = openBulkIssue;
window.closeBulkIssue = closeBulkIssue;
window.filterBulkIssueList = filterBulkIssueList;
window.clearBulkIssueInputs = clearBulkIssueInputs;
window.submitBulkIssue = submitBulkIssue;
window.updateBulkIssueCount = updateBulkIssueCount;
