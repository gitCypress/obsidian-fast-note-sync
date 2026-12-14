// FORK-OWNED(DS-001): enforce bidirectional parity between docs/fork/patches/DS-*.json and source markers.
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PATCHES_DIR = path.join(REPO_ROOT, "docs", "fork", "patches");
const UPSTREAM_LOCK_PATH = path.join(REPO_ROOT, "docs", "fork", "upstream.lock");
const MARKER_REGEX = /\bFORK-(PATCH|OWNED)\((DS-[0-9]+)\)/g;
const PLACEHOLDER_MARKER_REGEX = new RegExp("\\bFORK-(?:PATCH|OWNED)\\(DS-" + "XXX\\)");

const GOVERNANCE_BOOTSTRAP_PATHS = new Set([
  "docs/fork/DOWNSTREAM.md",
  "docs/fork/SYNC.md",
  "docs/fork/upstream.lock",
  "docs/fork/patches/DS-000.example.json",
  "docs/fork/patches/DS-001.json",
]);

const BINARY_EXTENSIONS = new Set([
  ".png",
  ".ico",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".pdf",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".zip",
  ".gz",
]);

const TEXT_EXTENSIONS = new Set([
  ".go",
  ".js",
  ".cjs",
  ".mjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".yml",
  ".yaml",
  ".json",
  ".jsonc",
  ".sh",
  ".ps1",
  ".css",
  ".scss",
  ".md",
  ".svg",
  ".toml",
  ".rs",
  ".html",
  ".sql",
]);

const TEXT_BASENAMES = new Set([
  "Dockerfile",
  "Makefile",
  ".dockerignore",
  ".gitignore",
]);

function assertRepoRelative(relPath) {
  assert.equal(typeof relPath, "string", `Expected string path, got ${typeof relPath}`);
  assert.equal(path.isAbsolute(relPath), false, `Path must be repo-relative: ${relPath}`);
  const normalized = relPath.replace(/\\/g, "/");
  assert.equal(normalized.startsWith(".."), false, `Path must not escape repo root: ${relPath}`);
  assert.equal(normalized.includes("/../"), false, `Path must not contain '/../': ${relPath}`);
  return normalized;
}

function isBinaryPath(relPath) {
  return BINARY_EXTENSIONS.has(path.extname(relPath).toLowerCase());
}

function isCandidateTextFile(relPath) {
  if (!relPath) return false;
  if (relPath.startsWith("docs/fork/")) return false;
  if (relPath.startsWith("node_modules/") || relPath.includes("/node_modules/")) return false;
  if (relPath.startsWith("vendor/") || relPath.includes("/vendor/")) return false;
  const base = path.basename(relPath);
  if (TEXT_BASENAMES.has(base)) return true;
  return TEXT_EXTENSIONS.has(path.extname(base).toLowerCase());
}

function resolveJsonPointer(doc, pointer) {
  if (typeof pointer !== "string" || !pointer.startsWith("/")) {
    throw new Error(`Invalid JSON pointer (must start with '/'): ${pointer}`);
  }
  const segments = pointer
    .slice(1)
    .split("/")
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
  let current = doc;
  for (const segment of segments) {
    if (current === null || typeof current !== "object" || !(segment in current)) {
      throw new Error(`JSON pointer '${pointer}' did not resolve at segment '${segment}'`);
    }
    current = current[segment];
  }
  return current;
}

function listCandidateRepoFiles() {
  const output = childProcess.execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return output
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\\/g, "/"))
    .filter(isCandidateTextFile);
}

function loadActiveRecords() {
  const entries = fs
    .readdirSync(PATCHES_DIR)
    .filter((name) => /^DS-[0-9]+\.json$/.test(name))
    .sort();
  assert.ok(entries.length > 0, "Expected at least one DS-*.json record in docs/fork/patches/");

  const seenIds = new Set();
  const records = [];

  for (const fileName of entries) {
    const expectedId = fileName.replace(/\.json$/, "");
    const raw = fs.readFileSync(path.join(PATCHES_DIR, fileName), "utf8");
    const parsed = JSON.parse(raw);

    assert.equal(parsed.id, expectedId, `${fileName}: id must match filename`);
    assert.equal(seenIds.has(parsed.id), false, `Duplicate patch ID: ${parsed.id}`);
    seenIds.add(parsed.id);
    assert.ok(["active", "retired"].includes(parsed.status), `${fileName}: invalid status ${parsed.status}`);
    assert.ok(typeof parsed.title === "string" && parsed.title.trim().length > 0, `${fileName}: missing title`);
    assert.ok(typeof parsed.owner === "string" && parsed.owner.trim().length > 0, `${fileName}: missing owner`);
    assert.ok(typeof parsed.purpose === "string" && parsed.purpose.trim().length > 0, `${fileName}: missing purpose`);
    assert.ok(typeof parsed.invariant === "string" && parsed.invariant.trim().length > 0, `${fileName}: missing invariant`);
    assert.ok(typeof parsed.retireWhen === "string" && parsed.retireWhen.trim().length > 0, `${fileName}: missing retireWhen`);
    assert.ok(Array.isArray(parsed.ownedPaths), `${fileName}: ownedPaths must be an array`);
    assert.ok(Array.isArray(parsed.upstreamAnchors), `${fileName}: upstreamAnchors must be an array`);
    assert.ok(Array.isArray(parsed.watchPaths), `${fileName}: watchPaths must be an array`);
    assert.ok(Array.isArray(parsed.checks), `${fileName}: checks must be an array`);

    if (parsed.status === "active") {
      records.push(parsed);
    }
  }
  return records;
}

describe("downstream fork registry and marker tripwires", () => {
  it("keeps AGENTS.md, CLAUDE.md, and agent rule entrypoints intact", () => {
    const agents = fs.readFileSync(path.join(REPO_ROOT, "AGENTS.md"), "utf8");
    const claude = fs.readFileSync(path.join(REPO_ROOT, "CLAUDE.md"), "utf8");
    const agentsRule = fs.readFileSync(
      path.join(REPO_ROOT, ".agents", "rules", "00-fork-governance.md"),
      "utf8",
    );
    const claudeRule = fs.readFileSync(
      path.join(REPO_ROOT, ".claude", "rules", "00-fork-governance.md"),
      "utf8",
    );

    assert.match(agents, /docs\/fork\/DOWNSTREAM\.md/);
    assert.match(agents, /docs\/fork\/SYNC\.md/);
    assert.match(agents, /docs\/fork\/patches\//);
    assert.match(claude, /@AGENTS\.md/);
    assert.match(agentsRule, /docs\/fork\/DOWNSTREAM\.md/);
    assert.match(agentsRule, /docs\/fork\/SYNC\.md/);
    assert.match(claudeRule, /@docs\/fork\/DOWNSTREAM\.md/);
    assert.match(claudeRule, /@docs\/fork\/SYNC\.md/);
  });

  it("keeps docs/fork/upstream.lock valid", () => {
    const lock = JSON.parse(fs.readFileSync(UPSTREAM_LOCK_PATH, "utf8"));
    assert.ok(typeof lock.upstreamRepo === "string" && lock.upstreamRepo.includes("/"), "Invalid upstreamRepo");
    assert.ok(typeof lock.upstreamBranch === "string" && lock.upstreamBranch.trim().length > 0, "Invalid upstreamBranch");
    assert.match(lock.pinnedSha, /^[0-9a-f]{40}$/, "pinnedSha must be a 40-character lowercase hex SHA");
    assert.match(lock.pinnedDate, /^\d{4}-\d{2}-\d{2}$/, "pinnedDate must be YYYY-MM-DD");
    assert.ok(typeof lock.pinnedSummary === "string" && lock.pinnedSummary.trim().length > 0, "Invalid pinnedSummary");
  });

  it("enforces bidirectional parity between DS-*.json records and source markers", () => {
    const records = loadActiveRecords();
    const candidateFiles = listCandidateRepoFiles();

    const expectedOwned = new Map();
    const expectedPatches = new Map();

    for (const record of records) {
      for (const check of record.checks) {
        const cwdRel = assertRepoRelative(check.cwd);
        const cwdAbs = path.join(REPO_ROOT, cwdRel);
        assert.ok(
          fs.existsSync(cwdAbs) && fs.statSync(cwdAbs).isDirectory(),
          `${record.id}: check cwd does not exist as directory: ${cwdRel}`,
        );
        assert.ok(
          typeof check.command === "string" && check.command.trim().length > 0,
          `${record.id}: check command must be non-empty`,
        );
      }

      for (const watchPath of record.watchPaths) {
        const rel = assertRepoRelative(watchPath);
        if (!rel.includes("*")) {
          assert.ok(
            fs.existsSync(path.join(REPO_ROOT, rel)),
            `${record.id}: watchPath does not exist: ${rel}`,
          );
        }
      }

      for (const ownedPath of record.ownedPaths) {
        const rel = assertRepoRelative(ownedPath);
        const absPath = path.join(REPO_ROOT, rel);
        assert.ok(fs.existsSync(absPath), `${record.id}: ownedPath does not exist: ${rel}`);
        if (!GOVERNANCE_BOOTSTRAP_PATHS.has(rel) && !isBinaryPath(rel)) {
          const content = fs.readFileSync(absPath, "utf8");
          const expectedMarker = `FORK-OWNED(${record.id})`;
          assert.ok(
            content.includes(expectedMarker),
            `${record.id}: ownedPath ${rel} is missing marker ${expectedMarker}`,
          );
          const ids = expectedOwned.get(rel) ?? new Set();
          ids.add(record.id);
          expectedOwned.set(rel, ids);
        }
      }

      for (const anchor of record.upstreamAnchors) {
        const rel = assertRepoRelative(anchor.path);
        const absPath = path.join(REPO_ROOT, rel);
        assert.ok(fs.existsSync(absPath), `${record.id}: upstreamAnchor does not exist: ${rel}`);
        const kind = anchor.anchorKind ?? "comment-marker";
        assert.ok(
          ["comment-marker", "json-pointer", "file-exists"].includes(kind),
          `${record.id}: unsupported anchorKind '${kind}' on ${rel}`,
        );
        if (kind === "json-pointer") {
          assert.ok(anchor.jsonPointer, `${record.id}: missing jsonPointer on ${rel}`);
          const parsed = JSON.parse(fs.readFileSync(absPath, "utf8"));
          resolveJsonPointer(parsed, anchor.jsonPointer);
        } else if (kind === "comment-marker") {
          const expectedMarker = `FORK-PATCH(${record.id})`;
          if (anchor.marker !== undefined) {
            assert.equal(
              anchor.marker,
              expectedMarker,
              `${record.id}: anchor.marker on ${rel} must be ${expectedMarker}`,
            );
          }
          const content = fs.readFileSync(absPath, "utf8");
          assert.ok(
            content.includes(expectedMarker),
            `${record.id}: upstreamAnchor ${rel} is missing marker ${expectedMarker}`,
          );
          const ids = expectedPatches.get(rel) ?? new Set();
          ids.add(record.id);
          expectedPatches.set(rel, ids);
        }
      }
    }

    for (const rel of candidateFiles) {
      const absPath = path.join(REPO_ROOT, rel);
      if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) continue;
      const content = fs.readFileSync(absPath, "utf8");
      assert.equal(
        PLACEHOLDER_MARKER_REGEX.test(content),
        false,
        `Placeholder marker found in ${rel}; replace with a real DS-NNN ID`,
      );
      for (const match of content.matchAll(MARKER_REGEX)) {
        const kind = match[1];
        const id = match[2];
        if (kind === "OWNED") {
          assert.ok(
            expectedOwned.get(rel)?.has(id),
            `Unregistered FORK-OWNED(${id}) marker in ${rel}; register it in docs/fork/patches/${id}.json`,
          );
        } else {
          assert.ok(
            expectedPatches.get(rel)?.has(id),
            `Unregistered FORK-PATCH(${id}) marker in ${rel}; register it in docs/fork/patches/${id}.json`,
          );
        }
      }
    }
  });
});
