// FORK-OWNED(DS-002): boundary tests verifying external/non-vault paths (e.g. file:C:/...) are blocked across sync, events, and persisted state.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");

function transpile(relPath) {
  const sourcePath = path.join(root, relPath);
  const source = fs.readFileSync(sourcePath, "utf8");
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: sourcePath,
  }).outputText;
}

function loadModule(relPath, requireStub, extraGlobals = {}) {
  const module = { exports: {} };
  vm.runInNewContext(
    transpile(relPath),
    {
      require: requireStub,
      module,
      exports: module.exports,
      console,
      window: { setTimeout, clearTimeout },
      setTimeout,
      clearTimeout,
      ...extraGlobals,
    },
    { filename: path.join(root, relPath) },
  );
  return module.exports;
}

const guard = loadModule("src/downstream/vault-path-guard/index.ts", (id) => {
  throw new Error(`Unexpected require in vault-path-guard: ${id}`);
});

const helpers = loadModule(
  "src/lib/utils/helpers.ts",
  (id) => {
    switch (id) {
      case "obsidian":
        return {
          Notice: class {
            setMessage() {}
            hide() {}
          },
          normalizePath: (p) => p.replace(/\\/g, "/"),
          TFolder: class {},
          Platform: { isMobile: false },
          App: class {},
        };
      case "../../i18n/lang":
        return { $: (key) => key };
      case "../../main":
        return {};
      case "../sync/sync_log_manager":
        return { SyncLogManager: { getInstance: () => ({ addOrUpdateLog: () => undefined, addLog: () => undefined }) } };
      case "../helpers_obsidian_bypass":
        return {
          nativeFetch: () => undefined,
          vaultDelete: () => undefined,
          dump: () => undefined,
          dumpError: () => undefined,
          setLogEnabled: () => undefined,
          logLevel: () => undefined,
        };
      case "../../downstream/vault-path-guard":
        return guard;
      default:
        throw new Error(`Unexpected require in helpers: ${id}`);
    }
  },
  {
    activeDocument: undefined,
    crypto: { getRandomValues: (a) => a },
  },
);

const { FileHashManager } = loadModule("src/lib/storage/file_hash_manager.ts", (id) => {
  switch (id) {
    case "../utils/helpers":
      return helpers;
    case "../../main":
      return {};
    default:
      throw new Error(`Unexpected require in file_hash_manager: ${id}`);
  }
});

const { FolderSnapshotManager } = loadModule("src/lib/storage/folder_snapshot_manager.ts", (id) => {
  switch (id) {
    case "obsidian":
      return { TFolder: class {} };
    case "../utils/helpers":
      return helpers;
    case "../../main":
      return {};
    default:
      throw new Error(`Unexpected require in folder_snapshot_manager: ${id}`);
  }
});

class FakeTFile {
  constructor(filePath) {
    this.path = filePath;
    this.stat = { mtime: 1000, ctime: 1000, size: 10 };
  }
}

const operatorNote = loadModule("src/lib/sync/operator_note.ts", (id) => {
  switch (id) {
    case "obsidian":
      return { TFile: FakeTFile, TAbstractFile: class {}, normalizePath: (p) => p };
    case "../utils/helpers":
      return helpers;
    case "./sync_log_manager":
      return { SyncLogManager: { getInstance: () => ({ addLog: () => undefined }) } };
    case "../../main":
      return {};
    default:
      throw new Error(`Unexpected require in operator_note: ${id}`);
  }
});

// 1. Direct path guard checks
const validPaths = [
  "note.md",
  "folder/note.md",
  "folder/foo..bar.md",
  ".obsidian/app.json",
  "_localStorage/pdfjs.history",
  "100%完成.md",
  "2026: 会议纪要.md",
  "notes/http: overview.md",
];
for (const p of validPaths) {
  assert.equal(guard.isSafeVaultRelativePath(p), true, `expected valid vault path: ${p}`);
}

const invalidPaths = [
  "",
  "   ",
  "file:C:/Users/27301/AppData/Local/Temp/BNZ.6aeb612e56d6712/AGENTS.md",
  "file:E:/毕设/README.md",
  "FILE:/tmp/external.md",
  "file:note.md",
  "obsidian://open?vault=HermesDoc",
  "custom:C:/foo.md",
  "C:/Users/test/note.md",
  "C:note.md",
  "/etc/passwd",
  "a\\b.md",
  ".",
  "..",
  "../secret.md",
  "a/../b.md",
  "note\x00.md",
];
for (const p of invalidPaths) {
  assert.equal(guard.isSafeVaultRelativePath(p), false, `expected rejected external/unsafe path: ${p}`);
}

// 2. isPathExcluded & configIsPathExcluded reject external paths even when whitelist matches everything
const fakePluginWithWildcardWhitelist = {
  manifest: { id: "fast-note-sync", dir: ".obsidian/plugins/fast-note-sync" },
  settings: {
    syncExcludeWhitelist: JSON.stringify([{ pattern: "*", caseSensitive: false }]),
    syncExcludeFolders: "",
    syncExcludeExtensions: "",
  },
  app: {
    vault: {
      configDir: ".obsidian",
    },
  },
};

assert.equal(
  helpers.isPathExcluded("file:C:/Users/27301/AppData/Local/Temp/BNZ.6aeb612e56d6712/AGENTS.md", fakePluginWithWildcardWhitelist),
  true,
  "isPathExcluded must reject file: URI even with wildcard whitelist",
);
assert.equal(
  helpers.isPathExcluded("notes/normal.md", fakePluginWithWildcardWhitelist),
  false,
  "isPathExcluded should still allow normal vault-relative path",
);
assert.equal(
  helpers.configIsPathExcluded("file:E:/毕设/README.md", fakePluginWithWildcardWhitelist),
  true,
  "configIsPathExcluded must reject file: URI even with wildcard whitelist",
);

// 3. FileHashManager & FolderSnapshotManager purge stale external paths on load and block new writes
{
  const ls = new Map();
  const files = new Map();
  ls.set(
    "fns-fileHashMap",
    JSON.stringify({
      "notes/ok.md": { hash: "h-ok", mtime: 100, size: 10 },
      "file:C:/Users/27301/AppData/Local/Temp/BNZ.6aeb612e56d6712/AGENTS.md": { hash: "h-bad", mtime: 100, size: 10 },
    }),
  );
  ls.set(
    "fns-syncHashMap",
    JSON.stringify({
      "notes/ok.md": "h-ok",
      "file:E:/毕设/README.md": "h-bad2",
    }),
  );
  ls.set(
    "fns-folderSnapshot",
    JSON.stringify({
      "notes": 100,
      "file:C:/Users/27301": 100,
    }),
  );

  const plugin = {
    manifest: { id: "fast-note-sync", dir: ".obsidian/plugins/fast-note-sync" },
    settings: {},
    app: {
      loadLocalStorage: (k) => (ls.has(k) ? ls.get(k) : null),
      saveLocalStorage: (k, v) => ls.set(k, String(v)),
      vault: {
        configDir: ".obsidian",
        getName: () => "TestVault",
        getFiles: () => [],
        getAllLoadedFiles: () => [],
        adapter: {
          exists: async (p) => files.has(p),
          read: async (p) => files.get(p),
          write: async (p, d) => files.set(p, d),
        },
      },
    },
  };

  const fhm = new FileHashManager(plugin);
  await fhm.initialize();
  assert.equal(fhm.getPathHash("notes/ok.md"), "h-ok");
  assert.equal(fhm.getPathHash("file:E:/毕设/README.md"), null);
  assert.equal(fhm.getValidHash("file:C:/Users/27301/AppData/Local/Temp/BNZ.6aeb612e56d6712/AGENTS.md", 100, 10), null);
  fhm.setFileHash("file:E:/毕设/README.md", "h-new", 200, 20);
  assert.equal(fhm.getPathHash("file:E:/毕设/README.md"), null);

  const fsm = new FolderSnapshotManager(plugin);
  await fsm.initialize();
  assert.equal(fsm.getMtime("notes"), 100);
  assert.equal(fsm.getMtime("file:C:/Users/27301"), null);
  fsm.setFolderMtime("file:E:/毕设", 200);
  assert.equal(fsm.getMtime("file:E:/毕设"), null);
}

// 4. receiveNoteSyncModify & noteModify skip external paths cleanly without vault writes or failures
{
  let createCalls = 0;
  let createFolderCalls = 0;
  let wsSendCalls = 0;
  const completedPages = [];

  const plugin = {
    settings: {
      syncEnabled: true,
      readonlySyncEnabled: false,
      vault: "HermesDoc",
      syncExcludeWhitelist: JSON.stringify([{ pattern: "*", caseSensitive: false }]),
    },
    noteSyncTasks: { failed: 0 },
    recordSyncCompleted: (type, pageIndex) => completedPages.push({ type, pageIndex }),
    isIgnoredFile: () => false,
    lockManager: { withLock: async (_k, fn) => fn() },
    websocket: { SendMessage: () => { wsSendCalls++; } },
    app: {
      vault: {
        configDir: ".obsidian",
        create: async () => { createCalls++; },
        createFolder: async () => { createFolderCalls++; },
      },
    },
  };

  await operatorNote.receiveNoteSyncModify(
    {
      path: "file:C:/Users/27301/AppData/Local/Temp/BNZ.6aeb612e56d6712/AGENTS.md",
      content: "# external",
      contentHash: "abc",
      mtime: 1000,
      ctime: 1000,
      pathHash: "ph",
      pageIndex: 3,
    },
    plugin,
  );

  assert.equal(createCalls, 0, "must not call vault.create for external path");
  assert.equal(createFolderCalls, 0, "must not call vault.createFolder for external path");
  assert.equal(plugin.noteSyncTasks.failed, 0, "must not count skipped external path as sync failure");
  assert.deepEqual(completedPages, [{ type: "note", pageIndex: 3 }]);

  await operatorNote.noteModify(
    new FakeTFile("file:E:/毕设/README.md"),
    plugin,
    true,
  );
  assert.equal(wsSendCalls, 0, "noteModify must not upload external file");
}

console.log("vault-path-guard.downstream.test.mjs: all assertions passed");
