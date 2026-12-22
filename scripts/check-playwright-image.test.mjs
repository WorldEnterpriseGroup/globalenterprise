// The live form test (contact-intake-e2e) runs @playwright/test inside a browser
// image; an image that lags the package has no browser to launch (#23).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { playwrightImageProblems } from "./check-playwright-image.mjs";

const DIGEST = "sha256:" + "a".repeat(64);
const image = (tag) => `  image: "\${IMAGE_REGISTRY}/mcr-proxy/playwright:${tag}"\n`;

function repo({ ci, declared = "1.66.1", locked = "1.66.1" }) {
  const root = mkdtempSync(join(tmpdir(), "pw-image-"));
  mkdirSync(join(root, "e2e"));
  writeFileSync(join(root, ".gitlab-ci.yml"), "contact-intake-e2e:\n" + ci);
  writeFileSync(join(root, "e2e/package.json"), JSON.stringify({ devDependencies: { "@playwright/test": declared } }));
  writeFileSync(join(root, "e2e/package-lock.json"), JSON.stringify({ packages: { "node_modules/@playwright/test": { version: locked } } }));
  return root;
}

test("a matching image passes", () => {
  assert.deepEqual(playwrightImageProblems(repo({ ci: image(`v1.66.1-noble@${DIGEST}`) })), []);
});

test("an image that lags the package fails", () => {
  const problems = playwrightImageProblems(repo({ ci: image(`v1.66.0-noble@${DIGEST}`) }));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /1\.66\.0.*1\.66\.1/);
});

test("a lockfile that differs from the image fails", () => {
  assert.equal(playwrightImageProblems(repo({ ci: image(`v1.66.1-noble@${DIGEST}`), locked: "1.66.0" })).length, 1);
});

test("an image without a digest fails", () => {
  assert.equal(playwrightImageProblems(repo({ ci: image("v1.66.1-noble") })).length, 1);
});

test("a CI file with no Playwright image fails instead of passing on nothing", () => {
  assert.equal(playwrightImageProblems(repo({ ci: "  image: node:26-alpine\n" })).length, 1);
});
