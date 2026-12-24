// js/auth.js
import { auth, db } from "./firebase-config.js";
import { createShopForOwner, resolveShopByInviteCode } from "./shops.js";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  deleteUser,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const ROLE_ROUTES = {
  vendor: "/pages/vendor-dashboard.html",
  supervisor: "/pages/supervisor-dashboard.html",
  client: "/pages/client-dashboard.html"
};

const INTERNAL_ID_DOMAIN = "stitchtrack.local";
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export function normalizeAuthIdentifier(identifier, role = "client") {
  const raw = String(identifier || "").trim().toLowerCase();
  if (!raw) throw new Error("Please enter an email address or ID.");
  if (raw.includes("@")) return { loginId: raw, authEmail: raw, isSynthetic: false };

  const safeId = raw.replace(/[^a-z0-9._-]/g, "");
  if (safeId.length < 3) {
    throw new Error("ID must be at least 3 characters (letters, numbers, ., _, -).");
  }
  const rolePrefix = String(role || "user").trim().toLowerCase();
  return {
    loginId: safeId,
    authEmail: `${rolePrefix}.${safeId}@${INTERNAL_ID_DOMAIN}`,
    isSynthetic: true
  };
}

export async function loginUser(identifier, password, expectedRole = null) {
  const normalizedRole = String(expectedRole || "").trim().toLowerCase();
  const { authEmail } = normalizeAuthIdentifier(identifier, normalizedRole || "client");

  let userCredential;
  try {
    userCredential = await signInWithEmailAndPassword(auth, authEmail, password);
  } catch (err) {
    const raw = String(identifier || "").trim().toLowerCase();
    if (!raw.includes("@") && authEmail !== raw) {
      userCredential = await signInWithEmailAndPassword(auth, raw, password).catch(() => {
        throw err;
      });
    } else {
      throw err;
    }
  }

  const uid = userCredential.user.uid;
  const userRef = doc(db, "users", uid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) {
    await signOut(auth);
    throw new Error("No user profile found for this account.");
  }

  const profileData = userSnap.data();
  const role = String(profileData.role || "").trim().toLowerCase();
  if (!ROLE_ROUTES[role]) {
    await signOut(auth);
    throw new Error("Unauthorized or unknown role.");
  }
  if (normalizedRole && role !== normalizedRole) {
    await signOut(auth);
    throw new Error(`This account is registered as ${role}, not ${normalizedRole}.`);
  }

  await setDoc(userRef, { lastLoginAt: serverTimestamp() }, { merge: true });
  return { uid, ...profileData, role };
}

export async function registerUserWithRole(
  name,
  identifier,
  password,
  role,
  acceptedTerms = true,
  options = {}
) {
  const normalizedRole = String(role || "").trim().toLowerCase();
  if (!ROLE_ROUTES[normalizedRole]) throw new Error(`Invalid role: ${role}`);

  const cleanName = String(name || "").trim();
  const { loginId, authEmail, isSynthetic } = normalizeAuthIdentifier(identifier, normalizedRole);
  const shopName = String(options.shopName || "").trim();
  const inviteCode = String(options.inviteCode || "").trim();

  let preResolvedShop = null;
  if (normalizedRole === "supervisor") {
    preResolvedShop = await resolveShopByInviteCode(inviteCode, "supervisor");
  } else if (normalizedRole === "vendor" && inviteCode) {
    preResolvedShop = await resolveShopByInviteCode(inviteCode, "vendor");
  } else if (normalizedRole === "vendor" && !shopName) {
    throw new Error("Enter your shop name or a vendor invite code.");
  }

  const credential = await createUserWithEmailAndPassword(auth, authEmail, password);
  const user = credential.user;
  const uid = user.uid;

  try {
    let shopId = null;
    let resolvedShopName = null;
    let isShopOwner = false;

    if (normalizedRole === "vendor") {
      if (preResolvedShop) {
        shopId = preResolvedShop.shopId;
        resolvedShopName = preResolvedShop.name;
      } else {
        const created = await createShopForOwner(uid, shopName);
        shopId = created.shopId;
        resolvedShopName = created.name;
        isShopOwner = true;
      }
    } else if (normalizedRole === "supervisor") {
      shopId = preResolvedShop.shopId;
      resolvedShopName = preResolvedShop.name;
    }

    const profile = {
      name: cleanName || loginId,
      loginId,
      email: isSynthetic ? null : authEmail,
      authEmail,
      role: normalizedRole,
      shopId,
      shopName: resolvedShopName,
      isShopOwner,
      authProvider: "password",
      acceptedTerms: Boolean(acceptedTerms),
      termsAcceptedAt: acceptedTerms ? serverTimestamp() : null,
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp()
    };

    await setDoc(doc(db, "users", uid), profile, { merge: true });
    return { uid, ...profile };
  } catch (err) {
    try { await deleteUser(user); } catch { await signOut(auth); }
    throw err;
  }
}

export async function registerCustomer(name, identifier, password, acceptedTerms = true) {
  return registerUserWithRole(name, identifier, password, "client", acceptedTerms);
}

export async function loginWithGoogleCustomer(acceptedTerms = true) {
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  const uid = user.uid;
  const userRef = doc(db, "users", uid);
  const userSnap = await getDoc(userRef);

  if (userSnap.exists()) {
    const existing = userSnap.data();
    const existingRole = String(existing.role || "").trim().toLowerCase();
    if (existingRole && existingRole !== "client") {
      await signOut(auth);
      throw new Error(`Google Sign-In is only for Customers. Please sign in as ${existingRole}.`);
    }
    const emailLower = (user.email || existing.email || "").toLowerCase();
    const updates = {
      name: existing.name || user.displayName || emailLower.split("@")[0] || "Customer",
      loginId: existing.loginId || emailLower,
      email: emailLower,
      role: "client",
      authProvider: "google",
      acceptedTerms: Boolean(acceptedTerms) || Boolean(existing.acceptedTerms),
      termsAcceptedAt: acceptedTerms ? serverTimestamp() : (existing.termsAcceptedAt || null),
      lastLoginAt: serverTimestamp()
    };
    await setDoc(userRef, updates, { merge: true });
    return { uid, ...existing, ...updates, role: "client" };
  }

  const emailLower = (user.email || "").toLowerCase();
  const newProfile = {
    name: user.displayName || emailLower.split("@")[0] || "Customer",
    loginId: emailLower,
    email: emailLower,
    role: "client",
    authProvider: "google",
    acceptedTerms: Boolean(acceptedTerms),
    termsAcceptedAt: acceptedTerms ? serverTimestamp() : null,
    createdAt: serverTimestamp(),
    lastLoginAt: serverTimestamp()
  };
  await setDoc(userRef, newProfile, { merge: true });
  return { uid, ...newProfile };
}

export async function recordTermsAcceptance(uid) {
  if (!uid) return;
  await setDoc(doc(db, "users", uid), { acceptedTerms: true, termsAcceptedAt: serverTimestamp() }, { merge: true });
}

export async function logoutUser() {
  await signOut(auth);
  window.location.href = "/index.html";
}

export function redirectByRole(role) {
  const target = ROLE_ROUTES[String(role || "").trim().toLowerCase()];
  if (!target) throw new Error(`Unknown role: ${role}`);
  window.location.href = target;
}

function isRoleAllowed(userRole, allowedRole) {
  const normalizedUserRole = String(userRole || "").trim().toLowerCase();
  if (!allowedRole) return Boolean(ROLE_ROUTES[normalizedUserRole]);
  const allowedList = (Array.isArray(allowedRole) ? allowedRole : [allowedRole]).map((r) =>
    String(r || "").trim().toLowerCase()
  );
  return allowedList.includes(normalizedUserRole);
}

export function requireAuth(allowedRole = null, onAuthorized = null) {
  onAuthStateChanged(auth, async (user) => {
    if (!user) { window.location.href = "/index.html"; return; }
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (!userSnap.exists()) { await signOut(auth); window.location.href = "/index.html"; return; }
    const profile = { uid: user.uid, ...userSnap.data(), role: String(userSnap.data().role || "").trim().toLowerCase() };
    if (!isRoleAllowed(profile.role, allowedRole)) {
      window.location.href = ROLE_ROUTES[profile.role] || "/index.html";
      return;
    }
    if (typeof onAuthorized === "function") onAuthorized(profile);
  });
}