import { executeSQL, dbGetAllItems, sendEmailNotification } from "./api.js";
import { switchView } from "./main.js";
import { formatLocation, openCheckoutModal, openEditModal, openGroupEditModal, openConfirmModal, setupLocationCards } from "./ui.js";

const storageList = document.getElementById("storageList");
const tabsContainer = document.getElementById("locationTabs");
const noItemsMessage = document.getElementById("noItemsMessage");

// --- STATE ---
let currentTab = "All";
let currentBulkTab = "All";
let currentStatus = "all";
let bulkSelectedIds = new Set(); // Stores IDs selected for bulk loan


// --- VIEW 1: INVENTORY LOGIC ---
const statusTabs = document.getElementById("statusTabs");
const categoryFilterDropdown = document.getElementById("categoryFilter");
const toggleAllGroupsBtn = document.getElementById("toggleAllGroupsBtn");
const toggleAllGroupsText = document.getElementById("toggleAllGroupsText");

function updateToggleAllBtnState() {
    if (!toggleAllGroupsBtn || !toggleAllGroupsText) return;
    const allGroups = document.querySelectorAll(
        "#storageList .group-content",
    );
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
                if (icon) icon.style.transform = "rotate(180deg)";
            } else {
                group.classList.remove("expanded");
                if (icon) icon.style.transform = "rotate(0deg)";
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

function renderTabs(items) {
    if (!tabsContainer) return;
    const defaultLocations = [
        "folyoso",
        "1. arkad",
        "2. arkad",
        "3. arkad",
    ];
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

async function renderItems() {
    const items = await dbGetAllItems();
    renderTabs(items);

    // Populate Category Filter
    if (categoryFilterDropdown) {
        const currentCat = categoryFilterDropdown.value;
        const dbCategories = items.map((i) => i.kategoria).filter(Boolean);
        const categories = [
            ...new Set(["sator", "szerszam", ...dbCategories]),
        ];

        if (categories.includes(currentCat))
            categoryFilterDropdown.value = currentCat;
    }

    let filteredItems =
        currentTab === "All"
            ? items
            : items.filter((item) => item.helyszin === currentTab);
    if (currentStatus !== "all") {
        filteredItems = filteredItems.filter(
            (item) => item.allapot === currentStatus,
        );
    }
    if (categoryFilterDropdown && categoryFilterDropdown.value !== "all") {
        filteredItems = filteredItems.filter(
            (item) => item.kategoria === categoryFilterDropdown.value,
        );
    }

    storageList.innerHTML = "";

    if (toggleAllGroupsText) {
        toggleAllGroupsText.innerText = "Összes kinyitása";
        const btnIcon = toggleAllGroupsBtn.querySelector("i");
        if (btnIcon) btnIcon.className = "ph ph-arrows-out-line-vertical";
    }

    if (filteredItems.length === 0) {
        if (noItemsMessage) noItemsMessage.style.display = "block";
        return;
    } else {
        if (noItemsMessage) noItemsMessage.style.display = "none";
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

        let groupActions = "";
        if (window.userRole !== "user") {
            groupActions = `<button class="action-btn group-edit-btn" style="padding: 4px 8px; font-size: 0.8em;"><i class="ph ph-pencil-simple"></i> Szerkesztés</button>`;
        }

        header.innerHTML = `
            <h3 style="margin: 0; font-size: 1.25rem; transition: color 0.2s; display:flex; align-items:center; gap:8px;">
                <i class="ph ph-folder" style="color: var(--primary-color); flex-shrink:0;"></i>
                <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${nev}</span>
                <span style="color: var(--text-muted); font-size: 0.8em; background: var(--nav-bg); padding: 2px 8px; border-radius: 12px; flex-shrink:0; white-space:nowrap;">${group.length} db</span>
            </h3>
            <div style="display:flex; align-items:center; gap:10px; flex-shrink:0;">
                ${groupActions}
                <i class="ph-bold ph-caret-down dropdown-icon" style="font-size: 1.2em; transition: transform 0.3s; color: var(--text-muted);"></i>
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
            const isExpanded =
                subItemsContainer.classList.toggle("expanded");
            header.querySelector(".dropdown-icon").style.transform =
                isExpanded ? "rotate(180deg)" : "rotate(0deg)";
            updateToggleAllBtnState();
        });

        group.forEach((item) => {
            const subItem = document.createElement("div");
            subItem.className = "sub-item";
            const isSzertar = item.allapot === "szertarban";
            const statusText = isSzertar ? "Szertárban" : "Elvitt";
            const statusIcon = isSzertar
                ? "ph-check-circle"
                : "ph-warning-circle";

            const borrowedInfo =
                item.elvitel && item.elvitte
                    ? `<span style="color: var(--danger-color); font-weight: 600; font-size: 0.9em; display:flex; align-items:center; gap:4px; margin-top:4px;">
                         <i class="ph ph-user"></i> ${item.elvitte}, ${item.datum ? new Date(item.datum).toLocaleDateString() : ""} - ${item.datum_ig ? new Date(item.datum_ig).toLocaleDateString() : "Végtelenségig"}
                       </span>`
                    : "";

            let subItemActions = "";
            if (window.userRole !== "user") {
                subItemActions = `
                <div class="actions" style="margin-top: 0; align-items: center; display: flex; flex-wrap: wrap; gap: 8px;">
                    <button class="action-btn toggle-status-btn" data-id="${item.id}">
                        <i class="ph ${isSzertar ? "ph-export" : "ph-download-simple"}"></i>
                        ${isSzertar ? "Kiadás" : "Visszavétel"}
                    </button>
                    <button class="action-btn edit-btn" data-id="${item.id}"><i class="ph ph-pencil-simple"></i> Szerkesztés</button>
                    <button class="action-btn delete-btn" data-id="${item.id}"><i class="ph ph-trash"></i> Törlés</button>
                </div>`;
            }

            subItem.innerHTML = `
                <div style="flex: 1;">
                    <p style="margin: 0; font-size: 0.95em; color: var(--text-main);">
                        <strong>Kód:</strong> ${item.kod || "-"} | <strong style="color:var(--primary-color);">Kat:</strong> ${item.kategoria || "-"}
                    </p>
                    <div style="margin: 6px 0 0 0; display:flex; flex-direction:column; gap:2px;">
                        <span class="status ${item.allapot}">
                            <i class="ph ${statusIcon}"></i> ${statusText}
                        </span> 
                        ${borrowedInfo}
                    </div>
                    ${item.leiras && item.leiras !== "NULL" ? `<p style="margin: 8px 0 0 0; font-size: 0.85em; color: var(--text-muted); font-style: italic;"><i class="ph ph-note"></i> ${item.leiras}</p>` : ""}
                </div>
                ${subItemActions}
            `;

            // Add Event Listeners for the actions
            if (window.userRole !== "user") {
                const toggleBtn =
                    subItem.querySelector(".toggle-status-btn");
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

        groupCard.appendChild(header);
        groupCard.appendChild(subItemsContainer);
        storageList.appendChild(groupCard);
    }
}


// --- VIEW 2: BULK LOAN LOGIC (ÚJ KIADÁS) ---
function renderBulkTabs(items) {
    const tabsContainer = document.getElementById("bulkLocationTabs");
    if (!tabsContainer) return;

    const defaultLocations = [
        "folyoso",
        "1. arkad",
        "2. arkad",
        "3. arkad",
    ];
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
    // Only show items currently in storage
    let availableItems = items.filter((i) => i.allapot === "szertarban");

    renderBulkTabs(availableItems);

    if (currentBulkTab !== "All") {
        availableItems = availableItems.filter(
            (i) => i.helyszin === currentBulkTab,
        );
    }

    const searchVal =
        document.getElementById("bulkSearchInput")?.value.toLowerCase() ||
        "";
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

    // Group them visually for easier selection
    const grouped = {};
    availableItems.forEach((item) => {
        let key = item.nev || "Egyéb";
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(item);
    });

    // Sort the groups
    const sortedKeys = Object.keys(grouped).sort((a, b) => {
        if (sortVal === "name_desc") return b.localeCompare(a);
        return a.localeCompare(b);
    });

    for (const key of sortedKeys) {
        const group = grouped[key];
        const groupHeader = document.createElement("div");
        groupHeader.style.gridColumn = "1 / -1";
        groupHeader.style.borderBottom =
            "2px solid var(--container-border)";
        groupHeader.style.paddingBottom = "8px";
        groupHeader.style.marginTop = "10px";
        groupHeader.style.display = "flex";
        groupHeader.style.justifyContent = "space-between";
        groupHeader.style.alignItems = "center";

        const title = document.createElement("h3");
        const icon = "ph-folder-open";
        title.innerHTML = `<i class="ph ${icon}" style="color: var(--primary-color);"></i> ${key}`;
        title.style.margin = "0";

        const selectAllBtn = document.createElement("button");
        selectAllBtn.className = "btn-secondary";
        selectAllBtn.style.padding = "4px 8px";
        selectAllBtn.style.fontSize = "0.85em";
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

        groupHeader.appendChild(title);
        groupHeader.appendChild(selectAllBtn);
        bulkGrid.appendChild(groupHeader);

        group.sort((a, b) => (a.kod || "").localeCompare(b.kod || ""));

        group.forEach((item) => {
            const card = document.createElement("div");
            card.className = "sub-item selectable-item";
            if (bulkSelectedIds.has(item.id)) {
                card.classList.add("selected-for-loan");
            }
            card.dataset.id = item.id;
            card.innerHTML = `
                <div style="width:100%;">
                    <p style="margin:0; font-weight:500; color:var(--text-main);"><strong>Kód:</strong> ${item.kod || "-"}</p>
                    <p style="margin:4px 0 0 0; font-size: 0.85em; color: var(--text-muted);"><i class="ph ph-map-pin"></i> Hely: ${formatLocation(item.helyszin)}</p>
                </div>
            `;

            card.addEventListener("click", () => {
                card.classList.toggle("selected-for-loan");
                if (bulkSelectedIds.has(item.id))
                    bulkSelectedIds.delete(item.id);
                else bulkSelectedIds.add(item.id);
                updateBulkCounter();
            });

            bulkGrid.appendChild(card);
        });
    }
}

function updateBulkCounter() {
    document.getElementById("bulkSelectedCount").textContent =
        bulkSelectedIds.size;
    const consumableCount = window.getBulkIssueSelection
        ? window.getBulkIssueSelection().length
        : 0;
    document.getElementById("bulkSubmitBtn").disabled =
        bulkSelectedIds.size === 0 && consumableCount === 0;
}

window.hasBulkEquipmentSelection = () => bulkSelectedIds.size > 0;

document
    .getElementById("bulkLoanForm")
    .addEventListener("submit", async (e) => {
        e.preventDefault();
        const borrowedBy = document.getElementById("bulkBorrowedBy").value;
        const borrowedDate =
            document.getElementById("bulkBorrowedDate").value;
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

        if (bulkSelectedIds.size === 0 && consumableItems.length === 0) {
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
            submitBtn.disabled = false;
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

        // Send bulk email
        await sendEmailNotification(
            [
                ...itemNamesForEmail,
                ...consumableItems.map(
                    (i) => `${i.name} ${i.quantity} ${i.unitLabel}`.trim(),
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
            `Kiadás rögzítve: ${eventResult.consumables || 0} fogyóeszköz, ${eventResult.equipment || 0} eszköz.`,
            "var(--success-color)",
        );
        document.getElementById("bulkLoanForm").reset();
        bulkSelectedIds.clear();
        window.resetBulkIssuePanel?.();
        renderBulkLoanItems();

        // Auto-switch to Manage Loans view to see result
        switchView("view-manage-loans");
        submitBtn.innerHTML =
            '<i class="ph ph-check-circle"></i> Kiadás Mentése';
        submitBtn.disabled = false;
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
            "<p style='color: var(--text-muted); font-style: italic;'>Jelenleg nincs kiadott tétel.</p>";
        return;
    }

    // Group the loaned items
    const groupedLoans = {};
    loanedItems.forEach((item) => {
        const borrower = item.elvitte || "Ismeretlen";
        const date = item.datum || "Nincs";
        const endDate = item.datum_ig || "Nincs";
        const kiadta = item.kiadta || "Ismeretlen";
        const note =
            item.leiras && item.leiras !== "NULL" ? item.leiras : "";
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
        record.style.flexDirection = "column";
        record.style.alignItems = "stretch";
        record.style.gap = "20px";

        const header = document.createElement("div");
        header.style.display = "flex";
        header.style.justifyContent = "space-between";
        header.style.alignItems = "flex-start";
        header.style.flexWrap = "wrap";
        header.style.gap = "15px";
        header.style.borderBottom = "1px solid var(--container-border)";
        header.style.paddingBottom = "15px";

        header.innerHTML = `
            <div class="loan-info">
                <h3 style="margin: 0 0 10px 0; color: var(--warning-color); display:flex; align-items:center; gap:8px;">
                    <i class="ph-fill ph-user"></i> ${group.borrower}
                </h3>
                <p><i class="ph-bold ph-calendar-blank" style="color:var(--text-muted);"></i> <strong>Kiadás Dátuma:</strong> ${group.date ? new Date(group.date).toLocaleDateString() : "Ismeretlen"} - ${group.endDate ? new Date(group.endDate).toLocaleDateString() : "Végtelenségig"}</p>
                <p style="margin-top: 8px;"><i class="ph-bold ph-identification-card" style="color:var(--text-muted);"></i> <strong>Kiadta:</strong> ${group.kiadta}</p>
                ${group.note ? `<p style="color: var(--text-muted); font-style: italic; margin-top: 8px;"><i class="ph ph-note"></i> ${group.note}</p>` : ""}
            </div>
            <div>
                <button class="return-all-btn return-btn" style="background: var(--nav-bg); color: var(--text-main); border: 1px solid var(--container-border); box-shadow: none;">
                    <i class="ph-bold ph-check-square"></i> Összes Visszavétele
                </button>
            </div>
        `;

        const returnAllBtn = header.querySelector(".return-all-btn");
        returnAllBtn.addEventListener(
            "mouseover",
            () =>
                (returnAllBtn.style.background = "var(--container-border)"),
        );
        returnAllBtn.addEventListener(
            "mouseout",
            () => (returnAllBtn.style.background = "var(--nav-bg)"),
        );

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
        itemsContainer.style.display = "flex";
        itemsContainer.style.flexDirection = "column";
        itemsContainer.style.gap = "10px";

        group.items.forEach((item) => {
            const itemRow = document.createElement("div");
            itemRow.style.display = "flex";
            itemRow.style.justifyContent = "space-between";
            itemRow.style.alignItems = "center";
            itemRow.style.padding = "12px 15px";
            itemRow.style.background = "var(--sub-item-bg)";
            itemRow.style.borderRadius = "8px";
            itemRow.style.border = "1px solid var(--sub-item-border)";
            itemRow.style.flexWrap = "wrap";
            itemRow.style.gap = "10px";

            itemRow.innerHTML = `
                <div>
                    <strong style="color: var(--text-main); font-size: 1.05em;">${item.nev}</strong> 
                    <span style="font-size: 0.85em; color: var(--text-muted); margin-left: 10px;">(Kód: ${item.kod || "-"})</span>
                </div>
                <button class="return-single-btn return-btn" data-id="${item.id}" style="padding: 8px 14px; font-size: 0.9em;">
                    <i class="ph-bold ph-download-simple"></i> Visszavétel
                </button>
            `;

            // Setup single return button functionality
            const returnSingleBtn =
                itemRow.querySelector(".return-single-btn");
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

document
    .getElementById("addItemForm")
    .addEventListener("submit", async (e) => {
        e.preventDefault();

        const name = document.getElementById("itemName").value;
        const code = document.getElementById("itemCode").value;
        const description =
            document.getElementById("itemDescription").value;
        const location = document.getElementById("itemLocation").value;
        const category = document.getElementById("itemCategory").value;
        const status = "szertarban";
        const elvitel = false;
        const elvitte = null;
        const datum = null;
        const datum_ig = null;

        const submitBtn = e.target.querySelector('button[type="submit"]');
        const originalText = submitBtn.innerHTML;
        submitBtn.innerHTML =
            '<i class="ph ph-spinner ph-spin"></i> Hozzáadás...';
        submitBtn.disabled = true;

        await executeSQL(
            `INSERT INTO szertar (nev, kod, sorszam, helyszin, allapot, elvitel, elvitte, datum, datum_ig, leiras, kategoria)
         VALUES ($1, $2, (SELECT COALESCE(MAX(sorszam), 0) + 1 FROM szertar), $3, $4, $5, $6, $7, $8, $9, $10)`,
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
            ],
            `Létrehozta: ${name} (${code})`
        );

        document.getElementById("addItemForm").reset();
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
