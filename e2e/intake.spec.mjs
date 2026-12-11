// Live check of the principal-dialogue spam screen (hypervoid/atlas#90).
//
// Every submission here uses the reserved test-sink domain, so even a check
// that wrongly passed would be stored apart by the handler and never mailed to
// info@globalenterprise.com. The handler reports what it did in the
// X-Intake-Outcome header: "test-sink", or "rejected-<class>".
import { test, expect } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";

const SITE = process.env.E2E_BASE_URL || "https://globalenterprise.com";
const SINK_DOMAIN = process.env.E2E_SINK_DOMAIN || "e2e.globalenterprise.test";
const RUN = process.env.CI_JOB_ID || randomUUID().slice(0, 8);
const MIN_FILL_MS = 6_500;
const USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) GlobalEnterpriseIntakeE2E/1.0 (+https://git.developerdojo.org/WorldEnterpriseGroup/globalenterprise)";

test.use({ userAgent: USER_AGENT });

async function openForm(page) {
  await page.goto(`${SITE}/contact/`, { waitUntil: "domcontentloaded" });
  const form = page.locator("form#contact-form[data-intake-challenge]");
  await expect(form, "the deployed contact page carries the intake challenge").toBeVisible();
  // The browser fetches and solves the challenge on load.
  await expect(form.locator('input[name="intake_proof"]')).not.toHaveValue("", { timeout: 30_000 });
  return form;
}

async function fillGenuine(form, overrides = {}) {
  const values = {
    name: "Atlas Ninety E2E",
    title: "Automated intake check",
    email: `run-${RUN}-${randomUUID().slice(0, 6)}@${SINK_DOMAIN}`,
    organization: "Global Enterprise CI",
    mandate: "Automated check that a genuine principal dialogue reaches the handler and is stored in the test sink, not mailed.",
    ...overrides,
  };
  await form.locator("#contact-name").fill(values.name);
  await form.locator("#contact-title").fill(values.title);
  await form.locator("#contact-email").fill(values.email);
  await form.locator("#contact-organization").fill(values.organization);
  await form.locator("#contact-role").selectOption("other_cross_functional");
  await form.locator("#contact-context").selectOption("enterprise_transformation_change_architecture");
  await form.locator("#contact-mandate").fill(values.mandate);
  await form.locator("#contact-consent").check();
}

async function submitAndReadOutcome(page, form) {
  const posted = page.waitForResponse((reply) => reply.request().method() === "POST" && /\/api\/(contact|brief)-request/.test(reply.url()), { timeout: 60_000 });
  await form.locator('button[type="submit"]').click();
  const reply = await posted;
  return { status: reply.status(), outcome: reply.headers()["x-intake-outcome"] || "" };
}

test("a genuine submission is accepted into the test sink and reaches the thank-you page", async ({ page }) => {
  const form = await openForm(page);
  await fillGenuine(form);
  await page.waitForTimeout(MIN_FILL_MS);
  const { status, outcome } = await submitAndReadOutcome(page, form);
  expect(status).toBe(303);
  expect(outcome).toBe("test-sink");
  await expect(page).toHaveURL(/\/contact\/thanks\/?/);
});

test("a filled honeypot is rejected and nothing is sent", async ({ page }) => {
  const form = await openForm(page);
  await fillGenuine(form);
  await form.locator('input[name="_honey"]').evaluate((input) => { input.value = "https://bot.example"; });
  await page.waitForTimeout(MIN_FILL_MS);
  const { status, outcome } = await submitAndReadOutcome(page, form);
  expect(status).toBe(303);
  expect(outcome).toBe("rejected-verify");
  await expect(page).toHaveURL(/[?&]intake=verify/);
  await expect(page.locator("#contact-form-errors")).toContainText("could not verify");
});

test("a link-only mandate is rejected and nothing is sent", async ({ page }) => {
  const form = await openForm(page);
  await fillGenuine(form, { mandate: "more helpful hints https://peaksview.example/two-bedroom-forest-chalet/" });
  await page.waitForTimeout(MIN_FILL_MS);
  const { status, outcome } = await submitAndReadOutcome(page, form);
  expect(status).toBe(303);
  expect(outcome).toBe("rejected-links");
  await expect(page).toHaveURL(/[?&]intake=links/);
  await expect(page.locator("#contact-form-errors")).toContainText("without links");
});

test("a post sent faster than a person can fill the form is rejected and nothing is sent", async ({ page, request }) => {
  await page.goto(`${SITE}/contact/`, { waitUntil: "domcontentloaded" });
  const endpoint = await page.locator("form#contact-form").getAttribute("action");
  expect(endpoint).toMatch(/^https:\/\//);
  const origin = new URL(SITE).origin;

  const challengeReply = await request.get(endpoint, { headers: { origin, accept: "application/json", "user-agent": USER_AGENT } });
  expect(challengeReply.status()).toBe(200);
  const challenge = await challengeReply.json();
  let number = 0;
  while (createHash("sha256").update(`${challenge.salt}${number}`).digest("hex") !== challenge.challenge) {
    number += 1;
    if (number > challenge.maxnumber) throw new Error("challenge had no solution");
  }
  const proof = Buffer.from(JSON.stringify({ algorithm: challenge.algorithm, challenge: challenge.challenge, number, salt: challenge.salt, signature: challenge.signature })).toString("base64");

  const reply = await request.post(endpoint, {
    maxRedirects: 0,
    headers: { origin, "user-agent": USER_AGENT },
    form: {
      form_kind: "principal-dialogue",
      name: "Atlas Ninety E2E",
      title: "Automated intake check",
      email: `run-${RUN}-fast@${SINK_DOMAIN}`,
      organization: "Global Enterprise CI",
      reader_role: "other_cross_functional",
      conversation_context: "enterprise_transformation_change_architecture",
      mandate: "Automated check that a post sent within a second of loading the form is refused.",
      consent: "yes",
      _honey: "",
      intake_proof: proof,
    },
  });
  expect(reply.status()).toBe(303);
  expect(reply.headers()["x-intake-outcome"]).toBe("rejected-verify");
  expect(reply.headers().location).toMatch(/[?&]intake=verify/);
});
