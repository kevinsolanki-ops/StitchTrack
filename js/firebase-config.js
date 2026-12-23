// js/firebase-config.js
// Initializes Firebase Authentication and Cloud Firestore for StitchTrack.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBdJe1W7i2aroYIvsrFC3HcNQAovadOlHw",
  authDomain: "stitchtrack-786e6.firebaseapp.com",
  projectId: "stitchtrack-786e6",
  storageBucket: "stitchtrack-786e6.firebasestorage.app",
  messagingSenderId: "759967121127",
  appId: "1:759967121127:web:4047774757650239d5ec42"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);