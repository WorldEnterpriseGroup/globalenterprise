// The brief-delivery template must give no vault access: a deploy would put a
// vault-wide grant back. The Function's grant on its one secret lives in
// FocusApiary/infrastructure (#30).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const DIR = new URL("../infra/brief-delivery/", import.meta.url);
const OWN = /^Microsoft\.(Storage\/storageAccounts|Communication\/communicationServices)$/;

/** Every role assignment must be scoped to the template's own storage or mail service. */
function vaultGrantProblems(source) {
  const resources = [...source.matchAll(/^resource (\w+) '([^'@]+)@[^']*'([\s\S]*?)^\}/gm)].map(([, name, type, body]) => ({ name, type, body }));
  const types = new Map(resources.map(({ name, type }) => [name, type]));
  const problems = resources.filter(({ type }) => /^Microsoft\.KeyVault\//i.test(type)).map(({ name }) => `${name}: a vault resource`);
  let assignments = 0;
  for (const { name, type, body } of resources) {
    if (!/^Microsoft\.Authorization\/roleAssignments$/i.test(type)) continue;
    assignments += 1;
    // Without a scope the role covers a whole resource group, and any vault in it.
    const scope = /^  scope: (\w+)$/m.exec(body)?.[1];
    if (!OWN.test(types.get(scope) ?? "")) problems.push(`${name}: a role on ${scope ?? "no scope"}`);
  }
  // An assignment the pattern above cannot read must fail, not pass unseen.
  const written = source.match(/Microsoft\.Authorization\/roleAssignments@/gi)?.length ?? 0;
  if (written !== assignments) problems.push(`${written - assignments} role assignment(s) in a form this test cannot read`);
  return problems;
}

test("the template assigns no role on a vault", () => {
  const files = readdirSync(DIR).filter((name) => name.endsWith(".bicep"));
  assert.ok(files.includes("main.bicep") && files.includes("briefs.bicep"));
  for (const file of files) assert.deepEqual(vaultGrantProblems(readFileSync(new URL(file, DIR), "utf8")), [], file);
});

test("a vault grant and an unscoped grant are caught", () => {
  const grant = (scope) => `resource reader 'Microsoft.Authorization/roleAssignments@2022-04-01' = {\n  name: 'x'\n${scope}  properties: {\n  }\n}\n`;
  const vault = "resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = {\n  name: 'example'\n}\n";
  assert.deepEqual(vaultGrantProblems(vault + grant("  scope: vault\n")), ["vault: a vault resource", "reader: a role on vault"]);
  assert.deepEqual(vaultGrantProblems(grant("")), ["reader: a role on no scope"]);
  assert.equal(vaultGrantProblems(`  ${grant("")}`).length, 1);
});
