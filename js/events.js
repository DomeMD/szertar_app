// --- KIADÁSI ESEMÉNYEK (sátrak + fogyóeszközök) ---
// A /api/events végpont eseményeit jeleníti meg az "Aktív Kiadások" nézetben,
// fogyóeszköz elszámolással (visszahozott / felhasznált) és lezárással.
// A visszavett eszközök az esemény naplójából (equipment_log) jelennek meg.

import { openAlertModal, openConfirmModal } from "./ui.js";

const CONS_GRAM_UNITS = ["üveg", "konzerv", "csomag"];

function esc(value) {
    return String(value ?? "").replace(
        /[&<>"']/g,
        (ch) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            })[ch],
    );
}

function fmt(n) {
    const v = parseFloat(n) || 0;
    return v % 1 === 0 ? parseInt(v) : v;
}

// "3 üveg (12000 g)" – a mozgásnál eltárolt kiszereléssel
function amountText(qty, unit, packaging) {
    const p = parseFloat(packaging);
    const u = unit || "";
    if (!p || p <= 0 || p === 1) return `${fmt(qty)} ${u}`.trim();
    const baseUnit = CONS_GRAM_UNITS.includes(u.toLowerCase()) ? "g" : u;
    return `${fmt(qty)} ${u} (${fmt(qty * p)} ${baseUnit})`.trim();
}

function dateText(value) {
    if (!value) return "–";
    const d = new Date(value);
    return isNaN(d.getTime()) ? value : d.toLocaleDateString("hu-HU");
}

function equipmentChip(item) {
    const label = `${esc(item.nev)}${item.kod ? ` (${esc(item.kod)})` : ""}`;
    if (item.returned) {
        const when = item.returnedAt ? dateText(item.returnedAt) : "";
        return `<span class="event-chip returned" title="Visszahozva${when ? `: ${esc(when)}` : ""}">
            <i class="ph ph-check-circle"></i> ${label}
            <small>visszahozva${when ? ` · ${esc(when)}` : ""}</small>
        </span>`;
    }
    return `<span class="event-chip out" title="Még kint van"><i class="ph ph-arrow-up-right"></i> ${label}</span>`;
}

function buildEventCard(ev) {
    const card = document.createElement("div");
    card.className = `event-card${ev.closed_at ? " closed" : ""}`;
    card.dataset.eventId = ev.id;

    const items = ev.items || [];
    const equipment = ev.equipment || [];
    const openEquipment = equipment.filter((item) => !item.returned);

    const linesHtml = items.length
        ? items
              .map((line) => {
                  const settled = line.outstanding <= 0.0001;
                  const inputs =
                      !ev.closed_at && !settled
                          ? `<div class="event-line-inputs">
                                <input type="number" min="0" step="0.01" placeholder="visszahozva" data-role="ret-${line.consumableId}" />
                                <input type="number" min="0" step="0.01" placeholder="felhasználva" data-role="use-${line.consumableId}" />
                                <button class="btn-primary event-settle-btn" data-consumable-id="${line.consumableId}">
                                    <i class="ph ph-check"></i> Rögzítés
                                </button>
                            </div>`
                          : "";

                  return `
                    <div class="event-line" data-consumable-id="${line.consumableId}">
                        <div class="event-line-info">
                            <strong>${esc(line.name)}</strong>
                            <span class="event-line-meta">kiadva: ${esc(amountText(line.issued, line.unit, line.packaging))}</span>
                        </div>
                        <div class="event-line-stats">
                            <span title="Visszahozva"><i class="ph ph-arrow-u-down-left"></i> ${fmt(line.returned)}</span>
                            <span title="Felhasználva"><i class="ph ph-fire"></i> ${fmt(line.used)}</span>
                            <span class="${settled ? "settled" : "open"}" title="Nyitott mennyiség"><i class="ph ph-hourglass"></i> ${fmt(line.outstanding)}</span>
                        </div>
                        ${inputs}
                    </div>
                `;
              })
              .join("")
        : `<p class="event-empty">Nincs fogyóeszköz ebben a kiadásban.</p>`;

    const equipmentHtml = equipment.length
        ? `<div class="event-equipment">
                <span class="event-section-label"><i class="ph ph-package"></i> Eszközök:</span>
                ${equipment.map(equipmentChip).join("")}
                ${
                    openEquipment.length > 0
                        ? `<span class="event-hint">visszavétel az alsó listában</span>`
                        : `<span class="event-hint"><i class="ph ph-check-circle"></i> minden eszköz visszahozva</span>`
                }
            </div>`
        : "";

    card.innerHTML = `
        <div class="event-header">
            <div>
                <h3>
                    <i class="ph ph-calendar-check text-primary"></i>
                    ${esc(ev.title)}
                    <span class="event-badge ${ev.closed_at ? "closed" : "open"}">${ev.closed_at ? "Lezárva" : "Nyitott"}</span>
                </h3>
                <p class="event-meta">
                    <i class="ph ph-user"></i> <strong>${esc(ev.borrower_name)}</strong>
                    <span><i class="ph ph-calendar-blank"></i> ${dateText(ev.start_date)} – ${dateText(ev.due_date)}</span>
                    ${ev.created_by ? `<span><i class="ph ph-identification-card"></i> ${esc(ev.created_by)}</span>` : ""}
                </p>
                ${ev.notes ? `<p class="event-notes"><i class="ph ph-note"></i> ${esc(ev.notes)}</p>` : ""}
            </div>
            ${
                ev.closed_at
                    ? ""
                    : `<button class="btn-secondary event-close-btn"><i class="ph ph-lock-simple"></i> Lezárás</button>`
            }
        </div>
        <div class="event-lines">${linesHtml}</div>
        ${equipmentHtml}
    `;

    // Ha az egyik mezőbe (visszahozva / felhasználva) számot írnak, a másik
    // mező automatikusan megkapja a fennmaradó mennyiséget.
    items.forEach((line) => {
        const retEl = card.querySelector(
            `[data-role="ret-${line.consumableId}"]`,
        );
        const useEl = card.querySelector(
            `[data-role="use-${line.consumableId}"]`,
        );
        if (!retEl || !useEl) return;
        const outstanding = Math.max(0, parseFloat(line.outstanding) || 0);
        const fillOther = (source, target) => {
            const value = parseFloat(source.value);
            if (source.value.trim() === "" || isNaN(value)) {
                target.value = "";
                return;
            }
            const rest = Math.max(0, outstanding - value);
            target.value =
                rest % 1 === 0 ? parseInt(rest) : Math.round(rest * 100) / 100;
        };
        retEl.addEventListener("input", () => fillOther(retEl, useEl));
        useEl.addEventListener("input", () => fillOther(useEl, retEl));
    });

    card.querySelectorAll(".event-settle-btn").forEach((btn) => {
        btn.addEventListener("click", () =>
            settleLine(
                ev.id,
                parseInt(btn.dataset.consumableId, 10),
                card,
                btn,
            ),
        );
    });

    const closeBtn = card.querySelector(".event-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", () => closeEvent(ev));

    return card;
}

async function settleLine(eventId, consumableId, card, btn) {
    const retEl = card.querySelector(`[data-role="ret-${consumableId}"]`);
    const useEl = card.querySelector(`[data-role="use-${consumableId}"]`);
    const returned = parseFloat(retEl?.value) || 0;
    const used = parseFloat(useEl?.value) || 0;

    if (returned <= 0 && used <= 0) {
        openAlertModal(
            "Figyelem",
            "Adj meg visszahozott vagy felhasznált mennyiséget.",
            "var(--warning-color)",
        );
        return;
    }

    const original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="ph ph-spinner ph-spin"></i>';

    try {
        const res = await fetch(`/api/events/${eventId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                action: "settle",
                lines: [{ consumableId, returned, used }],
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Hiba a rögzítés során.");
        await renderActiveEvents();
    } catch (err) {
        openAlertModal("Hiba", err.message, "var(--danger-color)");
        btn.disabled = false;
        btn.innerHTML = original;
    }
}

function closeEvent(ev) {
    const openEquipment = (ev.equipment || []).filter((item) => !item.returned);
    const openConsumables = (ev.items || []).filter(
        (line) => line.outstanding > 0.0001,
    );

    const warnings = [];
    if (openEquipment.length > 0) {
        warnings.push(`${openEquipment.length} eszköz még kint van`);
    }
    if (openConsumables.length > 0) {
        warnings.push(`${openConsumables.length} fogyóeszköz nincs elszámolva`);
    }
    const warningHtml =
        warnings.length > 0
            ? `<br><br><span class="text-warning"><i class="ph ph-warning"></i> Figyelem: ${warnings.join(", ")}.</span>`
            : "";

    openConfirmModal(
        "Kiadás lezárása",
        `Biztosan lezárod ezt a kiadást: <strong>${esc(ev.title)}</strong>?${warningHtml}`,
        "close_event",
        ev,
        "var(--warning-color)",
        "Lezárás",
    );
}

// A lezárt kiadások blokk nyitva/hunyva állapota az újrarajzolás után is megmarad.
let closedExpanded = false;

async function renderActiveEvents() {
    const container = document.getElementById("activeEventsList");
    if (!container) return;
    container.innerHTML = `<p class="text-muted event-status"><i class="ph ph-spinner ph-spin"></i> Töltés...</p>`;

    try {
        const res = await fetch("/api/events");
        if (!res.ok) {
            container.innerHTML = `<p class="text-danger event-status">Hiba a kiadások betöltésekor.</p>`;
            return;
        }
        const events = await res.json();
        if (!Array.isArray(events) || events.length === 0) {
            container.innerHTML = `<p class="event-hint-block">Még nincs rögzített kiadás.</p>`;
            return;
        }

        // A nyitott kiadások elöl, a lezártak összecsukható blokkban, hogy ne
        // temessék el az aktívakat.
        const openEvents = events.filter((ev) => !ev.closed_at);
        const closedEvents = events.filter((ev) => ev.closed_at);

        container.innerHTML = "";

        if (openEvents.length === 0) {
            container.innerHTML = `<p class="event-hint-block">${
                closedEvents.length
                    ? "Minden kiadás le van zárva."
                    : "Még nincs rögzített kiadás."
            }</p>`;
        } else {
            openEvents.forEach((ev) =>
                container.appendChild(buildEventCard(ev)),
            );
        }

        if (closedEvents.length > 0) {
            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.className = "event-closed-toggle";

            const list = document.createElement("div");
            list.className = "event-closed-list";
            list.hidden = !closedExpanded;
            closedEvents.forEach((ev) => list.appendChild(buildEventCard(ev)));

            const paintToggle = () => {
                toggle.innerHTML = `<i class="ph ${closedExpanded ? "ph-caret-up" : "ph-caret-down"}"></i> Lezárt kiadások (${closedEvents.length})`;
            };
            paintToggle();

            toggle.addEventListener("click", () => {
                closedExpanded = !closedExpanded;
                list.hidden = !closedExpanded;
                paintToggle();
            });

            container.appendChild(toggle);
            container.appendChild(list);
        }
    } catch (err) {
        container.innerHTML = `<p class="text-danger event-status">Hiba: ${esc(err.message)}</p>`;
    }
}

export { renderActiveEvents };
