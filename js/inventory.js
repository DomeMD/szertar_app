import { APP_CONFIG } from "./config.js";
import { executeSQL, dbGetAllItems, sendEmailNotification } from "./api.js";
import { switchView } from "./main.js";
import {
    formatLocation,
    openAlertModal,
    openCheckoutModal,
    openGroupCheckoutModal,
    openEditModal,
    openGroupEditModal,
    openConfirmModal,
    setupLocationCards,
} from "./ui.js";

const storageList = document.getElementById("storageList");
const tabsContainer = document.getElementById("locationTabs");
const noItemsMessage = document.getElementById("noItemsMessage");

// --- STATE ---
let currentTab = "All";
let currentBulkTab = "All";
let currentStatus = "all";
let bulkSelectedIds = new Set(); // Stores IDs selected for bulk loan
const bulkGroupQuantities = new Map(); // Darabszámos tételek kiválasztott mennyiségei

// --- VIEW 1: INVENTORY LOGIC ---
const statusTabs = document.getElementById("statusTabs");
const categoryFilterDropdown = document.getElementById("categoryFilter");
const toggleAllGroupsBtn = document.getElementById("toggleAllGroupsBtn");
const toggleAllGroupsText = document.getElementById("toggleAllGroupsText");

function updateToggleAllBtnState() {
    if (!toggleAllGroupsBtn || !toggleAllGroupsText) return;
    const allGroups = document.querySelectorAll("#storageList .group-content");
    if (allGroups.length === 0) return;
    const openGroups = document.querySelectorAll(
        "#storageList .group-content.expanded",
    );

    const shouldOpenAll = openGroups.length <= allGroups.length / 2;

    toggleAllGroupsText.innerText = shouldOpenAll
        ? "Összes kinyitása"
        : "Összes bezárása";
    const btnIcon = toggleAllGroupsBtn.querySelector("i");
    if (btnIcon) {
        btnIcon.className = shouldOpenAll
            ? "ph ph-arrows-out-line-vertical"
            : "ph ph-arrows-in-line-vertical";
    }
}

if (toggleAllGroupsBtn) {
    toggleAllGroupsBtn.addEventListener("click", () => {
        const allGroups = document.querySelectorAll(
            "#storageList .group-content",
        );
        if (allGroups.length === 0) return;
        const openGroups = document.querySelectorAll(
            "#storageList .group-content.expanded",
        );

        const shouldOpenAll = openGroups.length <= allGroups.length / 2;

        allGroups.forEach((group) => {
            const header = group.previousElementSibling;
            const icon = header.querySelector(".dropdown-icon");
            if (shouldOpenAll) {
                group.classList.add("expanded");
                if (icon) icon.classList.add("is-open");
            } else {
                group.classList.remove("expanded");
                if (icon) icon.classList.remove("is-open");
            }
        });

        updateToggleAllBtnState();
    });
}

if (statusTabs) {
    const buttons = statusTabs.querySelectorAll(".tab-btn");
    buttons.forEach((btn) => {
        btn.addEventListener("click", () => {
            buttons.forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            currentStatus = btn.dataset.value;
            renderItems();
        });
    });
}

if (categoryFilterDropdown)
    categoryFilterDropdown.addEventListener("change", renderItems);

// Keresőmező a fő listán: minden gépelésre újraszűri a listát.
const invSearchInput = document.getElementById("invSearchInput");
if (invSearchInput) invSearchInput.addEventListener("input", renderItems);

function renderTabs(items) {
    if (!tabsContainer) return;
    const defaultLocations = APP_CONFIG.inventory.locations.map((l) => l.value);
    const dbLocations = items.map((i) => i.helyszin).filter(Boolean);
    const locations = [
        "All",
        ...new Set([...defaultLocations, ...dbLocations]),
    ];

    if (!locations.includes(currentTab)) currentTab = "All";

    tabsContainer.innerHTML = "";
    locations.forEach((loc) => {
        const btn = document.createElement("button");
        btn.className = `tab-btn ${loc === currentTab ? "active" : ""}`;
        btn.textContent = loc === "All" ? "Összes" : formatLocation(loc);
        btn.onclick = () => {
            currentTab = loc;
            renderItems();
        };
        tabsContainer.appendChild(btn);
    });
}

// A kategória szűrő opciói: config + az adatbázisban előforduló értékek.
function renderCategoryFilter(items) {
    if (!categoryFilterDropdown) return;
    const currentCat = categoryFilterDropdown.value || "all";
    const known = APP_CONFIG.inventory.categories;
    const knownValues = known.map((c) => c.value);
    const extra = [
        ...new Set(items.map((i) => i.kategoria).filter(Boolean)),
    ].filter((k) => !knownValues.includes(k));

    categoryFilterDropdown.innerHTML =
        `<option value="all">Minden kategória</option>` +
        known
            .map((c) => `<option value="${c.value}">${c.label}</option>`)
            .join("") +
        extra.map((k) => `<option value="${k}">${k}</option>`).join("");

    categoryFilterDropdown.value = [...knownValues, ...extra].includes(
        currentCat,
    )
        ? currentCat
        : "all";
}

async function renderItems() {
    const items = await dbGetAllItems();
    renderTabs(items);

    // Populate Category Filter
    renderCategoryFilter(items);

    let filteredItems =
        currentTab === "All"
            ? items
            : items.filter((item) => item.helyszin === currentTab);
    if (currentStatus === "javitas") {
        // A "Javítás alatt" jelző független a kiadás állapotától.
        filteredItems = filteredItems.filter((item) => item.javitas);
    } else if (currentStatus !== "all") {
        filteredItems = filteredItems.filter((item) => {
            if (item.item_type === "group") {
                if (currentStatus === "elvitt")
                    return (Number(item.out_quantity) || 0) > 0;
                if (currentStatus === "szertarban")
                    return (Number(item.quantity) || 0) > 0;
                return false;
            }
            return item.allapot === currentStatus;
        });
    }
    if (categoryFilterDropdown && categoryFilterDropdown.value !== "all") {
        filteredItems = filteredItems.filter(
            (item) => item.kategoria === categoryFilterDropdown.value,
        );
    }

    // Szöveges keresés: név, kód, kategória, helyszín és megjegyzés
    const searchVal = (document.getElementById("invSearchInput")?.value || "")
        .trim()
        .toLowerCase();
    if (searchVal) {
        filteredItems = filteredItems.filter((item) =>
            [
                item.nev,
                item.kod,
                item.kategoria,
                item.helyszin,
                item.leiras,
            ].some((v) => v && String(v).toLowerCase().includes(searchVal)),
        );
    }

    storageList.innerHTML = "";

    if (toggleAllGroupsText) {
        toggleAllGroupsText.innerText = "Összes kinyitása";
        const btnIcon = toggleAllGroupsBtn.querySelector("i");
        if (btnIcon) btnIcon.className = "ph ph-arrows-out-line-vertical";
    }

    if (filteredItems.length === 0) {
        if (noItemsMessage) {
            noItemsMessage.textContent = searchVal
                ? "Nincs a keresésnek megfelelő tétel."
                : "Nincs megjeleníthető elem.";
            noItemsMessage.classList.remove("is-hidden");
        }
        return;
    } else {
        if (noItemsMessage) noItemsMessage.classList.add("is-hidden");
    }

    const groupedItems = {};
    filteredItems.forEach((item) => {
        if (!groupedItems[item.nev]) groupedItems[item.nev] = [];
        groupedItems[item.nev].push(item);
    });

    for (const [nev, group] of Object.entries(groupedItems)) {
        const groupCard = document.createElement("div");
        groupCard.className = "item-card";

        const header = document.createElement("div");
        header.className = "group-header";

        const groupRows = group.filter((item) => item.item_type === "group");
        const uniqueRows = group.filter((item) => item.item_type !== "group");
        const allUniqueInStock = items.filter(
            (item) =>
                item.nev === nev &&
                item.item_type !== "group" &&
                item.allapot === "szertarban" &&
                !item.event_id,
        );
        const canMerge =
            window.userRole !== "user" && allUniqueInStock.length >= 2;

        const badgeCount =
            groupRows.reduce(
                (sum, row) =>
                    sum +
                    (Number(row.quantity) || 0) +
                    (Number(row.out_quantity) || 0),
                0,
            ) + uniqueRows.length;

        let groupActions = "";
        if (window.userRole !== "user") {
            groupActions = `
                <button class="action-btn btn-slim group-edit-btn"><i class="ph ph-pencil-simple"></i> Szerkesztés</button>`;
        }

        header.innerHTML = `
            <h3 class="group-title">
                <i class="ph ph-folder text-primary shrink-0"></i>
                <span class="truncate">${nev}</span>
                <span class="badge-pill">${badgeCount} db</span>
            </h3>
            <div class="group-actions">
                ${groupActions}
                <i class="ph-bold ph-caret-down dropdown-icon"></i>
            </div>
        `;

        const subItemsContainer = document.createElement("div");
        subItemsContainer.className = "group-content"; // Default to closed

        header.addEventListener("click", (e) => {
            if (e.target.closest(".group-edit-btn")) {
                e.stopPropagation();
                openGroupEditModal(nev, group);
                return;
            }
            const isExpanded = subItemsContainer.classList.toggle("expanded");
            header
                .querySelector(".dropdown-icon")
                .classList.toggle("is-open", isExpanded);
            updateToggleAllBtnState();
        });

        // Darabszámos tételek: egy sor, elérhető és kint lévő darabszámmal.
        groupRows.forEach((item) => {
            const subItem = document.createElement("div");
            subItem.className = "sub-item";
            const available = Number(item.quantity) || 0;
            const out = Number(item.out_quantity) || 0;

            let subItemActions = "";
            if (window.userRole !== "user") {
                subItemActions = `
                <div class="actions actions-tight">
                    <button class="action-btn group-checkout-btn" data-id="${item.id}" ${available <= 0 ? "disabled" : ""}>
                        <i class="ph ph-export"></i>
                        Kiadás
                    </button>
                    <button class="action-btn edit-btn" data-id="${item.id}"><i class="ph ph-pencil-simple"></i> Szerkesztés</button>
                    <button class="action-btn delete-btn" data-id="${item.id}"><i class="ph ph-trash"></i> Törlés</button>
                </div>`;
            }

            subItem.innerHTML = `
                <div class="flex-1">
                    <p class="item-code">
                        <strong>Kód:</strong> ${item.kod || "-"} | <strong class="text-primary">Kat:</strong> ${item.kategoria || "-"}
                    </p>
                    <div class="item-flags">
                        <span class="status ${available > 0 ? "szertarban" : "elvitt"}">
                            <i class="ph ${available > 0 ? "ph-check-circle" : "ph-warning-circle"}"></i> Elérhető: ${available} db
                        </span>
                        ${
                            out > 0
                                ? `<span class="status elvitt"><i class="ph ph-warning-circle"></i> Kint: ${out} db</span>`
                                : ""
                        }
                        ${item.javitas ? `<span class="status repair"><i class="ph ph-wrench"></i> Javítás alatt</span>` : ""}
                    </div>
                    ${item.leiras && item.leiras !== "NULL" ? `<p class="item-note"><i class="ph ph-note"></i> ${item.leiras}</p>` : ""}
                </div>
                ${subItemActions}
            `;

            if (window.userRole !== "user") {
                subItem
                    .querySelector(".group-checkout-btn")
                    .addEventListener("click", (e) => {
                        e.stopPropagation();
                        if (available <= 0) {
                            openAlertModal(
                                "Figyelem",
                                "Nincs elérhető darab a kiadáshoz.",
                                "var(--warning-color)",
                            );
                            return;
                        }
                        openGroupCheckoutModal(item);
                    });

                subItem
                    .querySelector(".edit-btn")
                    .addEventListener("click", (e) => {
                        e.stopPropagation();
                        openEditModal(item);
                    });

                subItem
                    .querySelector(".delete-btn")
                    .addEventListener("click", (e) => {
                        e.stopPropagation();
                        if (out > 0) {
                            openAlertModal(
                                "Nem törölhető",
                                `A(z) <strong>${item.nev}</strong> tételből még ${out} db ki van adva. Előbb hozd vissza az Aktív Kiadásokban.`,
                                "var(--warning-color)",
                            );
                            return;
                        }
                        openConfirmModal(
                            "Törlés",
                            `Biztosan törlöd ezt a tételt: <strong>${item.nev}</strong> (${available} db)?`,
                            "delete",
                            item,
                            "var(--danger-color)",
                        );
                    });
            }

            subItemsContainer.appendChild(subItem);
        });

        uniqueRows.forEach((item) => {
            const subItem = document.createElement("div");
            subItem.className = "sub-item";
            const isSzertar = item.allapot === "szertarban";
            const statusText = isSzertar ? "Szertárban" : "Elvitt";
            const statusIcon = isSzertar
                ? "ph-check-circle"
                : "ph-warning-circle";

            const borrowedInfo =
                item.elvitel && item.elvitte
                    ? `<span class="borrowed-info">
                         <i class="ph ph-user"></i> ${item.elvitte}, ${item.datum ? new Date(item.datum).toLocaleDateString() : ""} - ${item.datum_ig ? new Date(item.datum_ig).toLocaleDateString() : "Végtelenségig"}
                       </span>`
                    : "";

            let subItemActions = "";
            if (window.userRole !== "user") {
                subItemActions = `
                <div class="actions actions-tight">
                    <button class="action-btn toggle-status-btn" data-id="${item.id}">
                        <i class="ph ${isSzertar ? "ph-export" : "ph-download-simple"}"></i>
                        ${isSzertar ? "Kiadás" : "Visszavétel"}
                    </button>
                    <button class="action-btn edit-btn" data-id="${item.id}"><i class="ph ph-pencil-simple"></i> Szerkesztés</button>
                    <button class="action-btn delete-btn" data-id="${item.id}"><i class="ph ph-trash"></i> Törlés</button>
                </div>`;
            }

            subItem.innerHTML = `
                <div class="flex-1">
                    <p class="item-code">
                        <strong>Kód:</strong> ${item.kod || "-"} | <strong class="text-primary">Kat:</strong> ${item.kategoria || "-"}
                    </p>
                    <div class="item-flags">
                        <span class="status ${item.allapot}">
                            <i class="ph ${statusIcon}"></i> ${statusText}
                        </span> 
                        ${item.javitas ? `<span class="status repair"><i class="ph ph-wrench"></i> Javítás alatt</span>` : ""}
                        ${borrowedInfo}
                    </div>
                    ${item.leiras && item.leiras !== "NULL" ? `<p class="item-note"><i class="ph ph-note"></i> ${item.leiras}</p>` : ""}
                </div>
                ${subItemActions}
            `;

            // Add Event Listeners for the actions
            if (window.userRole !== "user") {
                const toggleBtn = subItem.querySelector(".toggle-status-btn");
                toggleBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    if (isSzertar) {
                        openCheckoutModal(item);
                    } else {
                        openConfirmModal(
                            "Visszavétel",
                            `Biztosan visszaveszed ezt a tételt: <strong>${item.nev}</strong>?`,
                            "return",
                            item,
                            "var(--primary-color)",
                        );
                    }
                });

                subItem
                    .querySelector(".edit-btn")
                    .addEventListener("click", (e) => {
                        e.stopPropagation();
                        openEditModal(item);
                    });

                subItem
                    .querySelector(".delete-btn")
                    .addEventListener("click", (e) => {
                        e.stopPropagation();
                        openConfirmModal(
                            "Törlés",
                            `Biztosan törlöd ezt a tételt: <strong>${item.nev}</strong>?`,
                            "delete",
                            item,
                            "var(--danger-color)",
                        );
                    });
            }

            subItemsContainer.appendChild(subItem);
        });

        if (canMerge) {
            const mergeRow = document.createElement("div");
            mergeRow.className = "group-merge-row";
            mergeRow.innerHTML = `<button class="action-btn btn-slim group-merge-btn"><i class="ph ph-git-merge"></i> Összevonás</button>`;
            mergeRow
                .querySelector(".group-merge-btn")
                .addEventListener("click", (e) => {
                    e.stopPropagation();
                    openConfirmModal(
                        "Egyedi tételek összevonása",
                        `Biztosan összevonod a(z) <strong>${nev}</strong> szertárban lévő egyedi tételit egy darabszámos tétellé?<br><br>Az összevont kódok a naplóba kerülnek.`,
                        "merge_group",
                        { name: nev },
                        "var(--primary-color)",
                        "Összevonás",
                    );
                });
            subItemsContainer.appendChild(mergeRow);
        }

        groupCard.appendChild(header);
        groupCard.appendChild(subItemsContainer);
        storageList.appendChild(groupCard);
    }
}

// --- VIEW 2: BULK LOAN LOGIC (ÚJ KIADÁS) ---
function renderBulkTabs(items) {
    const tabsContainer = document.getElementById("bulkLocationTabs");
    if (!tabsContainer) return;

    const defaultLocations = APP_CONFIG.inventory.locations.map((l) => l.value);
    const dbLocations = items.map((i) => i.helyszin).filter(Boolean);
    const locations = [
        "All",
        ...new Set([...defaultLocations, ...dbLocations]),
    ];

    if (!locations.includes(currentBulkTab)) currentBulkTab = "All";

    tabsContainer.innerHTML = "";
    locations.forEach((loc) => {
        const btn = document.createElement("button");
        btn.className = `tab-btn ${loc === currentBulkTab ? "active" : ""}`;
        btn.textContent = loc === "All" ? "Összes" : formatLocation(loc);
        btn.onclick = () => {
            currentBulkTab = loc;
            renderBulkLoanItems();
        };
        tabsContainer.appendChild(btn);
    });
}

async function renderBulkLoanItems() {
    const items = await dbGetAllItems();
    // Kiadható tételek: szertárban lévő egyedi tárgyak és a darabszámos
    // tételek, amelyekből van elérhető darab.
    let availableItems = items.filter(
        (i) =>
            (i.item_type === "group" && (Number(i.quantity) || 0) > 0) ||
            (i.item_type !== "group" && i.allapot === "szertarban"),
    );

    renderBulkTabs(availableItems);

    if (currentBulkTab !== "All") {
        availableItems = availableItems.filter(
            (i) => i.helyszin === currentBulkTab,
        );
    }

    const searchVal = (
        document.getElementById("bulkSearchInput")?.value || ""
    ).toLowerCase();
    const sortVal =
        document.getElementById("bulkSortSelect")?.value || "name_asc";

    if (searchVal) {
        availableItems = availableItems.filter(
            (item) =>
                (item.nev && item.nev.toLowerCase().includes(searchVal)) ||
                (item.kod && item.kod.toLowerCase().includes(searchVal)),
        );
    }

    const bulkGrid = document.getElementById("bulkLoanList");
    if (!bulkGrid) return;
    bulkGrid.innerHTML = "";

    // Ensure counter is accurate based on current selection
    updateBulkCounter();

    // Egyedi és darabszámos tételek név szerint csoportosítva.
    const groupedUnique = {};
    const groupedCountable = {};
    availableItems.forEach((item) => {
        const key = item.nev || "Egyéb";
        if (item.item_type === "group") {
            if (!groupedCountable[key]) groupedCountable[key] = [];
            groupedCountable[key].push(item);
        } else {
            if (!groupedUnique[key]) groupedUnique[key] = [];
            groupedUnique[key].push(item);
        }
    });

    const sortedKeys = [
        ...new Set([
            ...Object.keys(groupedUnique),
            ...Object.keys(groupedCountable),
        ]),
    ].sort((a, b) => {
        if (sortVal === "name_desc") return b.localeCompare(a);
        return a.localeCompare(b);
    });

    for (const key of sortedKeys) {
        const group = groupedUnique[key] || [];
        const countableRows = groupedCountable[key] || [];
        const groupHeader = document.createElement("div");
        groupHeader.className = "bulk-group-header";

        const title = document.createElement("h3");
        const icon = "ph-folder-open";
        title.innerHTML = `<i class="ph ${icon} text-primary"></i> ${key}`;
        title.className = "bulk-group-title";

        groupHeader.appendChild(title);

        let selectAllBtn = null;
        if (group.length > 0) {
            selectAllBtn = document.createElement("button");
            selectAllBtn.className = "btn-secondary btn-slim";
            const allSelected = group.every((item) =>
                bulkSelectedIds.has(item.id),
            );
            if (allSelected) {
                selectAllBtn.innerHTML =
                    "<i class='ph ph-x-square'></i> Csoport törlése";
            } else {
                selectAllBtn.innerHTML =
                    "<i class='ph ph-check-square'></i> Csoport kijelölése";
            }

            selectAllBtn.onclick = () => {
                if (allSelected) {
                    group.forEach((item) => bulkSelectedIds.delete(item.id));
                } else {
                    group.forEach((item) => bulkSelectedIds.add(item.id));
                }
                renderBulkLoanItems();
            };
            groupHeader.appendChild(selectAllBtn);
        }
        bulkGrid.appendChild(groupHeader);

        // Darabszámos tételek: mennyiség mező a jelölőnégyzet helyett.
        countableRows
            .sort((a, b) => (a.kod || "").localeCompare(b.kod || ""))
            .forEach((item) => {
                const available = Math.max(
                    0,
                    parseInt(item.quantity, 10) || 0,
                );
                let current = Number(bulkGroupQuantities.get(item.id)) || 0;
                if (current > available) {
                    current = available;
                    bulkGroupQuantities.set(item.id, current);
                }
                const card = document.createElement("div");
                card.className = "sub-item bulk-countable-row";
                card.dataset.groupId = item.id;
                card.innerHTML = `
                <div class="w-full">
                    <p class="bulk-item-code"><strong>${item.nev || key}</strong> <span class="badge-pill">Darabszámos</span></p>
                    <p class="bulk-item-meta"><i class="ph ph-map-pin"></i> Hely: ${formatLocation(item.helyszin)} · Kód: ${item.kod || "-"} · Elérhető: ${available} db</p>
                    <div class="bulk-group-qty-row">
                        <label for="bulkGroupQty-${item.id}">Kiadandó mennyiség (db):</label>
                        <input type="number" id="bulkGroupQty-${item.id}" class="field bulk-group-qty-input" min="0" max="${available}" step="1" value="${current > 0 ? current : ""}" data-group-id="${item.id}" />
                    </div>
                </div>`;
                const input = card.querySelector(".bulk-group-qty-input");
                input.addEventListener("input", () => {
                    let qty = parseInt(input.value, 10);
                    if (!Number.isFinite(qty) || qty < 0) qty = 0;
                    if (qty > available) {
                        qty = available;
                        input.value = String(qty);
                    }
                    if (qty > 0) bulkGroupQuantities.set(item.id, qty);
                    else bulkGroupQuantities.delete(item.id);
                    updateBulkCounter();
                });
                input.addEventListener("click", (e) => e.stopPropagation());
                bulkGrid.appendChild(card);
            });

        group.sort((a, b) => (a.kod || "").localeCompare(b.kod || ""));

        group.forEach((item) => {
            const card = document.createElement("div");
            card.className = "sub-item selectable-item";
            if (bulkSelectedIds.has(item.id)) {
                card.classList.add("selected-for-loan");
            }
            card.dataset.id = item.id;
            card.innerHTML = `
                <div class="w-full">
                    <p class="bulk-item-code"><strong>Kód:</strong> ${item.kod || "-"}</p>
                    <p class="bulk-item-meta"><i class="ph ph-map-pin"></i> Hely: ${formatLocation(item.helyszin)}</p>
                </div>
            `;

            card.addEventListener("click", () => {
                card.classList.toggle("selected-for-loan");
                if (bulkSelectedIds.has(item.id))
                    bulkSelectedIds.delete(item.id);
                else bulkSelectedIds.add(item.id);
                // A csoport gomb felirata kövesse az aktuális kijelölést.
                const groupSelected = group.every((i) =>
                    bulkSelectedIds.has(i.id),
                );
                selectAllBtn.innerHTML = groupSelected
                    ? "<i class='ph ph-x-square'></i> Csoport törlése"
                    : "<i class='ph ph-check-square'></i> Csoport kijelölése";
                updateBulkCounter();
            });

            bulkGrid.appendChild(card);
        });
    }
}

function getBulkGroupSelection() {
    return [...bulkGroupQuantities.entries()]
        .filter(([, quantity]) => Number(quantity) > 0)
        .map(([itemId, quantity]) => ({
            itemId: Number(itemId),
            quantity: Number(quantity),
        }));
}
window.getBulkGroupSelection = getBulkGroupSelection;

// Egyetlen közös számláló: eszközök + fogyóeszközök. Mindkettő lehet üres,
// de legalább az egyik kell a mentéshez.
function updateBulkCounter() {
    const groupCount = getBulkGroupSelection().length;
    const equipmentCount = bulkSelectedIds.size + groupCount;
    const consumableCount = window.getBulkIssueSelection
        ? window.getBulkIssueSelection().length
        : 0;
    const total = equipmentCount + consumableCount;

    const selectedCount = document.getElementById("bulkSelectedCount");
    if (selectedCount) selectedCount.textContent = total;

    const equipmentMeta = document.getElementById("bulkEquipmentMeta");
    if (equipmentMeta) {
        equipmentMeta.textContent =
            equipmentCount > 0 ? `${equipmentCount} kiválasztva` : "";
    }

    const issueMeta = document.getElementById("bulkIssueMeta");
    if (issueMeta) {
        issueMeta.textContent =
            consumableCount > 0 ? `${consumableCount} tétel` : "";
    }

    const issueSelectedCount = document.getElementById(
        "bulkIssueSelectedCount",
    );
    if (issueSelectedCount) {
        issueSelectedCount.textContent =
            consumableCount > 0 ? `${consumableCount} tétel érintett` : "";
    }

    const mobileCount = document.getElementById("bulkMobileCount");
    if (mobileCount) mobileCount.textContent = total;

    const disabled = total === 0;
    const submitBtn = document.getElementById("bulkSubmitBtn");
    if (submitBtn) submitBtn.disabled = disabled;
    const mobileSubmitBtn = document.getElementById("bulkMobileSubmitBtn");
    if (mobileSubmitBtn) mobileSubmitBtn.disabled = disabled;
}
window.updateBulkCounter = updateBulkCounter;

window.hasBulkEquipmentSelection = () => bulkSelectedIds.size > 0;

// A kijelölések törlése a „Több tétel kiadása” nézetből is hívható.
window.clearBulkEquipmentSelection = () => {
    bulkSelectedIds.clear();
    bulkGroupQuantities.clear();
    renderBulkLoanItems();
};

document
    .getElementById("bulkLoanForm")
    .addEventListener("submit", async (e) => {
        e.preventDefault();
        const borrowedBy = document.getElementById("bulkBorrowedBy").value;
        const borrowedDate = document.getElementById("bulkBorrowedDate").value;
        const borrowedEndDate = document.getElementById(
            "bulkBorrowedEndDate",
        ).value;
        const descriptionNote =
            document.getElementById("bulkDescription").value;
        const eventTitle =
            document.getElementById("bulkEventTitle")?.value.trim() || "";
        const consumableItems = window.getBulkIssueSelection
            ? window.getBulkIssueSelection()
            : [];
        const groupItems = getBulkGroupSelection();

        if (
            bulkSelectedIds.size === 0 &&
            consumableItems.length === 0 &&
            groupItems.length === 0
        ) {
            openAlertModal(
                "Figyelem",
                "Válassz ki legalább egy elemet!",
                "var(--warning-color)",
            );
            return;
        }

        const submitBtn = document.getElementById("bulkSubmitBtn");
        submitBtn.innerHTML =
            '<i class="ph ph-spinner ph-spin"></i> Feldolgozás...';
        submitBtn.disabled = true;

        // Esemény létrehozása: eszközök + fogyóeszközök egy kiadásban
        let eventResult;
        try {
            const res = await fetch("/api/events", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    title: eventTitle || borrowedBy,
                    borrowerName: borrowedBy,
                    startDate: borrowedDate,
                    dueDate: borrowedEndDate,
                    notes: descriptionNote,
                    items: consumableItems.map((i) => ({
                        consumableId: i.consumableId,
                        quantity: i.quantity,
                    })),
                    equipmentIds: [...bulkSelectedIds],
                    groupItems,
                }),
            });
            eventResult = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(
                    eventResult.error || "Nem sikerült rögzíteni a kiadást.",
                );
            }
        } catch (err) {
            submitBtn.innerHTML =
                '<i class="ph ph-check-circle"></i> Kiadás Mentése';
            updateBulkCounter();
            openAlertModal("Hiba", err.message, "var(--danger-color)");
            return;
        }

        const allItems = await dbGetAllItems();

        // Fetch and group items for the email
        const groupedItemsForEmail = {};
        Array.from(bulkSelectedIds).forEach((id) => {
            const item = allItems.find((i) => i.id == id);
            const nev = item ? item.nev : "Ismeretlen tétel";
            const kod = item && item.kod ? item.kod : "-";

            if (!groupedItemsForEmail[nev]) {
                groupedItemsForEmail[nev] = [];
            }
            groupedItemsForEmail[nev].push(kod);
        });

        const itemNamesForEmail = Object.entries(groupedItemsForEmail).map(
            ([nev, kodok]) => {
                return `${nev} ${kodok.length} db, (${kodok.join(", ")})`;
            },
        );

        const groupNamesForEmail = groupItems.map((g) => {
            const item = allItems.find((i) => i.id == g.itemId);
            const nev = item ? item.nev : "Ismeretlen tétel";
            const kod = item && item.kod ? `, (${item.kod})` : "";
            return `${nev} ${g.quantity} db${kod}`;
        });

        // Send bulk email
        await sendEmailNotification(
            [
                ...itemNamesForEmail,
                ...groupNamesForEmail,
                ...consumableItems.map((i) =>
                    `${i.name} ${i.quantity} ${i.unitLabel}`.trim(),
                ),
            ],
            borrowedBy,
            [eventTitle || borrowedBy, descriptionNote]
                .filter(Boolean)
                .join(" – "),
            `${new Date(borrowedDate).toLocaleDateString()} - ${new Date(borrowedEndDate).toLocaleDateString()}`,
        );

        openAlertModal(
            "Siker!",
            `Kiadás rögzítve: ${eventResult.consumables || 0} fogyóeszköz, ${eventResult.equipment || 0} eszköz, ${eventResult.groupItems || 0} darabszámos tétel.`,
            "var(--success-color)",
        );
        document.getElementById("bulkLoanForm").reset();
        bulkSelectedIds.clear();
        bulkGroupQuantities.clear();
        window.resetBulkIssuePanel?.();
        renderBulkLoanItems();

        // Auto-switch to Manage Loans view to see result
        switchView("view-manage-loans");
        submitBtn.innerHTML =
            '<i class="ph ph-check-circle"></i> Kiadás Mentése';
        updateBulkCounter();
    });

// --- VIEW 3: MANAGE LOANS LOGIC ---
async function renderManageLoans() {
    const items = await dbGetAllItems();
    // Only show items that are currently loaned out
    const loanedItems = items.filter((i) => i.allapot === "elvitt");

    const listContainer = document.getElementById("activeLoansList");
    if (!listContainer) return;
    listContainer.innerHTML = "";

    if (loanedItems.length === 0) {
        listContainer.innerHTML =
            "<p class='text-muted text-italic'>Jelenleg nincs kiadott tétel.</p>";
        return;
    }

    // Group the loaned items
    const groupedLoans = {};
    loanedItems.forEach((item) => {
        const borrower = item.elvitte || "Ismeretlen";
        const date = item.datum || "Nincs";
        const endDate = item.datum_ig || "Nincs";
        const kiadta = item.kiadta || "Ismeretlen";
        const note = item.leiras && item.leiras !== "NULL" ? item.leiras : "";
        const key = `${borrower}_${date}_${endDate}_${note}_${kiadta}`;

        if (!groupedLoans[key]) {
            groupedLoans[key] = {
                borrower: borrower,
                date: item.datum,
                endDate: item.datum_ig,
                note: note,
                kiadta: kiadta,
                items: [],
            };
        }
        groupedLoans[key].items.push(item);
    });

    Object.values(groupedLoans).forEach((group) => {
        const record = document.createElement("div");
        record.className = "loan-record";
        record.classList.add("loan-record--stack");

        const header = document.createElement("div");
        header.className = "loan-record-header";

        header.innerHTML = `
            <div class="loan-info">
                <h3 class="loan-record-title">
                    <i class="ph-fill ph-user"></i> ${group.borrower}
                </h3>
                <p><i class="ph-bold ph-calendar-blank text-muted"></i> <strong>Kiadás Dátuma:</strong> ${group.date ? new Date(group.date).toLocaleDateString() : "Ismeretlen"} - ${group.endDate ? new Date(group.endDate).toLocaleDateString() : "Végtelenségig"}</p>
                <p class="mt-8"><i class="ph-bold ph-identification-card text-muted"></i> <strong>Kiadta:</strong> ${group.kiadta}</p>
                ${group.note ? `<p class="text-muted text-italic mt-8"><i class="ph ph-note"></i> ${group.note}</p>` : ""}
            </div>
            <div>
                <button class="return-all-btn return-btn return-all-btn--soft">
                    <i class="ph-bold ph-check-square"></i> Összes Visszavétele
                </button>
            </div>
        `;

        const returnAllBtn = header.querySelector(".return-all-btn");

        returnAllBtn.addEventListener("click", () => {
            openConfirmModal(
                "Összes Visszavétele",
                `Biztosan visszaveszed az összes tételt ettől: <strong>${group.borrower}</strong>?`,
                "return_all",
                group.items,
                "var(--primary-color)",
                "Visszavétel",
            );
        });

        const itemsContainer = document.createElement("div");
        itemsContainer.className = "loan-items";

        group.items.forEach((item) => {
            const itemRow = document.createElement("div");
            itemRow.className = "loan-item-row";

            itemRow.innerHTML = `
                <div>
                    <strong class="loan-item-name">${item.nev}</strong> 
                    <span class="loan-item-code">(Kód: ${item.kod || "-"})</span>
                </div>
                <button class="return-single-btn return-btn btn-tight btn-compact" data-id="${item.id}">
                    <i class="ph-bold ph-download-simple"></i> Visszavétel
                </button>
            `;

            // Setup single return button functionality
            const returnSingleBtn = itemRow.querySelector(".return-single-btn");
            returnSingleBtn.addEventListener("click", () => {
                openConfirmModal(
                    "Visszavétel",
                    `Visszaveszed ezt a tételt: <strong>${item.nev}</strong>?`,
                    "return",
                    item,
                    "var(--primary-color)",
                    "Visszavétel",
                );
            });

            itemsContainer.appendChild(itemRow);
        });

        record.appendChild(header);
        record.appendChild(itemsContainer);
        listContainer.appendChild(record);
    });
}

// --- VIEW 4: ADD NEW ITEM LOGIC ---

document.getElementById("addItemForm").addEventListener("submit", async (e) => {
    e.preventDefault();

    const name = document.getElementById("itemName").value;
    const code = document.getElementById("itemCode").value;
    const description = document.getElementById("itemDescription").value;
    const location = document.getElementById("itemLocation").value;
    const category = document.getElementById("itemCategory").value;
    const status = "szertarban";
    const elvitel = false;
    const elvitte = null;
    const datum = null;
    const datum_ig = null;

    const itemType =
        document.getElementById("itemType")?.value === "group"
            ? "group"
            : "unique";
    let quantity = 1;
    if (itemType === "group") {
        const rawQty = document.getElementById("itemQuantity")?.value;
        const parsedQty = Number(rawQty);
        if (
            String(rawQty ?? "").trim() === "" ||
            !Number.isInteger(parsedQty) ||
            parsedQty < 1
        ) {
            openAlertModal(
                "Figyelem",
                "Adj meg legalább 1 darabot a darabszámos tételhez.",
                "var(--warning-color)",
            );
            return;
        }
        quantity = parsedQty;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.innerHTML;
    submitBtn.innerHTML = '<i class="ph ph-spinner ph-spin"></i> Hozzáadás...';
    submitBtn.disabled = true;

    await executeSQL(
        `INSERT INTO szertar (nev, kod, sorszam, helyszin, allapot, elvitel, elvitte, datum, datum_ig, leiras, kategoria, item_type, quantity)
         VALUES ($1, $2, (SELECT COALESCE(MAX(sorszam), 0) + 1 FROM szertar), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
            name,
            code,
            location,
            status,
            elvitel,
            elvitte,
            datum,
            datum_ig,
            description,
            category,
            itemType,
            quantity,
        ],
        `Létrehozta: ${name} (${code})`,
    );

    document.getElementById("addItemForm").reset();
    // A típuskártyák és a darabszám mező vizuális visszaállítása.
    document.querySelectorAll("#addTypeGrid .loc-card").forEach((card) => {
        card.classList.toggle("selected", card.dataset.val === "unique");
    });
    document.getElementById("itemType").value = "unique";
    document.getElementById("itemQuantityGroup")?.classList.add("is-hidden");
    openAlertModal(
        "Siker!",
        "Új elem sikeresen hozzáadva!",
        "var(--success-color)",
    );
    switchView("view-inventory");

    submitBtn.innerHTML = originalText;
    submitBtn.disabled = false;
});

// Boot up the main view on load is now handled in checkAuth()

export { renderItems, renderTabs, renderBulkLoanItems, renderManageLoans };
