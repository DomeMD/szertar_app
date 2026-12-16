import { APP_CONFIG } from "./config.js";
import { executeSQL } from "./api.js";
import { openConfirmModal, openAlertModal } from "./ui.js";

// --- ADMIN LOGIC ---
window.allAdminData = [];

async function loadAdminData() {
    if (window.userRole !== "admin") return;
    const tbody = document.getElementById("adminRolesListBody");
    if (!tbody) return;

    tbody.innerHTML = `<tr><td colspan="5" class="table-status">Töltés...</td></tr>`;
    try {
        const res = await fetch("/api/roles");
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();

        window.allAdminData = data;

        // Stats
        const total = data.length;
        const managers = data.filter((d) => d.role === "manager").length;
        const admins = data.filter((d) => d.role === "admin").length;

        document.getElementById("stat-total-users").innerText = total;
        document.getElementById("stat-managers").innerText = managers;
        document.getElementById("stat-admins").innerText = admins;

        renderAdminTable();
        loadActivityLogs(); // Also refresh logs
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="5" class="table-status text-danger">Hiba: ${e.message}</td></tr>`;
    }
}

async function loadActivityLogs() {
    if (window.userRole !== "admin" && window.userRole !== "manager") return;
    const tbody = document.getElementById("adminLogsListBody");
    if (!tbody) return;

    tbody.innerHTML = `<tr><td colspan="3" class="table-status">Töltés...</td></tr>`;
    try {
        const res = await fetch("/api/logs");
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();

        if (data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="3" class="table-status">Még nincs rögzített tevékenység.</td></tr>`;
            return;
        }

        tbody.innerHTML = data
            .map((log) => {
                const dateStr = log.timestamp
                    ? new Date(log.timestamp).toLocaleString("hu-HU")
                    : "-";
                const nameStr = log.name || log.ecset_kod || "Ismeretlen";

                return `
            <tr>
                <td class="cell-muted text-nowrap">${dateStr}</td>
                <td><strong>${nameStr}</strong></td>
                <td>${log.action}</td>
            </tr>
            `;
            })
            .join("");
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="3" class="table-status text-danger">Hiba: ${e.message}</td></tr>`;
    }
}

function renderAdminTable() {
    const tbody = document.getElementById("adminRolesListBody");
    const searchInput = document.getElementById("adminSearchInput");
    if (!tbody || !window.allAdminData) return;

    const term = searchInput ? searchInput.value.toLowerCase() : "";

    const filtered = window.allAdminData.filter((user) => {
        return (
            (user.ecset_kod && user.ecset_kod.toLowerCase().includes(term)) ||
            (user.name && user.name.toLowerCase().includes(term)) ||
            (user.role && user.role.toLowerCase().includes(term)) ||
            (user.team && user.team.toLowerCase().includes(term))
        );
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="table-status">Nincs találat.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered
        .map((r) => {
            const dateStr = r.last_login
                ? new Date(r.last_login).toLocaleString("hu-HU")
                : "Még nem lépett be";
            const nameStr = r.name || "Ismeretlen";
            const isAdmin = r.ecset_kod === APP_CONFIG.app.rootAdminKod;

            let roleBadgeClass = "szertarban";
            if (r.role === "admin") roleBadgeClass = "elvitt";
            if (r.role === "manager") roleBadgeClass = "manager-badge"; // We might need to add this CSS or just use inline

            return `
        <tr>
            <td><strong>${nameStr}</strong></td>
            <td>${r.ecset_kod}</td>
            <td class="cell-muted">${r.team ? r.team.split("/").pop() : "-"}</td>
            <td><span class="status ${roleBadgeClass}">${r.role}</span></td>
            <td class="cell-muted">${dateStr}</td>
            <td class="text-right">
                ${
                    isAdmin
                        ? '<span class="fs-08 text-muted">Fő Admin</span>'
                        : `<button class="btn-secondary btn-slim btn-outline-danger" onclick="deleteRole('${r.ecset_kod}')"><i class="ph ph-trash"></i></button>`
                }
            </td>
        </tr>
        `;
        })
        .join("");
}

const searchInputElem = document.getElementById("adminSearchInput");
if (searchInputElem) {
    searchInputElem.addEventListener("input", renderAdminTable);
}

async function deleteRole(ecset_kod) {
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
}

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

export { loadAdminData, renderAdminTable, loadActivityLogs, deleteRole };
window.loadAdminData = loadAdminData;
window.loadActivityLogs = loadActivityLogs;
window.deleteRole = deleteRole;
