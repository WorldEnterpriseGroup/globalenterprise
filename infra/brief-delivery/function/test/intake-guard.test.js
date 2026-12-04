import test from "node:test";
import assert from "node:assert/strict";
import {
  REJECTION_CLASS,
  REJECTION_MESSAGES,
  anonymizeIp,
  countLinks,
  createChallenge,
  deriveChallengeKey,
  encodeProof,
  isTestSinkEmail,
  proseOf,
  screenDialogue,
  slidingWindow,
  solveChallenge,
  validateDialogueFields,
  verifyProof,
} from "../src/intake-guard.js";
import { knownContactValue, processDialogue } from "../src/index.js";

const KEY = deriveChallengeKey("unit-test-material");
const MAX = 2_000;
const NOW = Date.UTC(2026, 10, 17, 12, 0, 0);

function proofAt(issuedAt, key = KEY) {
  const challenge = createChallenge({ key, now: issuedAt, maxNumber: MAX });
  return encodeProof({ ...challenge, number: solveChallenge(challenge) });
}

function validBody(overrides = {}) {
  return {
    form_kind: "principal-dialogue",
    name: "Ada Reader",
    title: "Chief Operating Officer",
    email: "ada.reader@example-agency.gov",
    organization: "Example Agency",
    reader_role: "enterprise_cio_coo_portfolio",
    conversation_context: "enterprise_transformation_change_architecture",
    decision_horizon: "next_90_days",
    system_scale: "enterprise_institution",
    mandate: "We need to decide how to sequence the modernization of our case management platform across three regions.",
    consent: "yes",
    _honey: "",
    intake_proof: proofAt(NOW - 30_000),
    ...overrides,
  };
}

function fakeDeps(overrides = {}) {
  const used = new Set();
  const windows = new Map();
  return {
    key: KEY,
    knownValue: knownContactValue,
    limits: { powMaxNumber: MAX, minFillMs: 5_000, perIpPerHour: 5, perEmailPerHour: 5, globalPerHour: 30 },
    sinkDomains: ["e2e.globalenterprise.test"],
    consumeChallenge: async (id) => {
      if (used.has(id)) return false;
      used.add(id);
      return true;
    },
    rateLimit: async (key, limit) => {
      const next = slidingWindow(windows.get(key), NOW, limit);
      if (!next) return false;
      windows.set(key, next);
      return true;
    },
    ...overrides,
  };
}

// ---- field validation -------------------------------------------------------

test("a genuine principal-dialogue post passes every field check", () => {
  const result = validateDialogueFields(validBody(), knownContactValue);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.fields.email, "ada.reader@example-agency.gov");
});

test("required fields, lengths and formats are enforced server-side", () => {
  const cases = [
    [{ name: "" }, "field_required", "name"],
    [{ title: "   " }, "field_required", "title"],
    [{ organization: "" }, "field_required", "organization"],
    [{ email: "" }, "field_required", "email"],
    [{ email: "not-an-email" }, "field_format", "email"],
    [{ email: "reader@localhost" }, "field_format", "email"],
    [{ name: "A" }, "field_length", "name"],
    [{ name: "x".repeat(121) }, "field_length", "name"],
    [{ mandate: "too short" }, "field_length", "mandate"],
    [{ mandate: "y".repeat(4001) }, "field_length", "mandate"],
    [{ reader_role: "" }, "field_required", "reader_role"],
    [{ reader_role: "made_up_role" }, "field_format", "reader_role"],
    [{ conversation_context: "Enterprise transformation and change architecture" }, "field_format", "conversation_context"],
    [{ decision_horizon: "whenever" }, "field_format", "decision_horizon"],
    [{ system_scale: "<script>" }, "field_format", "system_scale"],
    [{ consent: "" }, "field_required", "consent"],
    [{ phone: "call me maybe" }, "field_format", "phone"],
  ];
  for (const [override, reason, field] of cases) {
    const result = validateDialogueFields(validBody(override), knownContactValue);
    assert.equal(result.ok, false, JSON.stringify(override));
    assert.equal(result.reason, reason, JSON.stringify(override));
    assert.equal(result.field, field, JSON.stringify(override));
  }
  assert.equal(validateDialogueFields(validBody({ phone: "+1 (929) 229-2918 ext. 12" }), knownContactValue).ok, true);
});

test("header injection in single-line fields is refused, not stripped", () => {
  for (const [field, value] of [
    ["email", "victim@example.com\r\nBcc: list@example.net"],
    ["email", "victim@example.com\nCc: a@b.c"],
    ["name", "Ada\r\nSubject: hi"],
    ["organization", "Example\u2028Agency"],
    ["title", "COO\u0000"],
  ]) {
    const result = validateDialogueFields(validBody({ [field]: value }), knownContactValue);
    assert.equal(result.ok, false, `${field}=${JSON.stringify(value)}`);
    assert.equal(result.reason, "header_injection");
  }
  // A multi-line mandate is normal prose.
  assert.equal(validateDialogueFields(validBody({ mandate: "Line one of the decision we face.\r\nLine two with the horizon and stakes." }), knownContactValue).ok, true);
});

test("links are refused in names and titles; domain-style organization names stay allowed", () => {
  for (const [field, value] of [
    ["name", "https://casino.example"],
    ["name", "best-bonus.top"],
    ["name", "ada@example.com"],
    ["title", "visit www.example.ru"],
    ["title", "<a href=x>CEO</a>"],
    ["organization", "http://spam.example"],
    ["organization", "[url=https://x.example]Org[/url]"],
  ]) {
    const result = validateDialogueFields(validBody({ [field]: value }), knownContactValue);
    assert.equal(result.reason, "link_in_identity", `${field}=${value}`);
  }
  assert.equal(validateDialogueFields(validBody({ organization: "Booking.com" }), knownContactValue).ok, true);
});

test("real spam bodies from info@taomgt.com are refused by the content rules", () => {
  const samples = [
    ["Recommended Reading <a href=https://toast-wallet.net>toast wallet passphrase</a>", "markup_link"],
    ["have a peek at these guys <a href=https://briancrabs.at>bclub cc</a>", "markup_link"],
    ["найти это [url=http://republic24.top]Красный Луч МЕФ[/url]", "markup_link"],
    ["thanks, interesting read _________________ <a href=\"https://registraciyabonus.courses/play-fortuna/\">play fortuna</a>", "markup_link"],
    ["Health check-up <a href=\"\"> https://vardin.fo/wp-content/uploads/2026/10/kob-tramadol</a>", "markup_link"],
    ["more helpful hints https://peaksview.me/two-bedroom-forest-chalet/", "link_only"],
    ["Read the news https://telegra.ph/Read-the-latest-news and https://telegra.ph/again", "too_many_links"],
  ];
  for (const [mandate, reason] of samples) {
    const result = validateDialogueFields(validBody({ mandate }), knownContactValue);
    assert.equal(result.ok, false, mandate);
    assert.equal(result.reason, reason, mandate);
    assert.equal(REJECTION_CLASS[result.reason], "links");
  }
  // One reference link inside real prose is still allowed.
  assert.equal(validateDialogueFields(validBody({ mandate: "Our published strategy is at https://agency.example/strategy and we need help sequencing its delivery." }), knownContactValue).ok, true);
});

test("link counting and prose extraction", () => {
  assert.equal(countLinks("a https://x.example b www.y.example c"), 2);
  assert.equal(proseOf("<a href=https://x.example>go</a> [url=z]w[/url]"), "gow");
});

// ---- proof-of-work and time-to-submit ----------------------------------------

test("a solved challenge verifies once the minimum fill time has passed", () => {
  const result = verifyProof(proofAt(NOW - 6_000), { key: KEY, now: NOW, maxNumber: MAX });
  assert.equal(result.ok, true, JSON.stringify(result));
});

test("a submission faster than the minimum fill time is refused", () => {
  assert.equal(verifyProof(proofAt(NOW - 1_000), { key: KEY, now: NOW, maxNumber: MAX }).reason, "too_fast");
});

test("expired, forged, tampered, missing and malformed proofs are refused", () => {
  assert.equal(verifyProof("", { key: KEY, now: NOW }).reason, "challenge_missing");
  assert.equal(verifyProof("%%%not-base64%%%", { key: KEY, now: NOW }).reason, "challenge_invalid");
  assert.equal(verifyProof(Buffer.from("[]").toString("base64"), { key: KEY, now: NOW }).reason, "challenge_invalid");
  assert.equal(verifyProof(proofAt(NOW - 3 * 60 * 60 * 1000), { key: KEY, now: NOW, maxNumber: MAX }).reason, "challenge_expired");
  assert.equal(verifyProof(proofAt(NOW - 10_000, deriveChallengeKey("attacker")), { key: KEY, now: NOW, maxNumber: MAX }).reason, "challenge_invalid");

  const challenge = createChallenge({ key: KEY, now: NOW - 10_000, maxNumber: MAX });
  const number = solveChallenge(challenge);
  const wrongNumber = encodeProof({ ...challenge, number: number === 0 ? 1 : number - 1 });
  assert.equal(verifyProof(wrongNumber, { key: KEY, now: NOW, maxNumber: MAX }).reason, "challenge_invalid");
  // Moving the issue time back to dodge the fill-time check breaks the hash.
  const backdated = encodeProof({ ...challenge, number, salt: challenge.salt.replace(/issued=\d+/, `issued=${NOW - 60_000}`) });
  assert.equal(verifyProof(backdated, { key: KEY, now: NOW, maxNumber: MAX }).reason, "challenge_invalid");
});

test("the challenge is in Altcha v1 wire format and the key is required", () => {
  const challenge = createChallenge({ key: KEY, now: NOW, maxNumber: MAX });
  assert.deepEqual(Object.keys(challenge).sort(), ["algorithm", "challenge", "maxnumber", "salt", "signature"]);
  assert.equal(challenge.algorithm, "SHA-256");
  assert.match(challenge.salt, /\?expires=\d+&issued=\d+$/);
  assert.throws(() => createChallenge({ key: null }), /not_configured/);
  assert.throws(() => deriveChallengeKey(""), /not_configured/);
});

// ---- rate limits ---------------------------------------------------------------

test("sliding window allows up to the limit per hour and forgets old entries", () => {
  let window = [];
  for (let index = 0; index < 3; index += 1) window = slidingWindow(window, NOW + index, 3);
  assert.equal(window.length, 3);
  assert.equal(slidingWindow(window, NOW + 10, 3), null);
  assert.deepEqual(slidingWindow(window, NOW + 60 * 60 * 1000 + 5, 3), [NOW + 60 * 60 * 1000 + 5]);
  assert.deepEqual(slidingWindow("garbage", NOW, 1), [NOW]);
});

test("per-IP, per-email and global caps each stop a burst", async () => {
  const deps = fakeDeps();
  for (let index = 0; index < 5; index += 1) {
    assert.equal((await screenDialogue(validBody({ email: `ada${index}@example-agency.gov`, intake_proof: proofAt(NOW - 30_000 - index) }), { remoteIp: "198.51.100.7", now: NOW, deps })).ok, true);
  }
  const sixth = await screenDialogue(validBody({ email: "ada6@example-agency.gov", intake_proof: proofAt(NOW - 40_000) }), { remoteIp: "198.51.100.7", now: NOW, deps });
  assert.equal(sixth.reason, "rate_ip");
  assert.equal(sixth.outcome, "busy");

  const emailDeps = fakeDeps();
  for (let index = 0; index < 5; index += 1) {
    await screenDialogue(validBody({ intake_proof: proofAt(NOW - 30_000 - index) }), { remoteIp: `198.51.100.${index}`, now: NOW, deps: emailDeps });
  }
  assert.equal((await screenDialogue(validBody({ intake_proof: proofAt(NOW - 50_000) }), { remoteIp: "203.0.113.9", now: NOW, deps: emailDeps })).reason, "rate_email");

  const globalDeps = fakeDeps({ limits: { powMaxNumber: MAX, globalPerHour: 3 } });
  for (let index = 0; index < 3; index += 1) {
    assert.equal((await screenDialogue(validBody({ email: `g${index}@example-agency.gov`, intake_proof: proofAt(NOW - 30_000 - index) }), { remoteIp: `192.0.2.${index}`, now: NOW, deps: globalDeps })).ok, true);
  }
  assert.equal((await screenDialogue(validBody({ email: "g9@example-agency.gov", intake_proof: proofAt(NOW - 60_000) }), { remoteIp: "192.0.2.99", now: NOW, deps: globalDeps })).reason, "rate_global");
  // The test sink is exempt from the global cap so CI never starves visitors.
  const sink = await screenDialogue(validBody({ email: "ci@e2e.globalenterprise.test", intake_proof: proofAt(NOW - 70_000) }), { remoteIp: "192.0.2.100", now: NOW, deps: globalDeps });
  assert.equal(sink.ok, true);
  assert.equal(sink.sink, true);
});

// ---- the pipeline ----------------------------------------------------------------

test("honeypot, missing proof, too-fast and replayed posts are refused before anything else", async () => {
  const deps = fakeDeps();
  assert.equal((await screenDialogue(validBody({ _honey: "http://bot.example" }), { now: NOW, deps })).reason, "honeypot");
  assert.equal((await screenDialogue(validBody({ intake_proof: "" }), { now: NOW, deps })).reason, "challenge_missing");
  assert.equal((await screenDialogue(validBody({ intake_proof: proofAt(NOW - 500) }), { now: NOW, deps })).reason, "too_fast");
  const proof = proofAt(NOW - 20_000);
  assert.equal((await screenDialogue(validBody({ intake_proof: proof }), { remoteIp: "192.0.2.1", now: NOW, deps })).ok, true);
  const replay = await screenDialogue(validBody({ intake_proof: proof }), { remoteIp: "192.0.2.2", now: NOW, deps });
  assert.equal(replay.reason, "challenge_replayed");
  assert.equal(replay.outcome, "verify");
});

test("every rejection class has a clear message for a person", () => {
  for (const outcome of new Set(Object.values(REJECTION_CLASS))) {
    assert.ok(REJECTION_MESSAGES[outcome]?.length > 20, outcome);
  }
});

function pipelineDeps(screen) {
  const calls = { sent: [], written: [], rejections: [], dataverse: 0 };
  return {
    calls,
    deps: {
      screen,
      recordRejection: async (decision) => { calls.rejections.push(decision); },
      writeRecord: async (path, record) => { calls.written.push({ path, record: structuredClone(record) }); },
      sendEmail: async (record) => { calls.sent.push(record.email); return "message-id"; },
      syncDataverse: async () => { calls.dataverse += 1; return null; },
    },
  };
}

test("rejected posts are counted and never stored as contacts or mailed", async () => {
  for (const body of [
    validBody({ _honey: "filled" }),
    validBody({ intake_proof: proofAt(NOW - 1_000) }),
    validBody({ mandate: "Recommended Reading <a href=https://toast-wallet.net>toast wallet</a>" }),
    validBody({ mandate: "more helpful hints https://peaksview.me/two-bedroom-forest-chalet/" }),
  ]) {
    const { calls, deps } = pipelineDeps(fakeDeps());
    const result = await processDialogue(body, { remoteIp: "198.51.100.1", now: new Date(NOW) }, deps);
    assert.equal(result.kind, "rejected");
    assert.equal(calls.sent.length, 0);
    assert.equal(calls.written.length, 0);
    assert.equal(calls.dataverse, 0);
    assert.equal(calls.rejections.length, 1);
  }
});

test("a marked test-sink submission passes every check, is stored apart and is never mailed", async () => {
  const { calls, deps } = pipelineDeps(fakeDeps());
  const result = await processDialogue(validBody({ name: "Atlas Ninety E2E", email: "run-1@e2e.globalenterprise.test" }), { remoteIp: "198.51.100.2", now: new Date(NOW) }, deps);
  assert.equal(result.kind, "sink");
  assert.equal(calls.sent.length, 0);
  assert.equal(calls.dataverse, 0);
  assert.equal(calls.written.length, 1);
  assert.match(calls.written[0].path, /^intake-test-sink\//);
  assert.equal(calls.written[0].record.test, true);
  assert.equal(calls.written[0].record.delivery.status, "test-sink");
  assert.ok(isTestSinkEmail("x@E2E.GlobalEnterprise.test", ["e2e.globalenterprise.test"]));
  assert.equal(isTestSinkEmail("x@globalenterprise.test.evil.example", ["e2e.globalenterprise.test"]), false);
});

test("a genuine submission is stored, mailed exactly once and projected", async () => {
  const { calls, deps } = pipelineDeps(fakeDeps());
  const result = await processDialogue(validBody(), { remoteIp: "198.51.100.3", sourceUrl: "https://globalenterprise.com/contact/", now: new Date(NOW) }, deps);
  assert.equal(result.kind, "accepted");
  assert.deepEqual(calls.sent, ["ada.reader@example-agency.gov"]);
  assert.equal(calls.dataverse, 1);
  assert.match(calls.written.at(-1).path, /^contacts\/2026-11\//);
  const record = calls.written.at(-1).record;
  assert.equal(record.delivery.status, "sent");
  assert.equal(record.context, "Enterprise transformation and change architecture");
  assert.equal(record.decisionHorizon, "Next 90 days");
});

test("the legacy `context` alias still reaches the taxonomy", async () => {
  const { deps } = pipelineDeps(fakeDeps());
  const body = validBody({ context: "enterprise_transformation_change_architecture" });
  delete body.conversation_context;
  assert.equal((await processDialogue(body, { now: new Date(NOW) }, deps)).kind, "accepted");
});

test("logs carry a truncated salted IP hash, never the address", () => {
  const hashed = anonymizeIp("198.51.100.7");
  assert.match(hashed, /^[0-9a-f]{12}$/);
  assert.equal(hashed.includes("198"), false);
  assert.equal(anonymizeIp(""), "none");
});
