import { describe, expect, it } from 'vitest';
import {
  BoardArchiveError,
  compressBoardToGzip,
  decompressBoardFromGzip,
  getImportErrorMessage,
  MAX_IMPORT_ELEMENTS,
} from '../src/storage/compression';

describe('compression limits & roundtrip', () => {
  it('roundtrips a valid board archive cleanly', async () => {
    const gz = await compressBoardToGzip({
      id: 'board-1',
      title: 'Test Board',
      background: 'dots',
      theme: 'light',
      camera: { x: 10, y: 20, zoom: 1.5 },
      elements: [],
    });

    const decoded = await decompressBoardFromGzip(gz);
    expect(decoded.id).toBe('board-1');
    expect(decoded.title).toBe('Test Board');
    expect(decoded.camera).toEqual({ x: 10, y: 20, zoom: 1.5 });
    expect(decoded.elements).toEqual([]);
  });

  it('rejects archives exceeding maximum element count', async () => {
    const fakeElements = Array.from({ length: MAX_IMPORT_ELEMENTS + 1 }, () => ({
      id: 'x',
      type: 'text',
      x: 0,
      y: 0,
      w: 100,
      fs: 24,
      c: '#000',
      t: 'a',
    }));
    const payload = new TextEncoder().encode(
      JSON.stringify({
        v: 1,
        title: 'Oversized',
        background: 'dots',
        theme: 'light',
        camera: { x: 0, y: 0, zoom: 1 },
        elements: fakeElements,
      })
    );
    const compressed = await new Response(
      new Blob([payload]).stream().pipeThrough(new CompressionStream('gzip'))
    ).arrayBuffer();

    await expect(decompressBoardFromGzip(compressed)).rejects.toThrow(/maximum element count/i);

    const tooLargeErr = new BoardArchiveError('FILE_TOO_LARGE', 'too big');
    expect(
      getImportErrorMessage(tooLargeErr, {
        importError: 'format',
        importTooLarge: 'too-large',
        importTooManyElements: 'too-many',
      })
    ).toBe('too-large');
  });
});
