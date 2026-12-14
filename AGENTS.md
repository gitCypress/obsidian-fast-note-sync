<!-- FORK-OWNED(DS-001): repository agent entrypoint pointing to downstream fork governance. -->
# Repository Guide (`gitCypress/obsidian-fast-note-sync`)

## Downstream Fork (`obsidian-fast-note-sync`)

- **Mandatory:** Before changing, reviewing, or syncing this fork, read [docs/fork/DOWNSTREAM.md](docs/fork/DOWNSTREAM.md) and affected records in [docs/fork/patches/](docs/fork/patches/).
- For upstream syncs, CI workflows, or plugin releases, read [docs/fork/SYNC.md](docs/fork/SYNC.md).
- After any downstream change, update the matching `docs/fork/patches/DS-NNN.json` record and verify `node --test scripts/fork-tripwires.test.mjs`.
