import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { checkPublicOutput } from "./check-public-output.mjs";

function site(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "public-output-"));
  const files = { "index.html": "<p>hello</p>", CNAME: "example.com", ".nojekyll": "", ...extra };
  for (const [name, content] of Object.entries(files)) {
    if (content === null) continue;
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

function run(extra) {
  const dir = site(extra);
  try {
    return checkPublicOutput(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Built from parts so this file never holds a string the check would flag.
const host = ["git", "developerdojo", "org"].join(".");
const ref = ["WorldEnterpriseGroup/example", "1"].join("#");

test("a clean site passes", () => {
  assert.deepEqual(run({ "a/page.html": '<a href="/a/page#1">x</a>', "s.css": "a{color:#123}" }), []);
});

test("root files are required", () => {
  for (const name of ["index.html", "CNAME", ".nojekyll"]) {
    assert.match(run({ [name]: null }).join(), /missing at the root/);
  }
});

test("agent files are refused", () => {
  assert.match(run({ "x/CLAUDE.md": "" }).join(), /agent instruction/);
});

test("internal hosts and item references are refused, without echoing them", () => {
  const problems = run({ "app.js": `// ${host}`, "data.json": JSON.stringify({ note: ref }) }).join("\n");
  assert.match(problems, /app\.js: internal host/);
  assert.match(problems, /data\.json: work item reference/);
  assert.ok(!problems.includes(host) && !problems.includes(ref));
});

// [name, number] pairs, joined here so this file never holds a full reference.
const REFERENCES = [
  ["hypervoid/atlas", 90],
  ["Overview", 24],
  ["infrastructure", 507],
  ["atlas", 90],
  ["globalenterprise", 23],
  ["FocusApiary/devices/overview", 107],
];

for (const [name, number] of REFERENCES) {
  for (const mark of ["#", "!"]) {
    test(`a reference to ${name} with ${mark} is refused`, () => {
      const reference = `${name}${mark}${number}`;
      for (const text of [`<!-- see ${reference}. -->`, `<p>(${reference})</p>`, `// ${reference}: why`]) {
        assert.deepEqual(run({ "page.html": text }), ["page.html: work item reference (1)"], text);
      }
    });
  }
}

const HARMLESS = {
  "normal page text": "<p>Our infrastructure! 24 projects. Overview: #1 in service, atlas 90, Overview #24.</p>",
  colours: "a{color:#fff;background:#123456}.atlas{color:#90abcd}/* infrastructure#90abcd */",
  anchors: '<a href="#24">a</a><a href="/overview#24">b</a><a href="overview#24">c</a><a href=\'atlas#90\'>d</a><a href=overview#2>e</a>',
  "phone numbers": '<a href="tel:+15550100#24">+1 (555) 010-0123 #24</a><p>555-0100#90</p>',
  "minified scripts": "function a(){return!1}switch(!0){case!1:return!0}",
};

for (const [kind, text] of Object.entries(HARMLESS)) {
  test(`${kind} pass`, () => {
    assert.deepEqual(run({ "page.html": text }), []);
  });
}
