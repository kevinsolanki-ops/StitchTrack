# StitchTrack

Tailoring shop management web application built with Firebase Hosting, Firebase Authentication, Cloud Firestore, and QR-based order lookup.

- **Live App:** https://stitchtrack-786e6.web.app
- **Firebase Project ID:** `stitchtrack-786e6`

## Current Features
- **Multi-Shop Architecture:** Shops are uniquely scoped by `shopId` and `shopName`, automatically stamped onto new customers and orders.
- **Role-Based Portals:** Opening landing page with VTOP-style **Vendor**, **Supervisor**, and **Client** portals.
- **Authentication & Guards:**
  - Customer Google Sign-In (automatically assigned `client` role).
  - Guarded Email/Custom ID + Password sign-in for Vendors and Supervisors, linked via `VND-` and `SUP-` invite codes.
- **Order & Customer Workflow:** Order creation, stage progression, billing/balance updates, and Cloud Firestore persistence.
- **QR & Updates:** Printable/scannable QR codes linking directly to order details, plus WhatsApp / SMS customer updates.

## Project Structure
- `index.html` — Opening landing page & portal selector
- `pages/` — `vendor-dashboard.html`, `supervisor-dashboard.html`, `client-dashboard.html`, `order-details.html`, `terms.html`
- `js/` — `firebase-config.js`, `auth.js`, `shops.js`, `customers.js`, `orders.js`, `qr-scanner.js`, and dashboard scripts
- `firebase.json` & `.firebaserc` — Firebase Hosting configuration
- `public/` — Static assets (images, logos, media)

## Local Setup & Deploy
1. Install Node.js (includes `npm`) and Firebase CLI.
2. Log in to Firebase: `firebase login`
3. Deploy hosting updates: `firebase deploy --only hosting`

## Planned v2 Roadmap
- Direct WhatsApp/SMS buttons on the QR-scanned order detail page
- Mobile card layout for the Vendor Order Book
- Optional migration to Next.js / React + Tailwind CSS (`src/app/` structure with `.env.local` for server-side config)