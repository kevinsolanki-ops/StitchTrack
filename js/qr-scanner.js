// js/qr-scanner.js
// Reusable in-app QR scanner modal with camera + manual paste fallback

let scannerInstance = null;
let modalBuilt = false;

function extractOrderId(rawText) {
  const cleaned = String(rawText || "").trim();
  if (!cleaned) return "";

  // Case 1: Full URL or relative path containing ?id=...
  try {
    const parsed = new URL(cleaned, window.location.origin);
    const idParam = parsed.searchParams.get("id");
    if (idParam) return idParam.trim();
  } catch {
    // Not a valid URL, fall through to raw ID check
  }

  // Case 2: Raw Firestore document ID (alphanumeric/underscore/hyphen, no spaces)
  if (/^[a-zA-Z0-9_-]{6,64}$/.test(cleaned)) {
    return cleaned;
  }

  return "";
}

function navigateToOrder(rawText, statusEl) {
  const orderId = extractOrderId(rawText);
  if (!orderId) {
    statusEl.textContent = "Invalid QR code or link. Expected a StitchTrack order QR.";
    statusEl.style.color = "#b91c1c";
    return false;
  }

  statusEl.textContent = "Order detected! Opening...";
  statusEl.style.color = "#166534";
  stopScanner().finally(() => {
    window.location.href = `./order-details.html?id=${encodeURIComponent(orderId)}`;
  });
  return true;
}

async function stopScanner() {
  if (!scannerInstance) return;
  try {
    if (scannerInstance.isScanning) {
      await scannerInstance.stop();
    }
    await scannerInstance.clear();
  } catch {
    // Ignore cleanup errors if camera was never started
  }
  scannerInstance = null;
}

function ensureScannerModal() {
  if (modalBuilt) return;
  modalBuilt = true;

  const overlay = document.createElement("div");
  overlay.id = "st-qr-scanner-modal";
  overlay.style.cssText =
    "display:none; position:fixed; inset:0; background:rgba(0,0,0,0.55); align-items:center; justify-content:center; padding:1rem; z-index:999;";

  overlay.innerHTML = `
    <div style="background:#ffffff; border-radius:12px; padding:1.25rem; max-width:420px; width:100%; box-shadow:0 10px 25px rgba(0,0,0,0.2);">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
        <h3 style="margin:0; font-size:1.05rem; color:#111827;">Scan Order QR Code</h3>
        <button type="button" id="st-qr-close-btn" style="border:none; background:#e5e7eb; color:#111827; border-radius:6px; padding:0.35rem 0.65rem; font-weight:700; cursor:pointer;">✕</button>
      </div>

      <div id="st-qr-reader" style="width:100%; min-height:220px; background:#111827; border-radius:8px; overflow:hidden; margin-bottom:0.65rem;"></div>
      <div id="st-qr-status" style="font-size:0.83rem; color:#4b5563; margin-bottom:0.85rem;">Point camera at a StitchTrack Order QR code...</div>

      <div style="border-top:1px solid #e5e7eb; padding-top:0.75rem;">
        <label for="st-qr-manual-input" style="display:block; font-size:0.78rem; font-weight:600; color:#374151; margin-bottom:0.3rem;">
          Or paste Order QR Link / Order ID:
        </label>
        <div style="display:flex; gap:0.45rem;">
          <input type="text" id="st-qr-manual-input" placeholder="Paste link or order ID..." style="flex:1; padding:0.48rem 0.6rem; border:1px solid #d1d5db; border-radius:7px; font-size:0.85rem; margin:0;" />
          <button type="button" id="st-qr-manual-go" style="border:none; background:#111827; color:#ffffff; border-radius:7px; padding:0.48rem 0.85rem; font-weight:600; font-size:0.85rem; cursor:pointer;">Open</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const closeModal = async () => {
    await stopScanner();
    overlay.style.display = "none";
  };

  document.getElementById("st-qr-close-btn").addEventListener("click", closeModal);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });

  const manualInput = document.getElementById("st-qr-manual-input");
  const manualGo = document.getElementById("st-qr-manual-go");
  const statusEl = document.getElementById("st-qr-status");

  manualGo.addEventListener("click", () => {
    navigateToOrder(manualInput.value, statusEl);
  });

  manualInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      navigateToOrder(manualInput.value, statusEl);
    }
  });
}

export async function openOrderQrScanner() {
  ensureScannerModal();

  const overlay = document.getElementById("st-qr-scanner-modal");
  const statusEl = document.getElementById("st-qr-status");
  const manualInput = document.getElementById("st-qr-manual-input");

  manualInput.value = "";
  statusEl.style.color = "#4b5563";
  statusEl.textContent = "Starting camera...";
  overlay.style.display = "flex";

  await stopScanner();

  if (typeof window.Html5Qrcode !== "function") {
    statusEl.textContent = "Camera scanner library unavailable. Paste the order link or ID below.";
    statusEl.style.color = "#b45309";
    return;
  }

  try {
    scannerInstance = new window.Html5Qrcode("st-qr-reader");
    await scannerInstance.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 210, height: 210 } },
      (decodedText) => {
        navigateToOrder(decodedText, statusEl);
      },
      () => {
        // Ignore per-frame decode misses while scanning
      }
    );
    statusEl.textContent = "Camera active — point at a StitchTrack Order QR code.";
  } catch {
    statusEl.textContent = "Camera blocked or not found. Allow camera access or paste the link/ID below.";
    statusEl.style.color = "#b45309";
  }
}