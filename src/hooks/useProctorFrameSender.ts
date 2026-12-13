import { useCallback, useEffect, useRef } from 'react';

import { quizzesApi } from '@/lib/api/quizzes';
import { PROCTORING_FRAME_UPLOAD } from '@/lib/proctoring/config';
import type { ProctorFrameRes } from '@/types/quiz';

/**
 * Gửi khung hình lên máy chủ để AI xác minh — cùng quy tắc với web: khoảng cách tối thiểu giữa hai lần gửi, lùi nhịp gấp đôi khi
 * máy chủ bận (20 giây → tối đa 5 phút) và một chu kỳ ngẫu nhiên để học viên không căn giờ được.
 *
 * `capture` chỉ yêu cầu chụp; khi có ảnh thì gọi `send`.
 */
export function useProctorFrameSender({
  attemptId,
  active,
  baseIntervalMs,
  capture,
  onResult,
}: {
  attemptId: number;
  active: boolean;
  /** Chu kỳ ngẫu nhiên nằm trong [base, 2×base]. */
  baseIntervalMs: number;
  capture: () => void;
  onResult: (res: ProctorFrameRes) => void;
}) {
  const lastSentRef = useRef(0);
  const backoffRef = useRef(0);
  const captureRef = useRef(capture);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    captureRef.current = capture;
    onResultRef.current = onResult;
  });

  /** Xin chụp một khung hình nếu đã đủ khoảng cách từ lần trước. */
  const request = useCallback((minThrottleMs: number) => {
    // Mặc định không gửi ảnh lên máy chủ (xem `PROCTORING_FRAME_UPLOAD`).
    if (!PROCTORING_FRAME_UPLOAD) return;
    if (Date.now() - lastSentRef.current < Math.max(minThrottleMs, backoffRef.current)) return;
    lastSentRef.current = Date.now();
    captureRef.current();
  }, []);

  const send = useCallback(
    async (imageBase64: string, clientOffsetSec: number) => {
      const backOff = () => {
        backoffRef.current = Math.min(backoffRef.current > 0 ? backoffRef.current * 2 : 20_000, 300_000);
      };
      try {
        const res = await quizzesApi.analyzeProctorFrame(attemptId, { imageBase64, mimeType: 'image/jpeg', clientOffsetSec });
        if (!res.flagged && res.personCount == null && res.gazeDirection == null) backOff();
        else backoffRef.current = 0;
        onResultRef.current(res);
      } catch {
        backOff();
      }
    },
    [attemptId],
  );

  useEffect(() => {
    if (!active || !PROCTORING_FRAME_UPLOAD) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (delay: number) => {
      timer = setTimeout(() => {
        request(0);
        schedule(baseIntervalMs + Math.random() * baseIntervalMs);
      }, delay);
    };
    // Lần đầu đến sớm (8–12 giây) để bài thi ngắn vẫn được kiểm tra ít nhất một lần.
    schedule(8_000 + Math.random() * 4_000);
    return () => clearTimeout(timer);
  }, [active, baseIntervalMs, request]);

  return { request, send };
}
