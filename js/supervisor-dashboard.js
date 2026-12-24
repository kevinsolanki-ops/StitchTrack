// js/supervisor-dashboard.js
import { requireAuth, logoutUser } from "./auth.js";
import { db } from "./firebase-config.js";
import { collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getShopById } from "./shops.js";
import {
  ORDER_STATUSES,
  getOrders,
  updateOrderStatus
} from "./orders.js";
import { openOrderQrScanner } from "./qr-scanner.js";

const ALLOWED_ROLES = ["supervisor"];

let ordersCache = [];
let activeSupQrUrl = "";

const alertBox = document.getElementById("global-alert");
function showAlert(msg, isError = false) {
  alertBox.textContent = msg;
  alertBox.className = isError ? "alert alert-err" : "alert alert-ok";
  setTimeout(() => {
    alertBox.className = "alert";
  }, 4000);
}

function formatDateDDMMYYYY(isoDate) {
  if (!isoDate) return "";
  const parts = String(isoDate).trim().split("-");
  if (parts.length !== 3) return isoDate;
  const [year, month, day] = parts;
  return `${day}-${month}-${year}`;
}

async function loadShopBadge(profile) {
  const badgeEl = document.getElementById("shop-name-badge");
  if (!badgeEl) return;

  if (!profile?.shopId) {
    badgeEl.textContent = profile?.shopName ? `Shop: ${profile.shopName}` : "Shop: Unlinked";
    return;
  }

  try {
    const shop = await getShopById(profile.shopId);
    const name = shop?.name || profile?.shopName || "Unknown Shop";
    badgeEl.textContent = `Shop: ${name}`;
  } catch {
    badgeEl.textContent = profile?.shopName ? `Shop: ${profile.shopName}` : "Shop: Unavailable";
  }
}

async function loadContactByRole(role, targetElId, prefixLabel) {
  const el = document.getElementById(targetElId);
  if (!el) return;
  try {
    const q = query(collection(db, "users"), where("role", "==", role));
    const snap = await getDocs(q);
    const match = snap.docs
      .map((d) => d.data())
      .find((u) => String(u.phone || "").trim() !== "");
    el.textContent = match
      ? `${prefixLabel}: ${String(match.phone).trim()}`
      : `${prefixLabel}: Not available`;
  } catch {
    el.textContent = `${prefixLabel}: Not available`;
  }
}

document.getElementById("logout-btn").addEventListener("click", () => logoutUser());
document.getElementById("refresh-btn").addEventListener("click", () => loadFloorQueue());
document.getElementById("scan-qr-btn").addEventListener("click", () => openOrderQrScanner());

requireAuth(ALLOWED_ROLES, async (profile) => {
  const roleLabel = profile.role ? ` (${profile.role})` : "";
  document.getElementById("supervisor-name").textContent = `${profile.name || "Supervisor"}${roleLabel}`;
  await Promise.all([
    loadShopBadge(profile),
    loadContactByRole("vendor", "vendor-contact", "Shop Contact"),
    loadFloorQueue()
  ]);
});

// Returns YYYY-MM-DD shifted by deltaDays in UTC so calendar dates never shift by timezone
function shiftDateStr(dateStr, deltaDays) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().split("T")[0];
}

function getSupervisorTargetDate(customerDueDate) {
  return shiftDateStr(customerDueDate, -1);
}

async function loadFloorQueue() {
  try {
    ordersCache = await getOrders();
    updateFloorStats();
    renderFloorQueue();
  } catch (err) {
    showAlert(`Failed to load floor queue: ${err.message}`, true);
  }
}

function updateFloorStats() {
  const today = new Date().toISOString().split("T")[0];
  const active = ordersCache.filter((o) => o.status !== "Delivered");
  const urgent = active.filter((o) => {
    const floorTarget = getSupervisorTargetDate(o.dueDate);
    return floorTarget && floorTarget <= today;
  });
  const floorWork = ordersCache.filter((o) => o.status === "Cutting" || o.status === "Stitching");
  const trial = ordersCache.filter((o) => o.status === "Ready for Trial");

  document.getElementById("stat-active").textContent = active.length;
  document.getElementById("stat-urgent").textContent = urgent.length;
  document.getElementById("stat-floor").textContent = floorWork.length;
  document.getElementById("stat-trial").textContent = trial.length;
}

function getNextStage(currentStage) {
  const idx = ORDER_STATUSES.indexOf(currentStage);
  if (idx === -1 || idx >= ORDER_STATUSES.length - 1) return null;
  return ORDER_STATUSES[idx + 1];
}

const qrModal = document.getElementById("sup-qr-modal");
const qrBox = document.getElementById("sup-qr-box");
const qrLinkText = document.getElementById("sup-qr-link");
const qrTitle = document.getElementById("sup-qr-title");
const qrLocalWarn = document.getElementById("sup-qr-local-warning");

function closeSupQrModal() {
  qrModal.style.display = "none";
  qrBox.innerHTML = "";
}

document.getElementById("sup-qr-close").addEventListener("click", closeSupQrModal);
qrModal.addEventListener("click", (e) => {
  if (e.target === qrModal) closeSupQrModal();
});

document.getElementById("sup-qr-copy").addEventListener("click", async () => {
  if (!activeSupQrUrl) return;
  try {
    await navigator.clipboard.writeText(activeSupQrUrl);
    showAlert("Order link copied!");
  } catch {
    showAlert("Could not copy link.", true);
  }
});

document.getElementById("sup-qr-open").addEventListener("click", () => {
  if (activeSupQrUrl) {
    window.open(activeSupQrUrl, "_blank");
  }
});

function openSupQrModal(order) {
  const url = `${window.location.origin}/pages/order-details.html?id=${encodeURIComponent(order.id)}`;
  activeSupQrUrl = url;
  qrTitle.textContent = `QR — ${order.orderNumber || order.id}`;
  qrLinkText.textContent = url;
  qrLocalWarn.style.display =
    window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost"
      ? "block"
      : "none";

  qrBox.innerHTML = "";
  if (typeof window.QRCode === "function") {
    new window.QRCode(qrBox, {
      text: url,
      width: 164,
      height: 164,
      correctLevel: window.QRCode.CorrectLevel.M
    });
  } else {
    qrBox.innerHTML = `<span class="muted">QR library failed to load.</span>`;
  }

  qrModal.style.display = "flex";
}

function renderFloorQueue() {
  const term = document.getElementById("sup-search").value.trim().toLowerCase();
  const stageFilter = document.getElementById("sup-stage-filter").value;
  const dueFilter = document.getElementById("sup-due-filter").value;
  const today = new Date().toISOString().split("T")[0];

  const filtered = ordersCache.filter((o) => {
    const isDelivered = o.status === "Delivered";
    const floorTarget = getSupervisorTargetDate(o.dueDate);
    const isUrgent = !isDelivered && floorTarget && floorTarget <= today;

    let matchesStage = true;
    if (stageFilter === "ACTIVE") {
      matchesStage = !isDelivered;
    } else if (stageFilter !== "ALL") {
      matchesStage = o.status === stageFilter;
    }

    let matchesDue = true;
    if (dueFilter === "URGENT") {
      matchesDue = Boolean(isUrgent);
    } else if (dueFilter === "UPCOMING") {
      matchesDue = !isDelivered && (!floorTarget || floorTarget > today);
    }

    const matchesTerm =
      (o.orderNumber || "").toLowerCase().includes(term) ||
      (o.customerName || "").toLowerCase().includes(term) ||
      (o.garmentType || "").toLowerCase().includes(term) ||
      (o.fabricNotes || "").toLowerCase().includes(term);

    return matchesStage && matchesDue && matchesTerm;
  });

  // Sort urgent/overdue floor targets first, then by supervisor target date
  filtered.sort((a, b) => {
    const aTarget = getSupervisorTargetDate(a.dueDate);
    const bTarget = getSupervisorTargetDate(b.dueDate);
    const aUrgent = a.status !== "Delivered" && aTarget && aTarget <= today ? 0 : 1;
    const bUrgent = b.status !== "Delivered" && bTarget && bTarget <= today ? 0 : 1;
    if (aUrgent !== bUrgent) return aUrgent - bUrgent;
    return String(aTarget || "9999-99-99").localeCompare(String(bTarget || "9999-99-99"));
  });

  const tbody = document.getElementById("sup-orders-tbody");
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted">No orders match the current floor filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((o) => {
    const isDelivered = o.status === "Delivered";
    const floorTarget = getSupervisorTargetDate(o.dueDate);
    const displayTarget = floorTarget ? `${formatDateDDMMYYYY(floorTarget)} (DD-MM-YYYY)` : "";
    const isOverdue = !isDelivered && floorTarget && floorTarget < today;
    const isDueToday = !isDelivered && floorTarget && floorTarget === today;
    const badgeKey = o.status === "Ready for Trial" ? "Ready" : o.status;
    const nextStage = getNextStage(o.status);

    let floorLabel = displayTarget || "No target date";
    let floorStyle = "";
    if (isOverdue) {
      floorLabel = `${displayTarget} (OVERDUE)`;
      floorStyle = "color:#b91c1c;font-weight:700;";
    } else if (isDueToday) {
      floorLabel = `${displayTarget} (DUE TODAY)`;
      floorStyle = "color:#b45309;font-weight:700;";
    }

    return `
      <tr>
        <td>
          <strong>${o.orderNumber || o.id}</strong><br>
          <span class="muted" style="${floorStyle}">Floor Target: ${floorLabel}</span>
        </td>
        <td>
          <strong>${o.customerName || "Customer"}</strong><br>
          <span class="muted">${o.customerPhone || ""}</span>
        </td>
        <td>
          <strong>${o.garmentType || "Garment"}</strong>
          ${o.fabricNotes ? `<br><span class="muted">${o.fabricNotes}</span>` : `<br><span class="muted">No special notes</span>`}
        </td>
        <td>
          <span class="badge badge-${badgeKey}">${o.status}</span><br>
          <select data-sup-stage="${o.id}" style="margin-top:0.35rem; padding:0.3rem; font-size:0.8rem;">
            ${ORDER_STATUSES.map((st) =>
              `<option value="${st}" ${st === o.status ? "selected" : ""}>${st}</option>`
            ).join("")}
          </select>
        </td>
        <td>
          <div class="actions">
            ${nextStage
              ? `<button class="btn-primary btn-sm" data-advance-order="${o.id}" data-next-stage="${nextStage}">Move → ${nextStage}</button>`
              : `<span class="muted">Completed</span>`
            }
            <button type="button" class="btn-secondary btn-sm" data-sup-qr="${o.id}">QR</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("[data-sup-stage]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      try {
        await updateOrderStatus(sel.dataset.supStage, sel.value);
        showAlert(`Stage updated to "${sel.value}".`);
        await loadFloorQueue();
      } catch (err) {
        showAlert(err.message, true);
      }
    });
  });

  tbody.querySelectorAll("[data-advance-order]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await updateOrderStatus(btn.dataset.advanceOrder, btn.dataset.nextStage);
        showAlert(`Moved order to "${btn.dataset.nextStage}".`);
        await loadFloorQueue();
      } catch (err) {
        showAlert(err.message, true);
      }
    });
  });

  tbody.querySelectorAll("[data-sup-qr]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const order = ordersCache.find((item) => item.id === btn.dataset.supQr);
      if (order) openSupQrModal(order);
    });
  });
}

document.getElementById("sup-search").addEventListener("input", renderFloorQueue);
document.getElementById("sup-stage-filter").addEventListener("change", renderFloorQueue);
document.getElementById("sup-due-filter").addEventListener("change", renderFloorQueue);