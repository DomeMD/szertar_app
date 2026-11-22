import { switchView } from "./main.js";
import { loadAdminData } from "./admin.js";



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

        // A fogyóeszközök oldal a sima felhasználóknak is elérhető,
        // de csak a tartalmat és a szűrőket látják (kezelő gombok nélkül).
        if (btnConsumables) btnConsumables.style.display = "inline-flex";
        ["openBulkIssueBtn", "addConsumableBtn", "bulkIssuePanel"].forEach(
            (id) => document.getElementById(id)?.remove(),
        );

        // Hard erase the HTML from the DOM so it cannot be inspected
        const viewsToErase = [
            "view-bulk-loan",
            "view-manage-loans",
            "view-add-item",
            "view-admin",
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

// Theme setup: cycle between light -> dark -> ecset
const storedTheme = localStorage.getItem("theme") || "dark";

function applyTheme(theme) {
    document.body.classList.remove("dark-mode", "ecset-mode");
    if (theme === "dark") {
        document.body.classList.add("dark-mode");
        themeIcon.className = "ph ph-sun";
    } else if (theme === "ecset") {
        document.body.classList.add("ecset-mode");
        themeIcon.className = "ph ph-palette";
    } else { // light
        themeIcon.className = "ph ph-moon";
    }
    localStorage.setItem("theme", theme);
}

applyTheme(storedTheme);

themeToggleBtn.addEventListener("click", () => {
    let current = localStorage.getItem("theme") || "dark";
    if (current === "dark") applyTheme("ecset");
    else if (current === "ecset") applyTheme("light");
    else applyTheme("dark");
});


export { checkAuth, enforceRoleUI };
