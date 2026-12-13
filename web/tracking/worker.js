// A classic worker lets the WASM loader use importScripts. Load the same
// detector module as the fallback path without two copies of the runtime.
async function start() {
  const { openDetector, detect } = await import('./detector.js');
  const detector = await openDetector();
  self.onmessage = ({ data: { image, time } }) => {
    try {
      self.postMessage(detect(detector, image, time));
    } catch {
      self.postMessage({ error: true });
    } finally {
      image.close();
    }
  };
  self.postMessage({ ready: true });
}

start().catch(() => self.postMessage({ error: true }));
