# StitchTrack

Tailoring shop management web application built with Firebase Hosting, Firebase Authentication, Cloud Firestore, and QR-based order lookup.

- **Live App:** https://stitchtrack-786e6.web.app
- **Firebase Project ID:** `stitchtrack-786e6`

## Current Features (v1)
- Role-based sign-in and dashboards (**Vendor**, **Supervisor**, **Client**)
- Order creation, stage/billing updates, and Firestore persistence
- Printable/scannable QR codes linking directly to order details
- Customer update workflows via WhatsApp / SMS

## Project Structure (Current)
- `index.html` & core JS/CSS assets
- `firebase.json` & `.firebaserc` — Firebase Hosting configuration
- `public/` — Static assets (images, logos, media)

## Local Setup & Deploy
1. Install Node.js (includes `npm`) and Firebase CLI.
2. Log in to Firebase: `firebase login`
3. Deploy hosting updates: `firebase deploy --only hosting`

## Planned v2 Roadmap
- Opening landing page (`Home`, `How it Works`, `About Us`) with VTOP-style **Customer**, **Supervisor**, and **Vendor** portals
- Customer self-service sign-up + Google Sign-In; guarded Email/Password sign-up/sign-in for Vendors and Supervisors
- Direct WhatsApp/SMS buttons on the QR-scanned order detail page
- Mobile card layout for the Vendor Order Book