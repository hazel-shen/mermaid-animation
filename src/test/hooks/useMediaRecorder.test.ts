import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMediaRecorder } from '../../hooks/useMediaRecorder';
import type { DownloadFormat } from '../../hooks/useMediaRecorder';
import { renderFrame } from '../../utils/canvasRenderer';
import type { RenderFrameOptions } from '../../utils/canvasRenderer';

const createWorker = vi.hoisted(() => vi.fn());
vi.mock('../../workers/gif.worker?worker', () => ({
  default: function GifWorker() { return createWorker(); },
}));
vi.mock('../../utils/canvasRenderer', () => ({ renderFrame: vi.fn() }));

function makeWorker() {
  return {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onerror: null as ((event: ErrorEvent) => void) | null,
    postMessage: vi.fn<(message: { type: string }) => void>(),
    terminate: vi.fn(),
  };
}

function makeRecorder() {
  const recorder = {
    state: 'inactive' as RecordingState,
    ondataavailable: null as ((event: { data: Blob }) => void) | null,
    onstop: null as (() => void) | null,
    onerror: null as ((event: Event) => void) | null,
    start: vi.fn(() => { recorder.state = 'recording'; }),
    stop: vi.fn(() => { recorder.state = 'inactive'; }),
    emitStop: () => {
      recorder.ondataavailable?.({ data: new Blob(['video frame']) });
      recorder.onstop?.();
    },
  };
  return recorder;
}

const options: RenderFrameOptions = {
  nodes: [],
  edges: [],
  particles: [],
  seqLabels: [],
  particleColor: '#ffffff',
  particleSpeed: 1,
  particleSize: 1,
  particleShape: 'circle',
  isRecording: false,
  isPremium: false,
  hoveredNodeId: null,
};

function setup() {
  const hook = renderHook(() => useMediaRecorder());
  const canvas = { current: document.createElement('canvas') };
  const dimensions = { current: { w: 100, h: 60 } };
  const start = (format: DownloadFormat) => act(() => {
    hook.result.current.startDownload(canvas, dimensions, options, format);
  });
  return { ...hook, start };
}

const trackStop = vi.fn();
const captureStream = vi.fn(() => ({ getTracks: () => [{ stop: trackStop }] }));
const isTypeSupported = vi.fn<(type: string) => boolean>();
const createRecorder = vi.fn<(stream: MediaStream, config: MediaRecorderOptions) => ReturnType<typeof makeRecorder>>();
const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:recording');
const revokeObjectURL = vi.fn();
const requestFrame = vi.fn<(callback: FrameRequestCallback) => number>(() => 31);
const cancelFrame = vi.fn();
let worker: ReturnType<typeof makeWorker>;
let recorder: ReturnType<typeof makeRecorder>;
let downloads: string[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray(16) }),
  } as unknown as CanvasRenderingContext2D);
  Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', { configurable: true, value: captureStream });
  downloads = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL = revokeObjectURL;
  });
  vi.stubGlobal('requestAnimationFrame', requestFrame);
  vi.stubGlobal('cancelAnimationFrame', cancelFrame);
  worker = makeWorker();
  createWorker.mockReturnValue(worker);
  recorder = makeRecorder();
  createRecorder.mockReturnValue(recorder);
  isTypeSupported.mockImplementation(type => type === 'video/mp4;codecs=avc1');
  vi.stubGlobal('MediaRecorder', Object.assign(function MockMediaRecorder(stream: MediaStream, config: MediaRecorderOptions) {
    return createRecorder(stream, config);
  }, { isTypeSupported }));
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLCanvasElement.prototype, 'captureStream');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useMediaRecorder GIF recording', () => {
  it('recovers from a missing canvas context and ignores duplicate starts', () => {
    const { result, start } = setup();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValueOnce(null);
    start('gif');
    expect(result.current.isRecording).toBe(false);
    expect(createWorker).not.toHaveBeenCalled();

    act(() => {
      start('gif');
      start('gif');
    });
    expect(result.current.isRecording).toBe(true);
    expect(createWorker).toHaveBeenCalledTimes(1);
  });

  it('terminates the worker and drops pending frames on a worker error', () => {
    const { result, start } = setup();
    start('gif');
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    act(() => worker.onerror?.(new ErrorEvent('error')));
    act(() => vi.runAllTimers());

    expect(result.current.isRecording).toBe(false);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    expect(downloads).toEqual([]);
  });

  it('terminates the worker after a scheduled frame fails', () => {
    const { result, start } = setup();
    start('gif');
    vi.mocked(renderFrame).mockImplementationOnce(() => { throw new Error('could not render'); });
    act(() => vi.runAllTimers());

    expect(result.current.isRecording).toBe(false);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('downloads the completed GIF and revokes its object URL', () => {
    const { result, start } = setup();
    start('gif');
    act(() => vi.runAllTimers());

    expect(worker.postMessage).toHaveBeenNthCalledWith(1, { type: 'init', width: 180, height: 140, fps: 15 });
    expect(worker.postMessage.mock.calls.filter(([message]) => message.type === 'frame')).toHaveLength(60);
    expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'finish' });

    act(() => worker.onmessage?.(new MessageEvent('message', { data: { type: 'done', buffer: new ArrayBuffer(8) } })));
    expect(result.current.isRecording).toBe(false);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(downloads).toEqual(['flowmotion.gif']);
    expect(createObjectURL.mock.calls[0][0]).toMatchObject({ type: 'image/gif', size: 8 });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:recording');
  });
});

describe('useMediaRecorder video recording', () => {
  it('stops tracks and allows a retry after the recorder fails to start', () => {
    const { result, start } = setup();
    recorder.start.mockImplementationOnce(() => { throw new Error('could not start'); });
    start('mp4');

    expect(result.current.isRecording).toBe(false);
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(requestFrame).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    start('mp4');
    expect(result.current.isRecording).toBe(true);
  });

  it('cancels the scheduled work and handles a stale stop event after an error', () => {
    const { result, start } = setup();
    start('mp4');
    const staleStop = recorder.onstop;
    act(() => recorder.onerror?.(new Event('error')));
    act(() => staleStop?.());
    act(() => vi.runAllTimers());

    expect(result.current.isRecording).toBe(false);
    expect(cancelFrame).toHaveBeenCalledWith(31);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(downloads).toEqual([]);
  });

  it.each([
    { mimeType: 'video/mp4;codecs=avc1', filename: 'flowmotion.mp4' },
    { mimeType: 'video/webm;codecs=vp9', filename: 'flowmotion.webm' },
  ])('downloads $filename after four seconds', ({ mimeType, filename }) => {
    const { result, start } = setup();
    isTypeSupported.mockImplementation(type => type === mimeType);
    start('mp4');

    expect(captureStream).toHaveBeenCalledWith(60);
    expect(createRecorder).toHaveBeenCalledWith(expect.anything(), { mimeType, videoBitsPerSecond: 12_000_000 });
    act(() => vi.advanceTimersByTime(3999));
    expect(result.current.isRecording).toBe(true);
    expect(recorder.stop).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));

    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(cancelFrame).toHaveBeenCalledWith(31);
    expect(result.current.isRecording).toBe(true);
    expect(trackStop).not.toHaveBeenCalled();
    expect(downloads).toEqual([]);

    // A frame pending when stop was requested must not interfere with final data.
    const scheduledFrame = requestFrame.mock.calls[0][0];
    act(() => scheduledFrame(4000));
    expect(renderFrame).toHaveBeenCalledTimes(1);
    act(() => recorder.emitStop());

    expect(result.current.isRecording).toBe(false);
    expect(downloads).toEqual([filename]);
    expect(createObjectURL.mock.calls[0][0]).toMatchObject({ type: mimeType, size: 11 });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:recording');
    expect(cancelFrame).toHaveBeenCalledTimes(1);
    expect(trackStop).toHaveBeenCalledTimes(1);
  });
});

it.each<DownloadFormat>(['gif', 'mp4'])('cancels an in-progress %s when unmounted', format => {
  const { start, unmount } = setup();
  start(format);
  unmount();

  expect(vi.getTimerCount()).toBe(0);
  expect(downloads).toEqual([]);
  if (format === 'gif') {
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  } else {
    expect(cancelFrame).toHaveBeenCalledWith(31);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(trackStop).toHaveBeenCalledTimes(1);
  }
});
