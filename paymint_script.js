const STORAGE_KEY = "paymintWalletDataV2";
const MAX_TRANSACTION = 50000 * 100; 
const DAILY_SEND_LIMIT = 100000 * 100; 
const TRANSFER_FEE = 0; 

let appData = null;
let currentUserId = null;
let selectedRecipientId = null;
let pendingAction = null;
let isProcessing = false;
let toastTimer = null;
let cardDetailsVisible = false;

function getElement(id) {
  return document.getElementById(id);
}

// Convert user input to centavos so money calculations use whole numbers.
function toCentavos(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

// Display amount.
function formatMoney(centavos) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2
  }).format(centavos / 100);
}

// Escape text before placing user information inside HTML.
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

function makeId(prefix) {
  return prefix + "-" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 10000).toString().padStart(4, "0");
}

function makeWalletId() {
  return "PM-" + Math.floor(10000000 + Math.random() * 90000000);
}

// Hash passwords and PINs before saving them in this browser.
async function hashSecret(secret, salt) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error("Secure browser hashing is not available. Please use an updated version of Chrome, Edge, or Firefox.");
  }

  const text = new TextEncoder().encode(salt + ":" + secret);
  const hashBuffer = await window.crypto.subtle.digest("SHA-256", text);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(function (byte) {
    return byte.toString(16).padStart(2, "0");
  }).join("");
}

function createSalt() {
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes).map(function (byte) {
    return byte.toString(16).padStart(2, "0");
  }).join("");
}

function createTransaction(type, amount, fee, netAmount, counterparty, status, extra) {
  const details = extra || {};
  return {
    ref: makeId("PMT"),
    type: type,
    amount: amount,
    fee: fee,
    netAmount: netAmount,
    counterparty: counterparty,
    counterpartyWalletId: details.counterpartyWalletId || "",
    status: status,
    date: new Date().toISOString(),
    note: details.note || "",
    channel: details.channel || ""
  };
}

function saveData(updatedData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedData));
    appData = updatedData;
    return true;
  } catch (error) {
    showToast("Could not save. Browser storage may be full or disabled.");
    return false;
  }
}

async function loadData() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    try {
      const data = JSON.parse(saved);
      if (data && Array.isArray(data.users)) {
        appData = data;
        return;
      }
    } catch (error) {
      // Start with an empty account list if saved data cannot be read.
    }
  }
  appData = { users: [] };
  saveData(appData);
}

function getCurrentUser() {
  if (!appData || !currentUserId) return null;
  return appData.users.find(function (user) {
    return user.id === currentUserId;
  }) || null;
}

function showToast(message) {
  const toast = getElement("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    toast.classList.remove("show");
  }, 2600);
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
  const pages = document.querySelectorAll(".page");
  pages.forEach(function (page) {
    page.classList.remove("active");
  });

  const selectedPage = getElement("page-" + pageName);
  if (!selectedPage) return;
  selectedPage.classList.add("active");

  document.querySelectorAll(".nav-link").forEach(function (button) {
    button.classList.toggle("active", button.dataset.page === pageName);
  });

  const headings = {
    overview: "Overview",
    send: "Send money",
    cashin: "Cash in",
    cashout: "Cash out",
    receive: "Receive money",
    transactions: "Transactions",
    profile: "My profile"
  };
  getElement("pageHeading").textContent = headings[pageName] || "Paymint";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderVirtualCard(user) {
  getElement("virtualCardHolder").textContent = user.name.toUpperCase();
  getElement("virtualCardNumber").textContent = cardDetailsVisible
    ? "4000 0000 0000 2584"
    : "•••• •••• •••• 2584";
  getElement("virtualCardExpiry").textContent = cardDetailsVisible ? "12/30" : "••/••";
  getElement("virtualCardCvv").textContent = cardDetailsVisible ? "123" : "•••";
  const toggle = getElement("toggleCardDetails");
  toggle.setAttribute("aria-pressed", String(cardDetailsVisible));
  toggle.setAttribute("aria-label", cardDetailsVisible ? "Hide card details" : "Show card details");
  toggle.classList.toggle("revealed", cardDetailsVisible);
}

function renderApp() {
  const user = getCurrentUser();
  if (!user) return;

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

  getElement("profileAvatar").textContent = initial;
  getElement("profileDisplayName").textContent = user.name;
  getElement("profileEmail").textContent = user.email;
  getElement("profileName").value = user.name;
  getElement("profileContact").value = user.contact || "";
  getElement("profileStatus").textContent = user.status;
  renderVirtualCard(user);

  renderRecentTransactions();
  renderAllTransactions();
  updateCashInPreview();
  updateCashOutPreview();
}

function getSortedTransactions(user) {
  return user.transactions.slice().sort(function (a, b) {
    return new Date(b.date) - new Date(a.date);
  });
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

  return `
    <button class="transaction-row" type="button" data-receipt="${escapeHTML(transaction.ref)}" aria-label="Open receipt for ${escapeHTML(transaction.type)} ${escapeHTML(amountText)}">
      <span class="transaction-symbol ${outgoing ? "outgoing" : ""}">${getTransactionIcon(transaction.type)}</span>
      <span class="transaction-info"><strong>${escapeHTML(otherParty)}</strong><small>${escapeHTML(transaction.type)} · ${escapeHTML(dateText)}</small></span>
      <span class="transaction-amount"><strong class="${amountClass}">${escapeHTML(amountText)}</strong><small class="${statusClass}">${escapeHTML(transaction.status)}</small></span>
    </button>`;
}

function renderRecentTransactions() {
  const user = getCurrentUser();
  const container = getElement("recentTransactions");
  if (!user) return;
  const transactions = getSortedTransactions(user).slice(0, 5);

  if (transactions.length === 0) {
    container.innerHTML = '<div class="empty-state"><strong>No activity yet</strong>Your wallet transactions will appear here.</div>';
    return;
  }
  container.innerHTML = transactions.map(transactionRowHTML).join("");
}

function renderAllTransactions() {
  const user = getCurrentUser();
  const container = getElement("allTransactions");
  if (!user || !container) return;

  const search = getElement("transactionSearch").value.trim().toLowerCase();
  const type = getElement("typeFilter").value;
  const status = getElement("statusFilter").value;
  const date = getElement("transactionDate").value;

  let transactions = getSortedTransactions(user);
  if (type !== "all") {
    transactions = transactions.filter(function (transaction) { return transaction.type === type; });
  }
  if (status !== "all") {
    transactions = transactions.filter(function (transaction) { return transaction.status === status; });
  }
  if (search) {
    transactions = transactions.filter(function (transaction) {
      const searchableText = [transaction.counterparty, transaction.ref, transaction.note, transaction.channel, transaction.type].join(" ").toLowerCase();
      return searchableText.includes(search);
    });
  }
  if (date) {
    transactions = transactions.filter(function (transaction) {
      const transactionDate = new Date(transaction.date);
      const localDate = transactionDate.getFullYear() + "-" + String(transactionDate.getMonth() + 1).padStart(2, "0") + "-" + String(transactionDate.getDate()).padStart(2, "0");
      return localDate === date;
    });
  }

  if (transactions.length === 0) {
    container.innerHTML = '<div class="empty-state"><strong>No transactions found</strong>Try changing your filters or search words.</div>';
    return;
  }
  container.innerHTML = transactions.map(transactionRowHTML).join("");
}

function findUserByRecipient(query) {
  const search = query.trim().toLowerCase();
  if (!search) return [];
  return appData.users.filter(function (user) {
    return user.id !== currentUserId && (
      user.email.toLowerCase().includes(search) ||
      user.name.toLowerCase().includes(search) ||
      user.walletId.toLowerCase().includes(search) ||
      (user.contact && user.contact.toLowerCase().includes(search))
    );
  });
}

function showRecipientMatches() {
  const query = getElement("recipientInput").value;
  const result = getElement("recipientResult");
  selectedRecipientId = null;

  if (!query.trim()) {
    result.classList.add("hidden");
    result.innerHTML = "";
    return;
  }

  const matches = findUserByRecipient(query);
  result.classList.remove("hidden");

  if (matches.length === 0) {
    result.innerHTML = '<span>No Paymint account found. Check the email or wallet ID.</span>';
    return;
  }

  if (matches.length === 1) {
    const person = matches[0];
    result.innerHTML = `<button class="recipient-choice" type="button" data-recipient="${escapeHTML(person.id)}"><strong>${escapeHTML(person.name)}</strong><span>${escapeHTML(person.email)} · ${escapeHTML(person.walletId)}</span><span class="recipient-select-label">Select recipient →</span></button>`;
    return;
  }

  result.innerHTML = '<span>More than one match. Select the correct recipient:</span>' + matches.slice(0, 5).map(function (person) {
    return `<button class="recipient-choice" type="button" data-recipient="${escapeHTML(person.id)}"><strong>${escapeHTML(person.name)}</strong><span>${escapeHTML(person.email)} · ${escapeHTML(person.walletId)}</span></button>`;
  }).join("");
}

function selectRecipient(userId) {
  const person = appData.users.find(function (user) { return user.id === userId; });
  if (!person || person.id === currentUserId) return;
  selectedRecipientId = person.id;
  getElement("recipientInput").value = person.email;
  getElement("recipientResult").classList.remove("hidden");
  getElement("recipientResult").innerHTML = `<strong>✓ ${escapeHTML(person.name)}</strong><span>${escapeHTML(person.email)} · ${escapeHTML(person.walletId)}</span>`;
}

function updateCashInPreview() {
  const amount = toCentavos(getElement("cashInAmount").value);
  getElement("cashInNet").textContent = formatMoney(amount || 0);
}

function calculateCashOutFee(amount) {
  if (!amount) return 0;
  return Math.max(100, Math.round(amount * 0.01)); // 1% fee, minimum PHP 1.00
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
  // Do not let the user close a transaction while it is being committed.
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
  const pinRequired = action.type === "send" || action.type === "cashout";
  let title = "Review your transaction";
  let subtitle = "Check the details before confirming.";
  let details = "";
  let amount = action.amount;

  if (action.type === "send") {
    title = "Confirm transfer";
    subtitle = "Make sure the recipient and amount are correct.";
    const recipient = appData.users.find(function (user) { return user.id === action.recipientId; });
    if (!recipient) {
      showToast("Recipient account could not be found.");
      return;
    }
    details += `<div class="review-recipient"><span class="avatar">${escapeHTML(recipient.name.charAt(0).toUpperCase())}</span><div><strong>${escapeHTML(recipient.name)}</strong><small>${escapeHTML(recipient.email)} · ${escapeHTML(recipient.walletId)}</small></div></div>`;
    details += `<div class="review-amount">${formatMoney(amount)}</div><div class="review-lines">`;
    details += createReviewLine("Transfer amount", formatMoney(amount));
    details += createReviewLine("Transfer fee", formatMoney(TRANSFER_FEE));
    details += createReviewLine("Total deduction", formatMoney(amount + TRANSFER_FEE));
    details += createReviewLine("Recipient receives", formatMoney(amount));
    details += `</div>`;
  }

  if (action.type === "cashin") {
    title = "Review cash in";
    subtitle = "Review the top-up details before confirming.";
    details += `<div class="review-amount positive">+${formatMoney(amount)}</div><div class="review-lines">`;
    details += createReviewLine("Cash-in method", action.channel);
    details += createReviewLine("Amount", formatMoney(amount));
    details += createReviewLine("Processing fee", formatMoney(0));
    details += createReviewLine("You will receive", formatMoney(amount));
    details += `</div>`;
  }

  if (action.type === "cashout") {
    title = "Confirm cash out";
    subtitle = "The withdrawal will be recorded as Pending.";
    details += `<div class="review-amount">${formatMoney(amount)}</div><div class="review-lines">`;
    details += createReviewLine("Withdrawal method", action.channel);
    details += createReviewLine("Withdrawal amount", formatMoney(amount));
    details += createReviewLine("Estimated fee", formatMoney(action.fee));
    details += createReviewLine("Total deduction", formatMoney(amount + action.fee));
    details += createReviewLine("Estimated status", "Pending");
    details += `</div>`;
  }

  if (pinRequired) {
    details += `<div class="pin-entry"><label for="confirmPin">Enter your transaction PIN</label><input id="confirmPin" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="4–6 digit PIN"><p id="pinError" class="form-message error" aria-live="polite"></p></div>`;
  }

  showModal(`
    <p class="modal-kicker">PAYMINT SECURE CHECK</p>
    <h2 id="modalTitle">${title}</h2>
    <p class="modal-subtitle">${subtitle}</p>
    ${details}
    <div class="modal-actions">
      <button class="button button-light" id="cancelReview" type="button">Go back</button>
      <button class="button button-dark" id="confirmTransaction" type="button">Confirm ${action.type === "cashin" ? "cash in" : action.type === "cashout" ? "cash out" : "send"}</button>
    </div>
  `);

  getElement("cancelReview").addEventListener("click", closeModal);
  getElement("confirmTransaction").addEventListener("click", confirmTransaction);
}

function isValidAmount(amount) {
  return amount !== null && amount > 0 && amount <= MAX_TRANSACTION;
}

function getTodaySentAmount(user) {
  const today = new Date().toDateString();
  return user.transactions.reduce(function (total, transaction) {
    if (transaction.type === "Send" && new Date(transaction.date).toDateString() === today && transaction.status !== "Failed") {
      return total + transaction.amount;
    }
    return total;
  }, 0);
}

function validateSend(amount, sender, recipient) {
  if (!recipient) return "Please select a valid Paymint recipient.";
  if (!isValidAmount(amount)) return "Enter an amount from ₱0.01 to ₱50,000.00.";
  if (sender.balance < amount + TRANSFER_FEE) return "You do not have enough balance for this transfer.";
  if (getTodaySentAmount(sender) + amount > DAILY_SEND_LIMIT) return "This transfer would exceed your ₱100,000 daily send limit.";
  return "";
}

function addTransactionToUser(userId, transaction, updatedData) {
  const user = updatedData.users.find(function (person) { return person.id === userId; });
  if (user) user.transactions.push(transaction);
}

async function confirmTransaction() {
  if (isProcessing || !pendingAction) return;

  const action = pendingAction;
  const sender = getCurrentUser();
  if (!sender) return;

  // Lock the confirmation button before checking the PIN to block fast double-clicks.
  isProcessing = true;
  const confirmButton = getElement("confirmTransaction");
  confirmButton.disabled = true;
  confirmButton.textContent = "Checking...";

  // Verify the PIN for sending money and cashing out.
  if (action.type === "send" || action.type === "cashout") {
    const pin = getElement("confirmPin").value.trim();
    if (!/^\d{4,6}$/.test(pin)) {
      getElement("pinError").textContent = "Enter your 4–6 digit transaction PIN.";
      isProcessing = false;
      confirmButton.disabled = false;
      confirmButton.textContent = "Confirm " + (action.type === "cashout" ? "cash out" : "send");
      return;
    }

    let enteredPinHash;
    try {
      enteredPinHash = await hashSecret(pin, sender.salt);
    } catch (error) {
      getElement("pinError").textContent = "Could not check the PIN in this browser.";
      isProcessing = false;
      confirmButton.disabled = false;
      confirmButton.textContent = "Confirm " + (action.type === "cashout" ? "cash out" : "send");
      return;
    }
    if (enteredPinHash !== sender.pinHash) {
      getElement("pinError").textContent = "Incorrect transaction PIN. Please try again.";
      isProcessing = false;
      confirmButton.disabled = false;
      confirmButton.textContent = "Confirm " + (action.type === "cashout" ? "cash out" : "send");
      return;
    }
  }

  // Re-check balances and limits at confirmation time.
  if (action.type === "send") {
    const recipient = appData.users.find(function (user) { return user.id === action.recipientId; });
    const error = validateSend(action.amount, sender, recipient);
    if (error) {
      isProcessing = false;
      closeModal();
      getElement("sendError").textContent = error;
      return;
    }
  }
  if (action.type === "cashin" && !isValidAmount(action.amount)) {
    isProcessing = false;
    closeModal();
    getElement("cashInError").textContent = "Enter an amount from ₱0.01 to ₱50,000.00.";
    return;
  }
  if (action.type === "cashout") {
    if (!isValidAmount(action.amount)) {
      isProcessing = false;
      closeModal();
      getElement("cashOutError").textContent = "Enter an amount from ₱0.01 to ₱50,000.00.";
      return;
    }
    if (sender.balance < action.amount + action.fee) {
      isProcessing = false;
      closeModal();
      getElement("cashOutError").textContent = "Your balance is not enough to cover the withdrawal and fee.";
      return;
    }
  }

  confirmButton.textContent = "Processing...";

  // Short delay keeps the loading state visible before the local update.
  await new Promise(function (resolve) { setTimeout(resolve, 500); });

  // Work on a copy first. This keeps the wallet data together when saving.
  const updatedData = JSON.parse(JSON.stringify(appData));
  const updatedSender = updatedData.users.find(function (user) { return user.id === currentUserId; });
  const referenceDate = new Date().toISOString();

  if (action.type === "send") {
    const updatedRecipient = updatedData.users.find(function (user) { return user.id === action.recipientId; });
    if (!updatedRecipient || updatedSender.balance < action.amount + TRANSFER_FEE) {
      isProcessing = false;
      closeModal();
      showToast("Transfer could not be completed. Please check the wallet balance.");
      return;
    }

    updatedSender.balance -= action.amount + TRANSFER_FEE;
    updatedRecipient.balance += action.amount;

    const senderRecord = createTransaction("Send", action.amount, TRANSFER_FEE, action.amount, updatedRecipient.name, "Completed", {
      counterpartyWalletId: updatedRecipient.walletId,
      note: action.note,
      channel: "Paymint transfer"
    });
    const recipientRecord = createTransaction("Receive", action.amount, 0, action.amount, updatedSender.name, "Completed", {
      counterpartyWalletId: updatedSender.walletId,
      note: action.note,
      channel: "Paymint transfer"
    });
    // Both accounts are updated in the same saved data object.
    senderRecord.date = referenceDate;
    recipientRecord.date = referenceDate;
    addTransactionToUser(updatedSender.id, senderRecord, updatedData);
    addTransactionToUser(updatedRecipient.id, recipientRecord, updatedData);
  }

  if (action.type === "cashin") {
    updatedSender.balance += action.amount;
    const transaction = createTransaction("Cash In", action.amount, 0, action.amount, action.channel, "Completed", { channel: action.channel });
    transaction.date = referenceDate;
    addTransactionToUser(updatedSender.id, transaction, updatedData);
  }

  if (action.type === "cashout") {
    updatedSender.balance -= action.amount + action.fee;
    const transaction = createTransaction("Cash Out", action.amount, action.fee, action.amount, action.channel, "Pending", { channel: action.channel });
    transaction.date = referenceDate;
    addTransactionToUser(updatedSender.id, transaction, updatedData);
  }

  const saved = saveData(updatedData);
  isProcessing = false;
  closeModal();

  if (saved) {
    renderApp();
    const successMessages = {
      send: "Transfer completed successfully.",
      cashin: "Cash in completed successfully.",
      cashout: "Cash-out request submitted. Status: Pending."
    };
    showToast(successMessages[action.type]);
    if (action.type === "send") {
      getElement("sendForm").reset();
      selectedRecipientId = null;
      getElement("recipientResult").classList.add("hidden");
    }
    if (action.type === "cashin") getElement("cashInForm").reset();
    if (action.type === "cashout") getElement("cashOutForm").reset();
    updateCashInPreview();
    updateCashOutPreview();
  }
}

function showReceipt(transaction) {
  const outgoing = transaction.type === "Send" || transaction.type === "Cash Out";
  const sign = outgoing ? "−" : "+";
  const dateText = new Intl.DateTimeFormat("en-PH", { dateStyle: "long", timeStyle: "short" }).format(new Date(transaction.date));
  const statusClass = transaction.status === "Pending" ? "pending" : "";
  const net = transaction.netAmount ?? transaction.amount;
  const totalDeduction = transaction.amount + transaction.fee;

  showModal(`
    <div class="receipt-mark">✓</div>
    <p class="modal-kicker">PAYMINT DIGITAL RECEIPT</p>
    <h2>Transaction details</h2>
    <div class="receipt-amount ${outgoing ? "negative" : "positive"}">${sign}${formatMoney(transaction.amount)}</div>
    <span class="receipt-status ${statusClass}">${escapeHTML(transaction.status)}</span>
    <div class="receipt-details">
      ${createReviewLine("Transaction type", transaction.type)}
      ${createReviewLine("Counterparty / channel", transaction.counterparty)}
      ${createReviewLine("Reference ID", transaction.ref)}
      ${createReviewLine("Date and time", dateText)}
      ${createReviewLine("Fee", formatMoney(transaction.fee))}
      ${createReviewLine("Net amount", formatMoney(net))}
      ${createReviewLine("Total wallet deduction", outgoing ? formatMoney(totalDeduction) : "—")}
      ${createReviewLine("Wallet ID", transaction.counterpartyWalletId || "Not applicable")}
      ${createReviewLine("Note", transaction.note || "—")}
    </div>
    <p class="receipt-note">This is an in-app transaction record. External bank or card payments are not connected.</p>
    <button class="button button-dark full-width" id="receiptDone" type="button">Done</button>
  `);
  getElement("receiptDone").addEventListener("click", closeModal);
}

function openTransactionReceipt(reference) {
  const user = getCurrentUser();
  if (!user) return;
  const transaction = user.transactions.find(function (item) { return item.ref === reference; });
  if (transaction) showReceipt(transaction);
}

async function copyPaymentDetails() {
  const user = getCurrentUser();
  if (!user) return;
  const details = "Paymint payment details\nName: " + user.name + "\nEmail: " + user.email + "\nWallet ID: " + user.walletId;

  try {
    await navigator.clipboard.writeText(details);
  } catch (error) {
    // Fallback for browsers that do not allow clipboard access from a local file.
    const temporaryInput = document.createElement("textarea");
    temporaryInput.value = details;
    document.body.appendChild(temporaryInput);
    temporaryInput.select();
    document.execCommand("copy");
    temporaryInput.remove();
  }
  getElement("copyMessage").textContent = "Payment details copied. You can now share them.";
  showToast("Paymint details copied.");
}

function setupEventListeners() {
  getElement("loginTab").addEventListener("click", function () { showAuthTab("login"); });
  getElement("registerTab").addEventListener("click", function () { showAuthTab("register"); });

  // Log in to an account saved in this browser.
  getElement("loginForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const loginValue = getElement("loginEmail").value.trim().toLowerCase();
    const password = getElement("loginPassword").value;
    const user = appData.users.find(function (person) {
      return person.email.toLowerCase() === loginValue || person.walletId.toLowerCase() === loginValue;
    });

    if (!user) {
      getElement("loginError").textContent = "We couldn't find that account. Check your details or create an account.";
      return;
    }

    try {
      const enteredHash = await hashSecret(password, user.salt);
      if (enteredHash !== user.passwordHash) {
        getElement("loginError").textContent = "Incorrect password. Please try again.";
        return;
      }
      currentUserId = user.id;
      getElement("loginForm").reset();
      getElement("loginError").textContent = "";
      showAppScreen();
    } catch (error) {
      getElement("loginError").textContent = error.message;
    }
  });

  // Create a new Paymint account.
  getElement("registerForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const name = getElement("registerName").value.trim();
    const email = getElement("registerEmail").value.trim().toLowerCase();
    const password = getElement("registerPassword").value;
    const pin = getElement("registerPin").value.trim();
    const errorBox = getElement("registerError");

    if (name.length < 2) {
      errorBox.textContent = "Please enter your full name.";
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errorBox.textContent = "Enter a valid email address.";
      return;
    }
    if (appData.users.some(function (user) { return user.email.toLowerCase() === email; })) {
      errorBox.textContent = "An account with this email already exists.";
      return;
    }
    if (password.length < 8) {
      errorBox.textContent = "Your password must have at least 8 characters.";
      return;
    }
    if (!/^\d{4,6}$/.test(pin)) {
      errorBox.textContent = "Your transaction PIN must contain 4 to 6 digits.";
      return;
    }

    try {
      const salt = createSalt();
      const newUser = {
        id: makeId("user"),
        name: name,
        email: email,
        walletId: makeWalletId(),
        contact: "",
        balance: 0,
        status: "Unverified",
        salt: salt,
        passwordHash: await hashSecret(password, salt),
        pinHash: await hashSecret(pin, salt),
        transactions: []
      };
      const updatedData = JSON.parse(JSON.stringify(appData));
      updatedData.users.push(newUser);
      if (saveData(updatedData)) {
        currentUserId = newUser.id;
        getElement("registerForm").reset();
        errorBox.textContent = "";
        showAppScreen();
        showToast("Your Paymint wallet has been created.");
      }
    } catch (error) {
      errorBox.textContent = error.message;
    }
  });

  // Navigation buttons, including the quick-action cards.
  document.querySelectorAll("[data-page]").forEach(function (button) {
    button.addEventListener("click", function () {
      showPage(button.dataset.page);
    });
  });

  function logOut() {
    currentUserId = null;
    cardDetailsVisible = false;
    showAuthScreen();
    showAuthTab("login");
    showToast("You have logged out.");
  }
  getElement("logoutButton").addEventListener("click", logOut);
  getElement("profileLogoutButton").addEventListener("click", logOut);
  getElement("toggleCardDetails").addEventListener("click", function () {
    cardDetailsVisible = !cardDetailsVisible;
    renderVirtualCard(getCurrentUser());
  });

  getElement("recipientInput").addEventListener("input", showRecipientMatches);
  getElement("recipientResult").addEventListener("click", function (event) {
    const choice = event.target.closest("[data-recipient]");
    if (choice) selectRecipient(choice.dataset.recipient);
  });

  getElement("sendForm").addEventListener("submit", function (event) {
    event.preventDefault();
    getElement("sendError").textContent = "";
    const sender = getCurrentUser();
    const recipient = appData.users.find(function (user) { return user.id === selectedRecipientId; });
    const amount = toCentavos(getElement("sendAmount").value);
    const error = validateSend(amount, sender, recipient);
    if (error) {
      getElement("sendError").textContent = error;
      return;
    }
    showReview({ type: "send", amount: amount, recipientId: recipient.id, note: getElement("sendNote").value.trim() });
  });

  getElement("cashInAmount").addEventListener("input", updateCashInPreview);
  getElement("cashInForm").addEventListener("submit", function (event) {
    event.preventDefault();
    getElement("cashInError").textContent = "";
    const amount = toCentavos(getElement("cashInAmount").value);
    if (!isValidAmount(amount)) {
      getElement("cashInError").textContent = "Enter an amount from ₱0.01 to ₱50,000.00.";
      return;
    }
    showReview({ type: "cashin", amount: amount, channel: getElement("cashInChannel").value });
  });

  getElement("cashOutAmount").addEventListener("input", updateCashOutPreview);
  getElement("cashOutForm").addEventListener("submit", function (event) {
    event.preventDefault();
    getElement("cashOutError").textContent = "";
    const amount = toCentavos(getElement("cashOutAmount").value);
    const fee = calculateCashOutFee(amount);
    const user = getCurrentUser();
    if (!isValidAmount(amount)) {
      getElement("cashOutError").textContent = "Enter an amount from ₱0.01 to ₱50,000.00.";
      return;
    }
    if (user.balance < amount + fee) {
      getElement("cashOutError").textContent = "Your balance is not enough to cover the withdrawal and fee.";
      return;
    }
    showReview({ type: "cashout", amount: amount, fee: fee, channel: getElement("cashOutChannel").value });
  });

  getElement("copyWalletButton").addEventListener("click", copyPaymentDetails);
  getElement("transactionSearch").addEventListener("input", renderAllTransactions);
  getElement("typeFilter").addEventListener("change", renderAllTransactions);
  getElement("statusFilter").addEventListener("change", renderAllTransactions);
  getElement("transactionDate").addEventListener("change", renderAllTransactions);

  // Event delegation opens a receipt when a transaction row is clicked.
  document.addEventListener("click", function (event) {
    const row = event.target.closest("[data-receipt]");
    if (row) openTransactionReceipt(row.dataset.receipt);
  });

  getElement("profileForm").addEventListener("submit", function (event) {
    event.preventDefault();
    const name = getElement("profileName").value.trim();
    const contact = getElement("profileContact").value.trim();
    if (name.length < 2) {
      getElement("profileError").textContent = "Please enter a display name with at least 2 characters.";
      return;
    }

    const updatedData = JSON.parse(JSON.stringify(appData));
    const user = updatedData.users.find(function (person) { return person.id === currentUserId; });
    user.name = name;
    user.contact = contact;
    if (saveData(updatedData)) {
      getElement("profileError").textContent = "";
      renderApp();
      showToast("Profile details saved.");
    }
  });

  getElement("closeModalButton").addEventListener("click", closeModal);
  getElement("modalBackdrop").addEventListener("click", function (event) {
    if (event.target === getElement("modalBackdrop")) closeModal();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeModal();
  });
}

// Start the application after the browser loads the page.
async function startPaymint() {
  setupEventListeners();
  try {
    await loadData();
    showAuthScreen();
  } catch (error) {
    getElement("loginError").textContent = "Paymint could not start: " + error.message;
  }
}

startPaymint();
