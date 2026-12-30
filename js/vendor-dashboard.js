// js/vendor-dashboard.js
import { requireAuth, logoutUser } from "./auth.js";
import { db } from "./firebase-config.js";
import { collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getShopById,
  rotateShopInviteCode,
  updateShopName
} from "./shops.js";
import {
  createCustomer,
  getCustomers,
  updateCustomer,
  deleteCustomer
} from "./customers.js";
import {
  ORDER_STATUSES,
  createOrder,
  getOrders,
  updateOrderStatus,
  updateOrderPayment,
  deleteOrder
} from "./orders.js";
import { openOrderQrScanner } from "./qr-scanner.js";

const ALLOWED_ROLES = ["vendor"];

let customersCache = [];
let ordersCache = [];
let currentVendorProfile = null;
let currentShop = null;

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

function getOrderCustomerInfo(order) {
  const linkedCust = order.customerId
    ? customersCache.find((c) => c.id === order.customerId)
    : null;
  const name = (linkedCust?.name || order.customerName || "Customer").trim();
  const phone = (linkedCust?.phone || order.customerPhone || "").trim();
  return { name, phone, customer: linkedCust || null };
}

function getOrderDetailsUrl(order) {
  return `${window.location.origin}/pages/order-details.html?id=${encodeURIComponent(order.id)}`;
}

async function loadContactByRole(role, targetElId, prefixLabel, shopId = "") {
  const el = document.getElementById(targetElId);
  if (!el) return;
  try {
    const constraints = [where("role", "==", role)];
    if (shopId) {
      constraints.push(where("shopId", "==", shopId));
    }
    const q = query(collection(db, "users"), ...constraints);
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

function renderShopCard() {
  const nameDisplay = document.getElementById("shop-name-display");
  const ownerMeta = document.getElementById("shop-owner-meta");
  const nameInput = document.getElementById("shop-name-input");
  const vendorCodeEl = document.getElementById("vendor-invite-code");
  const supervisorCodeEl = document.getElementById("supervisor-invite-code");
  const statusEl = document.getElementById("shop-status");

  if (!currentShop) {
    if (nameDisplay) nameDisplay.textContent = "No shop linked yet";
    if (ownerMeta) ownerMeta.textContent = "";
    if (vendorCodeEl) vendorCodeEl.textContent = "—";
    if (supervisorCodeEl) supervisorCodeEl.textContent = "—";
    if (statusEl) {
      statusEl.textContent = "Sign out and sign up as a Vendor with a shop name to create a shop.";
    }
    return;
  }

  if (nameDisplay) nameDisplay.textContent = currentShop.name || "Untitled Shop";
  if (nameInput && document.activeElement !== nameInput) {
    nameInput.value = currentShop.name || "";
  }
  if (ownerMeta) {
    const roleTag = currentVendorProfile?.isShopOwner ? "Founding Owner" : "Co-Vendor";
    ownerMeta.textContent = `Shop ID: ${currentShop.shopId} · ${roleTag}`;
  }
  if (vendorCodeEl) vendorCodeEl.textContent = currentShop.vendorInviteCode || "—";
  if (supervisorCodeEl) supervisorCodeEl.textContent = currentShop.supervisorInviteCode || "—";
}

async function initShopCard(profile) {
  const statusEl = document.getElementById("shop-status");
  if (!profile?.shopId) {
    currentShop = null;
    renderShopCard();
    return;
  }

  try {
    currentShop = await getShopById(profile.shopId);
    renderShopCard();
    if (!currentShop && statusEl) {
      statusEl.textContent = "Shop record not found.";
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = `Could not load shop details: ${err.message}`;
  }
}

document.getElementById("shop-rename-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("shop-status");
  const nameInput = document.getElementById("shop-name-input");
  const nextName = (nameInput?.value || "").trim();
  if (!currentShop?.shopId || !nextName) return;

  try {
    await updateShopName(currentShop.shopId, nextName, currentVendorProfile?.uid || "");
    currentShop.name = nextName;
    renderShopCard();
    if (statusEl) statusEl.textContent = "Shop name updated for all co-vendors and supervisors.";
    showAlert("Shop name updated.");
  } catch (err) {
    if (statusEl) statusEl.textContent = `Could not update shop name: ${err.message}`;
    showAlert(err.message, true);
  }
});

document.getElementById("copy-vendor-code")?.addEventListener("click", async () => {
  const code = currentShop?.vendorInviteCode || "";
  if (!code) return;
  await navigator.clipboard?.writeText(code);
  const statusEl = document.getElementById("shop-status");
  if (statusEl) statusEl.textContent = `Copied Co-Vendor invite code: ${code}`;
});

document.getElementById("copy-supervisor-code")?.addEventListener("click", async () => {
  const code = currentShop?.supervisorInviteCode || "";
  if (!code) return;
  await navigator.clipboard?.writeText(code);
  const statusEl = document.getElementById("shop-status");
  if (statusEl) statusEl.textContent = `Copied Supervisor invite code: ${code}`;
});

document.getElementById("rotate-vendor-code")?.addEventListener("click", async () => {
  if (!currentShop?.shopId) return;
  try {
    const nextCode = await rotateShopInviteCode(currentShop.shopId, "vendor", currentVendorProfile?.uid || "");
    currentShop.vendorInviteCode = nextCode;
    renderShopCard();
    const statusEl = document.getElementById("shop-status");
    if (statusEl) statusEl.textContent = "Rotated Co-Vendor invite code. Old code is no longer valid.";
    showAlert("Co-Vendor invite code rotated.");
  } catch (err) {
    showAlert(err.message, true);
  }
});

document.getElementById("rotate-supervisor-code")?.addEventListener("click", async () => {
  if (!currentShop?.shopId) return;
  try {
    const nextCode = await rotateShopInviteCode(currentShop.shopId, "supervisor", currentVendorProfile?.uid || "");
    currentShop.supervisorInviteCode = nextCode;
    renderShopCard();
    const statusEl = document.getElementById("shop-status");
    if (statusEl) statusEl.textContent = "Rotated Supervisor invite code. Old code is no longer valid.";
    showAlert("Supervisor invite code rotated.");
  } catch (err) {
    showAlert(err.message, true);
  }
});

function buildCustomerMessageLinks(order) {
  const { name: customerName, phone: customerPhone } = getOrderCustomerInfo(order);
  const rawDigits = String(customerPhone || "").replace(/\D/g, "");
  if (!rawDigits) return { waUrl: "", smsUrl: "" };

  const localDigits = rawDigits.length === 11 && rawDigits.startsWith("0")
    ? rawDigits.slice(1)
    : rawDigits;
  const waPhone = localDigits.length === 10 ? `91${localDigits}` : localDigits;
  const smsPhone = localDigits.length === 10 ? `+91${localDigits}` : localDigits;

  const dueFormatted = order.dueDate ? formatDateDDMMYYYY(order.dueDate) : "TBD";
  const bal = Math.max(0, Number(order.balanceDue) || 0);
  const status = order.status || "Pending";
  const shopPhone = String(currentVendorProfile?.phone || "").trim();
  const orderLink = getOrderDetailsUrl(order);

  let headline = `Update on your StitchTrack order *${order.orderNumber || order.id}* (${order.garmentType || "Garment"}):`;
  if (status === "Ready for Trial") {
    headline = `Good news! Your *${order.garmentType || "Garment"}* (Order *${order.orderNumber || order.id}*) is *Ready for Trial* at our shop.`;
  } else if (status === "Delivered") {
    headline = `Thank you for choosing StitchTrack! Your order *${order.orderNumber || order.id}* (${order.garmentType || "Garment"}) has been marked *Delivered*.`;
  }

  const lines = [
    `Hello ${customerName || "Customer"},`,
    headline,
    `• Current Stage: ${status}`,
    `• Delivery Due Date: ${dueFormatted}`,
    `• Balance Due: ₹${bal.toLocaleString("en-IN")}`
  ];

  if (shopPhone) {
    lines.push(`• Shop Contact: ${shopPhone}`);
  }

  lines.push(`• Track / QR Link: ${orderLink}`);

  const messageText = lines.join("\n");
  const plainText = messageText.replace(/\*/g, "");

  return {
    waUrl: `https://wa.me/${waPhone}?text=${encodeURIComponent(messageText)}`,
    smsUrl: `sms:${smsPhone}?body=${encodeURIComponent(plainText)}`
  };
}

// Custom garment type toggle
const garmentSelect = document.getElementById("order-garment");
const customGarmentWrap = document.getElementById("custom-garment-wrap");
const customGarmentInput = document.getElementById("order-garment-custom");

function syncCustomGarmentField() {
  const isCustom = garmentSelect.value === "__CUSTOM__";
  customGarmentWrap.style.display = isCustom ? "block" : "none";
  customGarmentInput.required = isCustom;
  if (!isCustom) customGarmentInput.value = "";
}

garmentSelect.addEventListener("change", syncCustomGarmentField);

// Navigation tabs
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.add("active");
  });
});

document.getElementById("vendor-scan-qr-btn").addEventListener("click", () => openOrderQrScanner());
document.getElementById("logout-btn").addEventListener("click", () => logoutUser());

// Auth gate & initial load
requireAuth(ALLOWED_ROLES, async (profile) => {
  currentVendorProfile = profile;
  document.getElementById("vendor-name").textContent = `Welcome, ${profile.name}`;
  await Promise.all([
    loadContactByRole("supervisor", "vendor-supervisor-contact", "Supervisor Contact", profile.shopId || ""),
    initShopCard(profile),
    refreshAllData()
  ]);
});

async function refreshAllData() {
  try {
    [customersCache, ordersCache] = await Promise.all([getCustomers(), getOrders()]);
    renderCustomerDropdown();
    renderCustomersTable();
    renderOrdersTable();
    updateStats();
  } catch (err) {
    showAlert(`Failed to load shop data: ${err.message}`, true);
  }
}

function updateStats() {
  const today = new Date().toISOString().split("T")[0];
  const active = ordersCache.filter((o) => o.status !== "Delivered");
  const urgent = active.filter((o) => o.dueDate && o.dueDate <= today);
  const trial = ordersCache.filter((o) => o.status === "Ready for Trial");
  const totalBalance = active.reduce((sum, o) => sum + (Number(o.balanceDue) || 0), 0);

  document.getElementById("stat-active").textContent = active.length;
  document.getElementById("stat-urgent").textContent = urgent.length;
  document.getElementById("stat-trial").textContent = trial.length;
  document.getElementById("stat-balance").textContent = `₹${totalBalance.toLocaleString("en-IN")}`;
}

const customerSearchInput = document.getElementById("order-customer-search");

function renderCustomerDropdown() {
  const select = document.getElementById("order-customer");
  const current = select.value;
  const query = (customerSearchInput.value || "").trim().toLowerCase();

  const matches = customersCache.filter((c) => {
    if (!query) return true;
    const name = (c.name || "").toLowerCase();
    const phone = (c.phone || "").toLowerCase();
    const cat = (c.category || "").toLowerCase();
    return name.includes(query) || phone.includes(query) || cat.includes(query);
  });

  if (!matches.length) {
    select.innerHTML = `<option value="">-- No matching customer --</option>`;
    return;
  }

  select.innerHTML =
    `<option value="">-- Select Customer (${matches.length} found) --</option>` +
    matches.map((c) =>
      `<option value="${c.id}">${c.name} (${c.phone || "No phone"}) • ${c.category || "Men"}</option>`
    ).join("");

  if (matches.some((c) => c.id === current)) {
    select.value = current;
  } else if (query && matches.length === 1) {
    select.value = matches[0].id;
  }
}

customerSearchInput.addEventListener("input", renderCustomerDropdown);

function getMeasureLines(m = {}) {
  const lines = [];
  const fmt = (obj) => Object.entries(obj || {})
    .filter(([, v]) => String(v || "").trim() !== "")
    .map(([k, v]) => `${k}: ${v}"`)
    .join(", ");

  const sections = [
    ["Shirt/Top", fmt(m.shirt)],
    ["Trouser/Pant", fmt(m.trouser)],
    ["Kurta", fmt(m.kurta)],
    ["Blouse", fmt(m.blouse)],
    ["Suit/Kameez/Gown", fmt(m.suit)],
    ["Salwar/Palazzo/Skirt/Lehenga", fmt(m.bottom)],
    ["Blazer/Jacket/Sherwani", fmt(m.outerwear)]
  ];

  sections.forEach(([label, text]) => {
    if (text) lines.push({ label, text });
  });
  if (m.notes) lines.push({ label: "Note", text: m.notes });
  return lines;
}

function formatMeasureSummary(m = {}) {
  const lines = getMeasureLines(m);
  if (!lines.length) return `<span class="muted">No measurements saved</span>`;
  return lines.map((item) =>
    item.label === "Note"
      ? `<span class="muted">Note: ${item.text}</span>`
      : `<strong>${item.label}:</strong> ${item.text}`
  ).join("<br>");
}

function renderCustomersTable() {
  const term = document.getElementById("customer-search").value.trim().toLowerCase();
  const catFilter = document.getElementById("customer-filter-category").value;

  const filtered = customersCache.filter((c) => {
    const cat = c.category || "Men";
    const matchesCat = catFilter === "ALL" || cat === catFilter;
    const matchesTerm =
      (c.name || "").toLowerCase().includes(term) ||
      (c.phone || "").toLowerCase().includes(term);
    return matchesCat && matchesTerm;
  });

  const tbody = document.getElementById("customers-tbody");
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="3" class="muted">No customers found. Add your first customer on the left.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((c) => `
    <tr>
      <td>
        <strong>${c.name}</strong><span class="cat-tag">${c.category || "Men"}</span><br>
        <span class="muted">${c.phone}</span>
        ${c.address ? `<br><span class="muted">${c.address}</span>` : ""}
      </td>
      <td>${formatMeasureSummary(c.measurements)}</td>
      <td>
        <div class="actions">
          <button class="btn-secondary btn-sm" data-edit-cust="${c.id}">Edit</button>
          <button class="btn-danger btn-sm" data-del-cust="${c.id}">Delete</button>
        </div>
      </td>
    </tr>
  `).join("");

  tbody.querySelectorAll("[data-edit-cust]").forEach((btn) => {
    btn.addEventListener("click", () => loadCustomerIntoForm(btn.dataset.editCust));
  });
  tbody.querySelectorAll("[data-del-cust]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this customer record?")) return;
      try {
        await deleteCustomer(btn.dataset.delCust);
        showAlert("Customer deleted.");
        await refreshAllData();
      } catch (err) {
        showAlert(err.message, true);
      }
    });
  });
}

function loadCustomerIntoForm(id) {
  const c = customersCache.find((item) => item.id === id);
  if (!c) return;
  const m = c.measurements || {};
  const s = m.shirt || {};
  const t = m.trouser || {};
  const k = m.kurta || {};
  const b = m.blouse || {};
  const su = m.suit || {};
  const bo = m.bottom || {};
  const ou = m.outerwear || {};

  document.getElementById("edit-customer-id").value = c.id;
  document.getElementById("cust-name").value = c.name || "";
  document.getElementById("cust-phone").value = c.phone || "";
  document.getElementById("cust-category").value = c.category || "Men";
  document.getElementById("cust-address").value = c.address || "";

  document.getElementById("m-shirt-chest").value = s.chest || "";
  document.getElementById("m-shirt-waist").value = s.waist || "";
  document.getElementById("m-shirt-shoulder").value = s.shoulder || "";
  document.getElementById("m-shirt-sleeve").value = s.sleeve || "";
  document.getElementById("m-shirt-length").value = s.length || "";
  document.getElementById("m-shirt-collar").value = s.collar || "";

  document.getElementById("m-trouser-waist").value = t.waist || "";
  document.getElementById("m-trouser-hip").value = t.hip || "";
  document.getElementById("m-trouser-length").value = t.length || "";
  document.getElementById("m-trouser-inseam").value = t.inseam || "";
  document.getElementById("m-trouser-thigh").value = t.thigh || "";
  document.getElementById("m-trouser-bottom").value = t.bottom || "";

  document.getElementById("m-kurta-chest").value = k.chest || "";
  document.getElementById("m-kurta-waist").value = k.waist || "";
  document.getElementById("m-kurta-length").value = k.length || "";
  document.getElementById("m-kurta-sleeve").value = k.sleeve || "";
  document.getElementById("m-kurta-shoulder").value = k.shoulder || "";

  document.getElementById("m-blouse-bust").value = b.bust || "";
  document.getElementById("m-blouse-underbust").value = b.underbust || "";
  document.getElementById("m-blouse-shoulder").value = b.shoulder || "";
  document.getElementById("m-blouse-frontNeck").value = b.frontNeck || "";
  document.getElementById("m-blouse-backNeck").value = b.backNeck || "";
  document.getElementById("m-blouse-sleeve").value = b.sleeve || "";
  document.getElementById("m-blouse-armhole").value = b.armhole || "";
  document.getElementById("m-blouse-length").value = b.length || "";

  document.getElementById("m-suit-bust").value = su.bust || "";
  document.getElementById("m-suit-waist").value = su.waist || "";
  document.getElementById("m-suit-hip").value = su.hip || "";
  document.getElementById("m-suit-shoulder").value = su.shoulder || "";
  document.getElementById("m-suit-sleeve").value = su.sleeve || "";
  document.getElementById("m-suit-length").value = su.length || "";
  document.getElementById("m-suit-frontNeck").value = su.frontNeck || "";
  document.getElementById("m-suit-backNeck").value = su.backNeck || "";
  document.getElementById("m-suit-slit").value = su.slit || "";

  document.getElementById("m-bottom-waist").value = bo.waist || "";
  document.getElementById("m-bottom-hip").value = bo.hip || "";
  document.getElementById("m-bottom-length").value = bo.length || "";
  document.getElementById("m-bottom-opening").value = bo.opening || "";

  document.getElementById("m-outer-chest").value = ou.chest || "";
  document.getElementById("m-outer-waist").value = ou.waist || "";
  document.getElementById("m-outer-shoulder").value = ou.shoulder || "";
  document.getElementById("m-outer-sleeve").value = ou.sleeve || "";
  document.getElementById("m-outer-length").value = ou.length || "";

  document.getElementById("m-notes").value = m.notes || "";

  document.getElementById("cust-form-title").textContent = "Edit Customer & Measurements";
  document.getElementById("cust-submit-btn").textContent = "Update Customer";
  document.getElementById("cust-cancel-btn").style.display = "inline-block";
}

function resetCustomerForm() {
  document.getElementById("customer-form").reset();
  document.getElementById("edit-customer-id").value = "";
  document.getElementById("cust-form-title").textContent = "Add Customer & Measurements";
  document.getElementById("cust-submit-btn").textContent = "Save Customer";
  document.getElementById("cust-cancel-btn").style.display = "none";
}

document.getElementById("cust-cancel-btn").addEventListener("click", resetCustomerForm);
document.getElementById("customer-search").addEventListener("input", renderCustomersTable);
document.getElementById("customer-filter-category").addEventListener("change", renderCustomersTable);

document.getElementById("customer-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const editId = document.getElementById("edit-customer-id").value;

  const payload = {
    name: document.getElementById("cust-name").value,
    phone: document.getElementById("cust-phone").value,
    category: document.getElementById("cust-category").value,
    address: document.getElementById("cust-address").value,
    measurements: {
      shirt: {
        chest: document.getElementById("m-shirt-chest").value.trim(),
        waist: document.getElementById("m-shirt-waist").value.trim(),
        shoulder: document.getElementById("m-shirt-shoulder").value.trim(),
        sleeve: document.getElementById("m-shirt-sleeve").value.trim(),
        length: document.getElementById("m-shirt-length").value.trim(),
        collar: document.getElementById("m-shirt-collar").value.trim()
      },
      trouser: {
        waist: document.getElementById("m-trouser-waist").value.trim(),
        hip: document.getElementById("m-trouser-hip").value.trim(),
        length: document.getElementById("m-trouser-length").value.trim(),
        inseam: document.getElementById("m-trouser-inseam").value.trim(),
        thigh: document.getElementById("m-trouser-thigh").value.trim(),
        bottom: document.getElementById("m-trouser-bottom").value.trim()
      },
      kurta: {
        chest: document.getElementById("m-kurta-chest").value.trim(),
        waist: document.getElementById("m-kurta-waist").value.trim(),
        length: document.getElementById("m-kurta-length").value.trim(),
        sleeve: document.getElementById("m-kurta-sleeve").value.trim(),
        shoulder: document.getElementById("m-kurta-shoulder").value.trim()
      },
      blouse: {
        bust: document.getElementById("m-blouse-bust").value.trim(),
        underbust: document.getElementById("m-blouse-underbust").value.trim(),
        shoulder: document.getElementById("m-blouse-shoulder").value.trim(),
        frontNeck: document.getElementById("m-blouse-frontNeck").value.trim(),
        backNeck: document.getElementById("m-blouse-backNeck").value.trim(),
        sleeve: document.getElementById("m-blouse-sleeve").value.trim(),
        armhole: document.getElementById("m-blouse-armhole").value.trim(),
        length: document.getElementById("m-blouse-length").value.trim()
      },
      suit: {
        bust: document.getElementById("m-suit-bust").value.trim(),
        waist: document.getElementById("m-suit-waist").value.trim(),
        hip: document.getElementById("m-suit-hip").value.trim(),
        shoulder: document.getElementById("m-suit-shoulder").value.trim(),
        sleeve: document.getElementById("m-suit-sleeve").value.trim(),
        length: document.getElementById("m-suit-length").value.trim(),
        frontNeck: document.getElementById("m-suit-frontNeck").value.trim(),
        backNeck: document.getElementById("m-suit-backNeck").value.trim(),
        slit: document.getElementById("m-suit-slit").value.trim()
      },
      bottom: {
        waist: document.getElementById("m-bottom-waist").value.trim(),
        hip: document.getElementById("m-bottom-hip").value.trim(),
        length: document.getElementById("m-bottom-length").value.trim(),
        opening: document.getElementById("m-bottom-opening").value.trim()
      },
      outerwear: {
        chest: document.getElementById("m-outer-chest").value.trim(),
        waist: document.getElementById("m-outer-waist").value.trim(),
        shoulder: document.getElementById("m-outer-shoulder").value.trim(),
        sleeve: document.getElementById("m-outer-sleeve").value.trim(),
        length: document.getElementById("m-outer-length").value.trim()
      },
      notes: document.getElementById("m-notes").value
    }
  };

  try {
    if (editId) {
      await updateCustomer(editId, payload);
      showAlert("Customer updated successfully.");
    } else {
      await createCustomer(payload);
      showAlert("Customer saved successfully.");
    }
    resetCustomerForm();
    await refreshAllData();
  } catch (err) {
    showAlert(err.message, true);
  }
});

function renderOrdersTable() {
  const term = document.getElementById("order-search").value.trim().toLowerCase();
  const statusFilter = document.getElementById("order-filter-status").value;
  const today = new Date().toISOString().split("T")[0];

  const filtered = ordersCache.filter((o) => {
    const { name: customerName, phone: customerPhone } = getOrderCustomerInfo(o);
    const matchesStatus = statusFilter === "ALL" || o.status === statusFilter;
    const matchesTerm =
      (o.orderNumber || "").toLowerCase().includes(term) ||
      customerName.toLowerCase().includes(term) ||
      customerPhone.toLowerCase().includes(term) ||
      (o.garmentType || "").toLowerCase().includes(term);
    return matchesStatus && matchesTerm;
  });

  const tbody = document.getElementById("orders-tbody");
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">No orders found. Create your first order on the left.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((o) => {
    const { name: customerName, phone: customerPhone } = getOrderCustomerInfo(o);
    const isOverdue = o.status !== "Delivered" && o.dueDate && o.dueDate < today;
    const badgeKey = o.status === "Ready for Trial" ? "Ready" : o.status;
    const displayDue = o.dueDate ? `${formatDateDDMMYYYY(o.dueDate)} (DD-MM-YYYY)` : "TBD";
    const { waUrl, smsUrl } = buildCustomerMessageLinks(o);

    return `
      <tr>
        <td><strong>${o.orderNumber}</strong></td>
        <td>
          <strong>${customerName}</strong><br>
          <span class="muted">${customerPhone || ""}</span>
        </td>
        <td>
          <strong>${o.garmentType}</strong><br>
          <span class="muted" style="${isOverdue ? "color:#b91c1c;font-weight:700;" : ""}">
            Due: ${displayDue} ${isOverdue ? "(OVERDUE)" : ""}
          </span>
          ${o.fabricNotes ? `<br><span class="muted">${o.fabricNotes}</span>` : ""}
        </td>
        <td>
          Total: ₹${o.totalAmount}<br>
          <span class="muted">Paid: ₹${o.advancePaid}</span><br>
          <strong style="color:${o.balanceDue > 0 ? "#b91c1c" : "#166534"};">
            Due: ₹${o.balanceDue}
          </strong>
        </td>
        <td>
          <span class="badge badge-${badgeKey}">${o.status}</span><br>
          <select data-status-order="${o.id}" style="margin-top:0.35rem; padding:0.3rem; font-size:0.8rem;">
            ${ORDER_STATUSES.map((st) =>
              `<option value="${st}" ${st === o.status ? "selected" : ""}>${st}</option>`
            ).join("")}
          </select>
        </td>
        <td>
          <div class="actions">
            <button class="btn-primary btn-sm" data-open-order="${o.id}">Open</button>
            ${o.balanceDue > 0 ? `<button class="btn-secondary btn-sm" data-pay-order="${o.id}">Settle ₹${o.balanceDue}</button>` : ""}
            <button class="btn-secondary btn-sm" data-slip-order="${o.id}">Slip</button>
            ${waUrl ? `<a class="btn-sm" href="${waUrl}" target="_blank" rel="noopener noreferrer" style="background:#dcfce7; color:#166534; font-weight:600; border-radius:8px; text-decoration:none; display:inline-flex; align-items:center;">WhatsApp</a>` : ""}
            ${smsUrl ? `<a class="btn-secondary btn-sm" href="${smsUrl}" style="text-decoration:none; display:inline-flex; align-items:center;">SMS</a>` : ""}
            <button class="btn-danger btn-sm" data-del-order="${o.id}">Del</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("[data-open-order]").forEach((btn) => {
    btn.addEventListener("click", () => {
      window.location.href = `./order-details.html?id=${encodeURIComponent(btn.dataset.openOrder)}`;
    });
  });

  tbody.querySelectorAll("[data-status-order]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      try {
        await updateOrderStatus(sel.dataset.statusOrder, sel.value);
        showAlert(`Order updated to "${sel.value}".`);
        await refreshAllData();
      } catch (err) {
        showAlert(err.message, true);
      }
    });
  });

  tbody.querySelectorAll("[data-pay-order]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const order = ordersCache.find((x) => x.id === btn.dataset.payOrder);
      if (!order) return;
      if (!confirm(`Mark full balance of ₹${order.balanceDue} as paid for ${order.orderNumber}?`)) return;
      try {
        await updateOrderPayment(order.id, order.totalAmount, order.totalAmount);
        showAlert(`Balance settled for ${order.orderNumber}.`);
        await refreshAllData();
      } catch (err) {
        showAlert(err.message, true);
      }
    });
  });

  tbody.querySelectorAll("[data-slip-order]").forEach((btn) => {
    btn.addEventListener("click", () => printOrderSlip(btn.dataset.slipOrder));
  });

  tbody.querySelectorAll("[data-del-order]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this order permanently?")) return;
      try {
        await deleteOrder(btn.dataset.delOrder);
        showAlert("Order deleted.");
        await refreshAllData();
      } catch (err) {
        showAlert(err.message, true);
      }
    });
  });
}

// Pure DOM builder for printable tailoring job slip (includes QR code as PNG image for PDF reliability)
function printOrderSlip(orderId) {
  const o = ordersCache.find((x) => x.id === orderId);
  if (!o) return;
  const { name: customerName, phone: customerPhone, customer: cust } = getOrderCustomerInfo(o);
  const measureLines = cust ? getMeasureLines(cust.measurements) : [];
  const orderUrl = getOrderDetailsUrl(o);

  const slipWin = window.open("", "_blank", "width=480,height=720");
  if (!slipWin) {
    showAlert("Please allow pop-ups in your browser to print the tailoring slip.", true);
    return;
  }

  const doc = slipWin.document;
  doc.open();
  doc.write("<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title></title></head><body></body></html>");
  doc.close();

  doc.title = `Job Slip - ${o.orderNumber}`;
  doc.body.style.fontFamily = "system-ui, sans-serif";
  doc.body.style.padding = "20px";
  doc.body.style.lineHeight = "1.5";
  doc.body.style.color = "#111827";

  const addLine = (parent, label, value) => {
    const div = doc.createElement("div");
    if (label) {
      const strong = doc.createElement("strong");
      strong.textContent = `${label}: `;
      div.appendChild(strong);
    }
    div.appendChild(doc.createTextNode(value));
    parent.appendChild(div);
  };

  const title = doc.createElement("h2");
  title.textContent = "StitchTrack — Tailoring Job Slip";
  title.style.marginTop = "0";
  doc.body.appendChild(title);

  addLine(doc.body, "Order #", o.orderNumber);
  addLine(doc.body, "Customer", `${customerName} (${customerPhone || "N/A"})`);
  addLine(doc.body, "Garment", o.garmentType);
  addLine(doc.body, "Stage", o.status);
  addLine(
    doc.body,
    "Due Date (DD-MM-YYYY)",
    o.dueDate ? `${formatDateDDMMYYYY(o.dueDate)} (DD-MM-YYYY)` : "TBD"
  );

  doc.body.appendChild(doc.createElement("hr"));
  addLine(doc.body, "Instructions", o.fabricNotes || "Standard");

  const mHeading = doc.createElement("div");
  mHeading.style.marginTop = "8px";
  const mStrong = doc.createElement("strong");
  mStrong.textContent = "Measurements:";
  mHeading.appendChild(mStrong);
  doc.body.appendChild(mHeading);

  if (measureLines.length) {
    measureLines.forEach((item) => addLine(doc.body, item.label, item.text));
  } else {
    addLine(doc.body, "", "No measurements saved");
  }

  doc.body.appendChild(doc.createElement("hr"));
  addLine(
    doc.body,
    "Billing",
    `Total: ₹${o.totalAmount} | Paid: ₹${o.advancePaid} | Balance Due: ₹${o.balanceDue}`
  );

  const qrWrap = doc.createElement("div");
  qrWrap.style.marginTop = "16px";
  qrWrap.style.paddingTop = "12px";
  qrWrap.style.borderTop = "1px dashed #9ca3af";
  qrWrap.style.textAlign = "center";

  const qrBox = doc.createElement("div");
  qrBox.style.display = "inline-flex";
  qrBox.style.justifyContent = "center";
  qrBox.style.alignItems = "center";
  qrWrap.appendChild(qrBox);

  const qrCaption = doc.createElement("div");
  qrCaption.textContent = `Scan to open Order ${o.orderNumber}`;
  qrCaption.style.fontSize = "12px";
  qrCaption.style.fontWeight = "600";
  qrCaption.style.marginTop = "6px";
  qrWrap.appendChild(qrCaption);

  const qrLinkText = doc.createElement("div");
  qrLinkText.textContent = orderUrl;
  qrLinkText.style.fontSize = "10px";
  qrLinkText.style.color = "#4b5563";
  qrLinkText.style.wordBreak = "break-all";
  qrWrap.appendChild(qrLinkText);

  doc.body.appendChild(qrWrap);

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    slipWin.focus();
    setTimeout(() => slipWin.print(), 250);
  };

  const finalizeQrImage = () => {
    const canvas = qrBox.querySelector("canvas");
    if (canvas && canvas.width > 0) {
      try {
        const pngData = canvas.toDataURL("image/png");
        const img = doc.createElement("img");
        img.src = pngData;
        img.width = 148;
        img.height = 148;
        img.alt = `QR code for ${o.orderNumber}`;
        img.onload = triggerPrint;
        qrBox.innerHTML = "";
        qrBox.appendChild(img);
        setTimeout(triggerPrint, 200);
        return true;
      } catch {
        // Fall through to whatever QRCode rendered
      }
    }
    const img = qrBox.querySelector("img");
    if (img && img.complete && img.naturalWidth > 0) {
      return true;
    }
    return false;
  };

  const fallbackTimer = setTimeout(() => {
    if (!finalizeQrImage()) {
      addLine(qrWrap, "QR Link", orderUrl);
    }
    triggerPrint();
  }, 2500);

  const renderQr = () => {
    const QRCodeCtor = slipWin.QRCode || window.QRCode;
    if (!QRCodeCtor) {
      clearTimeout(fallbackTimer);
      addLine(qrWrap, "QR Link", orderUrl);
      triggerPrint();
      return;
    }

    qrBox.innerHTML = "";
    new QRCodeCtor(qrBox, {
      text: orderUrl,
      width: 148,
      height: 148,
      correctLevel: QRCodeCtor.CorrectLevel?.M ?? 1
    });

    let checks = 0;
    const waitForQr = () => {
      checks += 1;
      const canvas = qrBox.querySelector("canvas");
      const img = qrBox.querySelector("img");
      const ready =
        Boolean(canvas && canvas.width > 0) ||
        Boolean(img && img.complete && img.naturalWidth > 0);

      if (ready || checks >= 15) {
        clearTimeout(fallbackTimer);
        if (canvas && canvas.width > 0) {
          finalizeQrImage();
        } else {
          triggerPrint();
        }
      } else {
        setTimeout(waitForQr, 60);
      }
    };
    setTimeout(waitForQr, 80);
  };

  if (slipWin.QRCode || window.QRCode) {
    renderQr();
  } else {
    const script = doc.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
    script.async = true;
    script.onload = renderQr;
    script.onerror = () => {
      clearTimeout(fallbackTimer);
      addLine(qrWrap, "QR Link", orderUrl);
      triggerPrint();
    };
    doc.head.appendChild(script);
  }
}

document.getElementById("order-search").addEventListener("input", renderOrdersTable);
document.getElementById("order-filter-status").addEventListener("change", renderOrdersTable);

document.getElementById("order-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const customerId = document.getElementById("order-customer").value;
  const customer = customersCache.find((c) => c.id === customerId);
  if (!customer) {
    showAlert("Please add/select a customer first.", true);
    return;
  }

  const selectedGarment = garmentSelect.value;
  const finalGarmentType = selectedGarment === "__CUSTOM__"
    ? customGarmentInput.value.trim()
    : selectedGarment;

  if (!finalGarmentType) {
    showAlert("Please enter a custom garment type.", true);
    customGarmentInput.focus();
    return;
  }

  try {
    await createOrder({
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      garmentType: finalGarmentType,
      dueDate: document.getElementById("order-due").value,
      totalAmount: document.getElementById("order-total").value,
      advancePaid: document.getElementById("order-advance").value,
      fabricNotes: document.getElementById("order-notes").value
    });
    document.getElementById("order-form").reset();
    document.getElementById("order-advance").value = "0";
    customerSearchInput.value = "";
    syncCustomGarmentField();
    showAlert("Tailoring order created!");
    await refreshAllData();
  } catch (err) {
    showAlert(err.message, true);
  }
});