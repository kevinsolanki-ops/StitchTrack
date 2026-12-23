// js/order-details.js
import { requireAuth, logoutUser } from "./auth.js";
import { db } from "./firebase-config.js";
import { deleteOrder } from "./orders.js";
import { getCustomers } from "./customers.js";
import {
  doc,
  getDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const ALLOWED_ROLES = ["vendor", "supervisor", "client"];

const KNOWN_GARMENTS = new Set([
  "Shirt", "T-Shirt / Polo", "Kurta", "Kameez / Kurti", "Blouse", "Crop Top / Tunic",
  "Trouser / Formal Pant", "Jeans / Chino", "Pyjama / Churidar", "Salwar / Patiala",
  "Palazzo / Sharara / Gharara", "Skirt", "Lehenga", "Shirt + Trouser Pair",
  "Kurta Pyjama", "Salwar Kameez Set", "Lehenga Choli", "2-Piece Suit", "3-Piece Suit",
  "Blazer / Jacket / Bandhgala", "Sherwani", "Gown / Dress", "School Uniform Set",
  "Saree Fall & Pico", "Alteration / Resize"
]);

const params = new URLSearchParams(window.location.search);
const orderId = params.get("id");

let currentUserProfile = null;
let isSupervisorView = false;
let isClientView = false;
let currentOrder = null;
let matchedCustomer = null;
let currentOrderUrl = "";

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

function shiftDateStr(dateStr, deltaDays) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().split("T")[0];
}

function getEffectiveCustomerInfo() {
  const name = (matchedCustomer?.name || currentOrder?.customerName || "Customer").trim();
  const phone = (matchedCustomer?.phone || currentOrder?.customerPhone || "").trim();
  return { name, phone };
}

const garmentSelect = document.getElementById("edit-garment");
const statusSelect = document.getElementById("edit-status");
const customGarmentWrap = document.getElementById("edit-custom-garment-wrap");
const customGarmentInput = document.getElementById("edit-garment-custom");
const dueInput = document.getElementById("edit-due");
const totalInput = document.getElementById("edit-total");
const advanceInput = document.getElementById("edit-advance");
const addPaymentInput = document.getElementById("add-payment-amount");
const notesInput = document.getElementById("edit-notes");
const balanceText = document.getElementById("live-balance-text");

function syncCustomGarmentField() {
  if (isSupervisorView || isClientView) {
    customGarmentInput.required = false;
    return;
  }
  const isCustom = garmentSelect.value === "__CUSTOM__";
  customGarmentWrap.style.display = isCustom ? "block" : "none";
  customGarmentInput.required = isCustom;
  if (!isCustom) customGarmentInput.value = "";
}

function updateLiveBalance() {
  const total = Math.max(0, Number(totalInput.value) || 0);
  const advance = Math.max(0, Number(advanceInput.value) || 0);
  const balance = Math.max(0, total - advance);
  balanceText.textContent = `₹${balance.toLocaleString("en-IN")}`;
  balanceText.style.color = balance > 0 ? "#b91c1c" : "#166534";
}

function updateStageBadge(stage) {
  const badge = document.getElementById("order-stage-badge");
  const key = stage === "Ready for Trial" ? "Ready" : stage;
  badge.className = `badge badge-${key}`;
  badge.textContent = stage;
}

function applyRolePermissions() {
  const banner = document.getElementById("role-banner");
  const vendorActions = document.getElementById("vendor-top-actions");
  const billingSection = document.getElementById("billing-section");
  const paymentQuickActions = document.getElementById("payment-quick-actions");
  const settleFullBtn = document.getElementById("settle-full-btn");
  const dateLabel = document.getElementById("date-field-label");
  const saveBtn = document.getElementById("save-order-btn");
  const cardHeading = document.getElementById("order-card-heading");

  if (isSupervisorView) {
    cardHeading.textContent = "Floor Order";
    vendorActions.style.display = "none";
    billingSection.style.display = "none";
    dateLabel.textContent = "Floor Target Date";

    garmentSelect.disabled = true;
    statusSelect.disabled = false;
    customGarmentInput.disabled = true;
    customGarmentInput.required = false;
    dueInput.disabled = true;
    dueInput.required = false;
    notesInput.disabled = true;
    totalInput.disabled = true;
    advanceInput.disabled = true;
    addPaymentInput.disabled = true;

    saveBtn.style.display = "block";
    saveBtn.textContent = "Update Work Status";
    banner.style.display = "block";
    banner.innerHTML =
      "<strong>Supervisor Floor Mode:</strong> You can update the <strong>Workflow Stage</strong> only. Floor Target Date is shown instead of Customer Due Date; billing, garment details, notes, and measurements are locked.";
  } else if (isClientView) {
    cardHeading.textContent = "Order Summary";
    vendorActions.style.display = "none";
    billingSection.style.display = "block";
    paymentQuickActions.style.display = "none";
    settleFullBtn.style.display = "none";
    dateLabel.textContent = "Delivery Due Date";

    garmentSelect.disabled = true;
    statusSelect.disabled = true;
    customGarmentInput.disabled = true;
    customGarmentInput.required = false;
    dueInput.disabled = true;
    dueInput.required = false;
    notesInput.disabled = true;
    totalInput.disabled = true;
    advanceInput.disabled = true;
    addPaymentInput.disabled = true;

    saveBtn.style.display = "none";
    banner.style.display = "block";
    banner.innerHTML =
      "<strong>Client View:</strong> Your order status, delivery due date, notes, and payment summary are view-only.";
  } else {
    cardHeading.textContent = "Edit Order";
    vendorActions.style.display = "flex";
    billingSection.style.display = "block";
    paymentQuickActions.style.display = "grid";
    settleFullBtn.style.display = "inline-block";
    dateLabel.textContent = "Delivery Due Date *";

    garmentSelect.disabled = false;
    statusSelect.disabled = false;
    customGarmentInput.disabled = false;
    dueInput.disabled = false;
    dueInput.required = true;
    notesInput.disabled = false;
    totalInput.disabled = false;
    advanceInput.disabled = false;
    addPaymentInput.disabled = false;

    saveBtn.style.display = "block";
    saveBtn.textContent = "Save All Order Changes";
    banner.style.display = "none";
  }
}

function getQrDataUrl() {
  const wrap = document.getElementById("qr-canvas-wrap");
  if (!wrap) return "";
  const canvas = wrap.querySelector("canvas");
  if (canvas) {
    return canvas.toDataURL("image/png");
  }
  const img = wrap.querySelector("img");
  return img ? img.src : "";
}

function renderOrderQr(order) {
  const wrap = document.getElementById("qr-canvas-wrap");
  const urlText = document.getElementById("qr-url-text");
  const caption = document.getElementById("qr-caption");
  if (!wrap || !urlText) return;

  const { name: customerName } = getEffectiveCustomerInfo();
  const baseUrl = `${window.location.origin}/pages/order-details.html?id=${encodeURIComponent(order.id)}`;
  currentOrderUrl = baseUrl;
  urlText.textContent = baseUrl;
  caption.textContent = `${order.orderNumber || order.id} • ${customerName}`;

  wrap.innerHTML = "";
  if (typeof window.QRCode === "function") {
    new window.QRCode(wrap, {
      text: baseUrl,
      width: 156,
      height: 156,
      correctLevel: window.QRCode.CorrectLevel.M
    });
  } else {
    wrap.innerHTML = `<span class="muted">QR library failed to load. Check internet/CDN access.</span>`;
  }
}

garmentSelect.addEventListener("change", syncCustomGarmentField);
totalInput.addEventListener("input", updateLiveBalance);
advanceInput.addEventListener("input", updateLiveBalance);
statusSelect.addEventListener("change", (e) => {
  updateStageBadge(e.target.value);
});

document.getElementById("apply-payment-btn").addEventListener("click", () => {
  if (isSupervisorView || isClientView) return;
  const extra = Number(addPaymentInput.value) || 0;
  if (extra <= 0) {
    showAlert("Enter a positive payment amount to add.", true);
    return;
  }
  const currentAdvance = Number(advanceInput.value) || 0;
  advanceInput.value = String(currentAdvance + extra);
  addPaymentInput.value = "";
  updateLiveBalance();
});

document.getElementById("settle-full-btn").addEventListener("click", () => {
  if (isSupervisorView || isClientView) return;
  const total = Math.max(0, Number(totalInput.value) || 0);
  advanceInput.value = String(total);
  updateLiveBalance();
});

document.getElementById("back-btn").addEventListener("click", () => {
  if (isSupervisorView) {
    window.location.href = "./supervisor-dashboard.html";
  } else if (isClientView) {
    window.location.href = "./client-dashboard.html";
  } else {
    window.location.href = "./vendor-dashboard.html";
  }
});

document.getElementById("logout-btn").addEventListener("click", () => logoutUser());

document.getElementById("download-qr-btn").addEventListener("click", () => {
  if (!currentOrder) return;
  const dataUrl = getQrDataUrl();
  if (!dataUrl) {
    showAlert("QR image not ready yet.", true);
    return;
  }
  const link = document.createElement("a");
  const safeName = (currentOrder.orderNumber || currentOrder.id).replace(/[^a-zA-Z0-9_-]/g, "_");
  link.download = `StitchTrack-QR-${safeName}.png`;
  link.href = dataUrl;
  link.click();
});

document.getElementById("copy-qr-btn").addEventListener("click", async () => {
  if (!currentOrderUrl) return;
  try {
    await navigator.clipboard.writeText(currentOrderUrl);
    showAlert("Order link copied to clipboard!");
  } catch {
    showAlert("Could not copy link automatically.", true);
  }
});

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

function renderCustomerInfo(customer) {
  const detailsBox = document.getElementById("cust-details-box");
  const measuresBox = document.getElementById("cust-measures-box");
  const { name: fallbackName, phone: fallbackPhone } = getEffectiveCustomerInfo();

  if (!customer) {
    detailsBox.innerHTML = `
      <strong>${fallbackName}</strong><br>
      Phone: ${fallbackPhone || "N/A"}
    `;
    measuresBox.innerHTML = `No linked customer measurements found.`;
    return;
  }

  detailsBox.innerHTML = `
    <div style="color:#111827; font-size:0.95rem; line-height:1.6;">
      <strong>Name:</strong> ${customer.name}<br>
      <strong>Category:</strong> ${customer.category || "Men"}<br>
      <strong>Phone:</strong> ${customer.phone || "N/A"}<br>
      <strong>Address:</strong> ${customer.address || "Not provided"}
    </div>
  `;

  const lines = getMeasureLines(customer.measurements);
  if (!lines.length) {
    measuresBox.innerHTML = `No measurements saved for this customer.`;
    return;
  }

  measuresBox.innerHTML = `
    <div style="color:#111827; font-size:0.9rem; line-height:1.6;">
      ${lines.map((l) => `<div><strong>${l.label}:</strong> ${l.text}</div>`).join("")}
    </div>
  `;
}

function populateForm(order) {
  document.getElementById("page-title").textContent = `StitchTrack — ${order.orderNumber || "Order"}`;
  document.getElementById("order-num-heading").textContent = order.orderNumber || order.id;
  document.title = `StitchTrack — ${order.orderNumber || "Order Details"}`;

  const savedGarment = order.garmentType || "Shirt";
  if (KNOWN_GARMENTS.has(savedGarment)) {
    garmentSelect.value = savedGarment;
    customGarmentWrap.style.display = "none";
    customGarmentInput.value = "";
  } else {
    garmentSelect.value = "__CUSTOM__";
    customGarmentWrap.style.display = (!isSupervisorView && !isClientView) ? "block" : "none";
    customGarmentInput.value = savedGarment;
  }

  statusSelect.value = order.status || "Pending";
  updateStageBadge(order.status || "Pending");

  dueInput.value = isSupervisorView
    ? shiftDateStr(order.dueDate, -1)
    : (order.dueDate || "");

  totalInput.value = String(Number(order.totalAmount) || 0);
  advanceInput.value = String(Number(order.advancePaid) || 0);
  notesInput.value = order.fabricNotes || "";
  updateLiveBalance();
  renderOrderQr(order);
}

async function loadOrderPage() {
  if (!orderId) {
    showAlert("Missing order ID in URL.", true);
    return;
  }

  try {
    const snap = await getDoc(doc(db, "orders", orderId));
    if (!snap.exists()) {
      showAlert("Order not found.", true);
      return;
    }

    currentOrder = { id: snap.id, ...snap.data() };
    applyRolePermissions();
    populateForm(currentOrder);

    try {
      const customers = await getCustomers();
      matchedCustomer = customers.find((c) => c.id === currentOrder.customerId) || null;
    } catch {
      matchedCustomer = null;
    }
    renderCustomerInfo(matchedCustomer);
    renderOrderQr(currentOrder);

    document.getElementById("order-content").style.display = "grid";
  } catch (err) {
    showAlert(`Failed to load order: ${err.message}`, true);
  }
}

document.getElementById("edit-order-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentOrder || isClientView) return;

  const status = statusSelect.value;

  if (isSupervisorView) {
    try {
      await updateDoc(doc(db, "orders", currentOrder.id), {
        status,
        updatedAt: serverTimestamp()
      });
      currentOrder = { ...currentOrder, status };
      updateStageBadge(status);
      showAlert(`Work status updated to "${status}".`);
    } catch (err) {
      showAlert(`Could not update status: ${err.message}`, true);
    }
    return;
  }

  const selectedGarment = garmentSelect.value;
  const finalGarment = selectedGarment === "__CUSTOM__"
    ? customGarmentInput.value.trim()
    : selectedGarment;

  if (!finalGarment) {
    showAlert("Please enter a custom garment type.", true);
    customGarmentInput.focus();
    return;
  }

  const totalAmount = Math.max(0, Number(totalInput.value) || 0);
  const advancePaid = Math.max(0, Number(advanceInput.value) || 0);
  const balanceDue = Math.max(0, totalAmount - advancePaid);
  const dueDate = dueInput.value;
  const fabricNotes = notesInput.value;

  try {
    await updateDoc(doc(db, "orders", currentOrder.id), {
      garmentType: finalGarment,
      status,
      dueDate,
      totalAmount,
      advancePaid,
      balanceDue,
      fabricNotes,
      updatedAt: serverTimestamp()
    });

    currentOrder = {
      ...currentOrder,
      garmentType: finalGarment,
      status,
      dueDate,
      totalAmount,
      advancePaid,
      balanceDue,
      fabricNotes
    };

    updateStageBadge(status);
    updateLiveBalance();
    renderOrderQr(currentOrder);
    showAlert("All order changes saved!");
  } catch (err) {
    showAlert(`Could not save changes: ${err.message}`, true);
  }
});

document.getElementById("delete-order-btn").addEventListener("click", async () => {
  if (isSupervisorView || isClientView || !currentOrder) return;
  if (!confirm(`Delete order ${currentOrder.orderNumber || currentOrder.id} permanently?`)) return;

  try {
    await deleteOrder(currentOrder.id);
    window.location.href = "./vendor-dashboard.html";
  } catch (err) {
    showAlert(err.message, true);
  }
});

document.getElementById("print-slip-btn").addEventListener("click", () => {
  if (isSupervisorView || isClientView || !currentOrder) return;
  const { name: customerName, phone: customerPhone } = getEffectiveCustomerInfo();
  const slipWin = window.open("", "_blank", "width=480,height=640");
  if (!slipWin) {
    showAlert("Please allow pop-ups in your browser to print the slip.", true);
    return;
  }

  const doc = slipWin.document;
  doc.title = `Job Slip - ${currentOrder.orderNumber || currentOrder.id}`;
  doc.body.style.fontFamily = "system-ui, sans-serif";
  doc.body.style.padding = "20px";
  doc.body.style.lineHeight = "1.5";

  const addLine = (label, value) => {
    const div = doc.createElement("div");
    if (label) {
      const strong = doc.createElement("strong");
      strong.textContent = `${label}: `;
      div.appendChild(strong);
    }
    div.appendChild(doc.createTextNode(value));
    doc.body.appendChild(div);
  };

  const h2 = doc.createElement("h2");
  h2.textContent = "StitchTrack — Tailoring Job Slip";
  doc.body.appendChild(h2);

  addLine("Order #", currentOrder.orderNumber || currentOrder.id);
  addLine("Customer", `${customerName} (${customerPhone || "N/A"})`);
  addLine("Garment", currentOrder.garmentType);
  addLine("Stage", currentOrder.status);
  addLine("Due Date (DD-MM-YYYY)", currentOrder.dueDate ? formatDateDDMMYYYY(currentOrder.dueDate) : "TBD");
  doc.body.appendChild(doc.createElement("hr"));
  addLine("Instructions", currentOrder.fabricNotes || "Standard");

  const lines = matchedCustomer ? getMeasureLines(matchedCustomer.measurements) : [];
  if (lines.length) {
    doc.body.appendChild(doc.createElement("hr"));
    addLine("Measurements", "");
    lines.forEach((item) => addLine(item.label, item.text));
  }

  doc.body.appendChild(doc.createElement("hr"));
  addLine(
    "Billing",
    `Total: ₹${currentOrder.totalAmount} | Paid: ₹${currentOrder.advancePaid} | Balance Due: ₹${currentOrder.balanceDue}`
  );

  const qrSrc = getQrDataUrl();
  if (qrSrc) {
    doc.body.appendChild(doc.createElement("hr"));
    const qrWrap = doc.createElement("div");
    qrWrap.style.marginTop = "12px";
    qrWrap.style.textAlign = "center";
    const qrImg = doc.createElement("img");
    qrImg.src = qrSrc;
    qrImg.width = 130;
    qrImg.height = 130;
    qrImg.alt = "Order QR Code";
    const qrNote = doc.createElement("div");
    qrNote.style.fontSize = "12px";
    qrNote.style.marginTop = "4px";
    qrNote.textContent = currentOrderUrl;
    qrWrap.appendChild(qrImg);
    qrWrap.appendChild(qrNote);
    doc.body.appendChild(qrWrap);
  }

  slipWin.focus();
  slipWin.print();
});

requireAuth(ALLOWED_ROLES, async (profile) => {
  currentUserProfile = profile;
  isSupervisorView = profile.role === "supervisor";
  isClientView = profile.role === "client";
  const roleLabel = profile.role ? ` (${profile.role})` : "";
  document.getElementById("user-badge").textContent = `${profile.name || "User"}${roleLabel}`;
  await loadOrderPage();
});