"use strict";

const crypto = require("node:crypto");

const REQUEST_TIMEOUT_MS = 10000;

const getBaseUrl = () =>
  (process.env.WEBSITE_URL || process.env.JCRIMZY_WEBSITE_URL || "")
    .trim()
    .replace(/\/+$/, "");

const getApiKey = () =>
  (process.env.WEBSITE_BOT_API_KEY || process.env.BOT_API_KEY || "").trim();

const isConfigured = () => Boolean(getBaseUrl() && getApiKey());

const buildIdempotencyKey = (prefix) =>
  `${prefix}_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;

class WebsiteApiError extends Error {
  constructor(status, code, message, body = null) {
    super(message || `Website API request failed (${status})`);
    this.name = "WebsiteApiError";
    this.status = status;
    this.code = code || "WEBSITE_API_ERROR";
    this.body = body;
  }
}

const request = async (method, apiPath, { body, query, idempotencyKey } = {}) => {
  const baseUrl = getBaseUrl();
  const apiKey = getApiKey();
  if (!baseUrl || !apiKey) {
    throw new WebsiteApiError(0, "NOT_CONFIGURED", "Website integration is not configured.");
  }

  const normalizedPath = apiPath.startsWith("/") ? apiPath : `/${apiPath}`;
  const url = new URL(`${baseUrl}/api/v1/bot${normalizedPath}`);
  if (query && typeof query === "object") {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
    "User-Agent": "JcrimzyEventsBot/2.1"
  };

  let serializedBody;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(body);
  }
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }

  const response = await fetch(url.toString(), {
    method,
    headers,
    body: serializedBody,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errObj = data && typeof data.error === "object" ? data.error : null;
    throw new WebsiteApiError(
      response.status,
      (errObj && errObj.code) || data.code || `HTTP_${response.status}`,
      (errObj && errObj.message) || data.message || `Website API returned HTTP ${response.status}`,
      data
    );
  }

  return data;
};

const syncState = (payload) => request("POST", "/sync", { body: payload });

const reportJobResults = (results) => request("POST", "/sync/results", { body: { results } });

const listApplications = ({ status, discordId, formSlug, page, limit } = {}) =>
  request("GET", "/applications", {
    query: { status, discordId, formSlug, page, limit }
  });

const getApplication = (id) => request("GET", `/applications/${encodeURIComponent(id)}`);

const decideApplication = (id, body, idempotencyKey = buildIdempotencyKey("decide")) =>
  request("POST", `/applications/${encodeURIComponent(id)}/decision`, {
    body,
    idempotencyKey
  });

const scheduleInterview = (body, idempotencyKey = buildIdempotencyKey("interview")) =>
  request("POST", "/interviews", { body, idempotencyKey });

const syncRoles = (discordId, discordRoleIds, isGuildMember = true) =>
  request("POST", "/roles/sync", {
    body: { discordId: String(discordId), discordRoleIds, isGuildMember },
    idempotencyKey: buildIdempotencyKey(`roles_${discordId}`)
  });

const listEvents = (status) => request("GET", "/events", { query: { status } });

const upsertEventRegistration = (eventId, body, idempotencyKey = buildIdempotencyKey("reg")) =>
  request("POST", `/events/${encodeURIComponent(eventId)}/registrations`, {
    body,
    idempotencyKey
  });

const cancelEventRegistration = (eventId, discordId) =>
  request("DELETE", `/events/${encodeURIComponent(eventId)}/registrations`, {
    query: { discordId: String(discordId) }
  });

const verifyUser = (discordId, verificationCode) =>
  request("POST", "/users/verify", {
    body: {
      discordId: String(discordId),
      ...(verificationCode ? { verificationCode } : {})
    },
    idempotencyKey: buildIdempotencyKey(`verify_${discordId}`)
  });

const getStats = () => request("GET", "/stats");

const listAnnouncements = () => request("GET", "/announcements");

module.exports = {
  WebsiteApiError,
  getBaseUrl,
  getApiKey,
  isConfigured,
  buildIdempotencyKey,
  request,
  syncState,
  reportJobResults,
  listApplications,
  getApplication,
  decideApplication,
  scheduleInterview,
  syncRoles,
  listEvents,
  upsertEventRegistration,
  cancelEventRegistration,
  verifyUser,
  getStats,
  listAnnouncements
};
