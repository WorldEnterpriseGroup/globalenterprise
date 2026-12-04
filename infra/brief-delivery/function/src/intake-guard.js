// Spam screening for the public principal-dialogue (contact) form.
//
// Everything here is pure or takes its side effects as injected functions, so
// the rules are unit-tested without Azure. The Function wires the real blob
// store and rate limiter in src/index.js.
//
// Bot protection is a self-hosted proof-of-work in the Altcha v1 wire format
// (https://altcha.org/docs/server-integration): the server issues a signed
// challenge, the browser finds the number, the server re-checks it. No visitor
// data leaves our infrastructure. The challenge salt carries a signed issue
// time, which is also the minimum time-to-submit check: a post that comes back
// faster than a person can fill the form is refused.

import crypto from "node:crypto";

export const POW_ALGORITHM = "SHA-256";
export const PROOF_FIELD = "intake_proof";
export const HONEYPOT_FIELD = "_honey";
export const DEFAULT_TEST_SINK_DOMAINS = Object.freeze(["e2e.globalenterprise.test"]);

export const DEFAULTS = Object.freeze({
  powMaxNumber: 100_000,
  challengeTtlMs: 2 * 60 * 60 * 1000,
  minFillMs: 5_000,
  clockSkewMs: 30_000,
  perIpPerHour: 5,
  perEmailPerHour: 5,
  globalPerHour: 30,
});

// Outcome classes a person can act on. The finer reason is only logged and
// counted; the class is all the browser learns.
export const REJECTION_CLASS = Object.freeze({
  honeypot: "verify",
  challenge_missing: "verify",
  challenge_invalid: "verify",
  challenge_expired: "verify",
  too_fast: "verify",
  challenge_replayed: "verify",
  field_required: "fields",
  field_length: "fields",
  field_format: "fields",
  header_injection: "fields",
  link_in_identity: "links",
  markup_link: "links",
  link_only: "links",
  too_many_links: "links",
  rate_ip: "busy",
  rate_email: "busy",
  rate_global: "busy",
});

export const REJECTION_MESSAGES = Object.freeze({
  verify: "We could not verify this submission. Please wait a few seconds and send it again, or email info@globalenterprise.com.",
  fields: "Please check the form: name, title, organization, a valid work email, your role, the conversation context, a mandate of at least 20 characters, and consent are required.",
  links: "Please describe the mandate in your own words without links or HTML. Names, titles and organizations cannot contain web addresses.",
  busy: "We are receiving many requests right now. Please try again later or email info@globalenterprise.com.",
});

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"'\]]+/gi;
// A bare domain in a name, title or organization ("acme.ru", "shop.top/x").
const BARE_DOMAIN = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|ru|su|top|xyz|info|biz|site|online|shop|store|link|click|life|website|buzz|bid|me|io|co|at|fo|gr|pro|cc|tk|courses|digital|space|fun)\b/i;
const MARKUP_LINK = /<\s*\/?\s*a\b|\[\s*\/?\s*(?:url|link)\b|&lt;\s*\/?\s*a\b/i;
const LINE_BREAK = /[\r\n\u2028\u2029]/;
const SINGLE_LINE_CONTROLS = /[\u0000-\u001f\u007f]/;
const MULTI_LINE_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const EMAIL_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?=.{4,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const PHONE_PATTERN = /^\+?[0-9().\-\s]{3,30}(?:\s*(?:x|ext\.?)\s*[0-9]{1,6})?$/i;

export function countLinks(text) {
  return (String(text ?? "").match(URL_PATTERN) || []).length;
}

/** The words a person actually wrote: links, markup, punctuation and whitespace removed. */
export function proseOf(text) {
  return String(text ?? "")
    .replace(URL_PATTERN, " ")
    .replace(/<[^>]*>|\[[^\]]*\]|&lt;.*?&gt;/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function raw(body, field) {
  const value = body?.[field];
  if (typeof value === "string") return value;
  return value === undefined || value === null ? "" : String(value);
}

function containsLink(value) {
  return countLinks(value) > 0 || BARE_DOMAIN.test(value) || MARKUP_LINK.test(value);
}

/**
 * Validate every field of a principal-dialogue post. Returns
 * `{ ok: true, fields }` with trimmed values, or `{ ok: false, reason, field }`.
 * `knownValue(field, value)` checks select values against the form taxonomy.
 */
export function validateDialogueFields(body, knownValue = () => true) {
  const fields = {};
  const single = [
    ["name", 2, 120, true],
    ["title", 2, 160, true],
    ["organization", 2, 200, true],
    ["email", 6, 254, true],
    ["phone", 0, 40, false],
  ];
  for (const [field, min, max, required] of single) {
    const value = raw(body, field);
    // Refuse, never silently strip, line breaks and other controls in
    // single-line fields: the email becomes the Reply-To header and the
    // organization goes into the mail subject.
    if (LINE_BREAK.test(value) || SINGLE_LINE_CONTROLS.test(value)) return { ok: false, reason: "header_injection", field };
    const trimmed = value.trim();
    if (!trimmed) {
      if (required) return { ok: false, reason: "field_required", field };
      fields[field] = "";
      continue;
    }
    if (trimmed.length < min || trimmed.length > max) return { ok: false, reason: "field_length", field };
    fields[field] = trimmed;
  }
  if (!EMAIL_PATTERN.test(fields.email)) return { ok: false, reason: "field_format", field: "email" };
  fields.email = fields.email.toLowerCase();
  if (fields.phone && !PHONE_PATTERN.test(fields.phone)) return { ok: false, reason: "field_format", field: "phone" };
  // Names and titles never contain a web address. Organizations may be named
  // like a domain ("Booking.com"), so only a scheme, "www." or markup is refused.
  if (containsLink(fields.name) || /[<>@]/.test(fields.name)) return { ok: false, reason: "link_in_identity", field: "name" };
  if (containsLink(fields.title) || /[<>]/.test(fields.title)) return { ok: false, reason: "link_in_identity", field: "title" };
  if (countLinks(fields.organization) > 0 || MARKUP_LINK.test(fields.organization) || /[<>]/.test(fields.organization)) return { ok: false, reason: "link_in_identity", field: "organization" };

  const mandate = raw(body, "mandate").replace(/\r\n?/g, "\n");
  if (MULTI_LINE_CONTROLS.test(mandate)) return { ok: false, reason: "field_format", field: "mandate" };
  const mandateTrimmed = mandate.trim();
  if (!mandateTrimmed) return { ok: false, reason: "field_required", field: "mandate" };
  if (mandateTrimmed.length < 20 || mandateTrimmed.length > 4000) return { ok: false, reason: "field_length", field: "mandate" };
  if (MARKUP_LINK.test(mandateTrimmed)) return { ok: false, reason: "markup_link", field: "mandate" };
  if (countLinks(mandateTrimmed) > 1) return { ok: false, reason: "too_many_links", field: "mandate" };
  if (proseOf(mandateTrimmed).length < 20) return { ok: false, reason: "link_only", field: "mandate" };
  fields.mandate = mandateTrimmed;

  for (const [field, required] of [["reader_role", true], ["conversation_context", true], ["decision_horizon", false], ["system_scale", false]]) {
    const value = raw(body, field).trim();
    if (!value) {
      if (required) return { ok: false, reason: "field_required", field };
      fields[field] = "";
      continue;
    }
    if (value.length > 200 || !knownValue(field, value)) return { ok: false, reason: "field_format", field };
    fields[field] = value;
  }
  if (raw(body, "consent").trim().toLowerCase() !== "yes") return { ok: false, reason: "field_required", field: "consent" };
  return { ok: true, fields };
}

export function honeypotFilled(body) {
  return raw(body, HONEYPOT_FIELD).trim().length > 0;
}

// ---- proof-of-work (Altcha v1 wire format) --------------------------------

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hmacHex(value, key) {
  return crypto.createHmac("sha256", key).update(value).digest("hex");
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a), "utf8");
  const right = Buffer.from(String(b), "utf8");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** Derive the challenge HMAC key from existing secret material (domain-separated by HKDF). */
export function deriveChallengeKey(material) {
  if (!material) throw new Error("intake_challenge_key_not_configured");
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(String(material), "utf8"), Buffer.from("globalenterprise-intake"), Buffer.from("intake-pow-v1"), 32));
}

export function createChallenge({ key, now = Date.now(), ttlMs = DEFAULTS.challengeTtlMs, maxNumber = DEFAULTS.powMaxNumber } = {}) {
  if (!key) throw new Error("intake_challenge_key_not_configured");
  const expires = Math.floor((now + ttlMs) / 1000);
  const salt = `${crypto.randomBytes(12).toString("hex")}?expires=${expires}&issued=${now}`;
  const number = crypto.randomInt(0, maxNumber + 1);
  const challenge = sha256Hex(`${salt}${number}`);
  return { algorithm: POW_ALGORITHM, challenge, maxnumber: maxNumber, salt, signature: hmacHex(challenge, key) };
}

/** Brute-force a challenge the way the browser does. Used by tests. */
export function solveChallenge({ challenge, salt, maxnumber }) {
  for (let number = 0; number <= maxnumber; number += 1) {
    if (sha256Hex(`${salt}${number}`) === challenge) return number;
  }
  return null;
}

export function encodeProof({ algorithm, challenge, number, salt, signature }) {
  return Buffer.from(JSON.stringify({ algorithm, challenge, number, salt, signature }), "utf8").toString("base64");
}

/**
 * Verify a submitted proof. Returns `{ ok: true, challenge, issuedAt }` or
 * `{ ok: false, reason }`. Replay is checked separately because it needs storage.
 */
export function verifyProof(encoded, { key, now = Date.now(), minFillMs = DEFAULTS.minFillMs, ttlMs = DEFAULTS.challengeTtlMs, clockSkewMs = DEFAULTS.clockSkewMs, maxNumber = DEFAULTS.powMaxNumber } = {}) {
  const value = String(encoded ?? "").trim();
  if (!value) return { ok: false, reason: "challenge_missing" };
  if (value.length > 2048) return { ok: false, reason: "challenge_invalid" };
  let payload;
  try {
    payload = JSON.parse(Buffer.from(value, "base64").toString("utf8"));
  } catch {
    return { ok: false, reason: "challenge_invalid" };
  }
  if (!payload || typeof payload !== "object") return { ok: false, reason: "challenge_invalid" };
  const { algorithm, challenge, number, salt, signature } = payload;
  if (algorithm !== POW_ALGORITHM || typeof challenge !== "string" || typeof salt !== "string" || typeof signature !== "string") return { ok: false, reason: "challenge_invalid" };
  if (!Number.isInteger(number) || number < 0 || number > maxNumber) return { ok: false, reason: "challenge_invalid" };
  if (salt.length > 256 || !/^[0-9a-f]{64}$/.test(challenge) || !/^[0-9a-f]{64}$/.test(signature)) return { ok: false, reason: "challenge_invalid" };
  if (!safeEqual(hmacHex(challenge, key), signature)) return { ok: false, reason: "challenge_invalid" };
  if (!safeEqual(sha256Hex(`${salt}${number}`), challenge)) return { ok: false, reason: "challenge_invalid" };
  const query = salt.indexOf("?");
  const params = new URLSearchParams(query >= 0 ? salt.slice(query + 1) : "");
  const expires = Number(params.get("expires"));
  const issuedAt = Number(params.get("issued"));
  if (!params.has("expires") || !params.has("issued") || !Number.isFinite(expires) || !Number.isFinite(issuedAt)) return { ok: false, reason: "challenge_invalid" };
  if (now > expires * 1000 || now - issuedAt > ttlMs + clockSkewMs) return { ok: false, reason: "challenge_expired" };
  if (now - issuedAt < minFillMs) return { ok: false, reason: "too_fast" };
  return { ok: true, challenge, issuedAt };
}

// ---- rate limiting ---------------------------------------------------------

/** Sliding window. Returns the new timestamp list, or null when the limit is reached. */
export function slidingWindow(timestamps, now, limit, windowMs = 60 * 60 * 1000) {
  const recent = (Array.isArray(timestamps) ? timestamps : []).filter((timestamp) => Number.isFinite(timestamp) && timestamp <= now && now - timestamp < windowMs);
  if (recent.length >= limit) return null;
  return [...recent, now];
}

// ---- the screening pipeline ------------------------------------------------

export function isTestSinkEmail(email, sinkDomains) {
  const value = String(email || "").toLowerCase();
  const at = value.lastIndexOf("@");
  if (at < 0) return false;
  const domain = value.slice(at + 1);
  return sinkDomains.some((sink) => domain === String(sink).toLowerCase());
}

/**
 * Run every check, cheapest first. Rejections never reach delivery.
 *
 * deps:
 *   key                       challenge HMAC key (Buffer)
 *   knownValue(field, value)  taxonomy check for select values
 *   consumeChallenge(id)      resolves true the first time an id is seen, false on replay
 *   rateLimit(key, limit)     resolves true when allowed
 *   limits                    overrides of DEFAULTS
 *   sinkDomains               reserved test domains (stored, never mailed)
 */
export async function screenDialogue(body, { remoteIp = "", now = Date.now(), deps }) {
  const limits = { ...DEFAULTS, ...(deps.limits || {}) };
  if (honeypotFilled(body)) return reject("honeypot");
  const proof = verifyProof(body?.[PROOF_FIELD], { key: deps.key, now, minFillMs: limits.minFillMs, ttlMs: limits.challengeTtlMs, maxNumber: limits.powMaxNumber });
  if (!proof.ok) return reject(proof.reason);
  const validation = validateDialogueFields(body, deps.knownValue);
  if (!validation.ok) return reject(validation.reason, validation.field);
  if (!(await deps.consumeChallenge(sha256Hex(proof.challenge)))) return reject("challenge_replayed");
  const { fields } = validation;
  if (!(await deps.rateLimit(`contact-ip:${remoteIp || "unknown"}`, limits.perIpPerHour))) return reject("rate_ip");
  if (!(await deps.rateLimit(`contact-email:${fields.email}`, limits.perEmailPerHour))) return reject("rate_email");
  const sink = isTestSinkEmail(fields.email, deps.sinkDomains || []);
  // Test-sink posts do not count against the global cap, so CI cannot starve
  // real visitors; they still pass every other check.
  if (!sink && !(await deps.rateLimit("contact-global", limits.globalPerHour))) return reject("rate_global");
  return { ok: true, fields, sink };
}

function reject(reason, field) {
  return { ok: false, reason, field, outcome: REJECTION_CLASS[reason] || "verify" };
}

/** A short, salted hash of the client address for logs: enough to see a burst, not to identify a person. */
export function anonymizeIp(ip) {
  return ip ? sha256Hex(`intake-ip:${ip}`).slice(0, 12) : "none";
}
