import { APP_CONFIG } from "./config.js";
import {
    renderItems,
    renderBulkLoanItems,
} from "./inventory.js";
import { loadConsumables, renderBulkIssueList } from "./consumables.js";
import { renderActiveEvents } from "./events.js";
import { checkAuth } from "./auth.js";
import { initBulkAdd, setActiveKind } from "./bulk-add.js";
import { closeModal } from "./ui.js";

// --- MÁRKANÉV / SZÍNEK A CONFIGBÓL ---
function applyBranding() {
    const { app, colors } = APP_CONFIG;
    document.title = app.title;

    const brand = document.querySelector(".nav-brand");
    if (brand) {
        const suffix = app.organization ? ` - ${app.organization}` : "";
        brand.innerHTML = `<i class="${app.brandIcon}"></i> <span>${app.title}${suffix}</span>`;
    }

    const loginTitle = document.querySelector(".login-title");
    if (loginTitle) loginTitle.textContent = app.title;

    const versionEl = document.getElementById("appVersion");
    if (versionEl && app.version) {
        versionEl.textContent = `${app.title} v${app.version}`;
    }

    Object.entries(colors || {}).forEach(([name, value]) => {
        if (value) document.documentElement.style.setProperty(name, value);
    });
}

applyBranding();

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
    const activeBtn = document.querySelector(`.nav-btn[data-view="${viewId}"]`);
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
        // A fogyóeszköz rész csak a jogosult csapatnak töltődik be.
        if (window.canSeeConsumables) loadConsumables().then(renderBulkIssueList);
    }
    if (viewId === "view-manage-loans") {
        renderActiveEvents();
    }
    if (viewId === "view-consumables" && window.canSeeConsumables) {
        loadConsumables();
    }
    if (viewId === "view-bulk-add") {
        initBulkAdd();
    }
}

document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
        const target = e.target.closest(".nav-btn");
        // A Belépés/Kilépés linkek nem nézetek, ne töröljék a látható
        // szakaszt.
        if (!target?.dataset.view) return;
        switchView(target.dataset.view);
        setMenuOpen(false);
    });
});

// A fejléc címsorára kattintva visszatérünk a főoldalra (Készlet).
document.getElementById("navBrand")?.addEventListener("click", () => {
    switchView("view-inventory");
    setMenuOpen(false);
});

// A modálok „Tömeges felvitel megnyitása” gombja átvált az Adatfelvitel
// nézet megfelelő fülére (a modál tartalma dinamikus, ezért delegáljuk).
document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-bulk-add-open]");
    if (!btn) return;
    closeModal();
    switchView("view-bulk-add");
    setActiveKind(btn.dataset.bulkAddOpen);
});

// --- MOBIL MENÜ (hamburger + fiók) ---
const topNav = document.querySelector(".top-nav");
const navMenuToggle = document.getElementById("navMenuToggle");
const navMenu = document.getElementById("navMenu");
const navMenuBackdrop = document.getElementById("navMenuBackdrop");
const navMenuClose = document.getElementById("navMenuClose");

const isMenuOpen = () => document.body.classList.contains("nav-open");
const closeMenu = () => setMenuOpen(false);

function setMenuOpen(open) {
    if (!navMenuToggle || isMenuOpen() === open) return;
    document.body.classList.toggle("nav-open", open);
    navMenuToggle.setAttribute("aria-expanded", String(open));
    if (open) {
        navMenu?.querySelector(".nav-btn")?.focus();
    } else if (document.activeElement?.closest("#navMenu")) {
        navMenuToggle.focus();
    }
}

navMenuToggle?.addEventListener("click", () => setMenuOpen(!isMenuOpen()));
navMenuClose?.addEventListener("click", closeMenu);
navMenuBackdrop?.addEventListener("click", closeMenu);
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
});
// Régi böngészőkben nincs addEventListener a MediaQueryList-en; ott nem
// baj, ha kimarad a bezárás.
window.matchMedia("(min-width: 769px)").addEventListener?.("change", (e) => {
    if (e.matches) closeMenu();
});

// Sima felhasználónál csak két nézet van: ott nincs fiók, a két fül
// egymás alatt, a fejléc második sorában jelenik meg.
function refreshNavMode() {
    if (!topNav) return;
    const visible = topNav.querySelectorAll(
        ".nav-buttons .nav-btn[data-view]:not(.is-hidden)",
    ).length;
    const compact = visible > 0 && visible <= 2;
    topNav.classList.toggle("nav-compact", compact);
    if (compact) closeMenu();
}
refreshNavMode();
if (navMenu) {
    // A szerepkör szerinti gombeltávolítás után újra kell számolni.
    new MutationObserver(refreshNavMode).observe(navMenu, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class"],
    });
}

document
    .getElementById("bulkSearchInput")
    ?.addEventListener("input", renderBulkLoanItems);
document
    .getElementById("bulkSortSelect")
    ?.addEventListener("change", renderBulkLoanItems);
document
    .getElementById("bulkIssueSearch")
    ?.addEventListener("input", renderBulkIssueList);
document
    .getElementById("bulkIssueSortSelect")
    ?.addEventListener("change", renderBulkIssueList);
document
    .getElementById("bulkClearSelectionBtn")
    ?.addEventListener("click", () => {
        window.clearBulkEquipmentSelection?.();
    });

// A "Több tétel kiadása" űrlap szakaszai összecsukhatók.
document.querySelectorAll(".bulk-section-head").forEach((head) => {
    head.addEventListener("click", () => {
        const section = head.closest(".bulk-section");
        if (!section) return;
        const collapsed = section.classList.toggle("is-collapsed");
        head.setAttribute("aria-expanded", String(!collapsed));
    });
});

// A tárgy nevének első betűje gépelés közben kisbetűre vált (pl. "Zsír"
// -> "zsír"). Csak a név mezőkre vonatkozik.
function lowercaseFirstLetter(input) {
    const value = input.value;
    if (!value) return;
    const lower = value.charAt(0).toLowerCase() + value.slice(1);
    if (lower === value) return;
    const pos = input.selectionStart;
    input.value = lower;
    if (pos !== null) input.setSelectionRange(pos, pos);
}

document.addEventListener("input", (event) => {
    const el = event.target;
    if (
        el instanceof HTMLInputElement &&
        (el.id === "itemName" || el.id === "consName")
    ) {
        lowercaseFirstLetter(el);
    }
});

// Telefonos billentyűzet: a látható területet (--vv-top, --vv-height) és a
// kitakart sávot (--keyboard-inset) adjuk át a CSS-nek, hogy az ablak és a
// lap alja se kerüljön a billentyűzet alá. Bezárva nincs plusz görgetés.
const viewport = window.visualViewport;

// A lap (elrendezési nézet) magassága állandó, a billentyűzet csak a
// látható részt csökkenti. A kettő különbsége a kitakart sáv.
function syncKeyboardInset() {
    if (!viewport) return;
    const layoutHeight = document.documentElement.clientHeight;
    const visibleBottom = viewport.height + viewport.offsetTop;
    const inset = Math.max(0, Math.round(layoutHeight - visibleBottom));
    const root = document.documentElement.style;
    root.setProperty("--keyboard-inset", `${inset}px`);
    root.setProperty("--vv-top", `${Math.round(viewport.offsetTop)}px`);
    root.setProperty("--vv-height", `${Math.round(viewport.height)}px`);
}

if (viewport) {
    viewport.addEventListener("resize", syncKeyboardInset);
    viewport.addEventListener("scroll", syncKeyboardInset);
    window.addEventListener("resize", syncKeyboardInset);
    // Bezáráskor a billentyűzet mérete késleltetve áll be.
    window.addEventListener("focusout", () =>
        setTimeout(syncKeyboardInset, 150),
    );
    syncKeyboardInset();
}

export { switchView };
