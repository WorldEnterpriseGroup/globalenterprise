// Fails when a Playwright CI image does not carry the browsers of the
// @playwright/test version that e2e/ installs (#23).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function playwrightImageProblems(root) {
  const read = (path) => readFileSync(join(root, path), "utf8");
  const declared = JSON.parse(read("e2e/package.json")).devDependencies?.["@playwright/test"];
  const locked = JSON.parse(read("e2e/package-lock.json")).packages["node_modules/@playwright/test"]?.version;
  const images = [...read(".gitlab-ci.yml").matchAll(/^\s*image:.*\/playwright:([^\s"'@]+)(@sha256:[0-9a-f]{64})?/gm)];
  if (images.length === 0) return ["no Playwright image found in .gitlab-ci.yml"];

  const problems = [];
  for (const [, tag, digest] of images) {
    const version = tag.match(/^v(\d+\.\d+\.\d+)-/)?.[1];
    if (version !== declared || version !== locked) {
      problems.push(`image tag ${tag} does not match @playwright/test ${declared} (e2e/package.json), ${locked} (e2e/package-lock.json)`);
    }
    if (!digest) problems.push(`image tag ${tag} is not pinned by digest`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = playwrightImageProblems(join(fileURLToPath(import.meta.url), "../.."));
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log("Playwright image matches @playwright/test");
}
