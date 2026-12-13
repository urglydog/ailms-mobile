import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { ShieldAlert, Video } from 'lucide-react-native';
import { DraggableCameraFrame } from '@/components/exam/DraggableCameraFrame';
import { quizzesApi } from '@/lib/api/quizzes';
import type { ProctorFrameRes } from '@/types/quiz';

import { PROCTORING_FRAME_UPLOAD } from '@/lib/proctoring/config';
import { COLORS } from '@/lib/theme/colors';
export interface ProctoringRecording {
  uri: string;
  durationSec: number;
}

export interface ProctoringHandle {
  /** Dừng ghi hình và trả file video (tối đa ~8s chờ; `null` nếu không có bản ghi). Gọi TRƯỚC khi gỡ camera. */
  finish: () => Promise<ProctoringRecording | null>;
  /** Vị trí hiện tại trong video giám sát (giây) để gắn mốc cho vi phạm; `null`/không có thì dùng đồng hồ bài thi. */
  offsetSec?: () => number | null;
}

interface Props {
  attemptId: number;
  isStarted: boolean;
  /** Kết quả BE (Gemini Vision) chấm 1 khung hình chụp định kỳ — nguồn vi phạm hình ảnh được SERVER xác thực. */
  onProctorResult: (res: ProctorFrameRes) => void;
}

/** Random 30-60s giữa 2 lần chụp, giống `fe`'s `scheduleNext` — học viên không thể căn giờ. */
function randomProctorDelayMs(): number {
  return 30_000 + Math.random() * 30_000;
}

/** Lần chụp ĐẦU TIÊN đến sớm (~8-12s sau khi vào bài) để bài thi ngắn (dưới 30s) vẫn được kiểm tra ít nhất một lần. */
function firstProctorDelayMs(): number {
  return 8_000 + Math.random() * 4_000;
}

/**
 * Cách quay DỰ PHÒNG (chỉ quay camera bằng `expo-camera` + gửi ảnh định kỳ cho máy chủ), dùng khi máy không chạy được giám sát đầy đủ
 * trong WebView (`ProctorWebView`).
 */
export const ProctoringCameraView = forwardRef<ProctoringHandle, Props>(function ProctoringCameraView(
  { attemptId, isStarted, onProctorResult },
  ref,
) {
  const [camPermission, requestCam] = useCameraPermissions();
  const [micPermission, requestMic] = useMicrophonePermissions();
  const cameraRef = useRef<any>(null);
  const [cameraReady, setCameraReady] = useState(false);

  const startTimeRef = useRef<number>(0);
  const recordPromiseRef = useRef<Promise<ProctoringRecording | null> | null>(null);
  const isRecordingRef = useRef<boolean>(false);
  const proctorFrameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Luôn gọi bản MỚI NHẤT của hai hàm xử lý: vòng chụp định kỳ chỉ khởi tạo một lần nên nếu giữ bản cũ, sau khi nộp bài nó vẫn thấy "chưa nộp"
  // và tiếp tục báo vi phạm/chụp ảnh (nghe tiếng màn trập) dù bài đã nộp.
  const onProctorResultRef = useRef(onProctorResult);
  useEffect(() => {
    onProctorResultRef.current = onProctorResult;
  });

  useEffect(() => {
    if (!camPermission?.granted) requestCam();
    if (!micPermission?.granted) requestMic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camPermission?.granted, micPermission?.granted]);

  const startRecording = () => {
    if (!cameraRef.current || isRecordingRef.current) return;
    isRecordingRef.current = true;
    startTimeRef.current = Date.now();
    recordPromiseRef.current = (async () => {
      try {
        const video = await cameraRef.current.recordAsync({ maxDuration: 60 * 60 * 2, mute: false, codec: 'avc1' });
        isRecordingRef.current = false;
        if (!video?.uri) return null;
        return { uri: video.uri as string, durationSec: Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000)) };
      } catch (err) {
        console.warn('Record error:', err);
        isRecordingRef.current = false;
        return null;
      }
    })();
  };

  useImperativeHandle(ref, () => ({
    finish: async () => {
      const pending = recordPromiseRef.current;
      if (!pending) return null;
      try {
        if (isRecordingRef.current) cameraRef.current?.stopRecording();
      } catch {
        // bỏ qua
      }
      return Promise.race([pending, new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000))]);
    },
  }));

  // Chỉ bắt đầu ghi khi camera ĐÃ SẴN SÀNG (trước đây gọi recordAsync ngay lúc có quyền, camera chưa mở nên không quay được).
  useEffect(() => {
    if (isStarted && cameraReady && camPermission?.granted && micPermission?.granted) {
      startRecording();
    }
  }, [isStarted, cameraReady, camPermission?.granted, micPermission?.granted]);

  // Chụp 1 khung hình định kỳ (random 30-60s) gửi BE để Gemini Vision xác thực (face detection on-device không có
  // trong expo-camera managed). CHƯA xác nhận trên thiết bị thật `takePictureAsync()` có làm gián đoạn
  // `recordAsync()` đang quay song song hay không — nếu video bị cắt ngắn, cân nhắc chỉ dựa vào chuỗi frame.
  useEffect(() => {
    if (!PROCTORING_FRAME_UPLOAD || !isStarted || !cameraReady) {
      if (proctorFrameTimer.current) clearTimeout(proctorFrameTimer.current);
      return;
    }

    const captureAndSend = async () => {
      try {
        if (!cameraRef.current) return;
        const photo = await cameraRef.current.takePictureAsync({ base64: true, quality: 0.5, skipProcessing: true, shutterSound: false });
        if (!photo?.base64) return;
        const clientOffsetSec = Math.round((Date.now() - startTimeRef.current) / 1000);
        const res = await quizzesApi.analyzeProctorFrame(attemptId, {
          imageBase64: photo.base64,
          mimeType: 'image/jpeg',
          clientOffsetSec,
        });
        onProctorResultRef.current(res);
      } catch (err) {
        console.warn('Proctor frame error:', err);
      }
    };

    const scheduleNext = (first: boolean) => {
      proctorFrameTimer.current = setTimeout(() => {
        captureAndSend().finally(() => scheduleNext(false));
      }, first ? firstProctorDelayMs() : randomProctorDelayMs());
    };
    scheduleNext(true);

    return () => {
      if (proctorFrameTimer.current) clearTimeout(proctorFrameTimer.current);
    };
  }, [isStarted, cameraReady, attemptId]);

  if (!camPermission?.granted || !micPermission?.granted) {
    return (
      <View style={styles.container}>
        <ShieldAlert size={24} color={COLORS.danger} />
        <Text style={styles.text}>Vui lòng cấp quyền Camera và Micro để tiếp tục thi.</Text>
      </View>
    );
  }

  return (
    <DraggableCameraFrame width={76} height={104} style={styles.cameraWrapper} accessibilityLabel="Khung camera: kéo để di chuyển">
      <CameraView ref={cameraRef} style={styles.camera} facing="front" mode="video" videoQuality="480p" videoBitrate={700_000} animateShutter={false} onCameraReady={() => setCameraReady(true)} />
      <View style={styles.badge}>
        <Video size={12} color={COLORS.white} />
        <Text style={styles.badgeText}>REC</Text>
      </View>
    </DraggableCameraFrame>
  );
});

const styles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: COLORS.dangerTint,
    borderRadius: 8,
    alignItems: 'center',
    gap: 8,
  },
  text: {
    color: COLORS.dangerInk,
    textAlign: 'center',
    fontSize: 13,
  },
  cameraWrapper: {
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.black,
  },
  camera: {
    flex: 1,
  },
  badge: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: COLORS.danger,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    gap: 4,
  },
  badgeText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: 'bold',
  },
});
