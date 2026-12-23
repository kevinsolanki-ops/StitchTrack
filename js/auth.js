// js/auth.js
// Handles login, logout, session checks, and strict role-based redirects for StitchTrack.

import { auth, db } from "./firebase-config.js";
import {
  signInWithEmailAndPassword,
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

export async function loginUser(email, password) {
  const userCredential = await signInWithEmailAndPassword(auth, email, password);
  const uid = userCredential.user.uid;
  const userRef = doc(db, "users", uid);
  const userSnap = await getDoc(userRef);

  if (!userSnap.exists()) {
    await signOut(auth);
    throw new Error("No user profile found in Firestore for this account.");
  }

  const profileData = userSnap.data();
  const role = String(profileData.role || "").trim().toLowerCase();
  if (!ROLE_ROUTES[role]) {
    await signOut(auth);
    throw new Error(`Unauthorized or unknown role: "${profileData.role || "none"}".`);
  }

  return { uid, ...profileData, role };
}

export async function recordTermsAcceptance(uid) {
  if (!uid) return;
  await setDoc(
    doc(db, "users", uid),
    {
      acceptedTerms: true,
      termsAcceptedAt: serverTimestamp()
    },
    { merge: true }
  );
}

export async function logoutUser() {
  await signOut(auth);
  window.location.href = "/index.html";
}

export function redirectByRole(role) {
  const normalizedRole = String(role || "").trim().toLowerCase();
  const target = ROLE_ROUTES[normalizedRole];
  if (!target) {
    throw new Error(`Unknown role: ${role}`);
  }
  window.location.href = target;
}

function isRoleAllowed(userRole, allowedRole) {
  const normalizedUserRole = String(userRole || "").trim().toLowerCase();
  if (!allowedRole) return Boolean(ROLE_ROUTES[normalizedUserRole]);
  const allowedList = (Array.isArray(allowedRole) ? allowedRole : [allowedRole])
    .map((r) => String(r || "").trim().toLowerCase());
  return allowedList.includes(normalizedUserRole);
}

export function requireAuth(allowedRole = null, onAuthorized = null) {
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.href = "/index.html";
      return;
    }

    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (!userSnap.exists()) {
      await signOut(auth);
      window.location.href = "/index.html";
      return;
    }

    const profile = {
      uid: user.uid,
      ...userSnap.data(),
      role: String(userSnap.data().role || "").trim().toLowerCase()
    };

    if (!isRoleAllowed(profile.role, allowedRole)) {
      if (ROLE_ROUTES[profile.role]) {
        window.location.href = ROLE_ROUTES[profile.role];
      } else {
        window.location.href = "/index.html";
      }
      return;
    }

    if (typeof onAuthorized === "function") {
      onAuthorized(profile);
    }
  });
}