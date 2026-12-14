// FORK-OWNED(DS-002): validate vault-relative paths and reject external URI/traversal paths before sync.

const WINDOWS_DRIVE_PREFIX_RE = /^[a-zA-Z]:/;
const URI_SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const FILE_URI_PREFIX_RE = /^file:/i;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true only when rawPath is a safe relative POSIX path inside the Obsidian vault.
 * Rejects empty/whitespace paths, control characters, backslashes, leading slashes,
 * Windows drive prefixes (e.g. "C:/..."), `file:` external URIs (e.g. "file:C:/..."),
 * general URI schemes (e.g. "obsidian://...", "custom:C:/..."), standalone ".", and any "..".
 */
export function isSafeVaultRelativePath(rawPath: string): boolean {
  if (typeof rawPath !== "string" || rawPath.trim() === "") {
    return false;
  }
  if (hasControlChar(rawPath) || rawPath.includes("\\")) {
    return false;
  }
  if (rawPath.startsWith("/") || WINDOWS_DRIVE_PREFIX_RE.test(rawPath) || FILE_URI_PREFIX_RE.test(rawPath)) {
    return false;
  }
  if (URI_SCHEME_PREFIX_RE.test(rawPath)) {
    const colonIdx = rawPath.indexOf(":");
    const afterColon = rawPath.slice(colonIdx + 1);
    if (afterColon.startsWith("/") || WINDOWS_DRIVE_PREFIX_RE.test(afterColon)) {
      return false;
    }
  }

  const segments = rawPath.split("/");
  for (const seg of segments) {
    if (seg === "..") {
      return false;
    }
  }

  const hasNonDotSegment = segments.some((seg) => seg !== "" && seg !== ".");
  return hasNonDotSegment;
}
