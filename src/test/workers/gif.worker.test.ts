import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const worker = {
  onmessage: null as ((event: { data: object }) => void) | null,
  postMessage: vi.fn<(message: { type: 'done'; buffer: ArrayBuffer }) => void>(),
};

beforeAll(async () => {
  vi.stubGlobal('self', worker);
  await import('../../workers/gif.worker');
});

afterAll(() => {
  vi.unstubAllGlobals();
});

function colorTableSize(flags: number) {
  return flags & 0x80 ? 3 * (2 ** ((flags & 0b111) + 1)) : 0;
}

function skipSubBlocks(bytes: Uint8Array, offset: number) {
  while (offset < bytes.length) {
    const size = bytes[offset++];
    if (size === 0) return offset;
    offset += size;
  }
  throw new Error('GIF data has no sub-block terminator.');
}

function readFrameDelays(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  // Skip the GIF header, logical screen descriptor and global color table.
  let offset = 13 + colorTableSize(bytes[10]);
  const delays: number[] = [];
  let delay: number | undefined;
  while (offset < bytes.length) {
    const block = bytes[offset++];
    if (block === 0x21) {
      const label = bytes[offset++];
      if (label === 0xf9) {
        // A graphic control extension has a two-byte, little-endian frame delay.
        expect(bytes[offset]).toBe(4);
        delay = bytes[offset + 2] | (bytes[offset + 3] << 8);
      }
      offset = skipSubBlocks(bytes, offset);
    } else if (block === 0x2c) {
      if (delay === undefined) throw new Error('GIF frame has no graphic control extension.');
      delays.push(delay);
      delay = undefined;
      // Skip the image descriptor, local color table and compressed pixel data.
      offset += 9 + colorTableSize(bytes[offset + 8]);
      offset = skipSubBlocks(bytes, offset + 1);
    } else if (block === 0x3b) {
      expect(offset).toBe(bytes.length);
      return delays;
    } else {
      throw new Error(`Unexpected GIF block: ${block}.`);
    }
  }
  throw new Error('GIF has no trailer.');
}

function encodeGif(frameCount: number) {
  const { onmessage } = worker;
  if (!onmessage) throw new Error('GIF worker has no message handler.');
  worker.postMessage.mockClear();
  onmessage({ data: { type: 'init', width: 1, height: 1, fps: 15 } });
  for (let frame = 0; frame < frameCount; frame++) {
    const { buffer } = new Uint8ClampedArray([255, 0, 0, 255]);
    onmessage({ data: { type: 'frame', data: buffer } });
  }
  onmessage({ data: { type: 'finish' } });
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  const [message] = worker.postMessage.mock.calls[0];
  expect(message.type).toBe('done');
  return readFrameDelays(message.buffer);
}

describe('GIF worker timing', () => {
  it('encodes 60 frames at 15 fps with four seconds of cumulative delay', () => {
    const delays = encodeGif(60);
    expect(delays).toHaveLength(60);
    expect(delays).toEqual(Array.from({ length: 20 }, () => [7, 6, 7]).flat());
    expect(delays.reduce((total, delay) => total + delay, 0)).toBe(400);
  });

  it('resets the rounding sequence when a new recording is initialized', () => {
    expect(encodeGif(1)).toEqual([7]);
    expect(encodeGif(3)).toEqual([7, 6, 7]);
  });
});
