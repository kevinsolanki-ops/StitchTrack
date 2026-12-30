// js/orders.js
// Handles tailoring orders, status progression, and payment balances in Firestore.

import { auth, db } from "./firebase-config.js";
import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const ORDERS_COL = "orders";
const USERS_COL = "users";

export const ORDER_STATUSES = [
  "Pending",
  "Cutting",
  "Stitching",
  "Ready for Trial",
  "Delivered"
];

function requireSignedInUser() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("You must be signed in to manage orders.");
  }
  return user;
}

function generateOrderNumber() {
  const now = new Date();
  const y = String(now.getFullYear()).slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rand = Math.floor(100 + Math.random() * 900);
  return `ST-${y}${m}${d}-${rand}`;
}

function normalizeAmounts(totalAmount, advancePaid) {
  const total = Number(totalAmount);
  const advance = Number(advancePaid);

  if (Number.isNaN(total) || total < 0) {
    throw new Error("Total amount must be a valid non-negative number.");
  }
  if (Number.isNaN(advance) || advance < 0) {
    throw new Error("Advance paid must be a valid non-negative number.");
  }
  if (advance > total) {
    throw new Error("Advance paid cannot exceed the total amount.");
  }

  return {
    totalAmount: total,
    advancePaid: advance,
    balanceDue: Number((total - advance).toFixed(2))
  };
}

// Fetch the signed-in user's role, shopId, and shopName
async function getUserShopInfo(uid) {
  try {
    const snap = await getDoc(doc(db, USERS_COL, uid));
    if (!snap.exists()) return { role: "", shopId: "", shopName: "" };
    const data = snap.data() || {};
    return {
      role: String(data.role || "").trim(),
      shopId: String(data.shopId || "").trim(),
      shopName: String(data.shopName || "").trim()
    };
  } catch {
    return { role: "", shopId: "", shopName: "" };
  }
}

// Create a new tailoring order linked to a customer and stamped with the vendor's shop
export async function createOrder({
  customerId,
  customerName,
  customerPhone = "",
  garmentType,
  fabricNotes = "",
  dueDate,
  totalAmount,
  advancePaid = 0,
  status = "Pending",
  shopId = "",
  shopName = ""
}) {
  const user = requireSignedInUser();

  if (!customerId || !(customerName || "").trim()) {
    throw new Error("Please select a valid customer.");
  }
  if (!(garmentType || "").trim()) {
    throw new Error("Garment type is required (e.g., Shirt, Trouser, Kurta, Suit).");
  }
  if (!dueDate) {
    throw new Error("Delivery due date is required.");
  }
  if (!ORDER_STATUSES.includes(status)) {
    throw new Error(`Invalid order status: ${status}`);
  }

  const amounts = normalizeAmounts(totalAmount, advancePaid);

  let resolvedShopId = String(shopId || "").trim();
  let resolvedShopName = String(shopName || "").trim();
  if (!resolvedShopId || !resolvedShopName) {
    const profileShop = await getUserShopInfo(user.uid);
    if (!resolvedShopId) resolvedShopId = profileShop.shopId;
    if (!resolvedShopName) resolvedShopName = profileShop.shopName;
  }

  const payload = {
    orderNumber: generateOrderNumber(),
    customerId,
    customerName: customerName.trim(),
    customerPhone: (customerPhone || "").trim(),
    garmentType: garmentType.trim(),
    fabricNotes: (fabricNotes || "").trim(),
    status,
    dueDate,
    ...amounts,
    vendorId: user.uid,
    shopId: resolvedShopId,
    shopName: resolvedShopName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  const docRef = await addDoc(collection(db, ORDERS_COL), payload);
  return { id: docRef.id, ...payload };
}

// Fetch orders scoped to shopId for vendors/supervisors, or by customerPhone for clients
export async function getOrders() {
  const user = requireSignedInUser();
  const profile = await getUserShopInfo(user.uid);

  let q;
  if (profile.role === "client") {
    const phone = String(user.phoneNumber || "").trim();
    if (!phone) return [];
    q = query(collection(db, ORDERS_COL), where("customerPhone", "==", phone));
  } else if (profile.shopId) {
    q = query(collection(db, ORDERS_COL), where("shopId", "==", profile.shopId));
  } else {
    q = query(collection(db, ORDERS_COL), where("vendorId", "==", user.uid));
  }

  const snapshot = await getDocs(q);

  const orders = snapshot.docs.map((d) => ({
    id: d.id,
    ...d.data()
  }));

  orders.sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""));
  return orders;
}

// Update order status
export async function updateOrderStatus(orderId, newStatus) {
  requireSignedInUser();
  if (!orderId) {
    throw new Error("Order ID is required.");
  }
  if (!ORDER_STATUSES.includes(newStatus)) {
    throw new Error(`Invalid order status: ${newStatus}`);
  }

  await updateDoc(doc(db, ORDERS_COL, orderId), {
    status: newStatus,
    updatedAt: serverTimestamp()
  });
}

// Update payment amounts and recalculate balanceDue automatically
export async function updateOrderPayment(orderId, totalAmount, advancePaid) {
  requireSignedInUser();
  if (!orderId) {
    throw new Error("Order ID is required.");
  }

  const amounts = normalizeAmounts(totalAmount, advancePaid);
  await updateDoc(doc(db, ORDERS_COL, orderId), {
    ...amounts,
    updatedAt: serverTimestamp()
  });
}

// Delete an order
export async function deleteOrder(orderId) {
  requireSignedInUser();
  if (!orderId) {
    throw new Error("Order ID is required.");
  }

  await deleteDoc(doc(db, ORDERS_COL, orderId));
}