// Writes THIRD_PARTY_LICENSES.txt: the license and notice files of every package bundled
// into src/curviz/web/assets/app.js, that is, the frontend's production dependencies and
// theirs, plus the page font. Minifying strips license comments from the bundle, so this
// file carries them.
//
// Runs at the end of `pnpm build` (from frontend/). No network: it reads node_modules only.

import { readFileSync, readdirSync, realpathSync, existsSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const frontend = join(root, "frontend");
const out = join(root, "THIRD_PARTY_LICENSES.txt");

// License-like files at a package's top level, plus any in a `licenses/` folder (ECharts
// keeps the d3 license there for the d3 code it embeds).
const LICENSE_FILE = /^(licen[cs]e|notice|copying|copyrightnotice)(\b|[-._])/i;

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

// Node's lookup on the real path: works with pnpm's symlinked layout.
function findPackage(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`cannot find ${name} from ${fromDir}`);
    dir = parent;
  }
}

function licenseFiles(dir) {
  const files = readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f) && statSync(join(dir, f)).isFile())
    .sort()
    .map((f) => [f, join(dir, f)]);
  const sub = join(dir, "licenses");
  if (existsSync(sub) && statSync(sub).isDirectory()) {
    for (const f of readdirSync(sub).sort()) files.push([`licenses/${f}`, join(sub, f)]);
  }
  return files;
}

const found = new Map(); // "name@version" -> { name, version, license, homepage, files }
function visit(name, fromDir) {
  const dir = findPackage(name, fromDir);
  const pkg = readJson(join(dir, "package.json"));
  const key = `${pkg.name}@${pkg.version}`;
  if (found.has(key)) return;
  const files = licenseFiles(dir);
  if (files.length === 0) throw new Error(`${key} has no license file`);
  found.set(key, {
    name: pkg.name,
    version: pkg.version,
    license: typeof pkg.license === "string" ? pkg.license : JSON.stringify(pkg.license),
    homepage: pkg.homepage ?? pkg.repository?.url ?? pkg.repository ?? "",
    files,
  });
  for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, dir);
}

for (const dep of Object.keys(readJson(join(frontend, "package.json")).dependencies ?? {})) {
  visit(dep, frontend);
}

// The page font is a file copied from this package, not a dependency.
found.set("geist", {
  name: "@fontsource-variable/geist",
  version: "5.3.1",
  license: "OFL-1.1",
  homepage: "https://github.com/vercel/geist-font",
  files: [["LICENSE", join(frontend, "src", "fonts", "geist-LICENSE.txt")]],
});

const RULE = "=".repeat(78);
const entries = [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
const parts = [
  "Third-party software in curviz",
  "",
  "The curviz web interface (src/curviz/web/assets/) bundles the packages and font below.",
  "Their license and notice files follow, unchanged.",
  "",
  ...entries.map((e) => `- ${e.name} ${e.version} (${e.license})`),
];
for (const e of entries) {
  parts.push("", RULE, `${e.name} ${e.version} (${e.license})`);
  if (e.homepage) parts.push(String(e.homepage).replace(/^git\+/, ""));
  parts.push(RULE);
  for (const [label, path] of e.files) {
    parts.push("", `--- ${label} ---`, "", readFileSync(path, "utf8").replace(/\r\n/g, "\n").trimEnd());
  }
}
writeFileSync(out, parts.join("\n") + "\n");
console.log(`wrote ${out} (${entries.length} packages)`);
