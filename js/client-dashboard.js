// js/client-dashboard.js
import { requireAuth, logoutUser } from "./auth.js";
import { db } from "./firebase-config.js";
import { collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getShopById } from "./shops.js";
import { getOrders } from "./orders.js";

const ALLOWED_ROLES = ["client"];

let clientOrdersCache = [];
let currentClientProfile = null;
let activeClientQrUrl = "";
let activeClientOrderNum = "";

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

async function loadShopBadge(profile, matchedOrders = []) {
  const badgeEl = document.getElementById("shop-name-badge");
  if (!badgeEl) return;

  const orderWithShop = matchedOrders.find((o) => o.shopId || o.shopName);
  const shopId = profile?.shopId || orderWithShop?.shopId || "";
  const fallbackName = profile?.shopName || orderWithShop?.shopName || "";

  if (!shopId) {
    badgeEl.textContent = fallbackName ? `Shop: ${fallbackName}` : "Shop: StitchTrack";
    return;
  }

  try {
    const shop = await getShopById(shopId);
    const name = shop?.name || fallbackName || "StitchTrack";
    badgeEl.textContent = `Shop: ${name}`;
  } catch {
    badgeEl.textContent = fallbackName ? `Shop: ${fallbackName}` : "Shop: StitchTrack";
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
document.getElementById("client-refresh-btn").addEventListener("click", () => {
  loadClientOrders(currentClientProfile);
});

requireAuth(ALLOWED_ROLES, async (profile) => {
  currentClientProfile = profile;
  const roleLabel = profile.role ? ` (${profile.role})` : "";
  document.getElementById("client-name").textContent = `${profile.name || "Customer"}${roleLabel}`;
  await Promise.all([
    loadShopBadge(profile),
    loadContactByRole("vendor", "client-shop-contact", "Shop Contact"),
    loadClientOrders(profile)
  ]);
});

function filterOrdersForProfile(orders, profile) {
  if (!profile) return [];

  const profilePhone = String(profile.phone || "").replace(/\D/g, "");
  const profileName = String(profile.name || "").trim().toLowerCase();
  const profileCustomerId = String(profile.customerId || "").trim();

  return orders.filter((o) => {
    if (profileCustomerId && o.customerId === profileCustomerId) return true;
    const orderPhone = String(o.customerPhone || "").replace(/\D/g, "");
    if (profilePhone && orderPhone && profilePhone === orderPhone) return true;
    const orderName = String(o.customerName || "").trim().toLowerCase();
    if (profileName && orderName && profileName === orderName) return true;
    return false;
  });
}

async function loadClientOrders(profile = null) {
  try {
    const allOrders = await getOrders();
    clientOrdersCache = filterOrdersForProfile(allOrders, profile);
    await loadShopBadge(profile, clientOrdersCache);
    updateClientStats();
    renderClientOrders();
  } catch (err) {
    showAlert(`Failed to load orders: ${err.message}`, true);
  }
}

function updateClientStats() {
  const totalCount = clientOrdersCache.length;
  const activeCount = clientOrdersCache.filter((o) => o.status !== "Delivered").length;
  const trialCount = clientOrdersCache.filter((o) => o.status === "Ready for Trial").length;
  const balanceSum = clientOrdersCache
    .filter((o) => o.status !== "Delivered")
    .reduce((sum, o) => sum + (Number(o.balanceDue) || 0), 0);

  document.getElementById("client-stat-total").textContent = totalCount;
  document.getElementById("client-stat-active").textContent = activeCount;
  document.getElementById("client-stat-trial").textContent = trialCount;
  document.getElementById("client-stat-balance").textContent = `₹${balanceSum.toLocaleString("en-IN")}`;
}

const qrModal = document.getElementById("client-qr-modal");
const qrBox = document.getElementById("client-qr-box");
const qrTitle = document.getElementById("client-qr-title");
const qrCaption = document.getElementById("client-qr-caption");
const qrLinkText = document.getElementById("client-qr-link");

function closeClientQrModal() {
  qrModal.style.display = "none";
  qrBox.innerHTML = "";
}

document.getElementById("client-qr-close").addEventListener("click", closeClientQrModal);
qrModal.addEventListener("click", (e) => {
  if (e.target === qrModal) closeClientQrModal();
});

function getClientQrDataUrl() {
  const canvas = qrBox.querySelector("canvas");
  if (canvas) return canvas.toDataURL("image/png");
  const img = qrBox.querySelector("img");
  return img ? img.src : "";
}

document.getElementById("client-qr-copy").addEventListener("click", async () => {
  if (!activeClientQrUrl) return;
  try {
    await navigator.clipboard.writeText(activeClientQrUrl);
    showAlert("Order link copied!");
  } catch {
    showAlert("Could not copy link.", true);
  }
});

document.getElementById("client-qr-download").addEventListener("click", () => {
  const dataUrl = getClientQrDataUrl();
  if (!dataUrl) {
    showAlert("QR image not ready.", true);
    return;
  }
  const safeName = (activeClientOrderNum || "order").replace(/[^a-zA-Z0-9_-]/g, "_");
  const link = document.createElement("a");
  link.download = `StitchTrack-QR-${safeName}.png`;
  link.href = dataUrl;
  link.click();
});

function openClientQrModal(order) {
  const url = `${window.location.origin}/pages/order-details.html?id=${encodeURIComponent(order.id)}`;
  activeClientQrUrl = url;
  activeClientOrderNum = order.orderNumber || order.id;

  qrTitle.textContent = `QR — ${activeClientOrderNum}`;
  qrCaption.textContent = `${activeClientOrderNum} • ${order.garmentType || "Garment"}`;
  qrLinkText.textContent = url;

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

function renderClientOrders() {
  const term = document.getElementById("client-search").value.trim().toLowerCase();
  const stageFilter = document.getElementById("client-stage-filter").value;

  const filtered = clientOrdersCache.filter((o) => {
    const matchesStage = stageFilter === "ALL" || o.status === stageFilter;
    const matchesTerm =
      (o.orderNumber || "").toLowerCase().includes(term) ||
      (o.garmentType || "").toLowerCase().includes(term) ||
      (o.customerName || "").toLowerCase().includes(term);
    return matchesStage && matchesTerm;
  });

  const tbody = document.getElementById("client-orders-tbody");
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">No orders match your current filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((o) => {
    const badgeKey = o.status === "Ready for Trial" ? "Ready" : o.status;
    const total = Number(o.totalAmount) || 0;
    const paid = Number(o.advancePaid) || 0;
    const due = Math.max(0, Number(o.balanceDue) ?? (total - paid));
    const formattedDue = o.dueDate ? `${formatDateDDMMYYYY(o.dueDate)} (DD-MM-YYYY)` : "TBD";

    return `
      <tr>
        <td>
          <strong>${o.orderNumber || o.id}</strong><br>
          <span class="muted">${o.customerName || ""}</span>
        </td>
        <td>
          <strong>${o.garmentType || "Garment"}</strong>
          ${o.fabricNotes ? `<br><span class="muted">${o.fabricNotes}</span>` : ""}
        </td>
        <td><strong>${formattedDue}</strong></td>
        <td><span class="badge badge-${badgeKey}">${o.status || "Pending"}</span></td>
        <td>
          Total: ₹${total.toLocaleString("en-IN")}<br>
          <span class="muted">Paid: ₹${paid.toLocaleString("en-IN")}</span><br>
          <strong style="color:${due > 0 ? "#b91c1c" : "#166534"};">Balance: ₹${due.toLocaleString("en-IN")}</strong>
        </td>
        <td>
          <button type="button" class="btn-secondary btn-sm" data-client-qr="${o.id}">View QR</button>
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("[data-client-qr]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const order = clientOrdersCache.find((item) => item.id === btn.dataset.clientQr);
      if (order) openClientQrModal(order);
    });
  });
}

document.getElementById("client-search").addEventListener("input", renderClientOrders);
document.getElementById("client-stage-filter").addEventListener("change", renderClientOrders);