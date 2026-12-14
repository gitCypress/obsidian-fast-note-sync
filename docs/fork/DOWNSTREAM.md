# Downstream Fork Governance

This repository (`gitCypress/obsidian-fast-note-sync`) is a long-lived downstream soft-fork of `haierkeys/obsidian-fast-note-sync`.
All upstream Obsidian plugin conventions and build/lint settings still apply unless explicitly overridden below.

## 1. Fork Purpose & Scope Boundaries

- **Why this fork exists:** Carry focused personal/deployment extensions for the Obsidian Fast Note Sync plugin (such as custom OAuth/sync server integrations or UX improvements paired with `gitCypress/fast-note-sync-service`) while staying cleanly mergeable with `haierkeys/obsidian-fast-note-sync`.
- **Externalize volatile & secret data:** Never hardcode personal server URLs, OAuth client secrets, tokens, vault names, or user credentials in TypeScript source. Store runtime settings through Obsidian plugin settings (`data.json`) with safe defaults.
- **Settings & storage compatibility:** Keep any downstream plugin setting additions strictly optional and backward-compatible with upstream `data.json` and `localStorage` state so upstream upgrades never corrupt existing vaults.
- **Keep upstream-worthy fixes upstream:** Generic bug fixes with no fork-specific policy should be contributed upstream rather than carried permanently as downstream patches.
- **No patch-queue reconstruction:** Never maintain a separate `.patch` directory or whole-file copies of upstream modules. Keep changes in Git history using standard merge commits (see [SYNC.md](SYNC.md)).

## 2. Code Organization & Upstream Alignment

- **Governance location:** Keep all fork governance docs, `upstream.lock`, and `patches/*.json` under `docs/fork/`.
- **Downstream code placement:** Place substantial fork-owned TypeScript modules under `src/downstream/<feature>/` and keep edits to upstream-owned files under `src/` minimal and thin.
- **Boundary tests:** Place fork-specific tests under `tests/*.downstream.test.mjs` (matching the existing `tests/*.test.mjs` Node test convention).
- **Lint & typecheck compliance:** Follow `eslint.config.js` (`eslint-plugin-obsidianmd`), `.stylelintrc.json`, and `tsconfig.json` (`tsc -noEmit -skipLibCheck`).
- **Workflow isolation:** Do not delete or rewrite upstream `.github/workflows/*.yml` files. Keep fork CI/release logic in dedicated fork-owned workflows (such as `.github/workflows/fork-ci.yml`).

## 3. Traceability Markers (`rg`-Scannable)

Every downstream change MUST be discoverable via `rg` / `git grep` and validated by `scripts/fork-tripwires.test.mjs`:

- **Upstream-owned files (minimal integration points):** Add a single-line comment right above or beside the edit using language-appropriate syntax (`//` in TS/JS, `#` in YAML/shell, `/* ... */` in CSS/SCSS, `<!-- ... -->` in Markdown), with a real numeric ID (`DS-001`, never literal placeholder IDs in source):
  - TS / JS: `// FORK-PATCH(DS-002): <concise invariant>`
  - YAML / Shell: `# FORK-PATCH(DS-002): <concise invariant>`
  - CSS / SCSS: `/* FORK-PATCH(DS-002): <concise invariant> */`
  - Markdown: `<!-- FORK-PATCH(DS-002): <concise invariant> -->`
- **Downstream-owned files:** Add a single-line header comment at line 1 (or line 2 immediately after a shebang `#!/...` or XML `<?xml ...?>` declaration):
  - TS / JS: `// FORK-OWNED(DS-002): <purpose>`
  - YAML / Shell: `# FORK-OWNED(DS-002): <purpose>`
  - Markdown: `<!-- FORK-OWNED(DS-002): <purpose> -->`
- **Strict JSON / binary / non-comment files:** Do not add invalid comments to `manifest.json`, `package.json`, `versions.json`, or binary assets. Register binary fork-owned files in `ownedPaths` (verified for existence) and upstream JSON/non-comment files in `upstreamAnchors` using `anchorKind: "json-pointer"` (with a verifiable RFC 6901 `jsonPointer`) or `anchorKind: "file-exists"`.
- **Inventory scan:**
  `git grep -n -E "FORK-(PATCH|OWNED)\(DS-[0-9]+\)" -- ':!docs/fork'`

## 4. Compile-Time & Runtime Tripwires ("Compiles != Compatible")

Git reporting zero merge conflicts does NOT prove an upstream refactor preserved fork assumptions. Every `DS-NNN` change MUST include automated tripwires:

1. **Registry & marker parity (`scripts/fork-tripwires.test.mjs`):**
   - Run `node --test scripts/fork-tripwires.test.mjs` to enforce bidirectional parity between `docs/fork/patches/DS-*.json` and live `FORK-PATCH` / `FORK-OWNED` markers, validate `docs/fork/upstream.lock`, and confirm agent governance pointers remain intact.
2. **Type-level & lint checks:**
   - Import real upstream symbols and interfaces so upstream signature drift fails `tsc -noEmit -skipLibCheck` (`pnpm run build`) and `pnpm run lint`.
3. **Boundary behavior tests (`tests/*.downstream.test.mjs`):**
   - Test the real plugin boundary (settings, sync/auth adapter, or protocol handler) with minimal I/O stubs so disconnected wiring fails immediately.

## 5. Mandatory Post-Change Registry (Leave-a-Trace Rule)

Before considering any downstream change complete, an AI agent or maintainer MUST:

1. Create or update `docs/fork/patches/DS-NNN.json` (one file per independently removable change; see [DS-000.example.json](patches/DS-000.example.json)).
2. Ensure every new fork-owned file carries `FORK-OWNED(DS-NNN)` and every edited upstream file carries `FORK-PATCH(DS-NNN)` (or is registered via `json-pointer` / `file-exists`).
3. Run `node --test scripts/fork-tripwires.test.mjs` to verify registry <-> source marker parity.
4. Run all affected `checks` listed in `DS-NNN.json` (and verify CI passes on build/lint/tests when builds are delegated to CI/build hosts).
5. Record the verification commands and results in the commit/PR body.
