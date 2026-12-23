// js/customers.js
// Handles customer profiles and garment measurements in Firestore for StitchTrack.

import { auth, db } from "./firebase-config.js";
import {
  collection,
  doc,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const CUSTOMERS_COL = "customers";

function getCurrentVendorId() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("You must be signed in to manage customers.");
  }
  return user.uid;
}

// Create a new customer with structured garment measurements
export async function createCustomer({ name, phone, address = "", measurements = {} }) {
  const vendorId = getCurrentVendorId();
  const cleanName = (name || "").trim();
  const cleanPhone = (phone || "").trim();

  if (!cleanName) {
    throw new Error("Customer name is required.");
  }
  if (!cleanPhone) {
    throw new Error("Customer phone number is required.");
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
    vendorId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  const docRef = await addDoc(collection(db, CUSTOMERS_COL), payload);
  return { id: docRef.id, ...payload };
}

// Fetch all customers belonging to the logged-in vendor
export async function getCustomers() {
  const vendorId = getCurrentVendorId();
  const q = query(collection(db, CUSTOMERS_COL), where("vendorId", "==", vendorId));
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
  getCurrentVendorId();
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
  getCurrentVendorId();
  if (!customerId) {
    throw new Error("Customer ID is required for deletion.");
  }

  await deleteDoc(doc(db, CUSTOMERS_COL, customerId));
}