import { executeSQL } from "./api.js";
import { openConfirmModal, openAlertModal } from "./ui.js";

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


export { loadAdminData, renderAdminTable, loadActivityLogs, deleteRole };
window.loadAdminData = loadAdminData;
window.loadActivityLogs = loadActivityLogs;
window.deleteRole = deleteRole;
