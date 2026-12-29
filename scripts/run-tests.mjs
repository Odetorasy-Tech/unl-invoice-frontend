// Runs the frontend unit tests (src/**/*.test.ts) with Node's own test runner.
// No test packages are needed: each test and the files it imports are compiled with esbuild
// (installed with Vite), "@/..." imports are pointed at the compiled copies,
// and "@/api-client" is swapped for a small stub (tests never call the real API).
//   npm test
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { transformSync } from "esbuild";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const src = path.join(root, "src");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "unl-tests-"));
const STUBS = { "@/api-client": path.join(src, "test", "api-client.stub.ts") };

const resolveSource = (spec, fromFile) => {
  if (STUBS[spec]) return STUBS[spec];
  let base;
  if (spec.startsWith("@/")) base = path.join(src, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else return null; // a package or node: built-in
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  throw new Error(`Cannot find ${spec} (imported by ${path.relative(root, fromFile)})`);
};
const outPath = (file) => path.join(out, path.relative(root, file)).replace(/\.tsx?$/, ".mjs");

const done = new Set();
function compile(file) {
  if (done.has(file)) return;
  done.add(file);
  let code = fs.readFileSync(file, "utf8");
  const deps = [];
  code = code.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"']+)\2/g, (m, lead, q, spec) => {
    const target = resolveSource(spec, file);
    if (!target) return m;
    deps.push(target);
    let rel = path.relative(path.dirname(outPath(file)), outPath(target));
    if (!rel.startsWith(".")) rel = `./${rel}`;
    return `${lead}${q}${rel}${q}`;
  });
  const js = transformSync(code, {
    loader: file.endsWith(".tsx") ? "tsx" : "ts",
    format: "esm",
    target: "es2022",
    jsx: "automatic",
    sourcefile: file,
  }).code;
  fs.mkdirSync(path.dirname(outPath(file)), { recursive: true });
  fs.writeFileSync(outPath(file), js);
  deps.forEach(compile);
}

const tests = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.test\.tsx?$/.test(e.name)) tests.push(p);
  }
})(src);
tests.forEach(compile);
console.log(`${tests.length} test file(s)`);
const run = spawnSync(process.execPath, ["--test", ...tests.map(outPath)], { stdio: "inherit" });
fs.rmSync(out, { recursive: true, force: true });
process.exit(run.status ?? 1);
