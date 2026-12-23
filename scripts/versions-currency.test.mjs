// Version currency gate for the public site (Overview#24, globalenterprise#21).
// Pins must be the latest stable at refresh time; renovate.json must target gh-pages and never automerge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

// The versions this repo has adopted. Renovate moves them with the lockfiles
// (customManagers in renovate.json), so keep the `"name": "x.y.z"` and
// `name: "...", want: "..."` shapes.
const LATEST_STABLE = {
  "astro": "7.5.2",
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
const TYPESCRIPT_HELD = { name: "typescript", want: "6.0.3" };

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
  test(name + " is pinned at " + want, () => {
    assert.equal(lockVersion(name), want);
  });
}

test("typescript is held at 6.x as recorded", () => {
  assert.equal(lockVersion(TYPESCRIPT_HELD.name), TYPESCRIPT_HELD.want);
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
  { dir: "infra/node26-modernization/ringomeet", name: "@playwright/test", want: "1.66.1" },
  { dir: "infra/node26-modernization/stripedonate", name: "stripe", want: "23.4.0" },
  { dir: "e2e", name: "@playwright/test", want: "1.66.1" },
];
for (const s of SUB_PINS) {
  test(s.dir + " " + s.name + " is pinned at " + s.want, () => {
    const l = JSON.parse(readFileSync(join(root, s.dir, "package-lock.json"), "utf8"));
    assert.equal(l.packages["node_modules/" + s.name]?.version, s.want);
  });
}

// Majors (Overview#24): helmet 9.0.0 goes in its own reviewed MR, so helmet stays on 8.x.
const HELMET_HELD = { name: "helmet", want: "9.0.0" };
test("ringomeet helmet is held at " + HELMET_HELD.want + " (major 9.0.0 in its own MR)", () => {
  const l = JSON.parse(readFileSync(join(root, "infra/node26-modernization/ringomeet/package-lock.json"), "utf8"));
  assert.equal(l.packages["node_modules/" + HELMET_HELD.name]?.version, HELMET_HELD.want);
});

// Renovate moves a recorded version in the same MR as the lockfile. Without this
// every update leaves the constants above behind (#24). A pin no pattern matches
// would go stale again, so require the patterns to see exactly the recorded ones.
test("renovate.json tracks every version recorded in this file", () => {
  const path = "scripts/versions-currency.test.mjs";
  const source = readFileSync(join(root, path), "utf8");
  const found = (json("renovate.json").customManagers ?? [])
    .filter((m) => m.managerFilePatterns.some((p) => new RegExp(p.slice(1, -1)).test(path)))
    .flatMap((m) => m.matchStrings.flatMap((r) => [...source.matchAll(new RegExp(r, "g"))]))
    .map((x) => x.groups.depName + "@" + x.groups.currentValue);
  const recorded = [
    ...Object.entries(LATEST_STABLE).map(([name, want]) => name + "@" + want),
    ...[TYPESCRIPT_HELD, HELMET_HELD, ...SUB_PINS].map((s) => s.name + "@" + s.want),
  ];
  assert.deepEqual(found.sort(), recorded.sort());
});
