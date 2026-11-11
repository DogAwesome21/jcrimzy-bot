"use strict";

const REQUEST_TIMEOUT_MS = 8000;

const KEYS = {
  snapshot: "jcrimzybot:snapshot",
  cases: "jcrimzybot:cases",
  queue: "jcrimzybot:queue",
  heartbeat: "jcrimzybot:heartbeat",
  result: (jobId) => `jcrimzybot:result:${jobId}`
};

const getCredentials = () => {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "").trim();
  return url && token ? { url, token } : null;
};

const getSecret = () => (process.env.WEBSYNC_SECRET || "").trim();

const isConfigured = () => Boolean(getCredentials() && getSecret());

const command = async (args) => {
  const credentials = getCredentials();
  if (!credentials) throw new Error("Upstash is not configured.");
  const response = await fetch(credentials.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${credentials.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    throw new Error(`Upstash request failed (${response.status}): ${data.error || "no details"}`);
  }
  return data.result;
};

module.exports = { KEYS, getSecret, isConfigured, command };
