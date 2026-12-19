import { isChunkLoadError, reloadOnceForNewVersion } from './chunk-reload';

describe('chunk reload after a deployment', () => {
  function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
    const values = new Map<string, string>();
    return { getItem: key => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value) };
  }

  it('recognises the chunk errors of every engine', () => {
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'Loading chunk 123 failed.' })).toBeTrue();
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/1.js'))).toBeTrue();
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module'))).toBeTrue();
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBeTrue();
    expect(isChunkLoadError(new Error('Cannot match any routes'))).toBeFalse();
    expect(isChunkLoadError(null)).toBeFalse();
  });

  it('reloads once, then lets the error through instead of looping', () => {
    const storage = memoryStorage();
    const navigate = jasmine.createSpy('navigate');
    expect(reloadOnceForNewVersion('/crm', storage, navigate, 1_000_000)).toBeTrue();
    expect(reloadOnceForNewVersion('/crm', storage, navigate, 1_005_000)).toBeFalse();
    expect(navigate).toHaveBeenCalledOnceWith('/crm');
    // A later deployment may reload again
    expect(reloadOnceForNewVersion('/crm', storage, navigate, 1_100_000)).toBeTrue();
  });

  it('never reloads when the attempt cannot be remembered', () => {
    const navigate = jasmine.createSpy('navigate');
    expect(reloadOnceForNewVersion('/crm', null, navigate)).toBeFalse();
    const failing = { getItem: () => { throw new Error('blocked'); }, setItem: () => undefined };
    expect(reloadOnceForNewVersion('/crm', failing, navigate)).toBeFalse();
    expect(navigate).not.toHaveBeenCalled();
  });
});
