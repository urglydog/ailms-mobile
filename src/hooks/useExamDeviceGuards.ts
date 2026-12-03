import { useEffect, useRef } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';
// Bộ phân giải import của ESLint báo nhầm riêng gói này (tsc và Metro tìm thấy bình thường); chỉ tắt đúng dòng này.
// eslint-disable-next-line import/no-unresolved
import * as ScreenCapture from 'expo-screen-capture';

import type { ViolationType } from '@/types/quiz';

/** Rời app dưới ngưỡng này (ms) không tính vi phạm — tránh báo nhầm khi hộp thoại hệ thống/thanh thông báo kéo xuống. */
const MIN_AWAY_MS = 2000;
/** Bỏ qua vi phạm "rời app" trong khoảng đầu mới vào thi (ms): thường là hộp thoại xin quyền/camera khởi động. */
const START_GRACE_MS = 6000;

/** Hai kiểm tra ở mức thiết bị trong bài thi giám sát: rời ứng dụng và chụp/quay màn hình. */
export function useExamDeviceGuards(active: boolean, onViolation: (type: ViolationType, detail: string) => void) {
  const onViolationRef = useRef(onViolation);
  useEffect(() => {
    onViolationRef.current = onViolation;
  });

  useEffect(() => {
    if (!active) return;
    const startedAt = Date.now();
    let leftAt: number | null = null;
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next !== 'active') {
        if (leftAt === null) leftAt = Date.now();
        return;
      }
      const away = leftAt === null ? 0 : Date.now() - leftAt;
      leftAt = null;
      if (away >= MIN_AWAY_MS && Date.now() - startedAt > START_GRACE_MS) {
        onViolationRef.current('TAB_SWITCH', `Học viên rời khỏi ứng dụng ${Math.round(away / 1000)} giây trong lúc thi`);
      }
    });
    return () => sub.remove();
  }, [active]);

  // Chặn chụp/quay màn hình (Android: màn hình bị che khi chụp; iOS: nội dung bị che khi đang quay) và ghi nhận nếu phát hiện ảnh chụp.
  // Tuỳ hệ điều hành/thiết bị: không hỗ trợ thì bỏ qua êm. Việc app tự chụp màn hình bài thi cho video bằng chứng không bị tính ở đây.
  useEffect(() => {
    if (!active || Platform.OS === 'web') return;
    const key = 'proctored-exam';
    let sub: { remove: () => void } | null = null;
    try {
      void ScreenCapture.preventScreenCaptureAsync(key).catch(() => {});
      sub = ScreenCapture.addScreenshotListener(() => {
        onViolationRef.current('SCREENSHOT', 'Học viên chụp hoặc quay màn hình trong lúc thi');
      });
    } catch {
      // không hỗ trợ: bỏ qua
    }
    return () => {
      try {
        sub?.remove();
        void ScreenCapture.allowScreenCaptureAsync(key).catch(() => {});
      } catch {
        // bỏ qua
      }
    };
  }, [active]);
}
