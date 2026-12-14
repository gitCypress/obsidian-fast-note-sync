# Upstream Sync, CI & Fork Release Playbook

## 1. Git Topology & Remotes

- `upstream`: `https://github.com/haierkeys/obsidian-fast-note-sync.git` (read-only upstream source, default branch `master`).
- `origin`: `https://github.com/gitCypress/obsidian-fast-note-sync.git` (writable fork repository, `git config remote.pushDefault origin`).
- **One-time setup on a fresh clone:**
  - Add upstream if missing:
    `git remote add upstream https://github.com/haierkeys/obsidian-fast-note-sync.git`
  - Unshallow history if cloned shallowly so 3-way `git merge` and `git merge-base` work reliably:
    `git fetch --unshallow --no-tags upstream`
  - Fetch upstream release tags into an isolated namespace to avoid colliding with fork tags:
    `git fetch --no-tags upstream "refs/tags/*:refs/upstream-tags/*"`
  - Enable `rerere` with manual review:
    `git config rerere.enabled true`
    `git config rerere.autoupdate false`

## 2. Upstream Merge Procedure

Use **merge-based syncs** on a dedicated sync branch, and **preserve the merge commit** when landing to `master` (never squash-merge a sync PR, or the next sync loses upstream ancestry). Reserve `rebase` for unpublished local topic branches only.

1. **Create sync branch & verify ancestry:**
   - Read `<old-sha>` from [docs/fork/upstream.lock](upstream.lock).
   - Fetch upstream (`git fetch --no-tags upstream master`) and resolve `<new-sha>` (target upstream tag or `upstream/master`).
   - Verify `git merge-base --is-ancestor <old-sha> <new-sha>`.
2. **Merge & inspect diff:**
   - `git checkout -b sync/upstream-<tag-or-sha> master`
   - `git merge --no-ff <new-sha>`
   - Inspect all upstream changes since `<old-sha>`:
     `git diff --name-status -M <old-sha> <new-sha>`
3. **Cross-check registry & workflows:**
   - Run `node --test scripts/fork-tripwires.test.mjs` (enforces bidirectional parity between `docs/fork/patches/DS-*.json` and live `FORK-PATCH` / `FORK-OWNED` markers).
   - Compare changed upstream paths against every `docs/fork/patches/DS-*.json` (`upstreamAnchors` and `watchPaths`).
   - Check `.github/workflows/` for any newly added or changed upstream workflows that lack an actor/repository guard and should be disabled in the fork.
4. **Run full verification gates (even if zero Git conflicts occurred):**
   - `node --test scripts/fork-tripwires.test.mjs`
   - `pnpm run test:auth`, `pnpm run test:mirror`, `pnpm run test:vault-name`
   - `pnpm run lint` and `pnpm run build` (in CI or on a designated build host)
   - Every check listed in active `docs/fork/patches/DS-*.json` records.
5. **Produce Audit Table & advance lock:**
   - In the sync PR/commit summary, include an audit table with one row per `DS-NNN`:
     `| ID | Upstream Anchors/WatchPaths Touched | Checks Run | Result | Disposition (retain / adapt / retire) |`
   - Retire a `DS-NNN` patch ONLY after verifying upstream's replacement passes the same behavioral test.
   - Update [docs/fork/upstream.lock](upstream.lock) to `<new-sha>` in the same sync PR.

## 3. CI & Workflow Trimming

Do NOT delete or heavily rewrite upstream `.github/workflows/*.yml` files (this creates noisy merge conflicts on every sync). Instead:

1. **Upstream workflow guards:**
   - `release.yml`, `pre-release.yml`, and `mirror-to-cnb.yml` already guard jobs with `if: github.actor == 'haierkeys'`.
   - `m-release.yml` is `workflow_dispatch`-only; avoid running it unless you intend to execute its CNB/GitHub release steps.
2. **Fork-owned workflows:**
   - `.github/workflows/fork-ci.yml` (`DS-001`): runs `node --test scripts/fork-tripwires.test.mjs`, existing unit tests, lint, and production build on PRs and `master` pushes.

## 4. Obsidian Plugin Packaging & Versioning

- **Artifact contract:** Obsidian plugin releases require `main.js`, `manifest.json`, and `styles.css` (plus optional `fast-note-sync.zip`).
- **Keep `manifest.json` / `versions.json` clean:** Only edit `manifest.json` or `versions.json` when intentionally cutting a fork release, and register any persistent metadata change under a `DS-NNN` `json-pointer` anchor.
