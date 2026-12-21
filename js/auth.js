import { switchView } from "./main.js";
import { loadAdminData } from "./admin.js";
import { APP_CONFIG } from "./config.js";

// Theme Toggle Logic
const themeToggleBtn = document.getElementById("themeToggle");
const themeIcon = themeToggleBtn.querySelector("i");

// Check Auth Status
window.loggedInUser = null;
window.userRole = null;
// A fogyóeszközök csak a beállított csapat tagjainak láthatók (a szerver dönti
// el, a /api/auth/me válasza alapján).
window.canSeeConsumables = false;
async function checkAuth() {
    try {
        const res = await fetch("/api/auth/me");
        const data = await res.json();
        if (data.loggedIn) {
            window.loggedInUser = data.user;
            window.userRole = data.role || "user";
            window.canSeeConsumables = data.canSeeConsumables === true;
            document.getElementById("loginBtn").classList.add("is-hidden");
            document.getElementById("logoutBtn").classList.remove("is-hidden");
            document.getElementById("userNameSpan").innerText =
                data.user.name || data.user.preferred_username;
            document.getElementById("loginOverlay").classList.add("is-hidden");

            enforceRoleUI();
            switchView("view-inventory");
        } else {
            window.loggedInUser = null;
            window.userRole = null;
            window.canSeeConsumables = false;
            document.getElementById("loginBtn").classList.remove("is-hidden");
            document.getElementById("logoutBtn").classList.add("is-hidden");
            document.getElementById("loginOverlayText").innerHTML =
                "A folytatáshoz bejelentkezés szükséges.";
            document
                .getElementById("loginOverlayBtn")
                .classList.remove("is-hidden");
            document
                .getElementById("loginOverlay")
                .classList.remove("is-hidden");
        }
    } catch (e) {
        console.error("Auth check failed:", e);
        document.getElementById("loginOverlayText").innerHTML =
            "Hiba történt a hitelesítés során.";
        document
            .getElementById("loginOverlayBtn")
            .classList.remove("is-hidden");
        document.getElementById("loginOverlay").classList.remove("is-hidden");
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

    // Más csapat felhasználója ne is lássa a fogyóeszközök menüpontot és nézetet.
    if (!window.canSeeConsumables) {
        if (btnConsumables) btnConsumables.remove();
        document.getElementById("view-consumables")?.remove();
        // Az „Új Kiadás” nézet fogyóeszköz része sem látszódhat.
        document.getElementById("bulkIssuePanel")?.remove();
    } else if (btnConsumables) {
        btnConsumables.classList.remove("is-hidden");
    }

    if (role === "user") {
        if (btnBulk) btnBulk.remove();
        if (btnLoans) btnLoans.remove();
        if (btnAdd) btnAdd.remove();
        if (btnAdmin) btnAdmin.remove();

        // A fogyóeszközök oldal a sima felhasználóknak is elérhető,
        // de csak a tartalmat és a szűrőket látják (kezelő gombok nélkül).
        ["stockInBtn", "addConsumableBtn"].forEach((id) =>
            document.getElementById(id)?.remove(),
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
        if (btnBulk) btnBulk.classList.remove("is-hidden");
        if (btnLoans) btnLoans.classList.remove("is-hidden");
        if (btnAdd) btnAdd.classList.remove("is-hidden");
        if (btnAdmin) btnAdmin.remove();

        // Hard erase admin HTML
        const adminEl = document.getElementById("view-admin");
        if (adminEl) adminEl.remove();
    } else if (role === "admin") {
        if (btnBulk) btnBulk.classList.remove("is-hidden");
        if (btnLoans) btnLoans.classList.remove("is-hidden");
        if (btnAdd) btnAdd.classList.remove("is-hidden");
        if (btnAdmin) btnAdmin.classList.remove("is-hidden");

        // Load admin data
        loadAdminData();
    }
}

// Theme setup: cycle between light -> dark -> ecset
const storedTheme =
    localStorage.getItem("theme") || APP_CONFIG.app.defaultTheme;

// Ecset téma: a Phosphor ikonok helyett Font Awesome 6 ikonok jelennek meg.
// A Font Awesome stíluslapot csak ecset témában töltjük be.
const FA_CSS_ID = "fontAwesomeCss";
const FA_CSS_URL =
    "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css";

function setFontAwesome(enabled) {
    const link = document.getElementById(FA_CSS_ID);
    if (enabled) {
        if (!link) {
            const el = document.createElement("link");
            el.id = FA_CSS_ID;
            el.rel = "stylesheet";
            el.href = FA_CSS_URL;
            document.head.appendChild(el);
        }
    } else if (link) {
        link.remove();
    }
}

function applyTheme(theme) {
    document.body.classList.remove("dark-mode", "ecset-mode");
    if (theme === "dark") {
        document.body.classList.add("dark-mode");
        themeIcon.className = "ph ph-sun";
    } else if (theme === "ecset") {
        document.body.classList.add("ecset-mode");
        themeIcon.className = "ph ph-palette";
    } else {
        // light
        themeIcon.className = "ph ph-moon";
    }
    setFontAwesome(theme === "ecset");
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
