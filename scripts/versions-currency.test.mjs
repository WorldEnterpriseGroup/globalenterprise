// Version currency gate for the public site (Overview#24, globalenterprise#21).
// Pins must be the latest stable at refresh time; renovate.json must target gh-pages and never automerge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

// Latest stable on the npm registry, read on 2026-12-11. Rev these with each refresh.
const LATEST_STABLE = {
  "astro": "7.5.1",
  "@astrojs/mdx": "8.2.0",
  "@astrojs/sitemap": "3.7.8",
  "@astrojs/rss": "4.0.20",
  "@astrojs/markdown-remark": "7.4.0",
  "@astrojs/check": "0.9.12",
  "tailwindcss": "4.3.5",
  "@tailwindcss/vite": "4.3.5",
  "@tailwindcss/typography": "0.5.20",
};
// typescript: latest is 7.0.2, but @astrojs/check 0.9.12 peers ^5 || ^6, so 6.x is held (see renovate.json).
const TYPESCRIPT_HELD = "6.0.3";

const lock = json("package-lock.json");
const lockVersion = (name) => lock.packages["node_modules/" + name]?.version;

test("renovate.json targets gh-pages and never automerges", () => {
  const r = json("renovate.json");
  assert.deepEqual(r.baseBranches, ["gh-pages"]);
  assert.equal(r.automerge, false);
  assert.equal(r.lockFileMaintenance?.automerge, false);
  for (const rule of r.packageRules ?? []) {
    assert.notEqual(rule.automerge, true, "packageRule automerges: " + rule.description);
  }
});

test("renovate.json holds typescript below 7 with a revisit date", () => {
  const r = json("renovate.json");
  const rule = (r.packageRules ?? []).find((x) => x.matchPackageNames?.includes("typescript"));
  assert.equal(rule?.allowedVersions, "<7.0.0");
  assert.match(rule?.description ?? "", /2027-02-28/);
});

for (const [name, want] of Object.entries(LATEST_STABLE)) {
  test(name + " is pinned at latest stable " + want, () => {
    assert.equal(lockVersion(name), want);
  });
}

test("typescript is held at 6.x as recorded", () => {
  assert.equal(lockVersion("typescript"), TYPESCRIPT_HELD);
});

test("gh-pages pins are declared in package.json", () => {
  const p = json("package.json");
  const declared = { ...p.dependencies, ...p.devDependencies };
  for (const name of Object.keys(LATEST_STABLE)) {
    assert.ok(declared[name], name + " missing from package.json");
  }
});

// Sub-packages outside the root site (Overview#24, infrastructure#1169).
const SUB_PINS = [
  { dir: "infra/node26-modernization/ringomeet", name: "@playwright/test", want: "1.66.0" },
  { dir: "infra/node26-modernization/stripedonate", name: "stripe", want: "23.3.0" },
  { dir: "e2e", name: "@playwright/test", want: "1.66.0" },
];
for (const s of SUB_PINS) {
  test(s.dir + " " + s.name + " is pinned at latest stable " + s.want, () => {
    const l = JSON.parse(readFileSync(join(root, s.dir, "package-lock.json"), "utf8"));
    assert.equal(l.packages["node_modules/" + s.name]?.version, s.want);
  });
}

// Majors and image pairs (Overview#24). helmet 9 reviewed: contentSecurityPolicy and
// crossOriginEmbedderPolicy options used by ringomeet/server.mjs are unchanged in its README.
test("ringomeet helmet is pinned at 9.0.0 (major reviewed)", () => {
  const l = JSON.parse(readFileSync(join(root, "infra/node26-modernization/ringomeet/package-lock.json"), "utf8"));
  assert.equal(l.packages["node_modules/helmet"]?.version, "9.0.0");
});
test("e2e Playwright version matches the CI Playwright image tag", () => {
  const l = JSON.parse(readFileSync(join(root, "e2e/package-lock.json"), "utf8"));
  const v = l.packages["node_modules/@playwright/test"]?.version;
  const ci = readFileSync(join(root, ".gitlab-ci.yml"), "utf8");
  assert.ok(ci.includes("playwright:v" + v + "-noble@sha256:"), "CI image tag is not v" + v + "-noble");
});
