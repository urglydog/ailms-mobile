import type { ViolationType } from '@/types/quiz';

/** Thông điệp trang giám sát trong WebView gửi cho app (xem `page/mainScript.ts`). */
export type ProctorPageMessage =
  | { type: 'camera-ready' }
  | { type: 'rec-start'; ext: 'mp4' | 'webm' }
  | { type: 'chunk'; data: string }
  | { type: 'rec-done'; durationSec: number }
  | { type: 'fatal'; reason: string }
  | { type: 'vision'; state: 'ready' | 'off'; reason?: string }
  | { type: 'status'; status: string }
  | { type: 'escalate' }
  | { type: 'violation'; vtype: ViolationType; detail: string; offsetSec: number }
  | { type: 'frame'; data: string; offsetSec: number }
  | { type: 'log'; text: string };
