import { FilesetResolver, PoseLandmarker } from './mediapipe/vision.js';

export async function openDetector() {
  const root = new URL('./mediapipe', import.meta.url).href;
  if (!(await FilesetResolver.isSimdSupported())) {
    throw new Error('WebAssembly SIMD unavailable');
  }
  const files = await FilesetResolver.forVisionTasks(root);
  return PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: root + '/pose_landmarker_lite.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputSegmentationMasks: false
  });
}

export function detect(detector, image, time) {
  const result = detector.detectForVideo(image, time);
  try {
    return { points: result.landmarks[0] || [], world: result.worldLandmarks[0] || [] };
  } finally {
    result.close();
  }
}
