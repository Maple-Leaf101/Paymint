/*
  PAYMINT - Browser-only wallet simulation
  HTML + CSS + JavaScript + localStorage (no PHP, Node.js, or database).
  This version is for school demonstrations only. Browser data can be edited
  by the device owner and is not secure enough for real financial use.
*/

const STORAGE_KEY = "paymintBrowserWalletV1";
const ACTIVE_USER_KEY = "paymintBrowserActiveUserV1";
const MAX_TRANSACTION = 50000 * 100;
const DAILY_SEND_LIMIT = 100000 * 100;
const TRANSFER_FEE = 0;
const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;

let appData = { users: [] };
let currentUser = null;
let transactions = [];
let selectedRecipient = null;
let pendingAction = null;
let isProcessing = false;
let toastTimer = null;
let cardDetailsVisible = false;
let recipientSearchTimer = null;
let qrScanner = null;

function getElement(id) {
  return document.getElementById(id);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, function (character) {
    const replacements = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };
    return replacements[character];
  });
}

function toCentavos(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

function formatMoney(centavos) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2
  }).format(Number(centavos || 0) / 100);
}

function makeId(prefix) {
  return prefix + "-" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 100000).toString().padStart(5, "0");
}

function makeWalletId() {
  let walletId;
  do {
    walletId = "PM-" + Math.floor(10000000 + Math.random() * 90000000);
  } while (appData.users.some(function (user) { return user.walletId === walletId; }));
  return walletId;
}

function createSalt() {
  if (!window.crypto || !window.crypto.getRandomValues) {
    throw new Error("Secure browser features are unavailable. Open Paymint using a modern browser or localhost.");
  }
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes).map(function (byte) { return byte.toString(16).padStart(2, "0"); }).join("");
}

async function hashSecret(secret, salt) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error("Secure browser hashing is unavailable. Use a modern browser and open the project through localhost or HTTPS.");
  }
  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    "raw", encoder.encode(String(secret)), "PBKDF2", false, ["deriveBits"]
  );
  const bits = await window.crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt: encoder.encode(salt),
    iterations: 120000,
    hash: "SHA-256"
  }, keyMaterial, 256);
  return Array.from(new Uint8Array(bits)).map(function (byte) {
    return byte.toString(16).padStart(2, "0");
  }).join("");
}

async function verifySecret(secret, salt, savedHash) {
  const candidate = await hashSecret(secret, salt);
  if (candidate.length !== savedHash.length) return false;
  let difference = 0;
  for (let i = 0; i < candidate.length; i += 1) {
    difference |= candidate.charCodeAt(i) ^ savedHash.charCodeAt(i);
  }
  return difference === 0;
}

function saveData() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
    return true;
  } catch (error) {
    showToast("Could not save your changes. Browser storage may be full or disabled.");
    return false;
  }
}

function loadData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.users)) {
        appData = parsed;
        return;
      }
    }
  } catch (error) {
    console.warn("Paymint data could not be loaded:", error);
  }
  appData = { users: [] };
  saveData();
}

function getUserById(id) {
  return appData.users.find(function (user) { return user.id === id; }) || null;
}

function refreshCurrentUser() {
  if (!currentUser) return;
  currentUser = getUserById(currentUser.id);
  transactions = currentUser ? currentUser.transactions : [];
}

function showToast(message) {
  const toast = getElement("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toast.classList.remove("show"); }, 2800);
}

function showAuthScreen() {
  getElement("authScreen").classList.remove("hidden");
  getElement("appScreen").classList.add("hidden");
}

function showAppScreen() {
  getElement("authScreen").classList.add("hidden");
  getElement("appScreen").classList.remove("hidden");
  renderApp();
  showPage("overview");
}

function showAuthTab(tabName) {
  const isLogin = tabName === "login";
  getElement("loginTab").classList.toggle("active", isLogin);
  getElement("registerTab").classList.toggle("active", !isLogin);
  getElement("loginForm").classList.toggle("hidden", !isLogin);
  getElement("registerForm").classList.toggle("hidden", isLogin);
  getElement("authTitle").textContent = isLogin ? "Welcome back" : "Create your account";
  getElement("authSubtitle").textContent = isLogin
    ? "Sign in to continue to your Paymint wallet."
    : "Set up your wallet in just a few steps.";
  getElement("loginError").textContent = "";
  getElement("registerError").textContent = "";
}

function showPage(pageName) {
  document.querySelectorAll(".page").forEach(function (page) { page.classList.remove("active"); });
  const selectedPage = getElement("page-" + pageName);
  if (!selectedPage) return;
  selectedPage.classList.add("active");
  document.querySelectorAll(".nav-link").forEach(function (button) {
    button.classList.toggle("active", button.dataset.page === pageName);
  });
  const headings = {
    overview: "Overview", send: "Send money", cashin: "Cash in", cashout: "Cash out",
    receive: "Receive money", transactions: "Transactions", profile: "Settings"
  };
  getElement("pageHeading").textContent = headings[pageName] || "Paymint";
  if (pageName === "receive") renderQrCode();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderVirtualCard(user) {
  getElement("virtualCardHolder").textContent = user.name.toUpperCase();
  getElement("virtualCardNumber").textContent = cardDetailsVisible ? "4000 0000 0000 2584" : "•••• •••• •••• 2584";
  getElement("virtualCardExpiry").textContent = cardDetailsVisible ? "12/30" : "••/••";
  getElement("virtualCardCvv").textContent = cardDetailsVisible ? "123" : "•••";
  const toggle = getElement("toggleCardDetails");
  toggle.setAttribute("aria-pressed", String(cardDetailsVisible));
  toggle.setAttribute("aria-label", cardDetailsVisible ? "Hide card details" : "Show card details");
  toggle.classList.toggle("revealed", cardDetailsVisible);
}

function renderApp() {
  if (!currentUser) return;
  const user = currentUser;
  const firstName = user.name.trim().split(" ")[0] || "there";
  const initial = user.name.trim().charAt(0).toUpperCase() || "P";
  const formattedDate = new Intl.DateTimeFormat("en-PH", { dateStyle: "full" }).format(new Date());

  getElement("headerAvatar").textContent = initial;
  getElement("headerName").textContent = user.name;
  getElement("welcomeName").textContent = firstName;
  getElement("welcomeDate").textContent = formattedDate.toUpperCase();
  getElement("balanceAmount").textContent = formatMoney(user.balance);
  getElement("walletIdText").textContent = user.walletId;
  getElement("accountHolder").textContent = user.name;
  getElement("accountWalletId").textContent = user.walletId;
  getElement("accountStatusText").textContent = user.status;

  const statusPill = getElement("accountStatus");
  statusPill.textContent = "● " + user.status;
  statusPill.className = "status-pill " + (user.status === "Verified" ? "verified" : "unverified");

  getElement("receiveAvatar").textContent = initial;
  getElement("receiveName").textContent = user.name;
  getElement("receiveEmail").textContent = user.email;
  getElement("receiveWalletId").textContent = user.walletId;
  getElement("receiveQrValue").textContent = user.walletId;

  getElement("profileAvatar").textContent = initial;
  getElement("profileDisplayName").textContent = user.name;
  getElement("profileEmail").textContent = user.email;
  getElement("profileName").value = user.name;
  getElement("profileContact").value = user.contact || "";
  getElement("profileStatus").textContent = user.status;

  transactions = user.transactions || [];
  renderVirtualCard(user);
  renderRecentTransactions();
  renderAllTransactions();
  updateCashInPreview();
  updateCashOutPreview();
  renderQrCode();
}

function getSortedTransactions() {
  return transactions.slice().sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
}

function getTransactionIcon(type) {
  const icons = { "Cash In": "＋", Send: "↗", Receive: "⇩", "Cash Out": "↙" };
  return icons[type] || "•";
}

function transactionRowHTML(transaction) {
  const outgoing = transaction.type === "Send" || transaction.type === "Cash Out";
  const sign = outgoing ? "−" : "+";
  const amountClass = outgoing ? "negative" : "positive";
  const dateText = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(transaction.date));
  const statusClass = transaction.status === "Pending" ? "pending" : "";
  const otherParty = transaction.counterparty || transaction.type;
  const amountText = sign + formatMoney(transaction.amount);
  return `<button class="transaction-row" type="button" data-receipt="${escapeHTML(transaction.ref)}" aria-label="Open receipt for ${escapeHTML(transaction.type)} ${escapeHTML(amountText)}">
    <span class="transaction-symbol ${outgoing ? "outgoing" : ""}">${getTransactionIcon(transaction.type)}</span>
    <span class="transaction-info"><strong>${escapeHTML(otherParty)}</strong><small>${escapeHTML(transaction.type)} · ${escapeHTML(dateText)}</small></span>
    <span class="transaction-amount"><strong class="${amountClass}">${escapeHTML(amountText)}</strong><small class="${statusClass}">${escapeHTML(transaction.status)}</small></span>
  </button>`;
}

function renderRecentTransactions() {
  const container = getElement("recentTransactions");
  if (!currentUser) return;
  const latest = getSortedTransactions().slice(0, 5);
  container.innerHTML = latest.length
    ? latest.map(transactionRowHTML).join("")
    : '<div class="empty-state"><strong>No activity yet</strong>Your wallet transactions will appear here.</div>';
}

function renderAllTransactions() {
  const container = getElement("allTransactions");
  if (!currentUser || !container) return;
  const search = getElement("transactionSearch").value.trim().toLowerCase();
  const type = getElement("typeFilter").value;
  const status = getElement("statusFilter").value;
  const date = getElement("transactionDate").value;
  let filtered = getSortedTransactions();
  if (type !== "all") filtered = filtered.filter(function (item) { return item.type === type; });
  if (status !== "all") filtered = filtered.filter(function (item) { return item.status === status; });
  if (search) filtered = filtered.filter(function (item) {
    return [item.counterparty, item.ref, item.note, item.channel, item.type].join(" ").toLowerCase().includes(search);
  });
  if (date) filtered = filtered.filter(function (item) {
    const d = new Date(item.date);
    const localDate = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    return localDate === date;
  });
  container.innerHTML = filtered.length
    ? filtered.map(transactionRowHTML).join("")
    : '<div class="empty-state"><strong>No transactions found</strong>Try changing your filters or search words.</div>';
}

function searchRecipients() {
  const query = getElement("recipientInput").value.trim().toLowerCase();
  const result = getElement("recipientResult");
  selectedRecipient = null;
  if (!query) {
    result.classList.add("hidden");
    result.innerHTML = "";
    return;
  }
  const matches = appData.users.filter(function (user) {
    return user.id !== currentUser.id && [user.name, user.email, user.walletId, user.contact || ""]
      .some(function (value) { return String(value).toLowerCase().includes(query); });
  }).slice(0, 6);
  result.classList.remove("hidden");
  if (!matches.length) {
    result.innerHTML = '<span>No Paymint account found on this browser. Create another test account here to try a transfer.</span>';
    return;
  }
  result.innerHTML = matches.map(function (person) {
    return `<button class="recipient-choice" type="button" data-recipient="${escapeHTML(person.walletId)}">
      <strong>${escapeHTML(person.name)}</strong><span>${escapeHTML(person.email)} · ${escapeHTML(person.walletId)}</span>
    </button>`;
  }).join("");
}

function selectRecipient(walletId) {
  const person = appData.users.find(function (user) { return user.walletId === walletId; });
  if (!person || person.id === currentUser.id) return;
  selectedRecipient = { walletId: person.walletId, name: person.name, email: person.email, id: person.id };
  getElement("recipientInput").value = person.walletId;
  getElement("recipientResult").classList.remove("hidden");
  getElement("recipientResult").innerHTML = `<strong>✓ ${escapeHTML(person.name)}</strong><span>${escapeHTML(person.email)} · ${escapeHTML(person.walletId)}</span>`;
}

function calculateCashOutFee(amount) {
  if (!amount) return 0;
  return Math.max(100, Math.round(amount * 0.01));
}

function updateCashInPreview() {
  const amount = toCentavos(getElement("cashInAmount").value);
  getElement("cashInNet").textContent = formatMoney(amount || 0);
}

function updateCashOutPreview() {
  const amount = toCentavos(getElement("cashOutAmount").value) || 0;
  const fee = calculateCashOutFee(amount);
  getElement("cashOutFee").textContent = formatMoney(fee);
  getElement("cashOutTotal").textContent = formatMoney(amount + fee);
}

function showModal(content) {
  getElement("modalContent").innerHTML = content;
  getElement("modalBackdrop").classList.remove("hidden");
}

function closeModal() {
  if (isProcessing) return;
  getElement("modalBackdrop").classList.add("hidden");
  getElement("modalContent").innerHTML = "";
  pendingAction = null;
}

function createReviewLine(label, value) {
  return `<div class="review-line"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong></div>`;
}

function showReview(action) {
  pendingAction = action;
  let title = "Review your transaction";
  let subtitle = "Check the details before confirming.";
  let details = "";

  if (action.type === "send") {
    title = "Confirm transfer";
    subtitle = "Check the recipient and amount. Enter your PIN to approve this simulated transfer.";
    details += `<div class="review-recipient"><span class="avatar">${escapeHTML((action.recipientName || "P").charAt(0).toUpperCase())}</span><div><strong>${escapeHTML(action.recipientName)}</strong><small>${escapeHTML(action.recipientDetails)}</small></div></div>`;
    details += `<div class="review-amount">${formatMoney(action.amount)}</div><div class="review-lines">`;
    details += createReviewLine("Transfer amount", formatMoney(action.amount));
    details += createReviewLine("Transfer fee", formatMoney(TRANSFER_FEE));
    details += createReviewLine("Total deduction", formatMoney(action.amount + TRANSFER_FEE));
    details += `</div>`;
  }
  if (action.type === "cashin") {
    title = "Review cash in";
    subtitle = "This is a simulated top-up. Enter your PIN to confirm.";
    details += `<div class="review-amount positive">+${formatMoney(action.amount)}</div><div class="review-lines">`;
    details += createReviewLine("Cash-in method", action.channel);
    details += createReviewLine("Amount", formatMoney(action.amount));
    details += createReviewLine("Processing fee", formatMoney(0));
    details += createReviewLine("You will receive", formatMoney(action.amount));
    details += `</div>`;
  }
  if (action.type === "cashout") {
    title = "Confirm cash out";
    subtitle = "This simulated withdrawal will be recorded as Pending. Enter your PIN to confirm.";
    details += `<div class="review-amount">${formatMoney(action.amount)}</div><div class="review-lines">`;
    details += createReviewLine("Withdrawal method", action.channel);
    details += createReviewLine("Withdrawal amount", formatMoney(action.amount));
    details += createReviewLine("Estimated fee", formatMoney(action.fee));
    details += createReviewLine("Total deduction", formatMoney(action.amount + action.fee));
    details += createReviewLine("Estimated status", "Pending");
    details += `</div>`;
  }

  details += `<div class="pin-entry"><label for="confirmPin">Enter your transaction PIN</label>
    <input id="confirmPin" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{4,6}" autocomplete="off" placeholder="4–6 digit PIN" required>
    <p id="pinError" class="form-message error" aria-live="polite"></p></div>`;
  showModal(`<p class="modal-kicker">PAYMINT SECURE CHECK</p><h2 id="modalTitle">${title}</h2><p class="modal-subtitle">${subtitle}</p>${details}
    <div class="modal-actions"><button class="button button-light" id="cancelReview" type="button">Go back</button>
    <button class="button button-dark" id="confirmTransaction" type="button">Confirm ${action.type === "cashin" ? "cash in" : action.type === "cashout" ? "cash out" : "send"}</button></div>`);
  getElement("cancelReview").addEventListener("click", closeModal);
  getElement("confirmTransaction").addEventListener("click", confirmTransaction);
  getElement("confirmPin").focus();
}

function isValidAmount(amount) {
  return amount !== null && amount > 0 && amount <= MAX_TRANSACTION;
}

function makeTransaction(type, amount, fee, netAmount, counterparty, status, extra) {
  const details = extra || {};
  return {
    ref: makeId("PMT"),
    type: type,
    amount: amount,
    fee: fee || 0,
    netAmount: netAmount,
    counterparty: counterparty || type,
    counterpartyWalletId: details.counterpartyWalletId || "",
    status: status || "Completed",
    date: new Date().toISOString(),
    note: details.note || "",
    channel: details.channel || ""
  };
}

function isPinCurrentlyLocked(user) {
  return Number(user.pinLockedUntil || 0) > Date.now();
}

async function confirmTransaction() {
  if (isProcessing || !pendingAction || !currentUser) return;
  const action = pendingAction;
  const pin = getElement("confirmPin").value.trim();
  const pinError = getElement("pinError");
  const confirmButton = getElement("confirmTransaction");

  if (!/^\d{4,6}$/.test(pin)) {
    pinError.textContent = "Enter your 4–6 digit transaction PIN.";
    return;
  }
  if (isPinCurrentlyLocked(currentUser)) {
    const minutes = Math.ceil((currentUser.pinLockedUntil - Date.now()) / 60000);
    pinError.textContent = "PIN confirmation is temporarily locked. Try again in " + minutes + " minute(s).";
    return;
  }

  isProcessing = true;
  confirmButton.disabled = true;
  confirmButton.textContent = "Processing...";
  pinError.textContent = "";

  try {
    const pinIsCorrect = await verifySecret(pin, currentUser.pinSalt, currentUser.pinHash);
    if (!pinIsCorrect) {
      currentUser.pinFailedCount = Number(currentUser.pinFailedCount || 0) + 1;
      if (currentUser.pinFailedCount >= PIN_MAX_ATTEMPTS) {
        currentUser.pinFailedCount = 0;
        currentUser.pinLockedUntil = Date.now() + PIN_LOCK_MS;
      }
      saveData();
      refreshCurrentUser();
      if (isPinCurrentlyLocked(currentUser)) {
        pinError.textContent = "Too many incorrect PIN attempts. Confirmation is locked for 15 minutes.";
      } else {
        pinError.textContent = "Incorrect PIN. " + (PIN_MAX_ATTEMPTS - currentUser.pinFailedCount) + " attempt(s) remaining.";
      }
      isProcessing = false;
      confirmButton.disabled = false;
      confirmButton.textContent = "Confirm " + (action.type === "cashin" ? "cash in" : action.type === "cashout" ? "cash out" : "send");
      return;
    }

    currentUser.pinFailedCount = 0;
    currentUser.pinLockedUntil = 0;
    const now = new Date();

    if (action.type === "send") {
      const recipient = appData.users.find(function (user) { return user.walletId === action.recipientWalletId; });
      if (!recipient || recipient.id === currentUser.id) throw new Error("The selected recipient is no longer available.");
      const todaySent = (currentUser.transactions || []).filter(function (item) {
        return item.type === "Send" && new Date(item.date).toDateString() === now.toDateString() && item.status !== "Failed";
      }).reduce(function (total, item) { return total + item.amount; }, 0);
      if (todaySent + action.amount > DAILY_SEND_LIMIT) throw new Error("You have reached the daily transfer limit of ₱100,000.00.");
      if (currentUser.balance < action.amount + TRANSFER_FEE) throw new Error("Your wallet balance is not enough for this transfer.");

      currentUser.balance -= action.amount + TRANSFER_FEE;
      recipient.balance += action.amount;
      currentUser.transactions.unshift(makeTransaction("Send", action.amount, TRANSFER_FEE, action.amount, recipient.name,
        "Completed", { counterpartyWalletId: recipient.walletId, note: action.note, channel: "Paymint transfer" }));
      recipient.transactions = Array.isArray(recipient.transactions) ? recipient.transactions : [];
      recipient.transactions.unshift(makeTransaction("Receive", action.amount, 0, action.amount, currentUser.name,
        "Completed", { counterpartyWalletId: currentUser.walletId, note: action.note, channel: "Paymint transfer" }));
    } else if (action.type === "cashin") {
      currentUser.balance += action.amount;
      currentUser.transactions.unshift(makeTransaction("Cash In", action.amount, 0, action.amount, action.channel,
        "Completed", { channel: action.channel }));
    } else if (action.type === "cashout") {
      const total = action.amount + action.fee;
      if (currentUser.balance < total) throw new Error("Your balance is not enough to cover the cash out and fee.");
      currentUser.balance -= total;
      currentUser.transactions.unshift(makeTransaction("Cash Out", action.amount, action.fee, action.amount, action.channel,
        "Pending", { channel: action.channel }));
    }

    if (!saveData()) throw new Error("Your transaction could not be saved. Please try again.");
    refreshCurrentUser();
    isProcessing = false;
    pendingAction = null;
    getElement("modalBackdrop").classList.add("hidden");
    getElement("modalContent").innerHTML = "";
    renderApp();

    const successMessages = {
      send: "Transfer completed successfully.",
      cashin: "Cash in completed successfully.",
      cashout: "Cash-out request submitted. Status: Pending."
    };
    showToast(successMessages[action.type]);
    if (action.type === "send") {
      getElement("sendForm").reset();
      selectedRecipient = null;
      getElement("recipientResult").classList.add("hidden");
    }
    if (action.type === "cashin") getElement("cashInForm").reset();
    if (action.type === "cashout") getElement("cashOutForm").reset();
    updateCashInPreview();
    updateCashOutPreview();
  } catch (error) {
    pinError.textContent = error.message;
    isProcessing = false;
    confirmButton.disabled = false;
    confirmButton.textContent = "Confirm " + (action.type === "cashin" ? "cash in" : action.type === "cashout" ? "cash out" : "send");
  }
}

function showReceipt(transaction) {
  const outgoing = transaction.type === "Send" || transaction.type === "Cash Out";
  const sign = outgoing ? "−" : "+";
  const dateText = new Intl.DateTimeFormat("en-PH", { dateStyle: "long", timeStyle: "short" }).format(new Date(transaction.date));
  const statusClass = transaction.status === "Pending" ? "pending" : "";
  const net = transaction.netAmount ?? transaction.amount;
  const totalDeduction = transaction.amount + transaction.fee;
  showModal(`<div class="receipt-mark">✓</div><p class="modal-kicker">PAYMINT DIGITAL RECEIPT</p><h2 id="modalTitle">Transaction details</h2>
    <div class="receipt-amount ${outgoing ? "negative" : "positive"}">${sign}${formatMoney(transaction.amount)}</div>
    <span class="receipt-status ${statusClass}">${escapeHTML(transaction.status)}</span><div class="receipt-details">
    ${createReviewLine("Transaction type", transaction.type)}${createReviewLine("Counterparty / channel", transaction.counterparty)}
    ${createReviewLine("Reference ID", transaction.ref)}${createReviewLine("Date and time", dateText)}
    ${createReviewLine("Fee", formatMoney(transaction.fee))}${createReviewLine("Net amount", formatMoney(net))}
    ${createReviewLine("Total wallet deduction", outgoing ? formatMoney(totalDeduction) : "—")}
    ${createReviewLine("Wallet ID", transaction.counterpartyWalletId || "Not applicable")}${createReviewLine("Note", transaction.note || "—")}</div>
    <p class="receipt-note">This is an in-app transaction record. External bank or card payments are not connected.</p>
    <button class="button button-dark full-width" id="receiptDone" type="button">Done</button>`);
  getElement("receiptDone").addEventListener("click", closeModal);
}

function openTransactionReceipt(reference) {
  const transaction = transactions.find(function (item) { return item.ref === reference; });
  if (transaction) showReceipt(transaction);
}

async function copyPaymentDetails() {
  if (!currentUser) return;
  const details = "Paymint payment details\nName: " + currentUser.name + "\nEmail: " + currentUser.email + "\nWallet ID: " + currentUser.walletId;
  try {
    await navigator.clipboard.writeText(details);
    getElement("copyMessage").textContent = "Payment details copied.";
  } catch (error) {
    getElement("copyMessage").textContent = "Copy is unavailable in this browser. Wallet ID: " + currentUser.walletId;
  }
}

function renderQrCode() {
  const container = getElement("receiveQrCode");
  if (!container || !currentUser) return;
  container.innerHTML = "";
  if (typeof QRCode === "undefined") {
    container.textContent = "QR library could not load. Check your internet connection.";
    return;
  }
  new QRCode(container, {
    text: currentUser.walletId,
    width: 190,
    height: 190,
    colorDark: "#101d30",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.H
  });
  getElement("receiveQrValue").textContent = currentUser.walletId;
}

async function stopQrScanner() {
  if (!qrScanner) return;
  try {
    if (qrScanner.isScanning) await qrScanner.stop();
    await qrScanner.clear();
  } catch (error) {
    console.warn("QR scanner cleanup:", error);
  }
  qrScanner = null;
  getElement("qrScannerBox").classList.add("hidden");
  getElement("qrScannerBox").innerHTML = "";
}

async function startQrScanner() {
  if (typeof Html5Qrcode === "undefined") {
    showToast("QR scanner library could not load. Check your internet connection.");
    return;
  }
  await stopQrScanner();
  const scannerBox = getElement("qrScannerBox");
  scannerBox.classList.remove("hidden");
  scannerBox.innerHTML = '<div id="qrReader" style="width:100%"></div>';
  qrScanner = new Html5Qrcode("qrReader");
  try {
    await qrScanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      async function (decodedText) {
        const walletId = decodedText.trim().toUpperCase();
        if (!/^PM-\d{8}$/.test(walletId)) {
          showToast("That QR code is not a Paymint wallet ID.");
          return;
        }
        await stopQrScanner();
        getElement("recipientInput").value = walletId;
        searchRecipients();
        const match = appData.users.find(function (user) { return user.walletId === walletId && user.id !== currentUser.id; });
        if (match) {
          selectRecipient(walletId);
          showToast("Recipient QR code scanned.");
        } else {
          showToast("No matching Paymint account was found in this browser.");
        }
      },
      function () { /* Ignore individual camera scan misses. */ }
    );
  } catch (error) {
    await stopQrScanner();
    showToast("Camera could not start. Allow camera access and use localhost or HTTPS.");
  }
}

function downloadQrCode() {
  const container = getElement("receiveQrCode");
  const canvas = container.querySelector("canvas");
  const image = container.querySelector("img");
  const dataUrl = canvas ? canvas.toDataURL("image/png") : image ? image.src : "";
  if (!dataUrl) {
    showToast("The QR code is not ready yet.");
    return;
  }
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = "paymint-wallet-qr.png";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

async function logOut() {
  await stopQrScanner();
  currentUser = null;
  transactions = [];
  selectedRecipient = null;
  cardDetailsVisible = false;
  localStorage.removeItem(ACTIVE_USER_KEY);
  showAuthScreen();
  showAuthTab("login");
  showToast("You have logged out.");
}

function setupEventListeners() {
  getElement("loginTab").addEventListener("click", function () { showAuthTab("login"); });
  getElement("registerTab").addEventListener("click", function () { showAuthTab("register"); });

  getElement("loginForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const errorBox = getElement("loginError");
    errorBox.textContent = "";
    const login = getElement("loginEmail").value.trim().toLowerCase();
    const password = getElement("loginPassword").value;
    try {
      const user = appData.users.find(function (item) {
        return item.email.toLowerCase() === login || item.walletId.toLowerCase() === login;
      });
      if (!user || !(await verifySecret(password, user.passwordSalt, user.passwordHash))) {
        throw new Error("Incorrect email, wallet ID, or password.");
      }
      currentUser = user;
      transactions = currentUser.transactions || [];
      localStorage.setItem(ACTIVE_USER_KEY, currentUser.id);
      getElement("loginForm").reset();
      showAppScreen();
      showToast("Welcome back to Paymint.");
    } catch (error) {
      errorBox.textContent = error.message;
    }
  });

  getElement("registerForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const errorBox = getElement("registerError");
    errorBox.textContent = "";
    const name = getElement("registerName").value.trim();
    const email = getElement("registerEmail").value.trim().toLowerCase();
    const password = getElement("registerPassword").value;
    const pin = getElement("registerPin").value.trim();
    if (name.length < 2) { errorBox.textContent = "Please enter your full name."; return; }
    if (!/^\S+@\S+\.\S+$/.test(email)) { errorBox.textContent = "Enter a valid email address."; return; }
    if (password.length < 8) { errorBox.textContent = "Your password must have at least 8 characters."; return; }
    if (!/^\d{4,6}$/.test(pin)) { errorBox.textContent = "Your transaction PIN must contain 4 to 6 digits."; return; }
    if (appData.users.some(function (user) { return user.email.toLowerCase() === email; })) {
      errorBox.textContent = "An account with this email already exists in this browser.";
      return;
    }
    try {
      const passwordSalt = createSalt();
      const pinSalt = createSalt();
      const newUser = {
        id: makeId("USER"),
        name: name,
        email: email,
        walletId: makeWalletId(),
        contact: "",
        balance: 0,
        status: "Unverified",
        passwordSalt: passwordSalt,
        passwordHash: await hashSecret(password, passwordSalt),
        pinSalt: pinSalt,
        pinHash: await hashSecret(pin, pinSalt),
        pinFailedCount: 0,
        pinLockedUntil: 0,
        transactions: []
      };
      appData.users.push(newUser);
      if (!saveData()) throw new Error("Your account could not be saved in this browser.");
      currentUser = newUser;
      transactions = currentUser.transactions;
      localStorage.setItem(ACTIVE_USER_KEY, currentUser.id);
      getElement("registerForm").reset();
      showAppScreen();
      showToast("Your Paymint wallet has been created.");
    } catch (error) {
      errorBox.textContent = error.message;
    }
  });

  document.querySelectorAll("[data-page]").forEach(function (button) {
    button.addEventListener("click", function () { showPage(button.dataset.page); });
  });

  getElement("logoutButton").addEventListener("click", logOut);
  getElement("profileLogoutButton").addEventListener("click", logOut);

  getElement("toggleCardDetails").addEventListener("click", function () {
    cardDetailsVisible = !cardDetailsVisible;
    if (currentUser) renderVirtualCard(currentUser);
  });

  getElement("recipientInput").addEventListener("input", function () {
    clearTimeout(recipientSearchTimer);
    recipientSearchTimer = setTimeout(searchRecipients, 180);
  });
  getElement("recipientResult").addEventListener("click", function (event) {
    const choice = event.target.closest("[data-recipient]");
    if (choice) selectRecipient(choice.dataset.recipient);
  });

  getElement("sendForm").addEventListener("submit", function (event) {
    event.preventDefault();
    getElement("sendError").textContent = "";
    const amount = toCentavos(getElement("sendAmount").value);
    if (!selectedRecipient) { getElement("sendError").textContent = "Search for and select a Paymint recipient first."; return; }
    if (!isValidAmount(amount)) { getElement("sendError").textContent = "Enter an amount from ₱0.01 to ₱50,000.00."; return; }
    showReview({
      type: "send", amount: amount, recipientWalletId: selectedRecipient.walletId,
      recipientName: selectedRecipient.name,
      recipientDetails: selectedRecipient.email + " · " + selectedRecipient.walletId,
      note: getElement("sendNote").value.trim()
    });
  });

  getElement("cashInAmount").addEventListener("input", updateCashInPreview);
  getElement("cashInForm").addEventListener("submit", function (event) {
    event.preventDefault();
    getElement("cashInError").textContent = "";
    const amount = toCentavos(getElement("cashInAmount").value);
    if (!isValidAmount(amount)) { getElement("cashInError").textContent = "Enter an amount from ₱0.01 to ₱50,000.00."; return; }
    showReview({ type: "cashin", amount: amount, channel: getElement("cashInChannel").value });
  });

  getElement("cashOutAmount").addEventListener("input", updateCashOutPreview);
  getElement("cashOutForm").addEventListener("submit", function (event) {
    event.preventDefault();
    getElement("cashOutError").textContent = "";
    const amount = toCentavos(getElement("cashOutAmount").value);
    if (!isValidAmount(amount)) { getElement("cashOutError").textContent = "Enter an amount from ₱0.01 to ₱50,000.00."; return; }
    showReview({ type: "cashout", amount: amount, fee: calculateCashOutFee(amount), channel: getElement("cashOutChannel").value });
  });

  getElement("copyWalletButton").addEventListener("click", copyPaymentDetails);
  getElement("downloadQrButton").addEventListener("click", downloadQrCode);
  getElement("scanQrButton").addEventListener("click", startQrScanner);
  getElement("transactionSearch").addEventListener("input", renderAllTransactions);
  getElement("typeFilter").addEventListener("change", renderAllTransactions);
  getElement("statusFilter").addEventListener("change", renderAllTransactions);
  getElement("transactionDate").addEventListener("change", renderAllTransactions);
  document.addEventListener("click", function (event) {
    const row = event.target.closest("[data-receipt]");
    if (row) openTransactionReceipt(row.dataset.receipt);
  });

  getElement("profileForm").addEventListener("submit", function (event) {
    event.preventDefault();
    const errorBox = getElement("profileError");
    errorBox.textContent = "";
    const name = getElement("profileName").value.trim();
    if (name.length < 2) { errorBox.textContent = "Please enter a name with at least 2 characters."; return; }
    currentUser.name = name;
    currentUser.contact = getElement("profileContact").value.trim();
    if (saveData()) {
      refreshCurrentUser();
      renderApp();
      showToast("Profile details saved.");
    }
  });

  getElement("passwordForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const errorBox = getElement("passwordError");
    errorBox.textContent = "";
    const current = getElement("currentPassword").value;
    const next = getElement("newPassword").value;
    if (next.length < 8) { errorBox.textContent = "Your new password must have at least 8 characters."; return; }
    if (next !== getElement("confirmNewPassword").value) { errorBox.textContent = "The new passwords do not match."; return; }
    try {
      if (!(await verifySecret(current, currentUser.passwordSalt, currentUser.passwordHash))) {
        throw new Error("Your current password is incorrect.");
      }
      const salt = createSalt();
      currentUser.passwordSalt = salt;
      currentUser.passwordHash = await hashSecret(next, salt);
      if (saveData()) {
        getElement("passwordForm").reset();
        showToast("Password updated successfully.");
      }
    } catch (error) { errorBox.textContent = error.message; }
  });

  getElement("pinForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const errorBox = getElement("pinSettingsError");
    errorBox.textContent = "";
    const current = getElement("currentPin").value.trim();
    const next = getElement("newPin").value.trim();
    if (!/^\d{4,6}$/.test(next)) { errorBox.textContent = "The new PIN must contain 4 to 6 digits."; return; }
    if (next !== getElement("confirmNewPin").value.trim()) { errorBox.textContent = "The new PINs do not match."; return; }
    try {
      if (!(await verifySecret(current, currentUser.pinSalt, currentUser.pinHash))) {
        throw new Error("Your current transaction PIN is incorrect.");
      }
      const salt = createSalt();
      currentUser.pinSalt = salt;
      currentUser.pinHash = await hashSecret(next, salt);
      currentUser.pinFailedCount = 0;
      currentUser.pinLockedUntil = 0;
      if (saveData()) {
        getElement("pinForm").reset();
        showToast("Transaction PIN updated successfully.");
      }
    } catch (error) { errorBox.textContent = error.message; }
  });

  getElement("closeModalButton").addEventListener("click", closeModal);
  getElement("modalBackdrop").addEventListener("click", function (event) {
    if (event.target === getElement("modalBackdrop")) closeModal();
  });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape") closeModal(); });
}

function startPaymint() {
  loadData();
  setupEventListeners();
  const activeId = localStorage.getItem(ACTIVE_USER_KEY);
  const activeUser = activeId ? getUserById(activeId) : null;
  if (activeUser) {
    currentUser = activeUser;
    transactions = currentUser.transactions || [];
    showAppScreen();
  } else {
    localStorage.removeItem(ACTIVE_USER_KEY);
    currentUser = null;
    showAuthScreen();
    showAuthTab("login");
  }
}

startPaymint();
