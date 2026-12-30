/* =========================================================
   PACCO AUTOMATION - INVENTORY MANAGEMENT SYSTEM
   Django REST API Connected Frontend
   File: static/inventory/frontend-api-v2-fixed.js
========================================================= */

"use strict";

const API_BASE = "/api";

/* =========================================================
   1. GLOBAL DATA
========================================================= */

let machines = [];
let products = [];
let transactions = [];
let dashboard = {};

let selectedMachineId = null;

let inwardOutwardChart = null;
let stockStatusChart = null;
let machineStockChart = null;

let dashboardProductFilter = "all";
let dashboardTransactionFilter = "all";

let activityHistoryRequestNumber = 0;
let loginHistoryRequestNumber = 0;

let allActivityRecords = [];

let inventoryActivityDate = "";
let imageChangeActivityDate = "";
let websiteLoginDate = "";


/* =========================================================
   2. BASIC HELPERS
========================================================= */

function el(id) {
    return document.getElementById(id);
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[character]));
}

function money(value) {
    return Number(value || 0).toLocaleString("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2
    });
}

function emptyRow(message, columns) {
    return `
        <tr>
            <td colspan="${columns}" class="empty">
                ${escapeHTML(message)}
            </td>
        </tr>
    `;
}

function getCookie(name) {
    const cookies = document.cookie
        ? document.cookie.split(";")
        : [];

    for (const cookie of cookies) {
        const trimmed = cookie.trim();

        if (trimmed.startsWith(name + "=")) {
            return decodeURIComponent(
                trimmed.substring(name.length + 1)
            );
        }
    }

    return "";
}

function messageFrom(data) {
    if (!data) return "";

    if (typeof data === "string") {
        return data;
    }

    if (data.detail) return data.detail;
    if (data.message) return data.message;
    if (data.error) return data.error;

    if (typeof data === "object") {
        const firstKey = Object.keys(data)[0];

        if (firstKey) {
            const value = data[firstKey];

            if (Array.isArray(value)) {
                return `${firstKey}: ${value.join(", ")}`;
            }

            if (typeof value === "object" && value !== null) {
                return `${firstKey}: ${JSON.stringify(value)}`;
            }

            return `${firstKey}: ${value}`;
        }
    }

    return "";
}


/* =========================================================
   3. NOTIFICATION
========================================================= */

function showMessage(message, type = "success") {
    let notification = el("systemNotification");

    if (!notification) {
        notification = document.createElement("div");
        notification.id = "systemNotification";

        Object.assign(notification.style, {
            position: "fixed",
            top: "20px",
            right: "20px",
            zIndex: "99999",
            maxWidth: "350px",
            padding: "14px 18px",
            borderRadius: "8px",
            color: "white",
            fontWeight: "bold",
            boxShadow: "0 4px 15px #00000025"
        });

        document.body.appendChild(notification);
    }

    notification.textContent = message;

    notification.style.background =
        type === "error" ? "#dc2626" :
        type === "warning" ? "#d97706" :
        "#16a34a";

    notification.style.display = "block";

    clearTimeout(notification.hideTimer);

    notification.hideTimer = setTimeout(() => {
        notification.style.display = "none";
    }, 3500);
}


/* =========================================================
   4. DJANGO API CONNECTION
========================================================= */

function getAPIURL(endpoint) {
    if (/^https?:\/\//i.test(endpoint)) {
        return endpoint;
    }

    if (
        endpoint.startsWith("/api/") ||
        endpoint === "/api"
    ) {
        return endpoint;
    }

    if (endpoint.startsWith("?")) {
        return `${API_BASE}/${endpoint}`;
    }

    if (endpoint.startsWith("/")) {
        return `${API_BASE}${endpoint}`;
    }

    return `${API_BASE}/${endpoint}`;
}

async function api(endpoint, options = {}) {
    const url = getAPIURL(endpoint);

    const requestOptions = {
        method: options.method || "GET",
        credentials: "same-origin",
        headers: {
            ...(options.headers || {})
        }
    };

    const body = options.body;

    if (body instanceof FormData) {
        requestOptions.body = body;

    } else if (body !== undefined && body !== null) {
        requestOptions.headers["Content-Type"] =
            "application/json";

        requestOptions.body = JSON.stringify(body);
    }

    const method = requestOptions.method.toUpperCase();

    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
        const csrfToken = getCookie("csrftoken");

        if (csrfToken) {
            requestOptions.headers["X-CSRFToken"] = csrfToken;
        }
    }

    let response;

    try {
        response = await fetch(url, requestOptions);

    } catch (error) {
        throw new Error(
            "Cannot connect to Django. Check whether the server is running."
        );
    }

    const responseText = await response.text();

    let responseData = null;

    if (responseText) {
        try {
            responseData = JSON.parse(responseText);
        } catch {
            responseData = responseText;
        }
    }

    if (!response.ok) {
        console.error("Django API error:", {
            url,
            method,
            status: response.status,
            response: responseData
        });

        if (
            response.status === 401 ||
            response.status === 403
        ) {
            throw new Error(
                "You are not authorised to perform this action. Check your login and permissions."
            );
        }

        throw new Error(
            messageFrom(responseData) ||
            `Request failed with status ${response.status}.`
        );
    }

    return responseData;
}


/* =========================================================
   5. API LISTS AND PAGINATION
========================================================= */

function listFrom(data) {
    if (Array.isArray(data)) return data;

    if (data && Array.isArray(data.results)) {
        return data.results;
    }

    if (data && Array.isArray(data.data)) {
        return data.data;
    }

    return [];
}

async function fetchAllRecords(endpoint) {
    let nextURL = endpoint;

    const allRecords = [];
    const visited = new Set();

    while (nextURL) {
        const normalizedURL = getAPIURL(nextURL);

        if (visited.has(normalizedURL)) {
            console.warn(
                "Repeated pagination URL:",
                normalizedURL
            );
            break;
        }

        visited.add(normalizedURL);

        const response = await api(nextURL);

        if (Array.isArray(response)) {
            allRecords.push(...response);
            break;
        }

        allRecords.push(...listFrom(response));

        nextURL = response?.next || null;

        if (visited.size >= 100) {
            console.warn("Pagination safety limit reached.");
            break;
        }
    }

    return allRecords;
}


/* =========================================================
   6. DATA HELPERS
========================================================= */

function getMachineId(product) {
    if (!product) return "";

    if (
        product.machine_id !== undefined &&
        product.machine_id !== null
    ) {
        return String(product.machine_id);
    }

    if (
        product.machine &&
        typeof product.machine === "object"
    ) {
        return String(product.machine.id ?? "");
    }

    if (
        product.machine !== undefined &&
        product.machine !== null
    ) {
        return String(product.machine);
    }

    return "";
}

function getMachineName(machineId) {
    const machine = machines.find(item =>
        String(item.id) === String(machineId)
    );

    return machine ? machine.name : "Unknown Machine";
}

function getProductMachineName(product) {
    if (!product) {
        return "Unknown Machine";
    }

    if (
        product.machine &&
        typeof product.machine === "object"
    ) {
        return (
            product.machine.name ||
            product.machine.code ||
            "Unknown Machine"
        );
    }

    if (product.machine_name) {
        return product.machine_name;
    }

    const machineId = getMachineId(product);

    return machineId
        ? getMachineName(machineId)
        : "Unknown Machine";
}

function getTransactionProductName(transaction) {
    if (
        transaction.product &&
        typeof transaction.product === "object"
    ) {
        return (
            transaction.product.name ||
            transaction.product.product_name ||
            "Unknown Product"
        );
    }

    if (transaction.product_name) {
        return transaction.product_name;
    }

    const productId =
        transaction.product_id ??
        transaction.product;

    const product = products.find(item =>
        String(item.id) === String(productId)
    );

    return product ? product.name : "Unknown Product";
}

function getTransactionMachineName(transaction) {
    if (!transaction) return "Unknown Machine";

    if (
        typeof transaction.machine === "string" &&
        transaction.machine.trim()
    ) {
        return transaction.machine.trim();
    }

    if (
        transaction.machine &&
        typeof transaction.machine === "object"
    ) {
        return (
            transaction.machine.name ||
            transaction.machine.code ||
            "Unknown Machine"
        );
    }

    if (transaction.machine_name) {
        return transaction.machine_name;
    }

    if (
        transaction.machine_id !== undefined &&
        transaction.machine_id !== null
    ) {
        return getMachineName(transaction.machine_id);
    }

    return "Unknown Machine";
}

function getTransactionType(transaction) {
    return String(
        transaction.transaction_type ||
        transaction.type ||
        transaction.transaction ||
        ""
    ).toLowerCase().trim();
}

function isOutwardTransaction(transaction) {
    return [
        "outward",
        "out",
        "stock_out"
    ].includes(getTransactionType(transaction));
}

function isInwardTransaction(transaction) {
    return [
        "inward",
        "in",
        "stock_in"
    ].includes(getTransactionType(transaction));
}

function getTransactionQuantity(transaction) {
    return Number(
        transaction.quantity ??
        transaction.qty ??
        0
    );
}

function getTransactionDate(transaction) {
    const value =
        transaction.created_at ||
        transaction.date ||
        transaction.transaction_date ||
        transaction.timestamp;

    if (!value) return "-";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return String(value);
    }

    return date.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata"
    });
}


/* =========================================================
   7. IMAGE HELPERS
========================================================= */

function getImageURL(image) {
    if (!image) return "";

    if (typeof image === "object") {
        image = image.url || image.image || "";
    }

    if (!image) return "";

    const imageString = String(image);

    if (
        imageString.startsWith("http://") ||
        imageString.startsWith("https://") ||
        imageString.startsWith("data:")
    ) {
        return imageString;
    }

    if (imageString.startsWith("/")) {
        return imageString;
    }

    if (imageString.startsWith("media/")) {
        return `/${imageString}`;
    }

    if (
        imageString.startsWith("products/") ||
        imageString.startsWith("machines/")
    ) {
        return `/media/${imageString}`;
    }

    return `/${imageString}`;
}

function getProductImage(product) {
    return getImageURL(
        product.image || product.image_url
    );
}

function getMachineImage(machine) {
    return getImageURL(
        machine.image || machine.image_url
    );
}

function imageFallback(img, icon) {
    const placeholder = document.createElement("span");
    placeholder.className = "image-placeholder";
    placeholder.textContent = icon;
    img.replaceWith(placeholder);
}

function openProductDetail(productId) {
    const product = products.find(item => String(item.id) === String(productId));

    if (!product) return;

    const image = el("productDetailImage");
    image.hidden = false;
    image.onerror = () => { image.hidden = true; };
    image.src = getProductImage(product);
    image.alt = product.name;
    el("productDetailTitle").textContent = `${product.name} (${product.sku})`;
    el("productDetailInfo").textContent = [
        product.specification,
        `Quantity: ${product.quantity ?? "Unconfirmed"}`
    ].filter(Boolean).join(" | ");
    el("productDetail").showModal();
}

function validImageFile(file) {
    if (!file) return true;

    if (!file.type.startsWith("image/")) {
        showMessage(
            "Please select a valid image file.",
            "error"
        );
        return false;
    }

    if (file.size > 5 * 1024 * 1024) {
        showMessage(
            "Image size must be less than 5 MB.",
            "error"
        );
        return false;
    }

    return true;
}


/* =========================================================
   8. LOAD ALL DATA FROM DJANGO
========================================================= */

async function refreshData() {
    try {
        const [
            machineData,
            productData,
            transactionData,
            dashboardData
        ] = await Promise.all([
            fetchAllRecords("/machines/"),
            fetchAllRecords("/products/"),
            fetchAllRecords("/transactions/"),
            api("/dashboard/")
        ]);

        machines = machineData;
        products = productData;
        transactions = transactionData;
        dashboard = dashboardData || {};

        console.log("PACCO data loaded:", {
            machines: machines.length,
            products: products.length,
            transactions: transactions.length,
            dashboard
        });

        renderAll();

        if (
            el("activityHistory")?.classList.contains("active")
        ) {
            await loadActivityHistory();
        }

    } catch (error) {
        console.error("PACCO data loading error:", error);
        showMessage(error.message, "error");
    }
}


/* =========================================================
   9. PAGE NAVIGATION
========================================================= */

function showPage(pageId, button) {
    document.querySelectorAll(".page").forEach(page => {
        page.classList.remove("active");
    });

    document.querySelectorAll(".nav-btn").forEach(navButton => {
        navButton.classList.remove("active");
    });

    const page = el(pageId);

    if (!page) return;

    page.classList.add("active");

    if (button) {
        button.classList.add("active");

    } else {
        const navButton = [
            ...document.querySelectorAll(".nav-btn")
        ].find(item =>
            (item.getAttribute("onclick") || "").includes(pageId)
        );

        if (navButton) {
            navButton.classList.add("active");
        }
    }

    if (pageId === "stock") {
        if (button) {
            dashboardProductFilter = "all";
        }

        backToMachines();
    }

    if (pageId === "transactions") {
        if (button) {
            dashboardTransactionFilter = "all";
        }

        renderTransactionOptions();
        renderTransactions();
    }

    if (pageId === "dashboard") {
        renderDashboard();
    }

    if (pageId === "activityHistory") {
        loadActivityHistory();
    }
}


/* =========================================================
   10. DASHBOARD CARD ACTIONS
========================================================= */

function openDashboardMachines() {
    dashboardProductFilter = "all";

    showPage("stock");

    backToMachines();

    el("machineView")?.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

function openDashboardProducts(filter = "all") {
    const allowedFilters = [
        "all",
        "available",
        "low"
    ];

    if (!allowedFilters.includes(filter)) {
        filter = "all";
    }

    dashboardProductFilter = filter;

    showPage("stock");

    selectedMachineId = "all";

    if (el("selectedMachineImage")) {
        el("selectedMachineImage").hidden = true;
    }

    if (el("machineView")) {
        el("machineView").hidden = true;
    }

    if (el("partsView")) {
        el("partsView").hidden = false;
    }

    const titles = {
        all: "All Spare Parts",
        available: "Available Stock",
        low: "Low Stock Products"
    };

    const descriptions = {
        all: "Showing all spare parts from every machine.",
        available: "Showing spare parts that currently have available stock.",
        low: "Showing spare parts that have reached their minimum stock level."
    };

    if (el("selectedMachineTitle")) {
        el("selectedMachineTitle").textContent =
            titles[filter];
    }

    if (el("selectedMachineDescription")) {
        el("selectedMachineDescription").textContent =
            descriptions[filter];
    }

    if (el("partsListTitle")) {
        el("partsListTitle").textContent =
            "📦 " + titles[filter];
    }

    if (el("productSearch")) {
        el("productSearch").value = "";
    }

    const addButton = document.querySelector(
        "#partsView .parts-heading-row > button"
    );

    if (addButton) {
        addButton.disabled = true;
        addButton.title =
            "Open a machine first to add a new spare part.";
    }

    closeSparePartForm();

    renderProducts();

    el("partsView")?.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

function openDashboardTransactions(filter = "all") {
    dashboardTransactionFilter = filter;

    showPage("transactions");

    renderTransactions();

    el("transactionTable")?.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}


/* =========================================================
   11. ADD / EDIT MACHINE FORM
========================================================= */

function openNewMachineForm() {
    const form = el("addMachineForm");

    if (!form) return;

    form.reset();

    if (el("editingMachineId")) {
        el("editingMachineId").value = "";
    }

    if (el("machineFormTitle")) {
        el("machineFormTitle").textContent =
            "➕ Add New Machine";
    }

    if (el("machineSaveButton")) {
        el("machineSaveButton").textContent =
            "💾 Save Machine";
    }

    if (el("machineCurrentImageArea")) {
        el("machineCurrentImageArea").hidden = true;
    }

    if (el("removeMachineImage")) {
        el("removeMachineImage").checked = false;
    }

    const panel = el("addMachinePanel");

    if (panel) {
        panel.hidden = false;

        panel.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    el("newMachineName")?.focus();
}

function toggleAddMachineForm() {
    const panel = el("addMachinePanel");

    if (!panel) return;

    if (panel.hidden) {
        openNewMachineForm();
    } else {
        closeAddMachineForm();
    }
}

function closeAddMachineForm() {
    if (el("addMachinePanel")) {
        el("addMachinePanel").hidden = true;
    }

    el("addMachineForm")?.reset();

    if (el("editingMachineId")) {
        el("editingMachineId").value = "";
    }

    if (el("machineCurrentImageArea")) {
        el("machineCurrentImageArea").hidden = true;
    }
}


/* =========================================================
   12. EDIT MACHINE
========================================================= */

function editMachine(machineId) {
    const machine = machines.find(item =>
        String(item.id) === String(machineId)
    );

    if (!machine) {
        showMessage("Machine not found.", "error");
        return;
    }

    const panel = el("addMachinePanel");

    if (!panel) return;

    el("editingMachineId").value = machine.id;

    el("newMachineName").value =
        machine.name || "";

    el("newMachineDescription").value =
        machine.description || "";

    if (el("newMachineImage")) {
        el("newMachineImage").value = "";
    }

    if (el("removeMachineImage")) {
        el("removeMachineImage").checked = false;
    }

    const imageURL = getMachineImage(machine);

    if (imageURL) {
        el("machineCurrentImage").src = imageURL;
        el("machineCurrentImageArea").hidden = false;

    } else {
        el("machineCurrentImageArea").hidden = true;
    }

    if (el("machineFormTitle")) {
        el("machineFormTitle").textContent =
            "✏️ Edit Machine";
    }

    if (el("machineSaveButton")) {
        el("machineSaveButton").textContent =
            "💾 Update Machine";
    }

    panel.hidden = false;

    panel.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

    el("newMachineName")?.focus();
}


/* =========================================================
   13. SAVE MACHINE
========================================================= */

async function saveMachine(event) {
    event.preventDefault();

    const editingId =
        el("editingMachineId")?.value || "";

    const name =
        el("newMachineName")?.value.trim() || "";

    const description =
        el("newMachineDescription")?.value.trim() || "";

    const imageFile =
        el("newMachineImage")?.files?.[0] || null;

    const removeImage =
        el("removeMachineImage")?.checked || false;

    if (!name || !description) {
        showMessage(
            "Enter the machine name and description.",
            "error"
        );
        return;
    }

    if (imageFile && !validImageFile(imageFile)) {
        return;
    }

    const duplicate = machines.some(machine =>
        machine.name?.toLowerCase() === name.toLowerCase() &&
        String(machine.id) !== String(editingId)
    );

    if (duplicate) {
        showMessage(
            "A machine with this name already exists.",
            "error"
        );
        return;
    }

    const button = el("machineSaveButton");

    if (button) {
        button.disabled = true;
        button.textContent = "Saving...";
    }

    try {
        let body;
        let endpoint;
        let method;

        if (editingId) {
            endpoint = `/machines/${editingId}/`;
            method = "PATCH";

            if (imageFile) {
                body = new FormData();

                body.append("name", name);
                body.append("description", description);
                body.append("image", imageFile);

            } else if (removeImage) {
                body = {
                    name,
                    description,
                    image: null
                };

            } else {
                body = {
                    name,
                    description
                };
            }

        } else {
            const code = name.toUpperCase()
                .replace(/[^A-Z0-9]+/g, "-")
                .replace(/^-|-$/g, "")
                .slice(0, 50) +
                "-" +
                Date.now().toString().slice(-8);

            endpoint = "/machines/";
            method = "POST";

            if (imageFile) {
                body = new FormData();

                body.append("code", code);
                body.append("name", name);
                body.append("description", description);
                body.append("image", imageFile);

            } else {
                body = {
                    code,
                    name,
                    description
                };
            }
        }

        await api(endpoint, {
            method,
            body
        });

        closeAddMachineForm();

        await refreshData();

        showMessage(
            editingId
                ? "Machine updated successfully."
                : "Machine added successfully."
        );

    } catch (error) {
        console.error("Machine save error:", error);
        showMessage(error.message, "error");

    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = editingId
                ? "💾 Update Machine"
                : "💾 Save Machine";
        }
    }
}


/* =========================================================
   14. REMOVE MACHINE IMAGE
========================================================= */

async function removeMachineImage(machineId) {
    const machine = machines.find(item =>
        String(item.id) === String(machineId)
    );

    if (!machine) return;

    if (!getMachineImage(machine)) {
        showMessage(
            "This machine does not have an image.",
            "warning"
        );
        return;
    }

    const confirmed = confirm(
        `Remove the image of ${machine.name}? The machine and its spare parts will remain unchanged.`
    );

    if (!confirmed) return;

    try {
        await api(`/machines/${machine.id}/`, {
            method: "PATCH",
            body: {
                image: null
            }
        });

        await refreshData();

        showMessage(
            "Machine image removed successfully."
        );

    } catch (error) {
        console.error("Image removal error:", error);
        showMessage(error.message, "error");
    }
}


/* =========================================================
   15. DELETE MACHINE
========================================================= */

async function deleteMachine(machineId) {
    const machine = machines.find(item =>
        String(item.id) === String(machineId)
    );

    if (!machine) return;

    const machineProducts = products.filter(product =>
        getMachineId(product) === String(machineId)
    );

    if (machineProducts.length > 0) {
        showMessage(
            `This machine has ${machineProducts.length} spare parts. Remove or reassign those products before deleting the machine.`,
            "warning"
        );
        return;
    }

    const confirmed = confirm(
        `Delete ${machine.name}? This cannot be undone.`
    );

    if (!confirmed) return;

    try {
        await api(`/machines/${machine.id}/`, {
            method: "DELETE"
        });

        await refreshData();

        showMessage("Machine deleted successfully.");

    } catch (error) {
        showMessage(error.message, "error");
    }
}


/* =========================================================
   16. DISPLAY MACHINES
========================================================= */

function renderMachines() {
    const grid = el("machineGrid");

    if (!grid) return;

    if (!machines.length) {
        grid.innerHTML = `
            <div class="empty">
                No machines have been added.
            </div>
        `;
        return;
    }

    grid.innerHTML = machines.map(machine => {
        const machineProducts = products.filter(product =>
            getMachineId(product) === String(machine.id)
        );

        const quantity = machineProducts.reduce(
            (total, product) => {
                return total + (
                    product.quantity == null
                        ? 0
                        : Number(product.quantity)
                );
            },
            0
        );

        const imageURL = getMachineImage(machine);

        const imageHTML = imageURL
            ? `
                <div class="machine-icon">
                    <img
                        src="${escapeHTML(imageURL)}"
                        alt="${escapeHTML(machine.name)}"
                        loading="lazy"
                        onerror="imageFallback(this, '⚙️')"
                    >
                </div>
            `
            : `
                <div class="machine-icon">
                    ⚙️
                </div>
            `;

        return `
            <div class="machine-card">

                <div class="machine-card-top">

                    ${imageHTML}

                    <h3>${escapeHTML(machine.name)}</h3>

                    <p>
                        Machine Code:
                        ${escapeHTML(machine.code || "-")}
                    </p>

                </div>

                <div class="machine-card-body">

                    <p>
                        ${escapeHTML(machine.description || "")}
                    </p>

                    <div class="machine-count">
                        <span>Spare Parts</span>
                        <strong>${machineProducts.length}</strong>
                    </div>

                    <div class="machine-count">
                        <span>Available Quantity</span>
                        <strong>${quantity}</strong>
                    </div>

                    <div class="machine-actions">

                        <button
                            class="btn"
                            type="button"
                            onclick="openMachine(${Number(machine.id)})"
                        >
                            View Spare Parts
                        </button>

                        <button
                            class="btn btn-edit"
                            type="button"
                            onclick="editMachine(${Number(machine.id)})"
                        >
                            ✏️ Edit Machine
                        </button>

                        ${
                            imageURL
                                ? `
                                    <button
                                        class="btn btn-gray image-admin"
                                        type="button"
                                        onclick="removeMachineImage(${Number(machine.id)})"
                                    >
                                        🖼 Remove Image
                                    </button>
                                `
                                : ""
                        }

                        <button
                            class="btn btn-machine-delete"
                            type="button"
                            onclick="deleteMachine(${Number(machine.id)})"
                        >
                            🗑 Delete Machine
                        </button>

                    </div>
                </div>
            </div>
        `;
    }).join("");
}


/* =========================================================
   17. STOCK PAGE NAVIGATION
========================================================= */

function setSparePartAddButton(enabled) {
    const addButton = document.querySelector(
        "#partsView .parts-heading-row > button"
    );

    if (!addButton) return;

    addButton.disabled = !enabled;

    addButton.title = enabled
        ? ""
        : "Open a machine first to add a new spare part.";
}

function openMachine(machineId) {
    const machine = machines.find(item =>
        String(item.id) === String(machineId)
    );

    if (!machine) {
        showMessage("Machine not found.", "error");
        return;
    }

    selectedMachineId = machine.id;

    closeAddMachineForm();
    closeSparePartForm();

    if (el("machineView")) {
        el("machineView").hidden = true;
    }

    if (el("partsView")) {
        el("partsView").hidden = false;
    }

    setSparePartAddButton(true);

    if (el("selectedMachineTitle")) {
        el("selectedMachineTitle").textContent =
            machine.name + " - Spare Parts";
    }

    if (el("selectedMachineDescription")) {
        el("selectedMachineDescription").textContent =
            machine.description || "";
    }

    if (el("partsListTitle")) {
        el("partsListTitle").textContent =
            "📦 " + machine.name + " Spare Parts";
    }

    if (el("productSearch")) {
        el("productSearch").value = "";
    }

    dashboardProductFilter = "all";

    const machineImage = el("selectedMachineImage");

    if (machineImage) {
        const imageURL = getMachineImage(machine);
        machineImage.hidden = !imageURL;
        machineImage.onerror = () => { machineImage.hidden = true; };
        if (imageURL) machineImage.src = imageURL;
        machineImage.alt = machine.name;
    }

    renderProducts();
}

function backToMachines() {
    closeAddMachineForm();
    closeSparePartForm();

    selectedMachineId = null;

    if (el("machineView")) {
        el("machineView").hidden = false;
    }

    if (el("partsView")) {
        el("partsView").hidden = true;
    }

    setSparePartAddButton(true);

    renderMachines();
}


/* =========================================================
   18. ADD / EDIT SPARE PART FORM
========================================================= */

function toggleAddSparePartForm() {
    const panel = el("sparePartFormPanel");

    if (!panel) return;

    if (panel.hidden) {
        openNewSparePartForm();
    } else {
        closeSparePartForm();
    }
}

function openNewSparePartForm() {
    el("removeSparePartImageOption").hidden = true;
    el("removeSparePartImage").checked = false;

    const form = el("sparePartForm");

    if (!form) return;

    if (
        selectedMachineId === null ||
        selectedMachineId === "all"
    ) {
        showMessage(
            "Select a machine before adding a new spare part.",
            "warning"
        );
        return;
    }

    form.reset();

    if (el("editingProductId")) {
        el("editingProductId").value = "";
    }

    if (el("sparePartFormTitle")) {
        el("sparePartFormTitle").textContent =
            "➕ Add New Spare Part";
    }

    if (el("saveSparePartButton")) {
        el("saveSparePartButton").textContent =
            "💾 Save Spare Part";
    }

    if (el("sparePartQuantity")) {
        el("sparePartQuantity").required = true;
    }

    if (el("sparePartFormPanel")) {
        el("sparePartFormPanel").hidden = false;

        el("sparePartFormPanel").scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    el("sparePartName")?.focus();
}

function closeSparePartForm() {
    if (el("sparePartFormPanel")) {
        el("sparePartFormPanel").hidden = true;
    }

    el("sparePartForm")?.reset();

    if (el("editingProductId")) {
        el("editingProductId").value = "";
    }
}


/* =========================================================
   19. EDIT SPARE PART
========================================================= */

function editSparePart(productId) {
    const product = products.find(item =>
        String(item.id) === String(productId)
    );

    if (!product) {
        showMessage("Spare part not found.", "error");
        return;
    }

    el("editingProductId").value = product.id;

    el("sparePartName").value =
        product.name || "";

    el("sparePartSKU").value =
        product.sku || "";

    el("sparePartSpecification").value =
        product.specification || "";

    el("sparePartRack").value =
        product.rack_number || "";

    el("sparePartShelf").value =
        product.shelf_number || "";

    el("sparePartBin").value =
        product.bin_location || "";

    el("sparePartPrice").value =
        product.price ?? 0;

    el("sparePartQuantity").value =
        product.quantity ?? "";

    el("sparePartMinimum").value =
        product.minimum ?? "";

    if (el("sparePartImage")) {
        el("sparePartImage").value = "";
    }

    el("removeSparePartImage").checked = false;
    el("removeSparePartImageOption").hidden = !product.image;

    if (el("sparePartQuantity")) {
        el("sparePartQuantity").required =
            product.quantity !== null;
    }

    if (el("sparePartFormTitle")) {
        el("sparePartFormTitle").textContent =
            "✏️ Edit Spare Part";
    }

    if (el("saveSparePartButton")) {
        el("saveSparePartButton").textContent =
            "💾 Update Spare Part";
    }

    if (el("sparePartFormPanel")) {
        el("sparePartFormPanel").hidden = false;

        el("sparePartFormPanel").scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }
}


/* =========================================================
   20. SAVE OR UPDATE SPARE PART
========================================================= */

async function saveSparePart(event) {
    event.preventDefault();

    const editingId =
        el("editingProductId")?.value || "";

    const existingProduct = editingId
        ? products.find(product =>
            String(product.id) === String(editingId)
        )
        : null;

    const targetMachineId =
        selectedMachineId === "all"
            ? (
                existingProduct
                    ? getMachineId(existingProduct)
                    : null
            )
            : selectedMachineId;

    if (!targetMachineId) {
        showMessage(
            "Select a machine before adding a new spare part.",
            "warning"
        );
        return;
    }

    const quantityText =
        el("sparePartQuantity")?.value.trim() || "";

    const minimumText =
        el("sparePartMinimum")?.value.trim() || "";

    const imageFile =
        el("sparePartImage")?.files?.[0] || null;

    if (imageFile && !validImageFile(imageFile)) {
        return;
    }

    const payload = {
        name: el("sparePartName").value.trim(),
        sku: el("sparePartSKU").value.trim(),
        machine_id: Number(targetMachineId),
        specification: el("sparePartSpecification").value.trim(),
        rack_number: el("sparePartRack").value.trim(),
        shelf_number: el("sparePartShelf").value.trim(),
        bin_location: el("sparePartBin").value.trim(),
        price: el("sparePartPrice").value || "0.00",

        quantity:
            quantityText === ""
                ? null
                : Number(quantityText),

        minimum:
            minimumText === ""
                ? null
                : Number(minimumText)
    };

    if (!payload.name || !payload.sku) {
        showMessage(
            "Product name and SKU are required.",
            "error"
        );
        return;
    }

    if (
        payload.quantity !== null &&
        (
            !Number.isInteger(payload.quantity) ||
            payload.quantity < 0
        )
    ) {
        showMessage(
            "Enter a valid quantity.",
            "error"
        );
        return;
    }

    if (
        payload.minimum !== null &&
        (
            !Number.isInteger(payload.minimum) ||
            payload.minimum < 0
        )
    ) {
        showMessage(
            "Enter a valid minimum stock level.",
            "error"
        );
        return;
    }

    const button = el("saveSparePartButton");

    if (button) {
        button.disabled = true;
        button.textContent = "Saving...";
    }

    const wasAllProductsView =
        selectedMachineId === "all";

    const currentFilter = dashboardProductFilter;
    const currentMachineId = selectedMachineId;

    try {
        const method = editingId ? "PATCH" : "POST";

        const endpoint = editingId
            ? `/products/${editingId}/`
            : "/products/";

        if (
            editingId &&
            !imageFile &&
            el("removeSparePartImage")?.checked
        ) {
            payload.image = null;
        }

        let body = payload;

        if (imageFile) {
            body = new FormData();

            Object.entries(payload).forEach(([key, value]) => {
                if (value === null) return;

                body.append(key, String(value));
            });

            body.append("image", imageFile);
        }

        await api(endpoint, {
            method,
            body
        });

        closeSparePartForm();

        await refreshData();

        if (wasAllProductsView) {
            openDashboardProducts(currentFilter);

        } else if (currentMachineId !== null) {
            openMachine(currentMachineId);
        }

        showMessage(
            editingId
                ? "Spare part updated successfully."
                : "Spare part added successfully."
        );

    } catch (error) {
        console.error("Spare part save error:", error);
        showMessage(error.message, "error");

    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = editingId
                ? "💾 Update Spare Part"
                : "💾 Save Spare Part";
        }
    }
}


/* =========================================================
   21. DELETE SPARE PART
========================================================= */

async function deleteSparePart(productId) {
    const product = products.find(item =>
        String(item.id) === String(productId)
    );

    if (!product) return;

    const confirmed = confirm(
        `Delete ${product.name} (${product.sku})?`
    );

    if (!confirmed) return;

    const wasAllProductsView =
        selectedMachineId === "all";

    const currentFilter = dashboardProductFilter;
    const currentMachineId = selectedMachineId;

    try {
        await api(`/products/${product.id}/`, {
            method: "DELETE"
        });

        await refreshData();

        if (wasAllProductsView) {
            openDashboardProducts(currentFilter);

        } else if (currentMachineId !== null) {
            openMachine(currentMachineId);
        }

        showMessage("Spare part deleted successfully.");

    } catch (error) {
        showMessage(error.message, "error");
    }
}


/* =========================================================
   22. PRODUCT STOCK STATUS
========================================================= */

function productStatus(product) {
    if (
        product.quantity === null ||
        product.quantity === undefined ||
        product.quantity === ""
    ) {
        return `
            <span class="status pending">
                Unconfirmed
            </span>
        `;
    }

    const quantity = Number(product.quantity);
    const minimum = Number(product.minimum || 0);

    if (quantity === 0) {
        return `
            <span class="status out">
                Out of Stock
            </span>
        `;
    }

    if (quantity <= minimum) {
        return `
            <span class="status low">
                Low Stock
            </span>
        `;
    }

    return `
        <span class="status normal">
            Available
        </span>
    `;
}


/* =========================================================
   23. GET PRODUCTS FOR CURRENT VIEW
========================================================= */

function getVisibleProducts() {
    let rows;

    if (selectedMachineId === "all") {
        rows = [...products];

    } else {
        rows = products.filter(product =>
            getMachineId(product) === String(selectedMachineId)
        );
    }

    if (dashboardProductFilter === "low") {
        rows = rows.filter(product =>
            product.quantity !== null &&
            product.quantity !== undefined &&
            Number(product.quantity) > 0 &&
            Number(product.quantity) <= Number(product.minimum || 0)
        );
    }

    if (dashboardProductFilter === "available") {
        rows = rows.filter(product =>
            product.quantity !== null &&
            product.quantity !== undefined &&
            Number(product.quantity) > Number(product.minimum || 0)
        );
    }

    const search = (
        el("productSearch")?.value || ""
    ).trim().toLowerCase();

    if (search) {
        rows = rows.filter(product => [
            product.name,
            product.sku,
            product.specification,
            product.rack_number,
            product.shelf_number,
            product.bin_location
        ].some(value =>
            String(value || "").toLowerCase().includes(search)
        ));
    }

    return rows;
}


/* =========================================================
   24. DISPLAY SPARE PARTS
========================================================= */

function renderProducts() {
    const tbody = el("productTable");

    if (!tbody) return;

    const rows = getVisibleProducts();

    if (!rows.length) {
        let emptyMessage = "No spare parts found.";

        if (dashboardProductFilter === "low") {
            emptyMessage =
                "No low-stock spare parts found. All products are above their minimum stock level.";

        } else if (dashboardProductFilter === "available") {
            emptyMessage = "No available spare parts found.";

        } else if (selectedMachineId === "all") {
            emptyMessage = "No spare parts are available.";

        } else {
            emptyMessage = "No spare parts found for this machine.";
        }

        tbody.innerHTML = emptyRow(emptyMessage, 12);
        return;
    }

    tbody.innerHTML = rows.map((product, index) => {
        const imageURL = getProductImage(product);

        return `
            <tr>

                <td>${index + 1}</td>

                <td>
                    ${
                        imageURL
                            ? `
                                <img
                                    class="product-image"
                                    src="${escapeHTML(imageURL)}"
                                    alt="${escapeHTML(product.name)}"
                                    loading="lazy"
                                    onerror="imageFallback(this, '📦')"
                                    onclick="openProductDetail(${Number(product.id)})"
                                >
                            `
                            : `
                                <span class="image-placeholder">
                                    📦
                                </span>
                            `
                    }
                </td>

                <td>${escapeHTML(product.name)}</td>
                <td>${escapeHTML(product.sku)}</td>

                <td>
                    ${escapeHTML(product.specification || "-")}
                </td>

                <td>${escapeHTML(product.rack_number || "-")}</td>
                <td>${escapeHTML(product.shelf_number || "-")}</td>
                <td>${escapeHTML(product.bin_location || "-")}</td>

                <td>${money(product.price)}</td>

                <td>
                    ${
                        product.quantity == null
                            ? "Unconfirmed"
                            : Number(product.quantity)
                    }
                </td>

                <td>${productStatus(product)}</td>

                <td class="action-cell">

                    <button
                        class="btn btn-edit"
                        type="button"
                        onclick="editSparePart(${Number(product.id)})"
                    >
                        Edit
                    </button>

                    <button
                        class="btn btn-delete"
                        type="button"
                        onclick="deleteSparePart(${Number(product.id)})"
                    >
                        Delete
                    </button>

                </td>

            </tr>
        `;
    }).join("");
}


/* =========================================================
   25. PRODUCT SEARCH
========================================================= */

function searchProducts() {
    renderProducts();
}


/* =========================================================
   26. EXPORT PRODUCTS TO CSV
========================================================= */

function exportProductsCSV() {
    const rows = getVisibleProducts();

    if (!rows.length) {
        showMessage(
            "There are no products to export.",
            "error"
        );
        return;
    }

    const columns = [
        "Name",
        "SKU",
        "Machine",
        "Specification",
        "Rack",
        "Shelf",
        "Bin",
        "Price",
        "Quantity",
        "Minimum"
    ];

    const values = rows.map(product => [
        product.name,
        product.sku,
        getProductMachineName(product),
        product.specification,
        product.rack_number,
        product.shelf_number,
        product.bin_location,
        product.price,
        product.quantity,
        product.minimum
    ]);

    const csvCell = value =>
        `"${String(value ?? "").replace(/"/g, '""')}"`;

    const csv = [columns, ...values]
        .map(row => row.map(csvCell).join(","))
        .join("\r\n");

    const blob = new Blob(
        ["\uFEFF" + csv],
        {
            type: "text/csv;charset=utf-8;"
        }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "PACCO_Spare_Parts.csv";

    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);

    showMessage("CSV file exported successfully.");
}


/* =========================================================
   27. TRANSACTION DROPDOWNS
========================================================= */

function renderTransactionOptions() {
    const machineSelect = el("transactionMachine");
    const productSelect = el("transactionProduct");

    if (!machineSelect || !productSelect) return;

    const previousMachine = machineSelect.value;
    const previousProduct = productSelect.value;

    machineSelect.innerHTML = `
        <option value="">Select Machine</option>

        ${machines.map(machine => `
            <option value="${Number(machine.id)}">
                ${escapeHTML(machine.name)}
            </option>
        `).join("")}
    `;

    if (machines.some(machine =>
        String(machine.id) === previousMachine
    )) {
        machineSelect.value = previousMachine;
    }

    updateTransactionProducts(previousProduct);
}

function updateTransactionProducts(previousProduct = "") {
    const machineSelect = el("transactionMachine");
    const productSelect = el("transactionProduct");

    if (!machineSelect || !productSelect) return;

    const machineId = machineSelect.value;

    const machineProducts = products.filter(product =>
        getMachineId(product) === String(machineId)
    );

    productSelect.innerHTML = `
        <option value="">Select Spare Part</option>

        ${machineProducts.map(product => `
            <option value="${Number(product.id)}">
                ${escapeHTML(product.name)}
                (${escapeHTML(product.sku)})
            </option>
        `).join("")}
    `;

    if (machineProducts.some(product =>
        String(product.id) === previousProduct
    )) {
        productSelect.value = previousProduct;
    }
}


/* =========================================================
   28. SAVE STOCK TRANSACTION
========================================================= */

async function saveTransaction(event) {
    event.preventDefault();

    const machineId = el("transactionMachine")?.value;
    const productId = el("transactionProduct")?.value;
    const type = el("transactionType")?.value;

    const quantity = Number(
        el("transactionQuantity")?.value
    );

    if (!machineId || !productId || !type) {
        showMessage(
            "Please select a machine, spare part and transaction type.",
            "error"
        );
        return;
    }

    if (!Number.isInteger(quantity) || quantity <= 0) {
        showMessage(
            "Enter a valid transaction quantity.",
            "error"
        );
        return;
    }

    const selectedProduct = products.find(product =>
        String(product.id) === String(productId)
    );

    if (!selectedProduct) {
        showMessage(
            "Selected spare part was not found.",
            "error"
        );
        return;
    }

    if (
        isOutwardTransaction({
            transaction_type: type
        }) &&
        selectedProduct.quantity !== null &&
        selectedProduct.quantity !== undefined &&
        Number(selectedProduct.quantity) < quantity
    ) {
        showMessage(
            "Insufficient stock for this outward transaction.",
            "error"
        );
        return;
    }

    try {
        await api("/transactions/record/", {
            method: "POST",
            body: {
                machine_id: Number(machineId),
                product_id: Number(productId),
                type: type,
                quantity
            }
        });

        el("transactionForm")?.reset();

        dashboardTransactionFilter = "all";

        await refreshData();

        renderTransactionOptions();
        renderTransactions();

        showMessage(
            "Stock transaction recorded successfully."
        );

    } catch (error) {
        console.error("Transaction error:", error);
        showMessage(error.message, "error");
    }
}


/* =========================================================
   29. DISPLAY TRANSACTION HISTORY
========================================================= */

function renderTransactions() {
    const tbody = el("transactionTable");

    if (!tbody) return;

    let filteredTransactions = [...transactions];

    if (dashboardTransactionFilter === "inward") {
        filteredTransactions = filteredTransactions.filter(
            isInwardTransaction
        );
    }

    if (dashboardTransactionFilter === "outward") {
        filteredTransactions = filteredTransactions.filter(
            isOutwardTransaction
        );
    }

    if (!filteredTransactions.length) {
        tbody.innerHTML = emptyRow(
            "No transactions available for this selection.",
            5
        );
        return;
    }

    const sortedTransactions = filteredTransactions.sort(
        (a, b) => {
            const dateA = new Date(
                a.created_at ||
                a.date ||
                a.transaction_date ||
                0
            ).getTime();

            const dateB = new Date(
                b.created_at ||
                b.date ||
                b.transaction_date ||
                0
            ).getTime();

            return dateB - dateA;
        }
    );

    tbody.innerHTML = sortedTransactions.map(transaction => {
        const outward = isOutwardTransaction(transaction);

        return `
            <tr>

                <td>
                    ${escapeHTML(getTransactionDate(transaction))}
                </td>

                <td>
                    ${escapeHTML(getTransactionMachineName(transaction))}
                </td>

                <td>
                    ${escapeHTML(getTransactionProductName(transaction))}
                </td>

                <td>
                    <span class="status ${outward ? "out" : "normal"}">
                        ${outward ? "Outward" : "Inward"}
                    </span>
                </td>

                <td>
                    ${getTransactionQuantity(transaction)}
                </td>

            </tr>
        `;
    }).join("");
}


/* =========================================================
   30. RECENT DASHBOARD TRANSACTIONS
========================================================= */

function renderRecentTransactions() {
    const tbody = el("recentTransactions");

    if (!tbody) return;

    const recentFromDashboard = Array.isArray(
        dashboard.recent_transactions
    )
        ? dashboard.recent_transactions
        : null;

    const source = recentFromDashboard || transactions;

    if (!source.length) {
        tbody.innerHTML = emptyRow(
            "No recent transactions.",
            5
        );
        return;
    }

    const recent = [...source]
        .sort((a, b) => {
            const dateA = new Date(
                a.created_at ||
                a.date ||
                a.transaction_date ||
                0
            ).getTime();

            const dateB = new Date(
                b.created_at ||
                b.date ||
                b.transaction_date ||
                0
            ).getTime();

            return dateB - dateA;
        })
        .slice(0, 5);

    tbody.innerHTML = recent.map(transaction => {
        const outward = isOutwardTransaction(transaction);

        return `
            <tr>

                <td>
                    ${escapeHTML(getTransactionDate(transaction))}
                </td>

                <td>
                    ${escapeHTML(getTransactionMachineName(transaction))}
                </td>

                <td>
                    ${escapeHTML(getTransactionProductName(transaction))}
                </td>

                <td>
                    <span class="status ${outward ? "out" : "normal"}">
                        ${outward ? "Outward" : "Inward"}
                    </span>
                </td>

                <td>
                    ${getTransactionQuantity(transaction)}
                </td>

            </tr>
        `;
    }).join("");
}


/* =========================================================
   31. DASHBOARD STATISTICS
========================================================= */

function calculateDashboard() {
    const totalMachines = machines.length;
    const totalProducts = products.length;

    const availableStock = products.reduce(
        (total, product) => {
            return total + (
                product.quantity == null
                    ? 0
                    : Number(product.quantity)
            );
        },
        0
    );

    const lowStockCount = products.filter(product => {
        if (
            product.quantity === null ||
            product.quantity === undefined
        ) {
            return false;
        }

        const quantity = Number(product.quantity);
        const minimum = Number(product.minimum || 0);

        return quantity > 0 && quantity <= minimum;
    }).length;

    const totalOutward = transactions
        .filter(isOutwardTransaction)
        .reduce(
            (total, transaction) =>
                total + getTransactionQuantity(transaction),
            0
        );

    const totalInward = transactions
        .filter(isInwardTransaction)
        .reduce(
            (total, transaction) =>
                total + getTransactionQuantity(transaction),
            0
        );

    return {
        totalMachines,
        totalProducts,
        availableStock,
        lowStockCount,
        totalOutward,
        totalInward
    };
}

function renderDashboard() {
    const calculated = calculateDashboard();

    const values = {
        totalMachines:
            dashboard.total_machines ??
            dashboard.totalMachines ??
            calculated.totalMachines,

        totalProducts:
            dashboard.total_products ??
            dashboard.totalProducts ??
            calculated.totalProducts,

        availableStock:
            dashboard.available_stock ??
            dashboard.availableStock ??
            calculated.availableStock,

        lowStockCount:
            dashboard.low_stock_count ??
            dashboard.lowStockCount ??
            calculated.lowStockCount,

        totalOutward:
            dashboard.total_outward ??
            dashboard.totalOutward ??
            calculated.totalOutward,

        totalInward:
            dashboard.total_inward ??
            dashboard.total_inward_stock ??
            dashboard.totalInward ??
            dashboard.totalInwardStock ??
            calculated.totalInward
    };

    if (el("totalMachines")) {
        el("totalMachines").textContent =
            values.totalMachines;
    }

    if (el("totalProducts")) {
        el("totalProducts").textContent =
            values.totalProducts;
    }

    if (el("availableStock")) {
        el("availableStock").textContent =
            values.availableStock;
    }

    if (el("lowStockCount")) {
        el("lowStockCount").textContent =
            values.lowStockCount;
    }

    if (el("totalOutward")) {
        el("totalOutward").textContent =
            values.totalOutward;
    }

    if (el("totalInward")) {
        el("totalInward").textContent =
            values.totalInward;
    }

    renderRecentTransactions();
}


/* =========================================================
   32. OPTIONAL DASHBOARD CHARTS
========================================================= */

function renderCharts() {
    if (typeof Chart === "undefined") return;

    const inwardCanvas = el("inwardOutwardChart");
    const stockCanvas = el("stockStatusChart");
    const machineCanvas = el("machineStockChart");

    const inwardTotal = transactions
        .filter(isInwardTransaction)
        .reduce(
            (total, transaction) =>
                total + getTransactionQuantity(transaction),
            0
        );

    const outwardTotal = transactions
        .filter(isOutwardTransaction)
        .reduce(
            (total, transaction) =>
                total + getTransactionQuantity(transaction),
            0
        );

    const lowStock = products.filter(product =>
        product.quantity != null &&
        Number(product.quantity) > 0 &&
        Number(product.quantity) <= Number(product.minimum || 0)
    ).length;

    const outOfStock = products.filter(product =>
        Number(product.quantity) === 0
    ).length;

    const available = products.filter(product =>
        product.quantity != null &&
        Number(product.quantity) > Number(product.minimum || 0)
    ).length;

    if (inwardCanvas) {
        if (inwardOutwardChart) {
            inwardOutwardChart.destroy();
        }

        inwardOutwardChart = new Chart(inwardCanvas, {
            type: "bar",
            data: {
                labels: ["Inward", "Outward"],
                datasets: [{
                    label: "Quantity",
                    data: [inwardTotal, outwardTotal],
                    backgroundColor: ["#16a34a", "#dc2626"]
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false
            }
        });
    }

    if (stockCanvas) {
        if (stockStatusChart) {
            stockStatusChart.destroy();
        }

        stockStatusChart = new Chart(stockCanvas, {
            type: "doughnut",
            data: {
                labels: [
                    "Available",
                    "Low Stock",
                    "Out of Stock"
                ],
                datasets: [{
                    data: [
                        available,
                        lowStock,
                        outOfStock
                    ],
                    backgroundColor: [
                        "#16a34a",
                        "#f59e0b",
                        "#dc2626"
                    ]
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false
            }
        });
    }

    if (machineCanvas) {
        if (machineStockChart) {
            machineStockChart.destroy();
        }

        const machineLabels =
            machines.map(machine => machine.name);

        const machineQuantities =
            machines.map(machine => {
                return products
                    .filter(product =>
                        getMachineId(product) === String(machine.id)
                    )
                    .reduce(
                        (total, product) =>
                            total + Number(product.quantity || 0),
                        0
                    );
            });

        machineStockChart = new Chart(machineCanvas, {
            type: "bar",
            data: {
                labels: machineLabels,
                datasets: [{
                    label: "Available Quantity",
                    data: machineQuantities,
                    backgroundColor: "#2563eb"
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                indexAxis: "y"
            }
        });
    }
}


/* =========================================================
   33. ACTIVITY HISTORY - BASIC HELPERS
========================================================= */

function getActivityAction(activity) {
    return String(activity?.action || "")
        .trim()
        .toLowerCase();
}

function getActivityItemType(activity) {
    return String(activity?.item_type || "")
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, "");
}

function getActivityPreviousValues(activity) {
    const values = activity?.previous_values;

    return (
        values &&
        typeof values === "object" &&
        !Array.isArray(values)
    ) ? values : {};
}

function getActivityNewValues(activity) {
    const values = activity?.new_values;

    return (
        values &&
        typeof values === "object" &&
        !Array.isArray(values)
    ) ? values : {};
}

function getActivityEmployee(activity) {
    return (
        activity?.employee_name ||
        activity?.employee_username ||
        activity?.employee ||
        "-"
    );
}

function getActivityTimestamp(activity) {
    return (
        activity?.created_at ||
        activity?.date ||
        activity?.timestamp ||
        null
    );
}

function getActivityDate(activity) {
    return getTransactionDate({
        created_at: getActivityTimestamp(activity)
    });
}

function isInwardActivity(activity) {
    return [
        "inward",
        "stock inward",
        "goods inward",
        "stock_in"
    ].includes(getActivityAction(activity));
}

function isOutwardActivity(activity) {
    return [
        "outward",
        "stock outward",
        "goods outward",
        "stock_out"
    ].includes(getActivityAction(activity));
}

function getActivityItemLabel(activity) {
    const type = getActivityItemType(activity);

    if (
        type.includes("product") ||
        type.includes("sparepart")
    ) {
        return "Spare Part";
    }

    if (type.includes("machine")) {
        return "Machine";
    }

    return activity?.item_type || "Other";
}

function isSparePartActivity(activity) {
    const type = getActivityItemType(activity);

    return (
        type.includes("product") ||
        type.includes("sparepart")
    );
}

function isMachineActivity(activity) {
    return getActivityItemType(activity).includes("machine");
}


/* =========================================================
   34. ACTIVITY IMAGE CHANGE DETECTION
========================================================= */

function findActivityImageKey(values) {
    const possibleKeys = [
        "image",
        "image_url",
        "image_path",
        "photo",
        "photo_url"
    ];

    const actualKeys = Object.keys(values || {});

    return actualKeys.find(key =>
        possibleKeys.includes(key.toLowerCase())
    ) || null;
}

function normalizeActivityImage(value) {
    if (value === null || value === undefined) {
        return "";
    }

    if (typeof value === "object") {
        value =
            value.url ||
            value.image ||
            value.path ||
            "";
    }

    const normalized = String(value).trim();

    if (
        normalized === "" ||
        normalized.toLowerCase() === "null" ||
        normalized.toLowerCase() === "none" ||
        normalized.toLowerCase() === "undefined"
    ) {
        return "";
    }

    return normalized;
}

function getActivityImageChange(activity) {
    const previous = getActivityPreviousValues(activity);
    const current = getActivityNewValues(activity);

    const previousKey = findActivityImageKey(previous);
    const currentKey = findActivityImageKey(current);

    if (!previousKey && !currentKey) {
        return null;
    }

    const previousImage = previousKey
        ? normalizeActivityImage(previous[previousKey])
        : "";

    const currentImage = currentKey
        ? normalizeActivityImage(current[currentKey])
        : "";

    if (previousImage === currentImage) {
        return null;
    }

    let action = "Updated";

    if (!previousImage && currentImage) {
        action = "Added";

    } else if (previousImage && !currentImage) {
        action = "Removed";

    } else if (previousImage && currentImage) {
        action = "Replaced";
    }

    return {
        action,
        previousImage,
        currentImage
    };
}

function hasActivityImageChange(activity) {
    return Boolean(getActivityImageChange(activity));
}

function isImageActivity(activity) {
    const action = getActivityAction(activity);

    return (
        hasActivityImageChange(activity) ||
        action.includes("image") ||
        action.includes("photo")
    );
}

function getImageFileName(path) {
    if (!path) return "-";

    const cleanPath = String(path).split("?")[0];
    const parts = cleanPath.split("/");

    return parts[parts.length - 1] || cleanPath;
}

function getImageActivityInfo(activity) {
    const change = getActivityImageChange(activity);

    if (change) {
        return change;
    }

    const previous = getActivityPreviousValues(activity);
    const current = getActivityNewValues(activity);

    const previousKey = findActivityImageKey(previous);
    const currentKey = findActivityImageKey(current);

    const oldImage = previousKey
        ? normalizeActivityImage(previous[previousKey])
        : "";

    const newImage = currentKey
        ? normalizeActivityImage(current[currentKey])
        : "";

    const action = getActivityAction(activity);

    const fileName =
        activity?.image_filename ||
        activity?.file_name ||
        activity?.filename ||
        "";

    let imageAction = "Updated";

    if (
        action.includes("add") ||
        action.includes("creat")
    ) {
        imageAction = "Added";

    } else if (
        action.includes("remov") ||
        action.includes("delet")
    ) {
        imageAction = "Removed";

    } else if (action.includes("replac")) {
        imageAction = "Replaced";

    } else if (!oldImage && (newImage || fileName)) {
        imageAction = "Added";

    } else if (oldImage && !newImage) {
        imageAction = "Removed";
    }

    return {
        action: imageAction,
        previousImage: oldImage,
        currentImage: newImage || fileName
    };
}


/* =========================================================
   35. ACTIVITY ACTION AND VALUE FORMATTING
========================================================= */

function getActivityActionClass(activity) {
    const action = getActivityAction(activity);

    if (action.includes("creat")) {
        return "created";
    }

    if (action.includes("updat")) {
        return "updated";
    }

    if (action.includes("delet")) {
        return "deleted";
    }

    if (action.includes("inward")) {
        return "inward";
    }

    if (action.includes("outward")) {
        return "outward";
    }

    if (action.includes("image") || action.includes("photo")) {
        return "image-change";
    }

    return "";
}

function getActivityEmptyHTML(message, columns) {
    return `
        <tr>
            <td colspan="${columns}" class="activity-empty-cell">
                ${escapeHTML(message)}
            </td>
        </tr>
    `;
}

function isImageField(key) {
    return [
        "image",
        "image_url",
        "image_path",
        "photo",
        "photo_url"
    ].includes(String(key).toLowerCase());
}

function formatActivityValues(activity, side) {
    const previous = getActivityPreviousValues(activity);
    const current = getActivityNewValues(activity);

    const keys = new Set([
        ...Object.keys(previous),
        ...Object.keys(current)
    ]);

    const changedKeys = [...keys].filter(key => {

        if (isImageField(key)) {
            return false;
        }

        const hasPrevious =
            Object.prototype.hasOwnProperty.call(previous, key);

        const hasCurrent =
            Object.prototype.hasOwnProperty.call(current, key);

        return (
            !hasPrevious ||
            !hasCurrent ||
            JSON.stringify(previous[key]) !==
            JSON.stringify(current[key])
        );
    });

    if (!changedKeys.length) {
        return "-";
    }

    const values = side === "previous"
        ? previous
        : current;

    return changedKeys.slice(0, 8).map(key => {

        const label = key
            .replace(/_/g, " ")
            .replace(/\b\w/g, letter =>
                letter.toUpperCase()
            );

        const value =
            Object.prototype.hasOwnProperty.call(values, key)
                ? values[key]
                : "-";

        let displayValue;

        if (value === null || value === "") {
            displayValue = "-";

        } else if (typeof value === "object") {
            displayValue = JSON.stringify(value);

        } else {
            displayValue = String(value);
        }

        return `
            <div class="activity-change-line">
                <strong>${escapeHTML(label)}:</strong>
                ${escapeHTML(displayValue)}
            </div>
        `;
    }).join("") + (
        changedKeys.length > 8
            ? `
                <div class="activity-change-line">
                    <strong>More:</strong>
                    ${changedKeys.length - 8} additional field(s)
                </div>
            `
            : ""
    );
}

function formatOtherActivityChanges(activity) {
    const action = getActivityAction(activity);

    const previousHTML = formatActivityValues(
        activity,
        "previous"
    );

    const newHTML = formatActivityValues(
        activity,
        "new"
    );

    if (action === "created") {
        return `
            <div class="activity-change-line">
                <strong>Created details:</strong><br>
                ${newHTML}
            </div>
        `;
    }

    if (action === "deleted") {
        return `
            <div class="activity-change-line">
                <strong>Deleted details:</strong><br>
                ${previousHTML}
            </div>
        `;
    }

    return `
        <div class="activity-other-changes">

            <div class="activity-change-line">
                <strong>Before:</strong><br>
                ${previousHTML}
            </div>

            <div class="activity-change-line">
                <strong>After:</strong><br>
                ${newHTML}
            </div>

        </div>
    `;
}

function hasNonImageActivityChanges(activity) {
    const previous = getActivityPreviousValues(activity);
    const current = getActivityNewValues(activity);

    const keys = new Set([
        ...Object.keys(previous),
        ...Object.keys(current)
    ]);

    return [...keys].some(key => {

        if (isImageField(key)) {
            return false;
        }

        const hasPrevious =
            Object.prototype.hasOwnProperty.call(previous, key);

        const hasCurrent =
            Object.prototype.hasOwnProperty.call(current, key);

        return (
            !hasPrevious ||
            !hasCurrent ||
            JSON.stringify(previous[key]) !==
            JSON.stringify(current[key])
        );
    });
}

function getSparePartChangeLabel(activity) {
    const previous = getActivityPreviousValues(activity);
    const current = getActivityNewValues(activity);

    const previousKeys = Object.keys(previous).filter(
        key => !isImageField(key)
    );

    const currentKeys = Object.keys(current).filter(
        key => !isImageField(key)
    );

    if (!previousKeys.length && currentKeys.length) {
        return "Spare Part Created";
    }

    if (previousKeys.length && !currentKeys.length) {
        return "Spare Part Deleted";
    }

    return "Spare Part Updated";
}


/* =========================================================
   36. STOCK MOVEMENT QUANTITY HELPERS
========================================================= */

function getActivityMovementQuantity(activity) {
    const previous = getActivityPreviousValues(activity);
    const current = getActivityNewValues(activity);

    const transactionQuantity =
        current.transaction_quantity ??
        activity?.transaction_quantity;

    if (
        transactionQuantity !== null &&
        transactionQuantity !== undefined
    ) {
        const quantity = Number(transactionQuantity);

        return Number.isFinite(quantity)
            ? Math.abs(quantity)
            : null;
    }

    const previousQuantity =
        previous.quantity ??
        previous.previous_quantity;

    const currentQuantity = current.quantity;

    if (
        previousQuantity !== null &&
        previousQuantity !== undefined &&
        currentQuantity !== null &&
        currentQuantity !== undefined
    ) {
        return Math.abs(
            Number(currentQuantity) -
            Number(previousQuantity)
        );
    }

    return null;
}

function getActivityStockBalanceHTML(activity) {
    const previous = getActivityPreviousValues(activity);
    const current = getActivityNewValues(activity);

    if (
        previous.quantity === undefined ||
        current.quantity === undefined ||
        previous.quantity === null ||
        current.quantity === null
    ) {
        return "";
    }

    return `
        <span class="activity-stock-balance">
            Stock:
            ${escapeHTML(previous.quantity)}
            →
            ${escapeHTML(current.quantity)}
        </span>
    `;
}


/* =========================================================
   37. DATE SEARCH HELPERS
========================================================= */

function getISTDateKey(value) {
    if (!value) return "";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "";
    }

    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(date);

    const values = {};

    parts.forEach(part => {
        values[part.type] = part.value;
    });

    return `${values.year}-${values.month}-${values.day}`;
}

function filterRecordsByDate(records, selectedDate) {
    if (!selectedDate) {
        return [...records];
    }

    return records.filter(record => {
        return getISTDateKey(
            getActivityTimestamp(record)
        ) === selectedDate;
    });
}

function getTodayISTDate() {
    return getISTDateKey(new Date());
}


/* =========================================================
   38. DATE SEARCH UI
   Date controls are added to the page automatically.
========================================================= */

function addDateSearchStyles() {
    if (el("paccoDateSearchStyles")) return;

    const style = document.createElement("style");
    style.id = "paccoDateSearchStyles";

    style.textContent = `
        .pacco-date-search {
            display: flex;
            align-items: flex-end;
            flex-wrap: wrap;
            gap: 10px;
            margin: 12px 0 18px;
            padding: 14px;
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 9px;
        }

        .pacco-date-search-group {
            display: flex;
            flex-direction: column;
            gap: 6px;
            min-width: 190px;
        }

        .pacco-date-search-group label {
            color: #334155;
            font-size: 13px;
            font-weight: bold;
        }

        .pacco-date-search input {
            min-height: 41px;
            padding: 9px 11px;
            border: 1px solid #cbd5e1;
            border-radius: 7px;
            background: white;
            color: #172033;
            font-size: 14px;
        }

        .pacco-date-search button {
            min-height: 41px;
            padding: 9px 15px;
            border: 0;
            border-radius: 7px;
            color: white;
            font-size: 14px;
            font-weight: bold;
            cursor: pointer;
        }

        .pacco-date-search .date-search-button {
            background: #2563eb;
        }

        .pacco-date-search .date-clear-button {
            background: #64748b;
        }

        .pacco-date-search button:hover {
            opacity: .9;
        }

        .pacco-date-search-message {
            width: 100%;
            color: #64748b;
            font-size: 12px;
        }

        @media (max-width: 600px) {
            .pacco-date-search {
                align-items: stretch;
            }

            .pacco-date-search-group {
                width: 100%;
                min-width: 0;
            }

            .pacco-date-search button {
                flex: 1;
            }
        }
    `;

    document.head.appendChild(style);
}

function createDateSearchBar({
    id,
    label,
    onSearch,
    onClear,
    afterElement
}) {
    if (el(id)) return el(id);

    if (!afterElement) return null;

    const wrapper = document.createElement("div");
    wrapper.className = "pacco-date-search";
    wrapper.id = id;

    const group = document.createElement("div");
    group.className = "pacco-date-search-group";

    const inputLabel = document.createElement("label");
    inputLabel.textContent = label;

    const input = document.createElement("input");
    input.type = "date";
    input.id = `${id}Input`;

    inputLabel.htmlFor = input.id;

    group.appendChild(inputLabel);
    group.appendChild(input);

    const searchButton = document.createElement("button");
    searchButton.type = "button";
    searchButton.className = "date-search-button";
    searchButton.textContent = "🔍 Search";

    const clearButton = document.createElement("button");
    clearButton.type = "button";
    clearButton.className = "date-clear-button";
    clearButton.textContent = "Clear Date";

    const status = document.createElement("p");
    status.className = "pacco-date-search-message";
    status.id = `${id}Message`;
    status.setAttribute("aria-live", "polite");
    status.textContent = "Select a date to filter records.";

    searchButton.addEventListener("click", () => {
        const date = input.value;

        if (!date) {
            showMessage(
                "Please select a date first.",
                "warning"
            );
            return;
        }

        onSearch(date);
    });

    input.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            searchButton.click();
        }
    });

    clearButton.addEventListener("click", () => {
        input.value = "";
        onClear();
    });

    wrapper.appendChild(group);
    wrapper.appendChild(searchButton);
    wrapper.appendChild(clearButton);
    wrapper.appendChild(status);

    afterElement.insertAdjacentElement(
        "afterend",
        wrapper
    );

    return wrapper;
}

function setDateSearchMessage(id, message) {
    const messageElement = el(`${id}Message`);

    if (messageElement) {
        messageElement.textContent = message;
    }
}

function initializeActivityDateSearches() {
    addDateSearchStyles();

    /* WEBSITE LOGIN HISTORY SEARCH */

    const loginHeading = document.querySelector(
        ".visit-summary-heading"
    );

    createDateSearchBar({
        id: "loginDateSearch",
        label: "📅 Search Login Date",
        afterElement: loginHeading,

        onSearch: async date => {
            websiteLoginDate = date;

            setDateSearchMessage(
                "loginDateSearch",
                `Searching login records for ${date}...`
            );

            await loadWebsiteVisitSummary(date);
        },

        onClear: async () => {
            websiteLoginDate = "";

            setDateSearchMessage(
                "loginDateSearch",
                "Showing today's login history."
            );

            await loadWebsiteVisitSummary();
        }
    });


    /* INVENTORY ACTIVITY SEARCH */

    const inventoryPanel = el("activityHistoryTable")
        ?.closest(".activity-unified-panel");

    const inventoryDescription =
        inventoryPanel?.querySelector(
            ".activity-unified-description"
        );

    createDateSearchBar({
        id: "inventoryDateSearch",
        label: "📅 Search Inventory Activity Date",
        afterElement: inventoryDescription,

        onSearch: date => {
            inventoryActivityDate = date;

            renderActivityHistory(allActivityRecords);

            setDateSearchMessage(
                "inventoryDateSearch",
                `Showing spare-part activity for ${date}.`
            );
        },

        onClear: () => {
            inventoryActivityDate = "";

            renderActivityHistory(allActivityRecords);

            setDateSearchMessage(
                "inventoryDateSearch",
                "Showing all spare-part activity records."
            );
        }
    });


    /* IMAGE CHANGE HISTORY SEARCH */

    const imagePanel = el("imageChangeHistoryTable")
        ?.closest(".activity-unified-panel");

    const imageDescription =
        imagePanel?.querySelector(
            ".activity-unified-description"
        );

    createDateSearchBar({
        id: "imageDateSearch",
        label: "📅 Search Image Change Date",
        afterElement: imageDescription,

        onSearch: date => {
            imageChangeActivityDate = date;

            renderActivityHistory(allActivityRecords);

            setDateSearchMessage(
                "imageDateSearch",
                `Showing image changes for ${date}.`
            );
        },

        onClear: () => {
            imageChangeActivityDate = "";

            renderActivityHistory(allActivityRecords);

            setDateSearchMessage(
                "imageDateSearch",
                "Showing all machine and spare-part image changes."
            );
        }
    });
}


/* =========================================================
   39. SEPARATE INVENTORY AND IMAGE ACTIVITY HISTORY
========================================================= */

function hasOtherSparePartChanges(activity) {
    return hasNonImageActivityChanges(activity);
}

function formatImageActivityDetails(activity) {
    const imageInfo = getImageActivityInfo(activity);

    const oldName = getImageFileName(
        imageInfo.previousImage
    );

    const newName = getImageFileName(
        imageInfo.currentImage
    );

    if (imageInfo.action === "Added") {
        return `
            <strong>New image:</strong><br>
            ${escapeHTML(newName)}
        `;
    }

    if (imageInfo.action === "Removed") {
        return `
            <strong>Removed image:</strong><br>
            ${escapeHTML(oldName)}
        `;
    }

    return `
        <strong>Previous image:</strong><br>
        ${escapeHTML(oldName)}

        <br><br>

        <strong>New image:</strong><br>
        ${escapeHTML(newName)}
    `;
}

function renderActivityRow(activity, imageTable = false) {
    const itemType = getActivityItemLabel(activity);

    let displayAction = activity.action || "Unknown";
    let actionClass = getActivityActionClass(activity);
    let details = "-";

    /*
       IMAGE CHANGE HISTORY:
       Show only image filenames/details.
    */

    if (imageTable) {
        const imageInfo = getImageActivityInfo(activity);

        displayAction = `Image ${imageInfo.action}`;
        actionClass = "image-change";

        details = formatImageActivityDetails(activity);
    }

    /*
       LEGACY COMBINED SPARE-PART RECORD:
       Show only its non-image changes in inventory history.
    */

    else if (isImageActivity(activity)) {
        displayAction = getSparePartChangeLabel(activity);
        actionClass = "updated";
        details = formatOtherActivityChanges(activity);
    }

    /*
       GOODS INWARD AND OUTWARD
    */

    else if (
        isInwardActivity(activity) ||
        isOutwardActivity(activity)
    ) {
        const inward = isInwardActivity(activity);

        const quantity =
            getActivityMovementQuantity(activity);

        displayAction = inward
            ? "Goods Inward"
            : "Goods Outward";

        actionClass = inward
            ? "inward"
            : "outward";

        if (quantity !== null) {
            details = `
                <strong class="${
                    inward
                        ? "activity-quantity-inward"
                        : "activity-quantity-outward"
                }">
                    ${inward ? "+" : "-"}${escapeHTML(quantity)}
                </strong>

                ${getActivityStockBalanceHTML(activity)}
            `;

        } else {
            details = "Quantity not available";
        }
    }

    /*
       OTHER SPARE-PART ACTIVITIES
    */

    else {
        details = formatOtherActivityChanges(activity);
    }

    return `
        <tr>

            <td class="activity-date">
                ${escapeHTML(getActivityDate(activity))}
            </td>

            <td>
                <span class="activity-employee">
                    ${escapeHTML(getActivityEmployee(activity))}
                </span>
            </td>

            <td>
                <span class="activity-action-pill ${actionClass}">
                    ${escapeHTML(displayAction)}
                </span>
            </td>

            <td>
                ${escapeHTML(itemType)}
            </td>

            <td>
                <span class="activity-item-name">
                    ${escapeHTML(activity.item_name || "-")}
                </span>
            </td>

            <td>
                <div class="activity-change-details">
                    ${details}
                </div>
            </td>

        </tr>
    `;
}

function renderActivityTable(
    records,
    tbodyId,
    countId,
    emptyMessage,
    imageTable = false
) {
    const tbody = el(tbodyId);
    const count = el(countId);

    if (!tbody) {
        console.warn(
            `Activity table not found: ${tbodyId}`
        );
        return;
    }

    const sortedRecords = [...records].sort((a, b) => {
        const dateA = new Date(
            getActivityTimestamp(a) || 0
        ).getTime();

        const dateB = new Date(
            getActivityTimestamp(b) || 0
        ).getTime();

        return dateB - dateA;
    });

    if (count) {
        count.textContent = sortedRecords.length;
    }

    if (!sortedRecords.length) {
        tbody.innerHTML = getActivityEmptyHTML(
            emptyMessage,
            6
        );
        return;
    }

    tbody.innerHTML = sortedRecords.map(activity =>
        renderActivityRow(activity, imageTable)
    ).join("");
}

function renderActivityHistory(records) {
    const message = el("activityHistoryMessage");

    if (!Array.isArray(records)) {
        records = [];
    }

    /*
       IMAGE TABLE:
       Machine and spare-part image changes only.
    */

    const imageRecords = records.filter(activity => {
        return (
            isImageActivity(activity) &&
            (
                isMachineActivity(activity) ||
                isSparePartActivity(activity)
            )
        );
    });

    /*
       INVENTORY TABLE:
       Spare-part changes only.
       Machine records are excluded.
    */

    const inventoryRecords = records.filter(activity => {

        if (!isSparePartActivity(activity)) {
            return false;
        }

        if (!isImageActivity(activity)) {
            return true;
        }

        return (
            hasOtherSparePartChanges(activity) ||
            isInwardActivity(activity) ||
            isOutwardActivity(activity)
        );
    });

    /* APPLY INVENTORY DATE FILTER */

    const filteredInventoryRecords = filterRecordsByDate(
        inventoryRecords,
        inventoryActivityDate
    );

    /* APPLY IMAGE DATE FILTER */

    const filteredImageRecords = filterRecordsByDate(
        imageRecords,
        imageChangeActivityDate
    );

    /* INVENTORY TABLE */

    renderActivityTable(
        filteredInventoryRecords,
        "activityHistoryTable",
        "activityHistoryCount",
        "No spare-part activity records found for this date.",
        false
    );

    /* IMAGE CHANGE TABLE */

    renderActivityTable(
        filteredImageRecords,
        "imageChangeHistoryTable",
        "imageChangeHistoryCount",
        "No machine or spare-part image changes found for this date.",
        true
    );

    if (message) {
        message.textContent =
            `${filteredInventoryRecords.length} spare-part activity record(s) displayed. ` +
            `${filteredImageRecords.length} image change record(s) displayed.`;
    }

    console.log("PACCO Activity History:", {
        totalRecords: records.length,
        sparePartActivities: inventoryRecords.length,
        imageChanges: imageRecords.length,
        machineActivitiesExcluded:
            records.filter(isMachineActivity).length,
        inventoryDate: inventoryActivityDate || "All dates",
        imageDate: imageChangeActivityDate || "All dates"
    });
}


/* =========================================================
   40. LOGIN HISTORY - INDIVIDUAL LOGIN RECORDS
========================================================= */

/*
   The API must return:

   {
       "selected_date": "2026-12-28",
       "total_visits": 17,
       "total_visits_on_date": 14,
       "employee_count_on_date": 2,

       "login_history": [
           {
               "user_id": 1,
               "username": "admin",
               "login_date": "28/12/2026",
               "login_time": "1:45:53 pm"
           }
       ]
   }

   Each row represents one successful login event.
*/

function updateLoginSummaryLabels(selectedDate) {
    const totalLabel =
        el("todayLoginTotal")?.nextElementSibling;

    const employeeLabel =
        el("todayLoginEmployeeCount")?.nextElementSibling;

    if (selectedDate) {
        if (totalLabel) {
            totalLabel.textContent =
                "Total Logins on Selected Date";
        }

        if (employeeLabel) {
            employeeLabel.textContent =
                "Employees Logged In on Selected Date";
        }

    } else {
        if (totalLabel) {
            totalLabel.textContent =
                "Total Logins Today";
        }

        if (employeeLabel) {
            employeeLabel.textContent =
                "Employees Logged In Today";
        }
    }
}

function renderLoginHistory(loginHistory) {
    const tbody = el("visitEmployeeTableBody");

    if (!tbody) return;

    if (!Array.isArray(loginHistory) || !loginHistory.length) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="activity-empty-cell">
                    No successful login records found for this date.
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = loginHistory.map((login, index) => {
        return `
            <tr>
                <td>${index + 1}</td>

                <td>
                    ${escapeHTML(login.user_id ?? "-")}
                </td>

                <td>
                    <span class="visit-employee-name">
                        ${escapeHTML(login.username || "-")}
                    </span>
                </td>

                <td>
                    ${escapeHTML(login.login_date || "-")}
                </td>

                <td>
                    ${escapeHTML(login.login_time || "-")}
                </td>
            </tr>
        `;
    }).join("");
}

async function loadWebsiteVisitSummary(selectedDate = "") {
    const totalElement = el("todayLoginTotal");
    const employeeElement = el("todayLoginEmployeeCount");
    const allTimeElement = el("allTimeLoginTotal");

    const tbody = el("visitEmployeeTableBody");
    const message = el("visitSummaryMessage");

    if (
        !totalElement &&
        !employeeElement &&
        !allTimeElement &&
        !tbody
    ) {
        return;
    }

    const requestNumber = ++loginHistoryRequestNumber;

    if (tbody) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="activity-empty-cell">
                    Loading login history...
                </td>
            </tr>
        `;
    }

    try {
        const endpoint = selectedDate
            ? `/website-visits/?date=${encodeURIComponent(selectedDate)}`
            : "/website-visits/";

        const data = await api(endpoint);

        if (requestNumber !== loginHistoryRequestNumber) {
            return;
        }

        /*
           Verify the selected date to avoid accidentally
           showing today's records for a historical search.
        */

        if (
            selectedDate &&
            String(data.selected_date || "") !== selectedDate
        ) {
            throw new Error(
                "The Django API did not return the requested login date."
            );
        }

        updateLoginSummaryLabels(selectedDate);

        /*
           Total login events for the selected date.
        */

        const selectedDateTotal = selectedDate
            ? Number(data.total_visits_on_date || 0)
            : Number(data.total_visits_today || 0);

        if (totalElement) {
            totalElement.textContent = selectedDateTotal;
        }

        /*
           Number of different employees who logged in.
        */

        const employeeCount = selectedDate
            ? Number(data.employee_count_on_date || 0)
            : Number(data.employee_count_today || 0);

        if (employeeElement) {
            employeeElement.textContent = employeeCount;
        }

        /*
           All-time successful login count.
        */

        if (allTimeElement) {
            allTimeElement.textContent =
                Number(data.total_visits || 0);
        }

        /*
           Individual login records.
        */

        if (!Array.isArray(data.login_history)) {
            throw new Error(
                "Login history data was not returned by Django. Check the website-visits API response."
            );
        }

        renderLoginHistory(data.login_history);

        if (message) {
            message.textContent =
                `Login history updated successfully. ` +
                `${data.login_history.length} login record(s) found.`;
        }

        setDateSearchMessage(
            "loginDateSearch",
            selectedDate
                ? `Showing login records for ${selectedDate}.`
                : "Showing today's login history."
        );

        console.log("PACCO Login History:", data);

    } catch (error) {
        if (requestNumber !== loginHistoryRequestNumber) {
            return;
        }

        console.error(
            "Website login history loading error:",
            error
        );

        if (message) {
            message.textContent = error.message;
        }

        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="5" class="activity-empty-cell">
                        ${escapeHTML(error.message)}
                    </td>
                </tr>
            `;
        }

        setDateSearchMessage(
            "loginDateSearch",
            error.message
        );
    }
}


/* =========================================================
   41. LOAD ACTIVITY HISTORY FROM DJANGO
========================================================= */

async function loadActivityHistory() {
    const inventoryTable = el("activityHistoryTable");
    const imageTable = el("imageChangeHistoryTable");

    const message = el("activityHistoryMessage");

    if (!inventoryTable && !imageTable) {
        console.warn(
            "Activity History tables were not found."
        );

        if (message) {
            message.textContent =
                "Activity History tables were not found. Check index.html.";
        }

        return;
    }

    const requestNumber = ++activityHistoryRequestNumber;

    if (inventoryTable) {
        inventoryTable.innerHTML = getActivityEmptyHTML(
            "Loading spare-part activity records...",
            6
        );
    }

    if (imageTable) {
        imageTable.innerHTML = getActivityEmptyHTML(
            "Loading image change records...",
            6
        );
    }

    if (message) {
        message.textContent =
            "Loading employee Activity History...";
    }

    /*
       Load login history independently.
       A login history error must not stop inventory history.
    */

    loadWebsiteVisitSummary(websiteLoginDate);

    try {
        const records = await fetchAllRecords(
            "/activity-history/"
        );

        if (requestNumber !== activityHistoryRequestNumber) {
            return;
        }

        allActivityRecords = records;

        renderActivityHistory(allActivityRecords);

    } catch (error) {
        if (requestNumber !== activityHistoryRequestNumber) {
            return;
        }

        console.error(
            "Activity History loading error:",
            error
        );

        if (inventoryTable) {
            inventoryTable.innerHTML = getActivityEmptyHTML(
                "Unable to load spare-part activity records.",
                6
            );
        }

        if (imageTable) {
            imageTable.innerHTML = getActivityEmptyHTML(
                "Unable to load image change records.",
                6
            );
        }

        if (message) {
            message.textContent = error.message;
        }

        showMessage(error.message, "error");
    }
}


/* =========================================================
   42. CSV EXPORT HELPERS
========================================================= */

/*
   Export the currently displayed table rows.

   This means:
   - Login CSV exports the selected login date.
   - Inventory CSV exports the selected inventory date.
   - Image CSV exports the selected image-change date.
*/

function csvEscape(value) {
    let text = String(value ?? "");

    /*
       Prevent CSV formula injection in spreadsheet apps.
    */

    if (/^[\s]*[=+\-@]/.test(text)) {
        text = "'" + text;
    }

    /*
       Escape double quotes.
    */

    return `"${text.replace(/"/g, '""')}"`;
}

function getCSVDateSuffix(selectedDate) {
    if (!selectedDate) {
        return getTodayISTDate();
    }

    return selectedDate;
}

function exportHistoryTableCSV({
    tableBodyId,
    fileName,
    selectedDate = ""
}) {
    const tbody = el(tableBodyId);

    if (!tbody) {
        showMessage(
            "History table was not found.",
            "error"
        );
        return;
    }

    const table = tbody.closest("table");

    if (!table) {
        showMessage(
            "Unable to find the history table.",
            "error"
        );
        return;
    }

    const headerCells = Array.from(
        table.querySelectorAll("thead th")
    );

    if (!headerCells.length) {
        showMessage(
            "Table headings were not found.",
            "error"
        );
        return;
    }

    const headers = headerCells.map(cell =>
        cell.innerText.trim()
    );

    /*
       Only read actual data rows.
       Empty-state messages are excluded.
    */

    const dataRows = Array.from(
        tbody.querySelectorAll("tr")
    ).filter(row => {
        const cells = Array.from(
            row.querySelectorAll("td")
        );

        return (
            cells.length === headers.length &&
            !row.querySelector(".activity-empty-cell")
        );
    });

    if (!dataRows.length) {
        showMessage(
            "There are no records to export for this selection.",
            "warning"
        );
        return;
    }

    const csvRows = [
        headers.map(csvEscape).join(",")
    ];

    dataRows.forEach(row => {
        const cells = Array.from(
            row.querySelectorAll("td")
        );

        const rowValues = cells.map(cell => {
            /*
               innerText includes displayed details from the
               inventory and image tables.
            */

            return cell.innerText
                .replace(/\s+/g, " ")
                .trim();
        });

        csvRows.push(
            rowValues.map(csvEscape).join(",")
        );
    });

    /*
       UTF-8 BOM helps Excel open Indian text and symbols correctly.
    */

    const csvContent =
        "\uFEFF" + csvRows.join("\r\n");

    const blob = new Blob(
        [csvContent],
        {
            type: "text/csv;charset=utf-8;"
        }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    const suffix = getCSVDateSuffix(selectedDate);

    link.download = fileName.replace(
        ".csv",
        `_${suffix}.csv`
    );

    document.body.appendChild(link);

    link.click();

    link.remove();

    /*
       Revoke after the browser has started the download.
    */

    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1000);

    showMessage(
        `CSV exported successfully (${dataRows.length} record(s)).`
    );
}


/* =========================================================
   43. INITIALIZE THE THREE CSV EXPORT BUTTONS
========================================================= */

function initializeHistoryCSVExports() {

    const loginButton = el("exportLoginHistoryCSV");

    if (
        loginButton &&
        !loginButton.dataset.csvInitialized
    ) {
        loginButton.dataset.csvInitialized = "true";

        loginButton.addEventListener("click", () => {
            exportHistoryTableCSV({
                tableBodyId: "visitEmployeeTableBody",
                fileName: "PACCO_Login_History.csv",
                selectedDate: websiteLoginDate
            });
        });
    }


    const inventoryButton =
        el("exportInventoryHistoryCSV");

    if (
        inventoryButton &&
        !inventoryButton.dataset.csvInitialized
    ) {
        inventoryButton.dataset.csvInitialized = "true";

        inventoryButton.addEventListener("click", () => {
            exportHistoryTableCSV({
                tableBodyId: "activityHistoryTable",
                fileName: "PACCO_Inventory_Activity_History.csv",
                selectedDate: inventoryActivityDate
            });
        });
    }


    const imageButton =
        el("exportImageHistoryCSV");

    if (
        imageButton &&
        !imageButton.dataset.csvInitialized
    ) {
        imageButton.dataset.csvInitialized = "true";

        imageButton.addEventListener("click", () => {
            exportHistoryTableCSV({
                tableBodyId: "imageChangeHistoryTable",
                fileName: "PACCO_Image_Change_History.csv",
                selectedDate: imageChangeActivityDate
            });
        });
    }
}


/* =========================================================
   44. RENDER ALL DATA
========================================================= */

function renderAll() {
    renderMachines();
    renderProducts();
    renderTransactionOptions();
    renderTransactions();
    renderDashboard();
    renderCharts();
}


/* =========================================================
   45. EVENT LISTENERS
========================================================= */

function initializeEventListeners() {
    el("addMachineForm")?.addEventListener(
        "submit",
        saveMachine
    );

    el("sparePartForm")?.addEventListener(
        "submit",
        saveSparePart
    );

    el("transactionForm")?.addEventListener(
        "submit",
        saveTransaction
    );

    el("productSearch")?.addEventListener(
        "input",
        searchProducts
    );

    el("transactionMachine")?.addEventListener(
        "change",
        () => updateTransactionProducts()
    );
}


/* =========================================================
   46. INITIALIZE PACCO INVENTORY SYSTEM
========================================================= */

document.addEventListener("DOMContentLoaded", async function () {

    initializeEventListeners();

    initializeActivityDateSearches();

    initializeHistoryCSVExports();

    await refreshData();

    console.log(
        "PACCO Automation Inventory Management System loaded successfully."
    );

});