import { renderItems, renderBulkLoanItems, renderManageLoans } from "./inventory.js";
import { loadConsumables, renderBulkIssueList } from "./consumables.js";
import { renderActiveEvents } from "./events.js";
import { checkAuth } from "./auth.js";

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
        loadConsumables().then(renderBulkIssueList);
    }
    if (viewId === "view-manage-loans") {
        renderManageLoans();
        renderActiveEvents();
    }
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


export { switchView };
