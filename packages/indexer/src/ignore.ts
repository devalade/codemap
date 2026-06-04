import { createRequire } from "node:module";
import type { Ignore } from "ignore";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const createIgnore = require("ignore") as unknown as (options?: { ignorecase?: boolean }) => Ignore;

const DEFAULT_IGNORE = `
node_modules/
.git/
.codemap/
dist/
build/
coverage/
.next/
.nuxt/
target/
vendor/
*.min.js
*.min.css
`;

export function loadIgnoreRules(rootPath: string): Ignore {
  const ig = createIgnore().add(DEFAULT_IGNORE);

  const gitignore = join(rootPath, ".gitignore");
  if (existsSync(gitignore)) {
    ig.add(readFileSync(gitignore, "utf8"));
  }

  const codemapignore = join(rootPath, ".codemapignore");
  if (existsSync(codemapignore)) {
    ig.add(readFileSync(codemapignore, "utf8"));
  }

  return ig;
}
