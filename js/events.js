// --- KIADÁSI ESEMÉNYEK (sátrak + fogyóeszközök) ---
// A /api/events végpont eseményeit jeleníti meg az "Aktív Kiadások" nézetben,
// fogyóeszköz elszámolással (visszahozott / felhasznált), lezárással,
// újranyitással és a már rögzített mennyiségek módosításával.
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

// Tizedes mennyiség beolvasása a kézi mezőkből: a vessző és a pont is jó.
function parseQty(value) {
    const raw = String(value ?? "")
        .trim()
        .replace(",", ".");
    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(raw)) return NaN;
    return parseFloat(raw);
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

// Dátum input értéke: YYYY-MM-DD
function dateInput(value) {
    if (!value) return "";
    const m = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : "";
}

function equipmentChip(item, canReopen = false) {
    const label = `${esc(item.nev)}${item.kod ? ` (${esc(item.kod)})` : ""}`;
    if (item.returned) {
        const when = item.returnedAt ? dateText(item.returnedAt) : "";
        const reopenBtn = canReopen
            ? `<button type="button" class="event-chip-action event-reopen-item-btn" data-item-id="${item.id}" data-item-name="${esc(item.nev)}" title="Visszavétel visszavonása"><i class="ph ph-arrow-counter-clockwise"></i></button>`
            : "";
        return `<span class="event-chip returned" title="Visszahozva${when ? `: ${esc(when)}` : ""}">
            <i class="ph ph-check-circle"></i> ${label}
            <small>visszahozva${when ? ` · ${esc(when)}` : ""}</small>${reopenBtn}
        </span>`;
    }
    const returnBtn = canReopen
        ? `<button type="button" class="event-chip-action event-return-item-btn" data-item-id="${item.id}" data-item-name="${esc(item.nev)}" title="Visszavétel"><i class="ph ph-download-simple"></i></button>`
        : "";
    return `<span class="event-chip out" title="Még kint van"><i class="ph ph-arrow-up-right"></i> ${label}${returnBtn}</span>`;
}

// Ha az egyik mezőbe számot írnak, a másik megkapja a fennmaradó mennyiséget.
function bindAutoFill(source, target, total) {
    if (!source || !target) return;
    source.addEventListener("input", () => {
        const value = parseQty(source.value);
        if (source.value.trim() === "" || isNaN(value)) {
            target.value = "";
            return;
        }
        const rest = Math.max(0, total - value);
        target.value =
            rest % 1 === 0 ? parseInt(rest) : Math.round(rest * 100) / 100;
    });
}

function notifyClosed(data) {
    if (data?.closed) {
        openAlertModal(
            "Kész",
            "Minden tétel elszámolva, a kiadás lezárva.",
            "var(--success-color, var(--primary-color))",
        );
    }
}

function buildEventCard(ev) {
    const card = document.createElement("div");
    card.className = `event-card${ev.closed_at ? " closed" : ""}`;
    card.dataset.eventId = ev.id;

    const isOpen = !ev.closed_at;
    const items = ev.items || [];
    const groupItems = ev.groupItems || [];
    const equipment = ev.equipment || [];
    const openEquipment = equipment.filter((item) => !item.returned);

    const linesHtml = items.length
        ? items
              .map((line) => {
                  const outstanding = Math.max(
                      0,
                      parseFloat(line.outstanding) || 0,
                  );
                  const settled = outstanding <= 0.0001;
                  const saved =
                      (parseFloat(line.returned) || 0) +
                          (parseFloat(line.used) || 0) >
                      0;

                  const settleInputs =
                      isOpen && !settled
                          ? `<div class="event-line-inputs" data-role-block="settle-${line.consumableId}">
                                <input type="number" min="0" step="0.01" placeholder="visszahozva" data-role="ret-${line.consumableId}" />
                                <input type="number" min="0" step="0.01" placeholder="felhasználva" data-role="use-${line.consumableId}" />
                                <button type="button" class="btn-primary event-settle-btn" data-consumable-id="${line.consumableId}">
                                    <i class="ph ph-check"></i> Rögzítés
                                </button>
                            </div>`
                          : "";

                  const editBtn =
                      isOpen && saved
                          ? `<button type="button" class="btn-secondary event-edit-btn" data-consumable-id="${line.consumableId}">
                                <i class="ph ph-pencil-simple"></i> Módosítás
                            </button>`
                          : "";

                  const editInputs =
                      isOpen && saved
                          ? `<div class="event-line-inputs event-edit-inputs is-hidden" data-role-block="edit-${line.consumableId}">
                                <input type="number" min="0" step="0.01" placeholder="visszahozva" value="${fmt(line.returned)}" data-role="edit-ret-${line.consumableId}" />
                                <input type="number" min="0" step="0.01" placeholder="felhasználva" value="${fmt(line.used)}" data-role="edit-use-${line.consumableId}" />
                                <button type="button" class="btn-primary event-edit-save-btn" data-consumable-id="${line.consumableId}">
                                    <i class="ph ph-check"></i> Mentés
                                </button>
                                <button type="button" class="btn-secondary event-edit-cancel-btn" data-consumable-id="${line.consumableId}">
                                    Mégse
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
                            <span class="${settled ? "settled" : "open"}" title="Nyitott mennyiség"><i class="ph ph-hourglass"></i> ${fmt(outstanding)}</span>
                        </div>
                        ${settleInputs}
                        ${editBtn}
                        ${editInputs}
                    </div>
                `;
              })
              .join("")
        : `<p class="event-empty">Nincs fogyóeszköz ebben a kiadásban.</p>`;

    const groupLinesHtml = groupItems.length
        ? groupItems
              .map((line) => {
                  const outstanding = Math.max(
                      0,
                      parseFloat(line.outstanding) || 0,
                  );
                  const settled = outstanding <= 0.0001;
                  const saved = (parseFloat(line.returned) || 0) > 0;

                  const settleInputs =
                      isOpen && !settled
                          ? `<div class="event-line-inputs" data-role-block="group-settle-${line.itemId}">
                                <input type="number" min="0" max="${fmt(outstanding)}" step="1" placeholder="visszahozva" data-role="group-ret-${line.itemId}" />
                                <button type="button" class="btn-primary event-group-settle-btn" data-item-id="${line.itemId}">
                                    <i class="ph ph-check"></i> Rögzítés
                                </button>
                            </div>`
                          : "";

                  const editBtn =
                      isOpen && saved
                          ? `<button type="button" class="btn-secondary event-group-edit-btn" data-item-id="${line.itemId}">
                                <i class="ph ph-pencil-simple"></i> Módosítás
                            </button>`
                          : "";

                  const editInputs =
                      isOpen && saved
                          ? `<div class="event-line-inputs event-edit-inputs is-hidden" data-role-block="group-edit-${line.itemId}">
                                <input type="number" min="0" max="${fmt(line.issued)}" step="1" placeholder="visszahozva" value="${fmt(line.returned)}" data-role="group-edit-ret-${line.itemId}" />
                                <button type="button" class="btn-primary event-group-edit-save-btn" data-item-id="${line.itemId}">
                                    <i class="ph ph-check"></i> Mentés
                                </button>
                                <button type="button" class="btn-secondary event-group-edit-cancel-btn" data-item-id="${line.itemId}">
                                    Mégse
                                </button>
                            </div>`
                          : "";

                  return `
                    <div class="event-line event-group-line" data-group-id="${line.itemId}">
                        <div class="event-line-info">
                            <strong>${esc(line.name)}</strong>
                            <span class="event-line-meta">kiadva: ${fmt(line.issued)} db${line.code ? ` (${esc(line.code)})` : ""}</span>
                        </div>
                        <div class="event-line-stats">
                            <span title="Visszahozva"><i class="ph ph-arrow-u-down-left"></i> ${fmt(line.returned)}</span>
                            <span class="${settled ? "settled" : "open"}" title="Nyitott mennyiség"><i class="ph ph-hourglass"></i> ${fmt(outstanding)}</span>
                        </div>
                        ${settleInputs}
                        ${editBtn}
                        ${editInputs}
                    </div>
                `;
              })
              .join("")
        : "";

    const equipmentHtml =
        equipment.length || groupItems.length
            ? `<div class="event-section event-equipment-section">
                <div class="event-section-head">
                    <span class="event-section-title"><i class="ph ph-package"></i> Eszközök</span>
                    ${
                        isOpen && openEquipment.length > 0
                            ? `<button type="button" class="btn-secondary event-return-all-btn"><i class="ph ph-check-square"></i> Összes visszavétele</button>`
                            : ""
                    }
                </div>
                ${
                    equipment.length
                        ? `<div class="event-equipment">
                    ${equipment.map((item) => equipmentChip(item, isOpen)).join("")}
                    ${
                        openEquipment.length > 0
                            ? `<span class="event-hint">visszavétel a tétel mellett</span>`
                            : `<span class="event-hint"><i class="ph ph-check-circle"></i> minden eszköz visszahozva</span>`
                    }
                </div>`
                        : ""
                }
                ${
                    groupLinesHtml
                        ? `<div class="event-lines event-group-lines">${groupLinesHtml}</div>`
                        : ""
                }
            </div>`
            : "";

    const openLines = isOpen
        ? items.filter((l) => (parseFloat(l.outstanding) || 0) > 0.0001)
        : [];
    const openGroupLines = isOpen
        ? groupItems.filter((l) => (parseFloat(l.outstanding) || 0) > 0.0001)
        : [];
    const footerHtml =
        openLines.length > 0 || openGroupLines.length > 0
            ? `<div class="event-footer">
                    <span class="event-save-progress text-muted"></span>
                    <button type="button" class="btn-primary event-save-all-btn" disabled>
                        <i class="ph ph-check-double"></i> Összes rögzítése
                    </button>
                </div>`
            : "";

    const loanEditHtml = isOpen
        ? `<div class="event-loan-edit is-hidden">
                <div class="event-loan-edit-grid">
                    <label>Kölcsönző
                        <input type="text" data-role="loan-borrower" value="${esc(ev.borrower_name)}" />
                    </label>
                    <label>Kiadás dátuma
                        <input type="date" data-role="loan-start" value="${dateInput(ev.start_date)}" />
                    </label>
                    <label>Visszahozás dátuma
                        <input type="date" data-role="loan-due" value="${dateInput(ev.due_date)}" />
                    </label>
                    <label>Megjegyzés
                        <input type="text" data-role="loan-note" value="${esc(ev.notes || "")}" />
                    </label>
                </div>
                <div class="event-loan-edit-actions">
                    <button type="button" class="btn-primary event-loan-save-btn"><i class="ph ph-check"></i> Mentés</button>
                    <button type="button" class="btn-secondary event-loan-cancel-btn">Mégse</button>
                </div>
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
            <div class="event-header-actions">
                ${
                    isOpen
                        ? `<button type="button" class="btn-secondary event-edit-loan-btn"><i class="ph ph-pencil-simple"></i> Adatok módosítása</button>`
                        : ""
                }
                ${
                    ev.closed_at
                        ? `<button type="button" class="btn-secondary event-reopen-btn"><i class="ph ph-lock-open"></i> Újranyitás</button>`
                        : `<button type="button" class="btn-secondary event-close-btn"><i class="ph ph-lock-simple"></i> Lezárás</button>`
                }
            </div>
        </div>
        ${loanEditHtml}
        ${equipmentHtml}
        <div class="event-section event-consumables-section">
            <div class="event-section-head">
                <span class="event-section-title"><i class="ph ph-drop"></i> Fogyóeszközök</span>
            </div>
            <div class="event-lines">${linesHtml}</div>
        </div>
        ${footerHtml}
    `;

    const saveAllBtn = card.querySelector(".event-save-all-btn");
    const progressEl = card.querySelector(".event-save-progress");

    const isEditing = () =>
        card.querySelector(".event-edit-inputs:not(.is-hidden)") !== null;

    const collectAllLines = () => {
        const collected = [];
        for (const line of openLines) {
            const retEl = card.querySelector(
                `[data-role="ret-${line.consumableId}"]`,
            );
            const useEl = card.querySelector(
                `[data-role="use-${line.consumableId}"]`,
            );
            if (!retEl || !useEl) return null;
            if (!retEl.value.trim() || !useEl.value.trim()) return null;
            const returned = parseQty(retEl.value);
            const used = parseQty(useEl.value);
            if (isNaN(returned) || isNaN(used) || returned < 0 || used < 0)
                return null;
            const outstanding = Math.max(0, parseFloat(line.outstanding) || 0);
            if (Math.abs(returned + used - outstanding) > 0.0001) return null;
            collected.push({ consumableId: line.consumableId, returned, used });
        }
        const collectedGroups = [];
        for (const line of openGroupLines) {
            const retEl = card.querySelector(
                `[data-role="group-ret-${line.itemId}"]`,
            );
            if (!retEl || retEl.value.trim() === "") return null;
            const returned = parseInt(retEl.value, 10);
            if (!Number.isInteger(returned) || returned <= 0) return null;
            const outstanding = Math.max(0, parseFloat(line.outstanding) || 0);
            if (returned > outstanding) return null;
            collectedGroups.push({ itemId: line.itemId, returned });
        }
        return { lines: collected, groupLines: collectedGroups };
    };

    const updateSaveAll = () => {
        if (!saveAllBtn) return;
        const collected = collectAllLines();
        saveAllBtn.disabled = isEditing() || !collected;
        if (progressEl) {
            // Csak az a sor számít kitöltöttnek, amelynek a mezői
            // kiadják a nyitott mennyiséget (ugyanaz a feltétel, mint a mentésnél).
            let filled = openLines.filter((line) => {
                const retEl = card.querySelector(
                    `[data-role="ret-${line.consumableId}"]`,
                );
                const useEl = card.querySelector(
                    `[data-role="use-${line.consumableId}"]`,
                );
                if (
                    !retEl ||
                    !useEl ||
                    retEl.value.trim() === "" ||
                    useEl.value.trim() === ""
                )
                    return false;
                const returned = parseQty(retEl.value);
                const used = parseQty(useEl.value);
                const outstanding = Math.max(
                    0,
                    parseFloat(line.outstanding) || 0,
                );
                return (
                    !isNaN(returned) &&
                    !isNaN(used) &&
                    returned >= 0 &&
                    used >= 0 &&
                    Math.abs(returned + used - outstanding) <= 0.0001
                );
            }).length;
            filled += openGroupLines.filter((line) => {
                const retEl = card.querySelector(
                    `[data-role="group-ret-${line.itemId}"]`,
                );
                if (!retEl || retEl.value.trim() === "") return false;
                const returned = parseInt(retEl.value, 10);
                const outstanding = Math.max(
                    0,
                    parseFloat(line.outstanding) || 0,
                );
                return (
                    Number.isInteger(returned) &&
                    returned > 0 &&
                    returned <= outstanding
                );
            }).length;
            const totalLines = openLines.length + openGroupLines.length;
            progressEl.textContent = `${filled} / ${totalLines} tétel kitöltve`;
        }
    };

    items.forEach((line) => {
        const id = line.consumableId;
        const outstanding = Math.max(0, parseFloat(line.outstanding) || 0);
        const issued = Math.max(0, parseFloat(line.issued) || 0);
        const lineEl = card.querySelector(
            `.event-line[data-consumable-id="${id}"]`,
        );
        if (!lineEl) return;

        const retEl = lineEl.querySelector(`[data-role="ret-${id}"]`);
        const useEl = lineEl.querySelector(`[data-role="use-${id}"]`);
        if (retEl && useEl) {
            bindAutoFill(retEl, useEl, outstanding);
            bindAutoFill(useEl, retEl, outstanding);
            retEl.addEventListener("input", updateSaveAll);
            useEl.addEventListener("input", updateSaveAll);
        }

        const editRetEl = lineEl.querySelector(`[data-role="edit-ret-${id}"]`);
        const editUseEl = lineEl.querySelector(`[data-role="edit-use-${id}"]`);
        const editBtn = lineEl.querySelector(".event-edit-btn");
        const editBlock = lineEl.querySelector(
            `[data-role-block="edit-${id}"]`,
        );
        const settleBlock = lineEl.querySelector(
            `[data-role-block="settle-${id}"]`,
        );

        if (editRetEl && editUseEl) {
            bindAutoFill(editRetEl, editUseEl, issued);
            bindAutoFill(editUseEl, editRetEl, issued);
        }

        if (editBtn && editBlock) {
            editBtn.addEventListener("click", () => {
                editBlock.classList.remove("is-hidden");
                editBtn.classList.add("is-hidden");
                settleBlock?.classList.add("is-hidden");
                updateSaveAll();
            });

            lineEl
                .querySelector(".event-edit-cancel-btn")
                ?.addEventListener("click", () => {
                    editBlock.classList.add("is-hidden");
                    editBtn.classList.remove("is-hidden");
                    settleBlock?.classList.remove("is-hidden");
                    if (editRetEl) editRetEl.value = fmt(line.returned);
                    if (editUseEl) editUseEl.value = fmt(line.used);
                    updateSaveAll();
                });

            lineEl
                .querySelector(".event-edit-save-btn")
                ?.addEventListener("click", (e) =>
                    saveLineEdit(ev.id, id, card, e.currentTarget),
                );
        }
    });

    // Darabszámos tételek: visszahozott mennyiség rögzítése és javítása.
    groupItems.forEach((line) => {
        const id = line.itemId;
        const lineEl = card.querySelector(
            `.event-group-line[data-group-id="${id}"]`,
        );
        if (!lineEl) return;
        const settleBlock = lineEl.querySelector(
            `[data-role-block="group-settle-${id}"]`,
        );
        const editBlock = lineEl.querySelector(
            `[data-role-block="group-edit-${id}"]`,
        );
        const editBtn = lineEl.querySelector(".event-group-edit-btn");
        const retEl = lineEl.querySelector(`[data-role="group-ret-${id}"]`);
        const editRetEl = lineEl.querySelector(
            `[data-role="group-edit-ret-${id}"]`,
        );
        retEl?.addEventListener("input", updateSaveAll);

        if (editBtn && editBlock) {
            editBtn.addEventListener("click", () => {
                editBlock.classList.remove("is-hidden");
                editBtn.classList.add("is-hidden");
                settleBlock?.classList.add("is-hidden");
                updateSaveAll();
            });
            lineEl
                .querySelector(".event-group-edit-cancel-btn")
                ?.addEventListener("click", () => {
                    editBlock.classList.add("is-hidden");
                    editBtn.classList.remove("is-hidden");
                    settleBlock?.classList.remove("is-hidden");
                    if (editRetEl) editRetEl.value = fmt(line.returned);
                    updateSaveAll();
                });
            lineEl
                .querySelector(".event-group-edit-save-btn")
                ?.addEventListener("click", (e) =>
                    saveGroupLineEdit(ev.id, id, card, e.currentTarget),
                );
        }
        lineEl
            .querySelector(".event-group-settle-btn")
            ?.addEventListener("click", (e) =>
                settleGroupLine(ev.id, id, card, e.currentTarget),
            );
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

    if (saveAllBtn) {
        saveAllBtn.addEventListener("click", async () => {
            const collected = collectAllLines();
            if (
                !collected ||
                (collected.lines.length === 0 &&
                    collected.groupLines.length === 0)
            )
                return;
            const original = saveAllBtn.innerHTML;
            saveAllBtn.disabled = true;
            saveAllBtn.innerHTML =
                '<i class="ph ph-spinner ph-spin"></i> Mentés...';
            try {
                let closed = false;
                if (collected.lines.length > 0) {
                    const res = await fetch(`/api/events/${ev.id}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            action: "settle",
                            lines: collected.lines,
                        }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok)
                        throw new Error(data.error || "Hiba a rögzítés során.");
                    if (data.closed) closed = true;
                }
                if (collected.groupLines.length > 0) {
                    const res = await fetch(`/api/events/${ev.id}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            action: "settle_group",
                            lines: collected.groupLines,
                        }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok)
                        throw new Error(data.error || "Hiba a rögzítés során.");
                    if (data.closed) closed = true;
                }
                notifyClosed({ closed });
                await renderActiveEvents();
            } catch (err) {
                openAlertModal("Hiba", err.message, "var(--danger-color)");
                saveAllBtn.disabled = false;
                saveAllBtn.innerHTML = original;
                updateSaveAll();
            }
        });
    }

    updateSaveAll();

    const closeBtn = card.querySelector(".event-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", () => closeEvent(ev));

    const reopenBtn = card.querySelector(".event-reopen-btn");
    if (reopenBtn) reopenBtn.addEventListener("click", () => reopenEvent(ev));

    // Visszavétel visszavonása: az eszköz újra kint lévő lesz ebben a kiadásban.
    card.querySelectorAll(".event-reopen-item-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            openConfirmModal(
                "Visszavétel visszavonása",
                `Biztosan visszavonod a visszavételt: <strong>${esc(btn.dataset.itemName)}</strong>?<br><br>Az eszköz újra kint lévőnek számít ebben a kiadásban.`,
                "reopen_item",
                { eventId: ev.id, itemId: parseInt(btn.dataset.itemId, 10) },
                "var(--primary-color)",
                "Visszavonás",
            );
        });
    });

    // Egyedi eszköz visszavétele közvetlenül a kártyáról.
    card.querySelectorAll(".event-return-item-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            openConfirmModal(
                "Visszavétel",
                `Biztosan visszaveszed ezt a tételt: <strong>${esc(btn.dataset.itemName)}</strong>?`,
                "return",
                { id: parseInt(btn.dataset.itemId, 10), event_id: ev.id },
                "var(--primary-color)",
                "Visszavétel",
            );
        });
    });

    const returnAllBtn = card.querySelector(".event-return-all-btn");
    if (returnAllBtn) {
        returnAllBtn.addEventListener("click", () => {
            openConfirmModal(
                "Összes visszavétele",
                `Biztosan visszaveszed az összes kint lévő eszközt ettől: <strong>${esc(ev.borrower_name)}</strong>?`,
                "return_all",
                openEquipment.map((item) => ({ id: item.id, event_id: ev.id })),
                "var(--primary-color)",
                "Visszavétel",
            );
        });
    }

    // A kiadás adatainak (kölcsönző, dátumok, megjegyzés) módosítása.
    const loanEditBtn = card.querySelector(".event-edit-loan-btn");
    const loanEditBlock = card.querySelector(".event-loan-edit");
    if (loanEditBtn && loanEditBlock) {
        loanEditBtn.addEventListener("click", () => {
            loanEditBlock.classList.remove("is-hidden");
            loanEditBtn.classList.add("is-hidden");
        });
        loanEditBlock
            .querySelector(".event-loan-cancel-btn")
            ?.addEventListener("click", () => {
                loanEditBlock.classList.add("is-hidden");
                loanEditBtn.classList.remove("is-hidden");
            });
        loanEditBlock
            .querySelector(".event-loan-save-btn")
            ?.addEventListener("click", async (e) => {
                const btn = e.currentTarget;
                const borrowerName = (
                    loanEditBlock.querySelector('[data-role="loan-borrower"]')
                        ?.value || ""
                ).trim();
                if (!borrowerName) {
                    openAlertModal(
                        "Figyelem",
                        "A kölcsönző neve kötelező.",
                        "var(--warning-color)",
                    );
                    return;
                }
                const startDate =
                    loanEditBlock.querySelector('[data-role="loan-start"]')
                        ?.value || null;
                const dueDate =
                    loanEditBlock.querySelector('[data-role="loan-due"]')
                        ?.value || null;
                const notes = (
                    loanEditBlock.querySelector('[data-role="loan-note"]')
                        ?.value || ""
                ).trim();

                const original = btn.innerHTML;
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-spinner ph-spin"></i>';
                try {
                    const res = await fetch(`/api/events/${ev.id}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            action: "edit_loan",
                            borrowerName,
                            startDate,
                            dueDate,
                            notes,
                        }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok)
                        throw new Error(
                            data.error || "Hiba a módosítás során.",
                        );
                    await renderActiveEvents();
                } catch (err) {
                    openAlertModal("Hiba", err.message, "var(--danger-color)");
                    btn.disabled = false;
                    btn.innerHTML = original;
                }
            });
    }

    return card;
}

async function settleLine(eventId, consumableId, card, btn) {
    const retEl = card.querySelector(`[data-role="ret-${consumableId}"]`);
    const useEl = card.querySelector(`[data-role="use-${consumableId}"]`);
    const returned = parseQty(retEl?.value) || 0;
    const used = parseQty(useEl?.value) || 0;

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
        notifyClosed(data);
        await renderActiveEvents();
    } catch (err) {
        openAlertModal("Hiba", err.message, "var(--danger-color)");
        btn.disabled = false;
        btn.innerHTML = original;
    }
}

// Már rögzített mennyiség javítása: a régi érték helyére új kerül.
async function saveLineEdit(eventId, consumableId, card, btn) {
    const retEl = card.querySelector(`[data-role="edit-ret-${consumableId}"]`);
    const useEl = card.querySelector(`[data-role="edit-use-${consumableId}"]`);

    if (!retEl?.value.trim() && !useEl?.value.trim()) {
        openAlertModal(
            "Figyelem",
            "Adj meg visszahozott vagy felhasznált mennyiséget. Ha törölni akarod az elszámolást, írj 0-t mindkét mezőbe.",
            "var(--warning-color)",
        );
        return;
    }

    const returned = parseQty(retEl?.value) || 0;
    const used = parseQty(useEl?.value) || 0;
    if (returned < 0 || used < 0) {
        openAlertModal(
            "Figyelem",
            "A mennyiségek nem lehetnek negatívak.",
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
                replace: true,
                lines: [{ consumableId, returned, used }],
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Hiba a módosítás során.");
        notifyClosed(data);
        await renderActiveEvents();
    } catch (err) {
        openAlertModal("Hiba", err.message, "var(--danger-color)");
        btn.disabled = false;
        btn.innerHTML = original;
    }
}

// Darabszámos tétel visszahozott mennyiségének rögzítése.
async function settleGroupLine(eventId, itemId, card, btn) {
    const retEl = card.querySelector(`[data-role="group-ret-${itemId}"]`);
    const raw = (retEl?.value || "").trim();
    const returned = parseInt(raw, 10);

    if (raw === "" || !Number.isInteger(returned) || returned <= 0) {
        openAlertModal(
            "Figyelem",
            "Adj meg pozitív visszahozott mennyiséget.",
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
                action: "settle_group",
                lines: [{ itemId, returned }],
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Hiba a rögzítés során.");
        notifyClosed(data);
        await renderActiveEvents();
    } catch (err) {
        openAlertModal("Hiba", err.message, "var(--danger-color)");
        btn.disabled = false;
        btn.innerHTML = original;
    }
}

// Darabszámos tétel már rögzített visszahozott mennyiségének javítása.
async function saveGroupLineEdit(eventId, itemId, card, btn) {
    const retEl = card.querySelector(`[data-role="group-edit-ret-${itemId}"]`);
    const raw = (retEl?.value || "").trim();
    if (raw === "") {
        openAlertModal(
            "Figyelem",
            "Adj meg visszahozott mennyiséget. Ha törölni akarod az elszámolást, írj 0-t.",
            "var(--warning-color)",
        );
        return;
    }
    const returned = parseInt(raw, 10);
    if (!Number.isInteger(returned) || returned < 0) {
        openAlertModal(
            "Figyelem",
            "A mennyiség nem lehet negatív egész szám.",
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
                action: "settle_group",
                replace: true,
                lines: [{ itemId, returned }],
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Hiba a módosítás során.");
        notifyClosed(data);
        await renderActiveEvents();
    } catch (err) {
        openAlertModal("Hiba", err.message, "var(--danger-color)");
        btn.disabled = false;
        btn.innerHTML = original;
    }
}

function reopenEvent(ev) {
    openConfirmModal(
        "Kiadás újranyitása",
        `Biztosan újranyitod ezt a kiadást: <strong>${esc(ev.title)}</strong>?<br><br>A kiadás visszakerül a nyitottak közé, és a mennyiségek módosíthatók lesznek.`,
        "reopen_event",
        ev,
        "var(--primary-color)",
        "Újranyitás",
    );
}

function closeEvent(ev) {
    const openEquipment = (ev.equipment || []).filter((item) => !item.returned);
    const openConsumables = (ev.items || []).filter(
        (line) => line.outstanding > 0.0001,
    );
    const openGroupLines = (ev.groupItems || []).filter(
        (line) => line.outstanding > 0.0001,
    );

    const warnings = [];
    if (openEquipment.length > 0) {
        warnings.push(`${openEquipment.length} eszköz még kint van`);
    }
    if (openConsumables.length > 0) {
        warnings.push(`${openConsumables.length} fogyóeszköz nincs elszámolva`);
    }
    if (openGroupLines.length > 0) {
        warnings.push(
            `${openGroupLines.length} darabszámos tétel nincs elszámolva`,
        );
    }
    if (warnings.length > 0) {
        openAlertModal(
            "Kiadás nem zárható le",
            `A kiadás csak akkor zárható le, ha minden tétel visszakerült vagy el van számolva.<br><br><span class="text-warning"><i class="ph ph-warning"></i> ${warnings.join(", ")}.</span>`,
            "var(--warning-color)",
        );
        return;
    }

    openConfirmModal(
        "Kiadás lezárása",
        `Biztosan lezárod ezt a kiadást: <strong>${esc(ev.title)}</strong>?`,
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
