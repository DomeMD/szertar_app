document.addEventListener("DOMContentLoaded", () => {
    const storageList = document.getElementById("storageList");
    const tabsContainer = document.getElementById("locationTabs");
    const noItemsMessage = document.getElementById("noItemsMessage");

    // Theme Toggle Logic
    const themeToggleBtn = document.getElementById("themeToggle");
    const themeIcon = themeToggleBtn.querySelector("i");

    // Check Auth Status
    window.loggedInUser = null;
    window.userRole = null;
    async function checkAuth() {
        try {
            const res = await fetch("/api/auth/me");
            const data = await res.json();
            if (data.loggedIn) {
                window.loggedInUser = data.user;
                window.userRole = data.role || "user";
                document.getElementById("loginBtn").style.display = "none";
                document.getElementById("logoutBtn").style.display =
                    "inline-flex";
                document.getElementById("userNameSpan").innerText =
                    data.user.name || data.user.preferred_username;
                document.getElementById("loginOverlay").style.display = "none";

                enforceRoleUI();
                switchView("view-inventory");
            } else {
                window.loggedInUser = null;
                window.userRole = null;
                document.getElementById("loginBtn").style.display =
                    "inline-flex";
                document.getElementById("logoutBtn").style.display = "none";
                document.getElementById("loginOverlayText").innerHTML =
                    "A folytatáshoz bejelentkezés szükséges.";
                document.getElementById("loginOverlayBtn").style.display =
                    "inline-flex";
                document.getElementById("loginOverlay").style.display = "flex";
            }
        } catch (e) {
            console.error("Auth check failed:", e);
            document.getElementById("loginOverlayText").innerHTML =
                "Hiba történt a hitelesítés során.";
            document.getElementById("loginOverlayBtn").style.display =
                "inline-flex";
            document.getElementById("loginOverlay").style.display = "flex";
        }
    }
    checkAuth();

    function enforceRoleUI() {
        const role = window.userRole;
        const btnBulk = document.querySelector(
            '.nav-btn[data-view="view-bulk-loan"]',
        );
        const btnLoans = document.querySelector(
            '.nav-btn[data-view="view-manage-loans"]',
        );
        const btnAdd = document.querySelector(
            '.nav-btn[data-view="view-add-item"]',
        );
        const btnAdmin = document.getElementById("navAdminBtn");
        const btnConsumables = document.getElementById("navConsumablesBtn");

        if (role === "user") {
            if (btnBulk) btnBulk.remove();
            if (btnLoans) btnLoans.remove();
            if (btnAdd) btnAdd.remove();
            if (btnAdmin) btnAdmin.remove();
            if (btnConsumables) btnConsumables.remove();

            // Hard erase the HTML from the DOM so it cannot be inspected
            const viewsToErase = [
                "view-bulk-loan",
                "view-manage-loans",
                "view-add-item",
                "view-admin",
                "view-consumables",
            ];
            viewsToErase.forEach((id) => {
                const el = document.getElementById(id);
                if (el) el.remove();
            });
        } else if (role === "manager") {
            if (btnBulk) btnBulk.style.display = "inline-flex";
            if (btnLoans) btnLoans.style.display = "inline-flex";
            if (btnAdd) btnAdd.style.display = "inline-flex";
            if (btnConsumables) btnConsumables.style.display = "inline-flex";
            if (btnAdmin) btnAdmin.remove();

            // Hard erase admin HTML
            const adminEl = document.getElementById("view-admin");
            if (adminEl) adminEl.remove();
        } else if (role === "admin") {
            if (btnBulk) btnBulk.style.display = "inline-flex";
            if (btnLoans) btnLoans.style.display = "inline-flex";
            if (btnAdd) btnAdd.style.display = "inline-flex";
            if (btnConsumables) btnConsumables.style.display = "inline-flex";
            if (btnAdmin) btnAdmin.style.display = "inline-flex";

            // Load admin data
            loadAdminData();
        }
    }

    // Check local storage for theme (default to dark)
    const storedTheme = localStorage.getItem("theme");
    if (storedTheme === "light") {
        document.body.classList.remove("dark-mode");
        themeIcon.classList.replace("ph-sun", "ph-moon");
    } else {
        document.body.classList.add("dark-mode");
        themeIcon.classList.replace("ph-moon", "ph-sun");
    }

    themeToggleBtn.addEventListener("click", () => {
        document.body.classList.toggle("dark-mode");
        if (document.body.classList.contains("dark-mode")) {
            localStorage.setItem("theme", "dark");
            themeIcon.classList.replace("ph-moon", "ph-sun");
        } else {
            localStorage.setItem("theme", "light");
            themeIcon.classList.replace("ph-sun", "ph-moon");
        }
    });

    // --- BACKEND API ENDPOINT ---
    // (A backend biztonságosan végzi a kapcsolódást az /api/sql végponton keresztül)

    // --- EMAIL SETUP ---
    async function sendEmailNotification(items, borrower, reason, duration) {
        const itemsListHtml = items.map((name) => `<li>${name}</li>`).join("");

        try {
            const res = await fetch("/api/email", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    borrower: borrower || "Ismeretlen",
                    reason: reason || "Nincs megadva",
                    duration: duration || "Ismeretlen",
                    itemsListHtml: itemsListHtml,
                }),
            });
            if (!res.ok) throw new Error(await res.text());
            console.log("Email: Sikeres email küldés!");
        } catch (err) {
            console.error("Email hiba:", err);
        }
    }

    // --- HELPERS ---
    function formatLocation(loc) {
        if (!loc) return "";
        const map = {
            folyoso: "Folyosó",
            "1. arkad": "1. árkád",
            "2. arkad": "2. árkád",
            "3. arkad": "3. árkád",
        };
        return map[loc] || loc;
    }

    function cleanCheckoutNotes(desc) {
        if (!desc || desc === "NULL") return "";
        return desc.replace(/\[Kiadás:.*?\]/g, "").trim();
    }

    // --- STATE ---
    let currentTab = "All";
    let currentBulkTab = "All";
    let currentStatus = "all";
    let bulkSelectedIds = new Set(); // Stores IDs selected for bulk loan

    // --- CORE DATABASE ENGINE ---
    async function executeSQL(query, params = [], logMessage = null) {
        try {
            const uniqueQuery = `/* ${Date.now()} */ ${query}`;
            const bodyData = { query: uniqueQuery, params };
            if (logMessage) bodyData.logMessage = logMessage;

            const response = await fetch("/api/sql", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(bodyData),
            });

            if (response.status === 401) {
                // Not logged in, handled by checkAuth overlay
                throw new Error("Unauthorized");
            }
            if (response.status === 403) {
                alert("Nincs megfelelő jogosultságod ehhez a művelethez!");
                throw new Error("Forbidden");
            }

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(`DB Error: ${response.status} - ${errText}`);
            }

            const result = await response.json();
            return result.rows || [];
        } catch (error) {
            console.error("SQL Execution Error:", error);
            throw error;
        }
    }

    async function dbGetAllItems() {
        return await executeSQL(
            "SELECT id, nev, kod, sorszam, helyszin, kategoria, allapot, elvitel, elvitte, datum, datum_ig, leiras, kiadta FROM szertar ORDER BY nev ASC, sorszam ASC",
        );
    }

    async function dbUpdateItem(id, updatedFields) {
        const elvitel = updatedFields.status === "elvitt";
        const elvitte =
            updatedFields.status === "elvitt" ? updatedFields.borrowedBy : null;
        const datum =
            updatedFields.status === "elvitt"
                ? updatedFields.borrowedDate
                : null;
        const datum_ig =
            updatedFields.status === "elvitt"
                ? updatedFields.borrowedEndDate
                : null;
        const kiadta = 
            updatedFields.status === "elvitt" 
                ? updatedFields.issuerName 
                : null;

        let logMsg = `Módosította: ${updatedFields.name}`;
        if (elvitel) logMsg = `Kiadta: ${updatedFields.name} -> ${elvitte}-nak`;
        if (updatedFields.status === "szertarban" && updatedFields.oldStatus === "elvitt") logMsg = `Visszavette: ${updatedFields.name}`;

        return await executeSQL(
            `UPDATE szertar 
             SET nev = $1, kod = $2, sorszam = $3, leiras = $4, helyszin = $5, kategoria = $6, allapot = $7, elvitel = $8, elvitte = $9, datum = $10, datum_ig = $11, kiadta = $12
             WHERE id = $13`,
            [
                updatedFields.name,
                updatedFields.code,
                updatedFields.serial,
                updatedFields.description,
                updatedFields.location,
                updatedFields.category,
                updatedFields.status,
                elvitel,
                elvitte,
                datum,
                datum_ig,
                kiadta,
                id,
            ],
            logMsg
        );
    }

    // --- VIEW ROUTER (NAVIGATION) ---
    function switchView(viewId) {
        // Hide all views
        document
            .querySelectorAll(".view-section")
            .forEach((sec) => sec.classList.remove("active"));
        // Show target view
        const targetView = document.getElementById(viewId);
        if (targetView) targetView.classList.add("active");

        // Update Nav Button Colors
        document
            .querySelectorAll(".nav-btn")
            .forEach((btn) => btn.classList.remove("active"));
        const activeBtn = document.querySelector(
            `.nav-btn[data-view="${viewId}"]`,
        );
        if (activeBtn) activeBtn.classList.add("active");

        // Trigger Data Refreshes based on view
        if (viewId === "view-inventory") renderItems();
        if (viewId === "view-bulk-loan") {
            const dateInput = document.getElementById("bulkBorrowedDate");
            if (dateInput && !dateInput.value) {
                const today = new Date();
                const yyyy = today.getFullYear();
                const mm = String(today.getMonth() + 1).padStart(2, "0");
                const dd = String(today.getDate()).padStart(2, "0");
                dateInput.value = `${yyyy}-${mm}-${dd}`;
            }
            renderBulkLoanItems();
        }
        if (viewId === "view-manage-loans") renderManageLoans();
        if (viewId === "view-consumables") loadConsumables();
    }

    document.querySelectorAll(".nav-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            const target = e.target.closest(".nav-btn");
            switchView(target.dataset.view);
        });
    });

    document
        .getElementById("bulkSearchInput")
        ?.addEventListener("input", renderBulkLoanItems);
    document
        .getElementById("bulkSortSelect")
        ?.addEventListener("change", renderBulkLoanItems);
    document
        .getElementById("bulkClearSelectionBtn")
        ?.addEventListener("click", () => {
            bulkSelectedIds.clear();
            renderBulkLoanItems();
        });

    // --- MODAL LOGIC ---
    const appModal = document.getElementById("appModal");
    const modalTitle = document.getElementById("modalTitle");
    const modalDynamicFields = document.getElementById("modalDynamicFields");
    const modalForm = document.getElementById("modalForm");
    const modalCancelBtn = document.getElementById("modalCancelBtn");

    let currentModalAction = null;
    let currentModalItem = null;

    function closeModal() {
        if (appModal) appModal.classList.remove("show");
    }

    function resetModalButtons(submitText = "Mentés") {
        const cancelBtn = document.getElementById("modalCancelBtn");
        const submitBtn = document.getElementById("modalSubmitBtn");
        if (cancelBtn) cancelBtn.style.display = "block";
        if (submitBtn) {
            submitBtn.style.display = "block";
            submitBtn.innerHTML = submitText;
        }
    }

    if (modalCancelBtn) modalCancelBtn.addEventListener("click", closeModal);

    if (modalForm) {
        modalForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const submitBtn = modalForm.querySelector('button[type="submit"]');
            const originalText = submitBtn.innerHTML;
            submitBtn.innerHTML =
                '<i class="ph ph-spinner ph-spin"></i> Folyamatban...';
            submitBtn.disabled = true;

            try {
                if (currentModalAction === "checkout") {
                    const borrower =
                        document.getElementById("modalBorrower").value;
                    const dateVal =
                        document.getElementById("modalBorrowDate").value;
                    const endDateVal =
                        document.getElementById("modalBorrowEndDate").value;
                    const issuerName = window.loggedInUser?.name || window.loggedInUser?.preferred_username || "Ismeretlen";

                    const updatedFields = {
                        name: currentModalItem.nev,
                        code: currentModalItem.kod,
                        serial: currentModalItem.sorszam,
                        description: currentModalItem.leiras,
                        location: currentModalItem.helyszin,
                        category: currentModalItem.kategoria,
                        status: "elvitt",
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
                        borrowedBy: currentModalItem.elvitte,
                        borrowedDate: currentModalItem.datum,
                        borrowedEndDate: currentModalItem.datum_ig,
                        issuerName: currentModalItem.kiadta,
                    };
                    await dbUpdateItem(currentModalItem.id, updatedFields);
                } else if (currentModalAction === "edit_group") {
                    const newName =
                        document.getElementById("modalGroupName").value;
                    const newDesc =
                        document.getElementById("modalGroupDesc").value;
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
                            borrowedBy: item.elvitte,
                            borrowedDate: item.datum,
                            borrowedEndDate: item.datum_ig,
                            issuerName: item.kiadta,
                        };
                        return dbUpdateItem(item.id, updatedFields);
                    });
                    await Promise.all(updatePromises);
                } else if (currentModalAction === "return") {
                    const updatedFields = {
                        name: currentModalItem.nev,
                        code: currentModalItem.kod,
                        serial: currentModalItem.sorszam,
                        description: cleanCheckoutNotes(
                            currentModalItem.leiras,
                        ),
                        location: currentModalItem.helyszin,
                        category: currentModalItem.kategoria,
                        status: "szertarban",
                        oldStatus: "elvitt",
                        borrowedBy: null,
                        borrowedDate: null,
                        borrowedEndDate: null,
                    };
                    await dbUpdateItem(currentModalItem.id, updatedFields);
                } else if (currentModalAction === "delete") {
                    await executeSQL("DELETE FROM szertar WHERE id = $1", [
                        currentModalItem.id,
                    ], `Törölte: ${currentModalItem.nev} (${currentModalItem.kod})`);
                } else if (currentModalAction === "add_consumable") {
                    const newConsumable = {
                        name: document.getElementById("consName").value,
                        category: document.getElementById("consCategory")?.value || null,
                        quantity: parseFloat(document.getElementById("consQty").value) || 0,
                        unit: document.getElementById("consUnit").value,
                        location: document.getElementById("consLocation").value,
                        description: document.getElementById("consDesc").value,
                    };
                    const res = await fetch("/api/consumables", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(newConsumable)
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
                        category: document.getElementById("consCategory")?.value || null,
                        quantity: parseFloat(document.getElementById("consQty").value) || 0,
                        unit: document.getElementById("consUnit").value,
                        location: document.getElementById("consLocation").value,
                        description: document.getElementById("consDesc").value,
                    };
                    const res = await fetch(`/api/consumables/${currentModalItem.id}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(updatedConsumable)
                    });
                    if (res.ok) {
                        loadConsumables();
                    } else {
                        throw new Error(await res.text());
                    }
                } else if (currentModalAction === "return_all") {
                    const updatePromises = currentModalItem.map((item) => {
                        const updatedFields = {
                            name: item.nev,
                            code: item.kod,
                            serial: item.sorszam,
                            description: cleanCheckoutNotes(item.leiras),
                            location: item.helyszin,
                            category: item.kategoria,
                            status: "szertarban",
                            oldStatus: "elvitt",
                            borrowedBy: null,
                            borrowedDate: null,
                            borrowedEndDate: null,
                        };
                        return dbUpdateItem(item.id, updatedFields);
                    });
                    await Promise.all(updatePromises);
                } else if (currentModalAction === "alert") {
                    closeModal();
                    return;
                }

                closeModal();
                if (
                    document
                        .getElementById("view-manage-loans")
                        .classList.contains("active")
                ) {
                    renderManageLoans();
                } else {
                    renderItems();
                }
            } catch (err) {
                console.error("Modal action error:", err);
                alert("Hiba történt a művelet során.");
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
        modalTitle.innerHTML = `<i class="ph ph-export" style="color: var(--primary-color);"></i> Kiadás: ${item.nev}`;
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

    function openEditModal(item) {
        resetModalButtons();
        currentModalAction = "edit";
        currentModalItem = item;
        modalTitle.innerHTML = `<i class="ph ph-pencil-simple" style="color: var(--warning-color);"></i> Szerkesztés`;
        modalDynamicFields.innerHTML = `
            <div class="form-group">
                <label for="modalName">Név (Kötelező):</label>
                <input type="text" id="modalName" required value="${item.nev || ""}" />
            </div>
            <div class="form-group">
                <label for="modalCode">Kód:</label>
                <input type="text" id="modalCode" value="${item.kod || ""}" />
            </div>
            <div class="form-group">
                <label for="modalDesc">Leírás:</label>
                <textarea id="modalDesc" rows="3">${item.leiras && item.leiras !== "NULL" ? item.leiras : ""}</textarea>
            </div>
            <div class="form-group">
                <label>Helyszín:</label>
                <div class="location-grid" id="editLocationGrid">
                    <div class="loc-card ${item.helyszin === "1. arkad" ? "selected" : ""}" data-val="1. arkad">1. árkád</div>
                    <div class="loc-card ${item.helyszin === "2. arkad" ? "selected" : ""}" data-val="2. arkad">2. árkád</div>
                    <div class="loc-card ${item.helyszin === "3. arkad" ? "selected" : ""}" data-val="3. arkad">3. árkád</div>
                    <div class="loc-card ${item.helyszin === "folyoso" ? "selected" : ""}" data-val="folyoso">Folyosó</div>
                    <div class="loc-card ${!["1. arkad", "2. arkad", "3. arkad", "folyoso"].includes(item.helyszin) ? "selected" : ""}" data-val="custom">Egyéb...</div>
                </div>
                <input type="text" id="modalLocation" value="${item.helyszin || ""}" style="${!["1. arkad", "2. arkad", "3. arkad", "folyoso"].includes(item.helyszin) ? "display: block;" : "display: none;"}" />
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

        modalTitle.innerHTML = `<i class="ph ph-pencil-simple" style="color: var(--warning-color);"></i> Csoport Szerkesztése (${group.length} db)`;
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
                    <div class="loc-card ${firstItem.helyszin === "1. arkad" ? "selected" : ""}" data-val="1. arkad">1. árkád</div>
                    <div class="loc-card ${firstItem.helyszin === "2. arkad" ? "selected" : ""}" data-val="2. arkad">2. árkád</div>
                    <div class="loc-card ${firstItem.helyszin === "3. arkad" ? "selected" : ""}" data-val="3. arkad">3. árkád</div>
                    <div class="loc-card ${firstItem.helyszin === "folyoso" ? "selected" : ""}" data-val="folyoso">Folyosó</div>
                    <div class="loc-card ${!["1. arkad", "2. arkad", "3. arkad", "folyoso"].includes(firstItem.helyszin) ? "selected" : ""}" data-val="custom">Egyéb...</div>
                </div>
                <input type="text" id="modalGroupLocation" value="${firstItem.helyszin || ""}" style="${!["1. arkad", "2. arkad", "3. arkad", "folyoso"].includes(firstItem.helyszin) ? "display: block;" : "display: none;"}" />
            </div>
        `;
        appModal.classList.add("show");
        setupLocationCards("groupEditLocationGrid", "modalGroupLocation");
        setTimeout(
            () => document.getElementById("modalGroupName").focus(),
            100,
        );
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
        modalTitle.innerHTML = `<i class="ph ph-warning-circle" style="color: ${iconColor};"></i> ${title}`;
        modalDynamicFields.innerHTML = `
            <p style="margin-bottom: 20px; font-size: 1.1em; color: var(--text-main);">${text}</p>
        `;
        appModal.classList.add("show");
    }

    function openAlertModal(title, text, iconColor = "var(--primary-color)") {
        resetModalButtons("Rendben");
        currentModalAction = "alert";
        currentModalItem = null;
        modalTitle.innerHTML = `<i class="ph ph-info" style="color: ${iconColor};"></i> ${title}`;
        modalDynamicFields.innerHTML = `
            <p style="margin-bottom: 20px; font-size: 1.1em; color: var(--text-main);">${text}</p>
        `;
        document.getElementById("modalCancelBtn").style.display = "none";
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
                    customInput.style.display = "block";
                    customInput.value = "";
                    customInput.focus();
                } else {
                    customInput.style.display = "none";
                    customInput.value = card.dataset.val;
                }
            });
        });
    }

    setupLocationCards("addLocationGrid", "itemLocation");
    setupLocationCards("addCategoryGrid", "itemCategory");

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
                    <i class="ph ph-folder" style="color: var(--primary-color);"></i>
                    ${nev} 
                    <span style="color: var(--text-muted); font-size: 0.8em; background: var(--nav-bg); padding: 2px 8px; border-radius: 12px; margin-left: 5px;">${group.length} db</span>
                </h3>
                <div style="display:flex; align-items:center; gap:10px;">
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
        document.getElementById("bulkSubmitBtn").disabled =
            bulkSelectedIds.size === 0;
    }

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

            if (bulkSelectedIds.size === 0) {
                openAlertModal(
                    "Figyelem",
                    "Válassz ki legalább egy elemet!",
                    "var(--warning-color)",
                );
                return;
            }

            const allItems = await dbGetAllItems();

            // Disable button while processing
            const submitBtn = document.getElementById("bulkSubmitBtn");
            submitBtn.innerHTML =
                '<i class="ph ph-spinner ph-spin"></i> Feldolgozás...';
            submitBtn.disabled = true;

            // Process all selected IDs
            const updatePromises = Array.from(bulkSelectedIds).map((id) => {
                const item = allItems.find((i) => i.id == id);
                if (!item) return null;

                // Append new note to existing description, clearing old checkout notes
                let cleanLeiras = cleanCheckoutNotes(item.leiras);
                const issuerName = window.loggedInUser?.name || window.loggedInUser?.preferred_username || "Ismeretlen";

                let newDesc;
                if (!cleanLeiras) {
                    newDesc = descriptionNote
                        ? `[Kiadás: ${descriptionNote}]`
                        : "";
                } else if (descriptionNote) {
                    newDesc = cleanLeiras + ` [Kiadás: ${descriptionNote}]`;
                } else {
                    newDesc = cleanLeiras;
                }

                const updatedFields = {
                    name: item.nev,
                    code: item.kod,
                    serial: item.sorszam,
                    description: newDesc,
                    location: item.helyszin,
                    category: item.kategoria,
                    status: "elvitt",
                    borrowedBy: borrowedBy,
                    borrowedDate: borrowedDate,
                    borrowedEndDate: borrowedEndDate,
                    issuerName: issuerName,
                };
                return dbUpdateItem(id, updatedFields);
            });

            await Promise.all(updatePromises);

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
                itemNamesForEmail,
                borrowedBy,
                descriptionNote,
                `${new Date(borrowedDate).toLocaleDateString()} - ${new Date(borrowedEndDate).toLocaleDateString()}`,
            );

            openAlertModal(
                "Siker!",
                `${bulkSelectedIds.size} tétel sikeresen kiadva!`,
                "var(--success-color)",
            );
            document.getElementById("bulkLoanForm").reset();

            // Auto-switch to Manage Loans view to see result
            switchView("view-manage-loans");
            submitBtn.innerHTML =
                '<i class="ph ph-check-circle"></i> Kiadás Mentése';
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

    // --- ADMIN LOGIC ---
    window.allAdminData = [];

    window.loadAdminData = async function() {
        if (window.userRole !== "admin") return;
        const tbody = document.getElementById("adminRolesListBody");
        if (!tbody) return;

        tbody.innerHTML = `<tr><td colspan="5" style="padding: 15px; text-align: center;">Töltés...</td></tr>`;
        try {
            const res = await fetch("/api/roles");
            if (!res.ok) throw new Error(await res.text());
            const data = await res.json();
            
            window.allAdminData = data;

            // Stats
            const total = data.length;
            const managers = data.filter(d => d.role === 'manager').length;
            const admins = data.filter(d => d.role === 'admin').length;

            document.getElementById('stat-total-users').innerText = total;
            document.getElementById('stat-managers').innerText = managers;
            document.getElementById('stat-admins').innerText = admins;

            renderAdminTable();
            loadActivityLogs(); // Also refresh logs
        } catch (e) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 15px; text-align: center; color: var(--danger-color);">Hiba: ${e.message}</td></tr>`;
        }
    }

    window.loadActivityLogs = async function() {
        if (window.userRole !== "admin" && window.userRole !== "manager") return;
        const tbody = document.getElementById("adminLogsListBody");
        if (!tbody) return;

        tbody.innerHTML = `<tr><td colspan="3" style="padding: 15px; text-align: center;">Töltés...</td></tr>`;
        try {
            const res = await fetch("/api/logs");
            if (!res.ok) throw new Error(await res.text());
            const data = await res.json();

            if (data.length === 0) {
                tbody.innerHTML = `<tr><td colspan="3" style="padding: 15px; text-align: center;">Még nincs rögzített tevékenység.</td></tr>`;
                return;
            }

            tbody.innerHTML = data.map(log => {
                const dateStr = log.timestamp ? new Date(log.timestamp).toLocaleString('hu-HU') : '-';
                const nameStr = log.name || log.ecset_kod || 'Ismeretlen';
                
                return `
                <tr style="border-bottom: 1px solid var(--container-border);">
                    <td style="padding: 12px; color: var(--text-muted); font-size: 0.9em; white-space: nowrap;">${dateStr}</td>
                    <td style="padding: 12px;"><strong>${nameStr}</strong></td>
                    <td style="padding: 12px;">${log.action}</td>
                </tr>
                `;
            }).join('');
        } catch (e) {
            tbody.innerHTML = `<tr><td colspan="3" style="padding: 15px; text-align: center; color: var(--danger-color);">Hiba: ${e.message}</td></tr>`;
        }
    };

    function renderAdminTable() {
        const tbody = document.getElementById("adminRolesListBody");
        const searchInput = document.getElementById("adminSearchInput");
        if (!tbody || !window.allAdminData) return;
        
        const term = (searchInput ? searchInput.value.toLowerCase() : "");

        const filtered = window.allAdminData.filter(user => {
            return (user.ecset_kod && user.ecset_kod.toLowerCase().includes(term)) || 
                   (user.name && user.name.toLowerCase().includes(term)) ||
                   (user.role && user.role.toLowerCase().includes(term));
        });

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 15px; text-align: center;">Nincs találat.</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map(r => {
            const dateStr = r.last_login ? new Date(r.last_login).toLocaleString('hu-HU') : 'Még nem lépett be';
            const nameStr = r.name || 'Ismeretlen';
            const isAdmin = r.ecset_kod === "AA5368-9";
            
            let roleBadgeClass = 'szertarban';
            if (r.role === 'admin') roleBadgeClass = 'elvitt';
            if (r.role === 'manager') roleBadgeClass = 'manager-badge'; // We might need to add this CSS or just use inline

            const roleStyle = r.role === 'manager' ? 'background: #ff9800; color: #fff;' : '';

            return `
            <tr style="border-bottom: 1px solid var(--container-border);">
                <td style="padding: 12px;"><strong>${nameStr}</strong></td>
                <td style="padding: 12px;">${r.ecset_kod}</td>
                <td style="padding: 12px;"><span class="status ${roleBadgeClass}" style="${roleStyle}">${r.role}</span></td>
                <td style="padding: 12px; color: var(--text-muted); font-size: 0.9em;">${dateStr}</td>
                <td style="padding: 12px; text-align: right;">
                    ${isAdmin ? 
                        '<span style="font-size: 0.8em; color: var(--text-muted);">Fő Admin</span>' : 
                        `<button class="btn-secondary" onclick="deleteRole('${r.ecset_kod}')" style="padding: 4px 8px; font-size: 0.8em; color: var(--danger-color); border-color: var(--danger-color);"><i class="ph ph-trash"></i></button>`
                    }
                </td>
            </tr>
            `;
        }).join('');
    }

    const searchInputElem = document.getElementById("adminSearchInput");
    if(searchInputElem) {
        searchInputElem.addEventListener('input', renderAdminTable);
    }


    window.deleteRole = async function (ecset_kod) {
        if (!confirm(`Biztos törlöd a jogosultságot: ${ecset_kod}?`)) return;
        try {
            const res = await fetch("/api/roles", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ targetEcsetKod: ecset_kod }),
            });
            if (!res.ok) throw new Error(await res.text());
            loadAdminData();
        } catch (e) {
            alert("Hiba: " + e.message);
        }
    };

    const adminRoleForm = document.getElementById("adminRoleForm");
    if (adminRoleForm) {
        adminRoleForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const btn = adminRoleForm.querySelector('button[type="submit"]');
            btn.disabled = true;
            btn.innerHTML = "Mentés...";
            try {
                const res = await fetch("/api/roles", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        targetEcsetKod: document
                            .getElementById("adminEcsetKod")
                            .value.trim(),
                        targetRole:
                            document.getElementById("adminRoleSelect").value,
                    }),
                });
                if (!res.ok) throw new Error(await res.text());
                document.getElementById("adminEcsetKod").value = "";
                loadAdminData();
            } catch (e) {
                alert("Hiba: " + e.message);
            } finally {
                btn.disabled = false;
                btn.innerHTML = `<i class="ph ph-floppy-disk"></i> Mentés`;
            }
        });
    }

    // --- CONSUMABLES LOGIC ---
    let consumablesData = [];
    let consCurrentLocation = "All";
    let consGrouped = true; // group by category by default

    const CONS_UNITS = ["db", "kg", "g", "liter", "dl", "ml", "zacskó", "tasak", "csomag", "üveg", "doboz", "tábla", "tekercs"];
    const CONS_CATEGORIES = [
        { value: "elelmiszer", label: "Élelmiszer" },
        { value: "fuszer",     label: "Fűszer" },
        { value: "kemikalia",  label: "Vegyszer" },
        { value: "higiena",    label: "Higiéniai" },
        { value: "gyogyszer",  label: "Gyógyszer" },
    ];
    const CONS_LOCATIONS = ["1. arkad", "2. arkad", "3. arkad", "folyoso"];

    function getCategoryLabel(val) {
        const found = CONS_CATEGORIES.find(c => c.value === val);
        return found ? found.label : (val || "Egyéb");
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

    window.loadConsumables = async function() {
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
                        ${getCategoryLabel(groupKey === "__none__" ? null : groupKey)}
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
                <span class="status szertarban" style="white-space:nowrap;font-size:1.1em;">${parseFloat(c.quantity) % 1 === 0 ? parseInt(c.quantity) : parseFloat(c.quantity)} ${c.unit}</span>
            </div>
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

    window.updateConsumableQty = async function(id, change) {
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
                // Update the quantity badge in-place so the group stays expanded
                const displayQty = newQty % 1 === 0 ? parseInt(newQty) : newQty;
                // Find the buttons that triggered this and locate the nearest status badge
                document.querySelectorAll(`#consumablesList button[onclick*="updateConsumableQty(${id},"], #consumablesList button[onclick*="updateConsumableQty(${id}, "]`).forEach(btn => {
                    const card = btn.closest(".item-card");
                    if (card) {
                        const badge = card.querySelector(".status.szertarban");
                        if (badge) badge.textContent = `${displayQty} ${c.unit}`;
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
                <div class="form-group" style="flex:2;">
                    <label>Mértékegység:</label>
                    ${buildUnitSelector(c?.unit || "")}
                </div>
            </div>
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

    window.openAddConsumableModal = function() {
        currentModalAction = "add_consumable";
        modalTitle.innerHTML = '<i class="ph ph-drop"></i> Új Fogyóeszköz';
        modalDynamicFields.innerHTML = buildConsumableModalFields(null);
        resetModalButtons("Hozzáadás");
        appModal.classList.add("show");
        setupConsUnitCards();
        setupConsLocationCards();
        setTimeout(() => document.getElementById("consName")?.focus(), 100);
    };

    window.openEditConsumableModal = function(id) {
        const c = consumablesData.find(x => x.id === id);
        if (!c) return;
        currentModalItem = c;
        currentModalAction = "edit_consumable";
        modalTitle.innerHTML = `<i class="ph ph-pencil-simple"></i> Szerkesztés: ${c.name}`;
        modalDynamicFields.innerHTML = buildConsumableModalFields(c);
        resetModalButtons("Mentés");
        appModal.classList.add("show");
        setupConsUnitCards();
        setupConsLocationCards();
        setTimeout(() => document.getElementById("consName")?.focus(), 100);
    };

    window.deleteConsumable = async function(id) {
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
    window.openBulkIssue = function() {
        const panel = document.getElementById("bulkIssuePanel");
        if (!panel) return;
        panel.style.display = "block";
        renderBulkIssueList();
        document.getElementById("bulkIssueSearch")?.focus();
        panel.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    window.closeBulkIssue = function() {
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
            const qty = parseFloat(c.quantity) % 1 === 0 ? parseInt(c.quantity) : parseFloat(c.quantity);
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

    window.filterBulkIssueList = function() {
        const term = document.getElementById("bulkIssueSearch")?.value || "";
        renderBulkIssueList(term);
    };

    window.clearBulkIssueInputs = function() {
        document.querySelectorAll("[id^='bulk-input-']").forEach(inp => inp.value = "");
        updateBulkIssueCount();
    };

    window.updateBulkIssueCount = function() {
        const inputs = document.querySelectorAll("[id^='bulk-input-']");
        let count = 0;
        inputs.forEach(inp => { if (parseFloat(inp.value) > 0) count++; });
        const span = document.getElementById("bulkIssueSelectedCount");
        if (span) span.textContent = count > 0 ? `${count} tétel érintett` : "";
    };

    window.submitBulkIssue = async function() {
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
                    const displayQty = newQty % 1 === 0 ? parseInt(newQty) : newQty;
                    const panelBadge = document.getElementById(`bulk-stock-${item.id}`);
                    if (panelBadge) panelBadge.textContent = `${displayQty} ${item.unit}`;
                    document.querySelectorAll(`#consumablesList button[onclick*="updateConsumableQty(${item.id},"], #consumablesList button[onclick*="updateConsumableQty(${item.id}, "]`).forEach(btn => {
                        const card = btn.closest(".item-card");
                        if (card) {
                            const badge = card.querySelector(".status.szertarban");
                            if (badge) badge.textContent = `${displayQty} ${item.unit}`;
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
});



