// js/customers.js
// Handles customer profiles and garment measurements in Firestore for StitchTrack.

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

const CUSTOMERS_COL = "customers";
const USERS_COL = "users";

function getCurrentUserId() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("You must be signed in to manage customers.");
  }
  return user.uid;
}

async function getVendorShopInfo(uid) {
  try {
    const snap = await getDoc(doc(db, USERS_COL, uid));
    if (!snap.exists()) return { shopId: "", shopName: "" };
    const data = snap.data() || {};
    return {
      shopId: String(data.shopId || "").trim(),
      shopName: String(data.shopName || "").trim()
    };
  } catch {
    return { shopId: "", shopName: "" };
  }
}

// Create a new customer scoped to the shop (keeps vendorId only as creator metadata)
export async function createCustomer({
  name,
  phone,
  address = "",
  measurements = {},
  shopId = "",
  shopName = ""
}) {
  const vendorId = getCurrentUserId();
  const cleanName = (name || "").trim();
  const cleanPhone = (phone || "").trim();

  if (!cleanName) {
    throw new Error("Customer name is required.");
  }
  if (!cleanPhone) {
    throw new Error("Customer phone number is required.");
  }

  let resolvedShopId = String(shopId || "").trim();
  let resolvedShopName = String(shopName || "").trim();
  if (!resolvedShopId || !resolvedShopName) {
    const profileShop = await getVendorShopInfo(vendorId);
    if (!resolvedShopId) resolvedShopId = profileShop.shopId;
    if (!resolvedShopName) resolvedShopName = profileShop.shopName;
  }

  const payload = {
    name: cleanName,
    phone: cleanPhone,
    address: (address || "").trim(),
    measurements: {
      shirt: measurements.shirt || {},
      trouser: measurements.trouser || {},
      kurta: measurements.kurta || {},
      notes: (measurements.notes || "").trim()
    },
    shopId: resolvedShopId,
    shopName: resolvedShopName,
    createdByVendorId: vendorId,
    vendorId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  const docRef = await addDoc(collection(db, CUSTOMERS_COL), payload);
  return { id: docRef.id, ...payload };
}

// Fetch customers by shopId so all vendors in the same shop see the full directory.
// Falls back to vendorId only if the signed-in user has no shopId yet.
export async function getCustomers() {
  const uid = getCurrentUserId();
  const { shopId } = await getVendorShopInfo(uid);

  const q = shopId
    ? query(collection(db, CUSTOMERS_COL), where("shopId", "==", shopId))
    : query(collection(db, CUSTOMERS_COL), where("vendorId", "==", uid));

  const snapshot = await getDocs(q);

  const customers = snapshot.docs.map((d) => ({
    id: d.id,
    ...d.data()
  }));

  customers.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  return customers;
}

// Update an existing customer's profile or measurements
export async function updateCustomer(customerId, updates = {}) {
  getCurrentUserId();
  if (!customerId) {
    throw new Error("Customer ID is required for update.");
  }

  const docRef = doc(db, CUSTOMERS_COL, customerId);
  await updateDoc(docRef, {
    ...updates,
    updatedAt: serverTimestamp()
  });
}

// Delete a customer record
export async function deleteCustomer(customerId) {
  getCurrentUserId();
  if (!customerId) {
    throw new Error("Customer ID is required for deletion.");
  }

  await deleteDoc(doc(db, CUSTOMERS_COL, customerId));
}