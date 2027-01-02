import { useState, useCallback, useEffect, useRef } from 'react';
import type { RenderFrameOptions } from '../utils/canvasRenderer';
import { renderFrame } from '../utils/canvasRenderer';
import GifWorker from '../workers/gif.worker?worker';

export type DownloadFormat = 'mp4' | 'gif';

interface UseMediaRecorderReturn {
  isRecording: boolean;
  startDownload: (
    canvasRef: React.RefObject<HTMLCanvasElement | null>,
    diagramSizeRef: React.MutableRefObject<{ w: number; h: number }>,
    opts: RenderFrameOptions,
    format: DownloadFormat
  ) => void;
}

interface RecordingSession {
  setCleanup: (cleanup: () => void) => void;
  run: (callback: () => void) => void;
  fail: (error: unknown) => void;
  download: (parts: BlobPart[], mimeType: string, extension: string) => void;
}

const DURATION_MS = 4000;
const SUPERSAMPLING = 2;

export const CROP_PADDING = 40;

export function getTightCropDimensions(diagramSizeRef: React.MutableRefObject<{ w: number; h: number }>) {
  const { w: dw, h: dh } = diagramSizeRef.current;
  const outW = dw > 0 ? Math.round(dw + CROP_PADDING * 2) : 1280;
  const outH = dh > 0 ? Math.round(dh + CROP_PADDING * 2) : 720;
  return { outW, outH };
}

function createRecordingFrame(
  source: HTMLCanvasElement & { viewBoxOffset?: { x: number; y: number } },
  size: { outW: number; outH: number },
  opts: RenderFrameOptions,
  format: DownloadFormat,
) {
  const { outW: width, outH: height } = size;
  const renderWidth = width * SUPERSAMPLING;
  const renderHeight = height * SUPERSAMPLING;
  const renderCanvas = document.createElement('canvas');
  renderCanvas.width = renderWidth;
  renderCanvas.height = renderHeight;
  const renderCtx = renderCanvas.getContext('2d');

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // Keep GIF pixel reads on the CPU to avoid blocking on GPU readback.
  const ctx = canvas.getContext('2d', format === 'gif' ? { willReadFrequently: true } : undefined);
  if (!renderCtx || !ctx) throw new Error('Could not create export canvas contexts.');

  const padding = CROP_PADDING * SUPERSAMPLING;
  const transform = { x: padding, y: padding, scale: SUPERSAMPLING };
  const { x, y } = source.viewBoxOffset ?? { x: 0, y: 0 };
  const offset = { x, y };
  const renderOpts = { ...opts, isPremium: true };
  const draw = () => {
    renderFrame(renderCtx, renderWidth, renderHeight, transform, offset, true, renderOpts);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(renderCanvas, 0, 0, width, height);
  };
  return { canvas, ctx, width, height, draw };
}

type RecordingFrame = ReturnType<typeof createRecordingFrame>;

function recordGif(frame: RecordingFrame, particles: RenderFrameOptions['particles'], session: RecordingSession) {
  const fps = 15;
  const totalFrames = (DURATION_MS / 1000) * fps;
  const { ctx, width, height, draw } = frame;
  const worker = new GifWorker();
  let frameTimer: ReturnType<typeof setTimeout> | undefined;
  session.setCleanup(() => {
    clearTimeout(frameTimer);
    worker.onmessage = null;
    worker.onmessageerror = null;
    worker.onerror = null;
    worker.terminate();
  });
  worker.onmessage = (event: MessageEvent<{ type: 'done'; buffer: ArrayBuffer }>) => {
    session.run(() => session.download([event.data.buffer], 'image/gif', 'gif'));
  };
  worker.onerror = session.fail;
  worker.onmessageerror = session.fail;
  worker.postMessage({ type: 'init', width, height, fps });

  let framesCaptured = 0;
  const captureNextFrame = () => session.run(() => {
    if (framesCaptured >= totalFrames) {
      worker.postMessage({ type: 'finish' });
      return;
    }
    // Match the live 60 Hz animation while capturing fewer frames per second.
    particles.forEach(particle => particle.update(60 / fps));
    draw();

    // Each pixel read has a fresh buffer the worker can take without copying.
    const { buffer } = ctx.getImageData(0, 0, width, height).data;
    worker.postMessage({ type: 'frame', data: buffer }, [buffer]);
    framesCaptured++;
    frameTimer = setTimeout(captureNextFrame, 0);
  });
  captureNextFrame();
}

function recordVideo({ canvas, draw }: RecordingFrame, session: RecordingSession) {
  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
    throw new Error('Video recording is unavailable.');
  }

  draw();
  const stream = canvas.captureStream(60);
  const resources: {
    recorder?: MediaRecorder;
    rafId?: number;
    stopTimer?: ReturnType<typeof setTimeout>;
  } = {};
  const stopDrawing = () => {
    if (resources.rafId === undefined) return;
    cancelAnimationFrame(resources.rafId);
    resources.rafId = undefined;
  };
  session.setCleanup(() => {
    const { recorder, stopTimer } = resources;
    clearTimeout(stopTimer);
    stopDrawing();
    try {
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== 'inactive') recorder.stop();
      }
    } finally {
      stream.getTracks().forEach(track => track.stop());
    }
  });

  // Prefer H.264 MP4 for playback support, then fall back to WebM.
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const mimeType = types.find(type => MediaRecorder.isTypeSupported(type)) ?? 'video/webm';
  const extension = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
  const mediaRecorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000 });
  resources.recorder = mediaRecorder;
  const chunks: BlobPart[] = [];
  mediaRecorder.ondataavailable = event => chunks.push(event.data);
  mediaRecorder.onstop = () => session.run(() => session.download(chunks, mimeType, extension));
  mediaRecorder.onerror = session.fail;
  mediaRecorder.start();

  // The live canvas already advances particles during video recording.
  const drawNextFrame = () => session.run(() => {
    if (mediaRecorder.state === 'inactive') {
      stopDrawing();
      return;
    }
    draw();
    resources.rafId = requestAnimationFrame(drawNextFrame);
  });
  resources.rafId = requestAnimationFrame(drawNextFrame);
  resources.stopTimer = setTimeout(() => session.run(() => {
    // Keep the recorder and tracks alive until MediaRecorder delivers its final data.
    stopDrawing();
    if (mediaRecorder.state !== 'inactive') mediaRecorder.stop();
  }), DURATION_MS);
}

export const useMediaRecorder = (): UseMediaRecorderReturn => {
  const [isRecording, setIsRecording] = useState(false);
  const activeRecording = useRef<(() => void) | null>(null);

  useEffect(() => () => activeRecording.current?.(), []);

  const startDownload = useCallback((
    canvasRef: React.RefObject<HTMLCanvasElement | null>,
    diagramSizeRef: React.MutableRefObject<{ w: number; h: number }>,
    opts: RenderFrameOptions,
    format: DownloadFormat
  ) => {
    const canvas = canvasRef.current;
    if (!canvas || activeRecording.current) return;

    let cleanup: (() => void) | undefined;
    const cancel = () => {
      activeRecording.current = null;
      try {
        cleanup?.();
      } catch (error) {
        console.warn('Could not fully release animation recording resources.', error);
      }
    };
    activeRecording.current = cancel;
    setIsRecording(true);

    const finish = () => {
      cancel();
      setIsRecording(false);
    };
    const fail = (error: unknown) => {
      if (activeRecording.current !== cancel) return;
      finish();
      console.warn('Could not export animation.', error);
    };
    const run = (callback: () => void) => {
      if (activeRecording.current !== cancel) return;
      try {
        callback();
      } catch (error) {
        fail(error);
      }
    };
    const download: RecordingSession['download'] = (parts, mimeType, extension) => {
      const url = URL.createObjectURL(new Blob(parts, { type: mimeType }));
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = `flowmotion.${extension}`;
        link.click();
      } finally {
        URL.revokeObjectURL(url);
      }
      finish();
    };
    const session: RecordingSession = {
      setCleanup: callback => { cleanup = callback; },
      run,
      fail,
      download,
    };
    run(() => {
      const frame = createRecordingFrame(canvas, getTightCropDimensions(diagramSizeRef), opts, format);
      if (format === 'gif') recordGif(frame, opts.particles, session);
      else recordVideo(frame, session);
    });
  }, []);

  return { isRecording, startDownload };
};
