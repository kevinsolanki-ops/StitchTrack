// js/shops.js
// Multi-shop creation, invite-code lookup, code rotation, and co-vendor shop renaming.

import { db } from "./firebase-config.js";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

function generateCode(prefix) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let part = "";
  for (let i = 0; i < 6; i++) {
    part += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${part}`;
}

export async function createShopForOwner(ownerUid, shopName) {
  const cleanName = String(shopName || "").trim();
  if (!cleanName) throw new Error("Shop name is required.");

  const shopRef = doc(collection(db, "shops"));
  const shopData = {
    name: cleanName,
    ownerUid,
    vendorInviteCode: generateCode("VND"),
    supervisorInviteCode: generateCode("SUP"),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: ownerUid
  };

  await setDoc(shopRef, shopData);
  return { shopId: shopRef.id, ...shopData };
}

export async function resolveShopByInviteCode(code, role) {
  const cleanCode = String(code || "").trim().toUpperCase();
  const normalizedRole = String(role || "").trim().toLowerCase();
  if (!cleanCode) throw new Error("Invite code is required.");

  const field = normalizedRole === "vendor" ? "vendorInviteCode" : "supervisorInviteCode";
  const q = query(collection(db, "shops"), where(field, "==", cleanCode));
  const snap = await getDocs(q);

  if (snap.empty) {
    throw new Error(`Invalid ${normalizedRole} invite code.`);
  }

  const shopDoc = snap.docs[0];
  return { shopId: shopDoc.id, ...shopDoc.data() };
}

export async function rotateShopInviteCode(shopId, role, actorUid) {
  const normalizedRole = String(role || "").trim().toLowerCase();
  const field = normalizedRole === "vendor" ? "vendorInviteCode" : "supervisorInviteCode";
  const nextCode = generateCode(normalizedRole === "vendor" ? "VND" : "SUP");

  await updateDoc(doc(db, "shops", shopId), {
    [field]: nextCode,
    updatedAt: serverTimestamp(),
    updatedByUid: actorUid
  });

  return nextCode;
}

export async function updateShopName(shopId, nextName, actorUid) {
  const cleanName = String(nextName || "").trim();
  if (!cleanName) throw new Error("Shop name cannot be empty.");

  await updateDoc(doc(db, "shops", shopId), {
    name: cleanName,
    updatedAt: serverTimestamp(),
    updatedByUid: actorUid
  });

  return cleanName;
}

export async function getShopById(shopId) {
  if (!shopId) return null;
  const snap = await getDoc(doc(db, "shops", shopId));
  return snap.exists() ? { shopId: snap.id, ...snap.data() } : null;
}