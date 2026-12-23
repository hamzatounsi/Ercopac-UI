/**
 * After a deployment, a tab opened on the previous version may ask for a lazy chunk that no
 * longer exists (hashed file names change; the server answers 404). The page is then reloaded
 * once on the requested URL, which fetches the new index.html (served with no-cache). A second
 * failure within the guard window is left to the normal error handling, so this never loops.
 */
const LAST_RELOAD_KEY = 'projectum.chunkReloadAt';
const GUARD_MS = 60_000;

const CHUNK_ERROR = new RegExp([
  'ChunkLoadError',                                 // webpack
  'Loading chunk [\\w-]+ failed',                   // webpack (older message)
  'Failed to fetch dynamically imported module',    // Chromium
  'error loading dynamically imported module',      // Firefox
  'Importing a module script failed'                // Safari / WebKit
].join('|'), 'i');

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const value = error as { name?: unknown; message?: unknown };
  const text = typeof error === 'string' ? error : `${value.name ?? ''} ${value.message ?? ''}`;
  return CHUNK_ERROR.test(text);
}

/** Returns true when a reload was started. */
export function reloadOnceForNewVersion(
  url: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeSessionStorage(),
  navigate: (url: string) => void = target => window.location.assign(target),
  now: number = Date.now()
): boolean {
  if (!storage) return false; // cannot remember the attempt: never risk a loop
  try {
    const last = Number(storage.getItem(LAST_RELOAD_KEY) || 0);
    if (now - last < GUARD_MS) return false;
    storage.setItem(LAST_RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  navigate(url);
  return true;
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}
