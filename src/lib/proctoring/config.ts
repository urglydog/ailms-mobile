/**
 * Cấu hình giám sát thi trên điện thoại — chép từ `fe/lib/proctoring/vision/config.ts`. Web chỉnh ngưỡng thì phải chỉnh theo ở đây.
 *
 * Model và wasm MediaPipe lấy từ chính web LinguaLearn (`/mediapipe/v1/...`); thư viện JS lấy từ jsDelivr, PHẢI cùng phiên bản với
 * `@mediapipe/tasks-vision` của `fe` (wasm và JS lệch phiên bản sẽ không chạy).
 */
import { WEB_URL } from '@/lib/webUrl';

const TASKS_VISION_VERSION = '1.2.3';
const ASSET_BASE = `${WEB_URL}/mediapipe/v1`;

export const VISION_PATHS = {
  module: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/vision_bundle.mjs`,
  wasm: `${ASSET_BASE}/wasm`,
  faceLandmarker: `${ASSET_BASE}/models/face_landmarker.task`,
  objectDetector: `${ASSET_BASE}/models/efficientdet_lite0.tflite`,
} as const;

export const PROCTORING_THRESHOLDS = {
  landmarkerIntervalMs: 200,
  slowIntervalMs: 500,
  slowAvgMs: 120,
  slowWindowMs: 10_000,
  objectIntervalMs: 1_500,
  fatalConsecutiveErrors: 5,

  noFaceMs: 3_000,
  multiFaceMs: 2_000,

  calibrationMs: 10_000,
  calibrationMinSamples: 15,

  headYawDeg: 25,
  headPitchDeg: 20,
  headTurnedMs: 2_000,

  gazeRatioDelta: 0.1,
  gazeBlendDelta: 0.2,
  gazeStrongFactor: 2,
  gazeDownDelta: 0.25,
  gazeAwayMs: 3_000,
  blinkScore: 0.5,

  mouthWindowMs: 3_000,
  mouthMinCrossings: 3,
  mouthMinAmplitude: 0.12,
  mouthHysteresis: 0.15,
  voiceWindowMs: 3_000,
  voiceMinRms: 3.5,
  voiceMaxThreshold: 10,
  voiceFloorRise: 0.002,
  voiceHistorySamples: 10,
  voiceHistoryMinSamples: 6,
  soundRatio: 0.6,
  soundSustainedMs: 2_000,
  ambientSamples: 40,
  ambientNoisyRms: 6,

  objectDetectorFloor: 0.12,
  phoneScore: 0.4,
  bookScore: 0.15,
  phoneWindowSize: 3,
  phoneWindowRequired: 2,
  bookWindowSize: 5,
  bookWindowRequired: 2,

  emitThrottleMs: 20_000,
} as const;

/** Video bằng chứng: bên trái là màn hình bài thi, bên phải là camera. */
export const RECORDING = {
  height: 848,
  // Gần bằng số điểm hiển thị của màn hình điện thoại (khoảng 390×844) để chữ trong video đọc được.
  screenWidth: 392,
  cameraWidth: 480,
  fps: 10,
  videoBitsPerSecond: 1_000_000,
  audioBitsPerSecond: 48_000,
  chunkMs: 2_000,
  /** Quá thời gian này mà chưa có dữ liệu ghi hình thì coi là không ghi được và chuyển sang cách quay dự phòng. */
  firstChunkTimeoutMs: 12_000,
} as const;

/** Khoảng cách giữa hai lần chụp màn hình bài thi đưa vào video. */
export const SCREEN_CAPTURE_INTERVAL_MS = 1_000;

/**
 * Gửi khung hình camera lên máy chủ để Gemini phân tích. MẶC ĐỊNH TẮT (13/12/2026), khớp web (`PROCTORING_FRAME_UPLOAD`): ảnh khuôn mặt
 * không rời thiết bị; "không thấy mặt / nhiều mặt" do chính WebView đo và ghi dạng gợi ý. Chỉ bật khi nhóm đã thống nhất
 * và đã sửa lại chữ ở màn quy định thi và chính sách riêng tư.
 */
export const PROCTORING_FRAME_UPLOAD = false;
