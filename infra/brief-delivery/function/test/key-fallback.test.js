// The key that signs challenges and encrypts unsubscribe tokens comes from the
// unsubscribe secret only. This file stands alone so that no other test has
// filled the module's key cache before it runs.
import test from "node:test";
import assert from "node:assert/strict";

delete process.env.KEY_VAULT_URI;
delete process.env.UNSUBSCRIBE_TOKEN_SECRET_NAME;
delete process.env.UNSUBSCRIBE_TOKEN_KEY;
process.env.NURTURE_WEBHOOK_SECRET = "dummy-retired-secret";
// A named storage account gets a report post past the storage check; Turnstile
// then refuses it before anything touches the network.
process.env.BRIEF_STORAGE_ACCOUNT_NAME = "dummyaccount";
process.env.TURNSTILE_REQUIRED = "true";

const { briefRequest, projectBriefRecord } = await import("../src/index.js");

function challengeRequest() {
  return { method: "GET", headers: new Headers({ origin: "https://globalenterprise.com" }) };
}

test("no challenge is issued from any secret but the unsubscribe key", async () => {
  const result = await briefRequest(challengeRequest(), {});
  assert.equal(result.status, 503);
});

test("a report request is refused when only the retired secret is set", async () => {
  const request = {
    method: "POST",
    headers: new Headers({ origin: "https://globalenterprise.com", "content-type": "application/json" }),
    text: async () => JSON.stringify({ email: "reader@e2e.globalenterprise.test", report: "ai-governance-controls", consent: "yes" }),
  };
  const result = await briefRequest(request, { error() {} });
  assert.equal(result.status, 503);
});

// After the refusals on purpose: the challenge key is cached once found.
test("the unsubscribe key alone issues a challenge", async () => {
  process.env.UNSUBSCRIBE_TOKEN_KEY = "dummy-unsubscribe-key";
  const result = await briefRequest(challengeRequest(), {});
  assert.equal(result.status, 200);
});

test("the CRM projection syncs a report request and skips a principal dialogue", async () => {
  const synced = [];
  const sync = async (record) => synced.push(record.id);
  await projectBriefRecord({ id: "report-request" }, sync);
  await projectBriefRecord({ id: "dialogue", kind: "principal-dialogue" }, sync);
  assert.deepEqual(synced, ["report-request"]);
});
