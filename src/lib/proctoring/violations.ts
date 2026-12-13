import type { ViolationType } from '@/types/quiz';

/** Tên vi phạm hiển thị cho học viên (cùng chữ với web). */
export const VIOLATION_LABELS: Record<ViolationType, string> = {
  TAB_SWITCH: 'Rời khỏi ứng dụng',
  SCREENSHOT: 'Chụp hoặc quay màn hình',
  AUDIO_VOICE_DETECTED: 'Phát hiện giọng nói kéo dài bất thường',
  EYE_GAZE_AWAY: 'Ánh mắt rời khỏi màn hình',
  TALKING_DETECTED: 'Có dấu hiệu nói chuyện',
  LIP_MOVEMENT: 'Môi mấp máy',
  PHONE_DETECTED: 'Có vật giống điện thoại trong khung hình',
  BOOK_DETECTED: 'Có vật giống sách hoặc tài liệu trong khung hình',
  SOUND_DETECTED: 'Micro ghi nhận âm thanh bất thường',
  NO_FACE: 'Không thấy khuôn mặt trong khung hình',
  MULTIPLE_FACES: 'Có hơn một khuôn mặt trong khung hình',
};

/** Tín hiệu mới từ camera/micro: chỉ ghi nhận cho giảng viên, không cộng vào số lần tự nộp bài. */
export const ADVISORY_VIOLATIONS: ReadonlySet<ViolationType> = new Set<ViolationType>([
  'EYE_GAZE_AWAY',
  'TALKING_DETECTED',
  'LIP_MOVEMENT',
  'PHONE_DETECTED',
  'BOOK_DETECTED',
  'SOUND_DETECTED',
  'NO_FACE',
  'MULTIPLE_FACES',
]);

/** Bộ phận trên lớp phủ camera được tô đỏ khi vi phạm tương ứng đã được ghi nhận. */
export const OVERLAY_PART_BY_VIOLATION: Partial<Record<ViolationType, 'eyes' | 'mouth' | 'objects'>> = {
  EYE_GAZE_AWAY: 'eyes',
  TALKING_DETECTED: 'mouth',
  LIP_MOVEMENT: 'mouth',
  AUDIO_VOICE_DETECTED: 'mouth',
  SOUND_DETECTED: 'mouth',
  PHONE_DETECTED: 'objects',
  BOOK_DETECTED: 'objects',
};
