import { openAlertModal, openConfirmModal, appModal, modalTitle, modalDynamicFields, setModalState, resetModalButtons } from "./ui.js";

// --- CONSUMABLES LOGIC ---
let consumablesData = [];
let consCurrentLocation = "All";
let consGrouped = true; // group by category by default

// Csak SI-ben maradunk: g és liter (kg / ml / dl rejtve). A többi nem SI egység marad.
const CONS_UNITS = ["g", "liter", "db", "csomag", "tasak", "zacskó", "üveg", "doboz", "tábla", "tekercs"];
const CONS_CATEGORIES = [
    { value: "elelmiszer", label: "Élelmiszer" },
    { value: "fuszer",     label: "Fűszer" },
    { value: "kemikalia",  label: "Vegyszer" },
    { value: "higiena",    label: "Higiéniai" },
    { value: "gyogyszer",  label: "Gyógyszer" },
    { value: "egyeb",      label: "Egyéb" },
];
const CONS_LOCATIONS = ["1. arkad", "2. arkad", "3. arkad", "folyoso"];

function getCategoryLabel(val) {
    const found = CONS_CATEGORIES.find(c => c.value === val);
    return found ? found.label : (val || "Egyéb");
}

// Kiszerelés: üres / null / 0 → 1-nek számít
function getPackaging(c) {
    const p = parseFloat(c?.packaging);
    return (!p || p <= 0) ? 1 : p;
}

function formatQty(v) {
    const n = parseFloat(v) || 0;
    return n % 1 === 0 ? parseInt(n) : n;
}

// Összes mennyiség = mennyiség × kiszerelés
function getTotalAmount(c) {
    return (parseFloat(c?.quantity) || 0) * getPackaging(c);
}

// Nagy badge tartalma: összes mennyiség + (mennyiség × kiszerelés) bontás
function buildTotalBadge(c) {
    const packaging = getPackaging(c);
    const detail = packaging !== 1 ? `<small>${formatQty(c.quantity)} × ${formatQty(packaging)}</small>` : "";
    return `${formatQty(getTotalAmount(c))} ${c.unit}${detail}`;
}

// Build unit selector HTML (for modals)
function buildUnitSelector(selectedUnit) {
    const isCustom = selectedUnit && !CONS_UNITS.includes(selectedUnit);
    return `
        <div class="location-grid" id="consUnitGrid" style="grid-template-columns: repeat(auto-fill, minmax(80px, 1fr)); gap: 6px;">
            ${CONS_UNITS.map(u => `<div class="loc-card${selectedUnit === u ? ' selected' : ''}" data-val="${u}">${u}</div>`).join('')}
            <div class="loc-card${isCustom ? ' selected' : ''}" data-val="custom">Egyéb...</div>
        </div>
        <input type="text" id="consUnit" value="${isCustom ? selectedUnit : (selectedUnit || '')}"
               style="${isCustom ? 'display:block;' : 'display:none;'} margin-top: 6px;"
               placeholder="Egyéb mértékegység..." required />
    `;
}

// Build location card picker HTML (for modals)
function buildLocationPicker(selectedLoc) {
    const isCustom = selectedLoc && !CONS_LOCATIONS.includes(selectedLoc);
    const locLabels = { "1. arkad": "1. árkád", "2. arkad": "2. árkád", "3. arkad": "3. árkád", "folyoso": "Folyosó" };
    return `
        <div class="location-grid" id="consLocationGrid">
            ${CONS_LOCATIONS.map(l => `<div class="loc-card${selectedLoc === l ? ' selected' : ''}" data-val="${l}">${locLabels[l]}</div>`).join('')}
            <div class="loc-card${isCustom ? ' selected' : ''}" data-val="custom">Egyéb...</div>
        </div>
        <input type="text" id="consLocation" value="${isCustom ? selectedLoc : (selectedLoc || '')}"
               style="${isCustom ? 'display:block;' : 'display:none;'} margin-top: 6px;"
               placeholder="Egyéb helyszín..." />
    `;
}

// Build category selector HTML (for modals)
function buildCategorySelector(selectedCat) {
    return `
        <select id="consCategory" class="status-filter" style="width: 100%; margin-top: 5px;">
            <option value="">-- Nincs --</option>
            ${CONS_CATEGORIES.map(c => `<option value="${c.value}"${selectedCat === c.value ? ' selected' : ''}>${c.label}</option>`).join('')}
        </select>
    `;
}

// Hook up unit card picker logic after modal renders
function setupConsUnitCards() {
    const grid = document.getElementById("consUnitGrid");
    const input = document.getElementById("consUnit");
    if (!grid || !input) return;
    grid.querySelectorAll(".loc-card").forEach(card => {
        card.addEventListener("click", () => {
            grid.querySelectorAll(".loc-card").forEach(c => c.classList.remove("selected"));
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
    grid.querySelectorAll(".loc-card").forEach(card => {
        card.addEventListener("click", () => {
            grid.querySelectorAll(".loc-card").forEach(c => c.classList.remove("selected"));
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
    const locs = ["All", ...new Set([...CONS_LOCATIONS, ...consumablesData.map(c => c.location).filter(Boolean)])];
    if (!locs.includes(consCurrentLocation)) consCurrentLocation = "All";
    container.innerHTML = "";
    const locLabels = { "All": "Összes", "1. arkad": "1. árkád", "2. arkad": "2. árkád", "3. arkad": "3. árkád", "folyoso": "Folyosó" };
    locs.forEach(loc => {
        const btn = document.createElement("button");
        btn.className = `tab-btn${loc === consCurrentLocation ? " active" : ""}`;
        btn.textContent = locLabels[loc] || loc;
        btn.onclick = () => { consCurrentLocation = loc; renderConsumables(); };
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
    if (icon) icon.className = shouldOpen ? "ph ph-arrows-out-line-vertical" : "ph ph-arrows-in-line-vertical";
}

async function loadConsumables() {
    const list = document.getElementById("consumablesList");
    if (!list) return;
    list.innerHTML = `<p style="text-align: center; color: var(--text-muted); width: 100%; grid-column: 1 / -1; padding: 40px 0;"><i class="ph ph-spinner ph-spin"></i> Töltés...</p>`;
    try {
        const res = await fetch("/api/consumables");
        if (!res.ok) {
            let errMsg = "Hiba a letöltés során.";
            try { const d = await res.json(); if (d.details) errMsg += ` Részletek: ${d.details}`; } catch(e) {}
            list.innerHTML = `<p style="text-align: center; color: var(--danger-color); width: 100%; grid-column: 1 / -1; padding: 40px 0;">${errMsg}</p>`;
            return;
        }
        consumablesData = await res.json();
        renderConsLocationTabs();
        renderConsumables();
    } catch (e) {
        list.innerHTML = `<p style="text-align: center; color: var(--danger-color); width: 100%; grid-column: 1 / -1; padding: 40px 0;">Hiba: ${e.message}</p>`;
    }
};

function renderConsumables() {
    const list = document.getElementById("consumablesList");
    if (!list) return;
    renderConsLocationTabs();

    const catFilter = document.getElementById("consCategoryFilter")?.value || "all";
    const sortVal = document.getElementById("consSortSelect")?.value || "name_asc";

    // Filter
    let items = consCurrentLocation === "All"
        ? [...consumablesData]
        : consumablesData.filter(c => c.location === consCurrentLocation);

    if (catFilter !== "all") items = items.filter(c => c.category === catFilter);

    // Sort
    items.sort((a, b) => {
        if (sortVal === "name_asc")  return a.name.localeCompare(b.name, "hu");
        if (sortVal === "name_desc") return b.name.localeCompare(a.name, "hu");
        if (sortVal === "qty_asc")   return parseFloat(a.quantity) - parseFloat(b.quantity);
        if (sortVal === "qty_desc")  return parseFloat(b.quantity) - parseFloat(a.quantity);
        return 0;
    });

    if (items.length === 0) {
        list.innerHTML = `<p style="text-align: center; color: var(--text-muted); width: 100%; grid-column: 1 / -1; padding: 40px 0;">Nincs megjeleníthető fogyóeszköz.</p>`;
        return;
    }

    if (consGrouped) {
        // Group by category
        const groups = {};
        items.forEach(c => {
            const key = c.category || "__none__";
            if (!groups[key]) groups[key] = [];
            groups[key].push(c);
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
                    <span style="color:var(--text-muted);font-size:0.8em;background:var(--nav-bg);padding:2px 8px;border-radius:12px;">${groupItems.length} tétel</span>
                </h3>
                <i class="ph-bold ph-caret-down dropdown-icon" style="font-size:1.2em;transition:transform 0.3s;color:var(--text-muted);"></i>
            `;

            const subContainer = document.createElement("div");
            subContainer.className = "group-content";

            const subGrid = document.createElement("div");
            subGrid.className = "item-grid";
            subGrid.style.margin = "12px 0 0 0";
            subGrid.style.width = "100%";

            groupItems.forEach(c => {
                const card = document.createElement("div");
                card.className = "item-card";
                card.innerHTML = buildConsumableCard(c);
                subGrid.appendChild(card);
            });

            subContainer.appendChild(subGrid);

            header.addEventListener("click", () => {
                const isOpen = subContainer.classList.toggle("expanded");
                header.querySelector(".dropdown-icon").style.transform = isOpen ? "rotate(180deg)" : "rotate(0deg)";
                updateConsToggleBtn();
            });

            groupCard.appendChild(header);
            groupCard.appendChild(subContainer);
            list.appendChild(groupCard);
        }
    } else {
        // Flat list
        list.innerHTML = items.map(c => `<div class="item-card">${buildConsumableCard(c)}</div>`).join("");
    }

    updateConsToggleBtn();
}

function buildConsumableCard(c) {
    const catLabel = c.category ? `<span style="font-size:0.8em;color:var(--text-muted);background:var(--nav-bg);padding:2px 8px;border-radius:12px;margin-left:5px;">${getCategoryLabel(c.category)}</span>` : "";
    return `
        <div class="item-header">
            <h3 style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">${c.name}${catLabel}</h3>
            <span class="status szertarban" style="white-space:nowrap;font-size:1.1em;">${formatQty(c.quantity)} ${c.unit}</span>
        </div>
        <div class="cons-total-badge" title="Mennyiség × kiszerelés">${buildTotalBadge(c)}</div>
        <div class="item-details" style="margin-top:8px;">
            ${c.location ? `<p><i class="ph ph-map-pin"></i> <strong>Helyszín:</strong> ${c.location}</p>` : ""}
            ${c.description ? `<p><i class="ph ph-text-align-left"></i> ${c.description}</p>` : ""}
        </div>
        <div style="display:flex;gap:8px;margin-top:12px;align-items:center;flex-wrap:wrap;">
            <div style="display:flex;gap:4px;flex:1;">
                <button class="btn-secondary" onclick="updateConsumableQty(${c.id}, -1)" title="Csökkentés" style="padding:6px 12px;"><i class="ph ph-minus"></i></button>
                <button class="btn-secondary" onclick="updateConsumableQty(${c.id}, 1)"  title="Növelés"   style="padding:6px 12px;"><i class="ph ph-plus"></i></button>
            </div>
            <div style="display:flex;gap:4px;">
                <button class="btn-secondary" onclick="openEditConsumableModal(${c.id})" title="Szerkesztés"><i class="ph ph-pencil-simple"></i></button>
                <button class="btn-secondary" onclick="deleteConsumable(${c.id})" style="color:var(--danger-color);" title="Törlés"><i class="ph ph-trash"></i></button>
            </div>
        </div>
    `;
}

async function updateConsumableQty(id, change) {
    const c = consumablesData.find(x => x.id === id);
    if (!c) return;
    const newQty = Math.max(0, parseFloat(c.quantity) + change);
    try {
        const res = await fetch(`/api/consumables/${id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...c, quantity: newQty, _logAction: "qty_change" })
        });
        if (res.ok) {
            c.quantity = newQty;
            // Update the badges in-place so the group stays expanded
            const displayQty = formatQty(newQty);
            // Find the buttons that triggered this and locate the nearest status badge
            document.querySelectorAll(`#consumablesList button[onclick*="updateConsumableQty(${id},"], #consumablesList button[onclick*="updateConsumableQty(${id}, "]`).forEach(btn => {
                const card = btn.closest(".item-card");
                if (card) {
                    const badge = card.querySelector(".status.szertarban");
                    if (badge) badge.textContent = `${displayQty} ${c.unit}`;
                    const totalBadge = card.querySelector(".cons-total-badge");
                    if (totalBadge) totalBadge.innerHTML = buildTotalBadge(c);
                }
            });
        } else {
            alert("Hiba a frissítés során.");
        }
    } catch (e) {
        alert("Hiba: " + e.message);
    }
};

function buildConsumableModalFields(c) {
    const name = c?.name || "";
    const qty  = c?.quantity ?? 0;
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
    setTimeout(() => document.getElementById("consName")?.focus(), 100);
};

function openEditConsumableModal(id) {
    const c = consumablesData.find(x => x.id === id);
    if (!c) return;
    setModalState("edit_consumable", c);
    modalTitle.innerHTML = `<i class="ph ph-pencil-simple"></i> Szerkesztés: ${c.name}`;
    modalDynamicFields.innerHTML = buildConsumableModalFields(c);
    resetModalButtons("Mentés");
    appModal.classList.add("show");
    setupConsUnitCards();
    setupConsLocationCards();
    setTimeout(() => document.getElementById("consName")?.focus(), 100);
};

async function deleteConsumable(id) {
    if (!confirm("Biztosan törölni szeretnéd ezt a fogyóeszközt?")) return;
    try {
        const res = await fetch(`/api/consumables/${id}`, { method: "DELETE" });
        if (res.ok) {
            consumablesData = consumablesData.filter(x => x.id !== id);
            renderConsumables();
        } else {
            alert("Hiba a törlés során.");
        }
    } catch (e) {
        alert("Hiba: " + e.message);
    }
};

// Consumables filter/sort/group event listeners
document.getElementById("consCategoryFilter")?.addEventListener("change", renderConsumables);
document.getElementById("consSortSelect")?.addEventListener("change", renderConsumables);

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
        all.forEach(group => {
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
};

function closeBulkIssue() {
    const panel = document.getElementById("bulkIssuePanel");
    if (panel) panel.style.display = "none";
};

function renderBulkIssueList(filter = "") {
    const container = document.getElementById("bulkIssueList");
    if (!container) return;

    const sorted = [...consumablesData].sort((a, b) => a.name.localeCompare(b.name, "hu"));
    const filtered = filter
        ? sorted.filter(c => c.name.toLowerCase().includes(filter.toLowerCase()) ||
                              (c.category && c.category.toLowerCase().includes(filter.toLowerCase())))
        : sorted;

    if (filtered.length === 0) {
        container.innerHTML = `<p style="text-align:center; color:var(--text-muted); padding: 20px 0;">Nincs találat.</p>`;
        return;
    }

    container.innerHTML = filtered.map(c => {
        const catLabel = c.category ? getCategoryLabel(c.category) : "";
        const qty = formatQty(c.quantity);
        return `
            <div class="bulk-issue-row" data-id="${c.id}" style="display:flex; align-items:center; gap:10px; padding: 8px 12px; border-radius:10px; background: var(--nav-bg); transition: background 0.15s;">
                <div style="flex:1; min-width:0;">
                    <div style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${c.name}</div>
                    <div style="font-size:0.8em; color:var(--text-muted);">${catLabel}${catLabel && c.location ? " · " : ""}${c.location || ""}</div>
                </div>
                <span class="status szertarban" style="white-space:nowrap; font-size:0.95em;" id="bulk-stock-${c.id}">${qty} ${c.unit}</span>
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
                    <span style="font-size:0.85em; color:var(--text-muted);">${c.unit}</span>
                </div>
            </div>
        `;
    }).join("");

    updateBulkIssueCount();
}

function filterBulkIssueList() {
    const term = document.getElementById("bulkIssueSearch")?.value || "";
    renderBulkIssueList(term);
};

function clearBulkIssueInputs() {
    document.querySelectorAll("[id^='bulk-input-']").forEach(inp => inp.value = "");
    updateBulkIssueCount();
};

function updateBulkIssueCount() {
    const inputs = document.querySelectorAll("[id^='bulk-input-']");
    let count = 0;
    inputs.forEach(inp => { if (parseFloat(inp.value) > 0) count++; });
    const span = document.getElementById("bulkIssueSelectedCount");
    if (span) span.textContent = count > 0 ? `${count} tétel érintett` : "";
};

async function submitBulkIssue() {
    const inputs = document.querySelectorAll("[id^='bulk-input-']");
    const eventName = document.getElementById("bulkIssueEvent")?.value.trim();
    const toUpdate = [];

    inputs.forEach(inp => {
        const amount = parseFloat(inp.value);
        if (!amount || amount <= 0) return;
        const id = parseInt(inp.id.replace("bulk-input-", ""));
        const c = consumablesData.find(x => x.id === id);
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
                    _eventLabel: eventLabel
                })
            });
            if (res.ok) {
                item.quantity = newQty;
                // Update stock badge in both the bulk panel and the main list in-place
                const displayQty = formatQty(newQty);
                const panelBadge = document.getElementById(`bulk-stock-${item.id}`);
                if (panelBadge) panelBadge.textContent = `${displayQty} ${item.unit}`;
                document.querySelectorAll(`#consumablesList button[onclick*="updateConsumableQty(${item.id},"], #consumablesList button[onclick*="updateConsumableQty(${item.id}, "]`).forEach(btn => {
                    const card = btn.closest(".item-card");
                    if (card) {
                        const badge = card.querySelector(".status.szertarban");
                        if (badge) badge.textContent = `${displayQty} ${item.unit}`;
                        const totalBadge = card.querySelector(".cons-total-badge");
                        if (totalBadge) totalBadge.innerHTML = buildTotalBadge(item);
                    }
                });
                // Clear the input
                const inp = document.getElementById(`bulk-input-${item.id}`);
                if (inp) inp.value = "";
            } else {
                failures.push(item.name);
            }
        } catch(e) {
            failures.push(item.name);
        }
    }

    btn.disabled = false;
    btn.innerHTML = `<i class="ph ph-check-circle"></i> Kiadás jóváhagyása`;
    updateBulkIssueCount();

    if (failures.length > 0) {
        alert(`A következő tételeknél hiba történt:\n${failures.join(", ")}`);
    } else {
        const summary = toUpdate.map(({ item, amount }) => `${item.name}: -${amount} ${item.unit}`).join("\n");
        openAlertModal(
            "Kiadás rögzítve",
            `${toUpdate.length} tétel sikeresen frissítve${eventLabel}:\n<br><br><small style="line-height:1.8;">${summary.replace(/\n/g, "<br>")}</small>`,
            "var(--success-color, var(--primary-color))"
        );
    }
};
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
