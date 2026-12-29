const API_BASE = "/api";
let machines = [], products = [], transactions = [], dashboard = {}, selectedMachineId = null;

const el = id => document.getElementById(id);
const html = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
const blankRow = (message, columns) => '<tr><td colspan="' + columns + '" class="empty">' + html(message) + '</td></tr>';
const price = value => "Rs. " + Number(value || 0).toLocaleString("en-IN", {minimumFractionDigits:2, maximumFractionDigits:2});

function setLoading(message) {
    let box = el("apiLoadingNotice");
    if (!box) {
        box = document.createElement("div");
        box.id = "apiLoadingNotice";
        box.className = "panel";
        box.style.cssText = "padding:12px 16px;margin-bottom:16px;color:#1e40af;font-weight:bold";
        document.querySelector("main.content").prepend(box);
    }
    box.hidden = !message;
    box.textContent = message || "";
}

function messageFrom(data) {
    if (data && data.detail) return data.detail;
    if (data && typeof data === "object") return Object.entries(data).map(entry => entry[0] + ": " + (Array.isArray(entry[1]) ? entry[1].join(" ") : entry[1])).join("\n");
    return "The request could not be completed.";
}


// Get the CSRF token from the browser cookie
function getCookie(name) {
    const cookies = document.cookie ? document.cookie.split(";") : [];

    for (const cookie of cookies) {
        const item = cookie.trim();

        if (item.startsWith(name + "=")) {
            return decodeURIComponent(item.substring(name.length + 1));
        }
    }

    return null;
}

// API request with login session and CSRF protection
async function api(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();

    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    // Add CSRF token for requests that change data
    if (!["GET", "HEAD", "OPTIONS", "TRACE"].includes(method)) {
        const csrfToken = getCookie("csrftoken");

        if (csrfToken) {
            headers["X-CSRFToken"] = csrfToken;
        }
    }

    const response = await fetch(API_BASE + path, {
        ...options,
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers
    });

    if (!response.ok) {
        let body = null;

        try {
            body = await response.json();
        } catch (_) {}

        throw new Error(messageFrom(body));
    }

    return response.status === 204 ? null : response.json();
}
