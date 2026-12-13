import { Motion } from './motion.js';
import { CameraPacer } from '../pacing.js';

const noop = () => {};
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

// Only one frame in flight. A slow device drops camera frames instead of
// building a queue and applying old punches later in the round.
function openWorker(signal) {
  const worker = new Worker(new URL('./worker.js', import.meta.url));
  let timer, accept, decline;
  const close = () => {
    clearTimeout(timer);
    worker.terminate();
    signal.removeEventListener('abort', close);
    decline?.(new Error('Tracking stopped'));
  };
  const next = timeout => new Promise((resolve, reject) => {
    accept = resolve;
    decline = reject;
    timer = setTimeout(close, timeout);
  });
  worker.onerror = worker.onmessageerror = close;
  worker.onmessage = ({ data }) => {
    if (data.error) return close();
    clearTimeout(timer);
    decline = null;
    accept(data);
  };
  signal.addEventListener('abort', close, { once: true });
  return next(35000).then(() => ({
    async frame(video, time) {
      const image = await createImageBitmap(video);
      if (signal.aborted) {
        image.close();
        return;
      }
      try {
        worker.postMessage({ image, time }, [image]);
      } catch (error) {
        image.close();
        throw error;
      }
      return next(3500);
    },
    close
  }));
}

async function openFallback(signal) {
  const { openDetector, detect } = await import('./detector.js');
  if (signal.aborted) return;
  const detector = await openDetector();
  if (signal.aborted) return detector.close();
  signal.addEventListener('abort', () => detector.close(), { once: true });
  return { frame: (video, time) => detect(detector, video, time), fallback: true };
}

function errorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera blocked. Allow camera access in your browser and try again.';
    case 'NotFoundError':
      return 'No camera found. Connect a webcam or use the keyboard.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Camera unavailable. Close other camera apps and try again.';
    default:
      return 'Tracking unavailable. Try a recent browser or use the keyboard.';
  }
}

export class Camera {
  constructor(video, { onPose = noop, onPunch = noop, onStatus = noop, onLandmarks = noop } = {}) {
    this.video = video;
    this.lite = false;
    this.resting = false;
    this.onLandmarks = onLandmarks;
    this.onStatus = onStatus;
    this.motion = new Motion({ onPose, onPunch, onStatus });
  }

  async start() {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      this.onStatus('error', 'Camera access needs HTTPS and a supported browser.');
      return;
    }
    const abort = this.abort = new AbortController();
    const { signal } = abort;
    const video = this.video;
    this.onStatus('loading', 'Allow camera access to start tracking.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: this.lite ? 24 : 30, max: 30 }
        }
      });
      if (signal.aborted) return stopTracks(stream);
      this.stream = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        this.fail('Camera disconnected. Reconnect it to resume.');
      }, { signal });
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      this.onStatus('loading', 'Loading motion tracking…');
      const load = async () => {
        if (globalThis.Worker && globalThis.OffscreenCanvas && globalThis.createImageBitmap) {
          try {
            return await openWorker(signal);
          } catch {
            if (signal.aborted) return;
          }
        }
        return openFallback(signal);
      };
      const [detector] = await Promise.all([load(), video.play()]);
      if (signal.aborted) return;
      this.calibrate();
      this.run(signal, detector);
    } catch (error) {
      if (signal.aborted) return;
      this.fail(errorMessage(error));
    }
  }

  run(signal, detector) {
    const video = this.video;
    const pacer = new CameraPacer();
    let busy = false, lastFrame = -1, id;
    let lastResult = performance.now();
    const request = video.requestVideoFrameCallback?.bind(video) || requestAnimationFrame;
    const cancel = video.cancelVideoFrameCallback?.bind(video) || cancelAnimationFrame;
    const tick = async (time, frame) => {
      if (signal.aborted) return;
      id = request(tick);
      const mediaTime = frame?.mediaTime ?? video.currentTime;
      if (document.hidden || busy || video.readyState < 2 || mediaTime === lastFrame) return;
      const idle = this.resting || this.motion.code === 'lost' || this.motion.code === 'searching';
      if (!pacer.due(time, detector.fallback, this.lite, idle)) return;
      lastFrame = mediaTime;
      busy = true;
      let result;
      const started = performance.now();
      try {
        result = await detector.frame(video, time);
        pacer.record(performance.now() - started);
      } catch {
        if (signal.aborted) return;
        if (!detector.fallback) {
          detector.close();
          try {
            detector = await openFallback(signal);
            return;
          } catch { /* The browser also failed on the main thread. */ }
        }
        if (signal.aborted) return;
        this.fail('Tracking interrupted. Restart the camera or use the keyboard.');
        return;
      } finally {
        busy = false;
      }
      if (signal.aborted || document.hidden || performance.now() - time >= 320) return;
      lastResult = time;
      this.onLandmarks(result.points);
      this.motion.update(result.points, result.world, video.videoWidth / video.videoHeight, time);
    };
    id = request(tick);
    const watchdog = setInterval(() => {
      const now = performance.now();
      if (now - lastResult > 500 && !document.hidden) {
        this.onLandmarks([]);
        this.motion.loseTracking();
      }
    }, 250);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.onLandmarks([]);
        this.motion.loseTracking();
      }
    }, { signal });
    signal.addEventListener('abort', () => {
      cancel(id);
      clearInterval(watchdog);
    }, { once: true });
  }

  fail(message) {
    this.stop();
    // A disconnected camera must never leave a guard or dodge held.
    this.motion.clear();
    this.onStatus('error', message);
  }

  calibrate() {
    this.motion.reset();
  }

  stop() {
    this.abort?.abort();
    this.abort = undefined;
    stopTracks(this.stream);
    this.stream = null;
    this.video.srcObject = null;
  }
}
