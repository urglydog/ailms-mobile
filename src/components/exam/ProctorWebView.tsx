import { File, Paths } from 'expo-file-system';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { DraggableCameraFrame, type FrameRect } from '@/components/exam/DraggableCameraFrame';
import type { ProctoringHandle, ProctoringRecording } from '@/components/ProctoringCameraView';
import { useProctorFrameSender } from '@/hooks/useProctorFrameSender';
import { RECORDING, SCREEN_CAPTURE_INTERVAL_MS } from '@/lib/proctoring/config';
import type { ProctorPageMessage } from '@/lib/proctoring/messages';
import { buildProctorHtml } from '@/lib/proctoring/page/html';
import { OVERLAY_PART_BY_VIOLATION } from '@/lib/proctoring/violations';
import { COLORS } from '@/lib/theme/colors';
import { WEB_URL } from '@/lib/webUrl';
import type { ProctorFrameRes, ViolationType } from '@/types/quiz';

/** Quá thời gian này mà camera chưa chạy thì chuyển sang cách quay dự phòng. */
const START_TIMEOUT_MS = 15_000;

interface Props {
  attemptId: number;
  isStarted: boolean;
  /** Vùng màn hình bài thi sẽ được chụp đưa vào video. */
  screenRef: RefObject<ComponentRef<typeof View> | null>;
  /** Trả về `true` khi máy chủ đã ghi nhận vi phạm. */
  onViolation: (type: ViolationType, detail: string, clientOffsetSec: number) => Promise<boolean>;
  onProctorResult: (res: ProctorFrameRes) => void;
  /** Không mở được camera hoặc không ghi hình được trong WebView. */
  onUnavailable: (reason: string) => void;
}

/**
 * Giám sát thi giống web, chạy trong WebView: camera + micro, đo bằng MediaPipe (mặt, ánh mắt, môi, điện thoại, sách), lớp phủ đổi
 * màu và một video ghép "màn hình bài thi | khuôn mặt". Màn hình bài thi được app chụp lại mỗi giây và đưa vào trang.
 */
export const ProctorWebView = forwardRef<ProctoringHandle, Props>(function ProctorWebView(
  { attemptId, isStarted, screenRef, onViolation, onProctorResult, onUnavailable },
  ref,
) {
  const webRef = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const [vision, setVision] = useState<'loading' | 'ready' | 'off'>('loading');
  const [expanded, setExpanded] = useState(false);
  const toggleExpanded = useCallback(() => setExpanded((v) => !v), []);
  // Vị trí khung camera trên màn hình, để video giám sát vẽ khung camera nhỏ đúng chỗ học viên đang thấy.
  const frameRectRef = useRef<FrameRect | null>(null);
  const source = useMemo(() => ({ html: buildProctorHtml(), baseUrl: `${WEB_URL}/` }), []);

  const fileRef = useRef<File | null>(null);
  const extRef = useRef<'mp4' | 'webm'>('mp4');
  const recStartedAtRef = useRef(0);
  const timelineRef = useRef<{ gapMs: number; cutSec: number | null }>({ gapMs: 0, cutSec: null });
  const doneRef = useRef<((durationSec: number) => void) | null>(null);
  const failedRef = useRef(false);

  const run = useCallback((js: string) => {
    webRef.current?.injectJavaScript(`try{${js}}catch(e){};true;`);
  }, []);

  const sendFrameRect = useCallback(() => {
    const r = frameRectRef.current;
    if (r) run(`window.pvFrameRect(${r.x},${r.y},${r.w},${r.h})`);
  }, [run]);
  const placeFrame = useCallback(
    (rect: FrameRect) => {
      frameRectRef.current = rect;
      sendFrameRect();
    },
    [sendFrameRect],
  );

  const onUnavailableRef = useRef(onUnavailable);
  const onViolationRef = useRef(onViolation);
  useEffect(() => {
    onUnavailableRef.current = onUnavailable;
    onViolationRef.current = onViolation;
  });
  const fail = useCallback((reason: string) => {
    if (failedRef.current) return;
    failedRef.current = true;
    onUnavailableRef.current(reason);
  }, []);

  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => fail('start-timeout'), START_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready, fail]);

  const { request, send } = useProctorFrameSender({
    attemptId,
    active: isStarted && ready,
    // Có đo tại chỗ thì giãn nhịp gửi máy chủ ra 60–120 giây như web; không đo được thì 30–60 giây.
    baseIntervalMs: vision === 'ready' ? 60_000 : 30_000,
    capture: () => run('window.pvCapture()'),
    onResult: (res) => {
      if (res.flagged) run('window.pvMarkRecorded()');
      onProctorResult(res);
    },
  });

  /** Vị trí hiện tại trong video giám sát (giây), không tính lúc rời ứng dụng. `null` khi chưa ghi hình. */
  const videoOffsetSec = useCallback((): number | null => {
    if (!recStartedAtRef.current) return null;
    const { gapMs, cutSec } = timelineRef.current;
    return cutSec ?? Math.max(0, Math.round((Date.now() - recStartedAtRef.current - gapMs) / 1000));
  }, []);

  // Rời ứng dụng làm camera và bộ ghi bị ngắt: báo trang kết thúc đoạn đang ghi, quay lại thì ghi tiếp đoạn mới.
  // `inactive` (kéo thanh thông báo, hộp thoại hệ thống) không làm ngắt camera nên không xử lý.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') run('window.pvPause()');
      else if (next === 'active') run('window.pvResume()');
    });
    return () => sub.remove();
  }, [run]);

  // Chụp màn hình bài thi định kỳ để ghép vào video.
  useEffect(() => {
    if (!isStarted || !ready) return;
    // Mốc bắt đầu lần chụp đang chạy. Lần chụp bị treo (do rời ứng dụng giữa chừng) quá 5 giây thì bỏ qua để chụp tiếp.
    let busySince = 0;
    const timer = setInterval(() => {
      const target = screenRef.current;
      if (!target || AppState.currentState !== 'active' || Date.now() - busySince < 5000) return;
      busySince = Date.now();
      target.measure((_x, _y, width, height) => {
        if (!width || !height) {
          busySince = 0;
          return;
        }
        const scale = Math.min(RECORDING.screenWidth / width, RECORDING.height / height);
        captureRef(screenRef, {
          format: 'jpg',
          result: 'base64',
          // iOS: chụp đúng cỡ thật rồi trang tự thu nhỏ. Ở chế độ `useRenderInContext` (vẽ trực tiếp từ cây lớp giao diện, để lớp chặn
          // chụp màn hình không làm ảnh bị trắng) thư viện KHÔNG co ảnh theo width/height mà chỉ cắt lấy góc trên bên trái.
          // Android: thư viện co ảnh đúng theo số điểm ảnh yêu cầu.
          ...(Platform.OS === 'ios'
            ? { quality: 0.6, useRenderInContext: true }
            : { quality: 0.65, width: Math.round(width * scale), height: Math.round(height * scale) }),
        })
          .then((b64: string) => run(`window.pvScreen(${JSON.stringify(b64.replace(/\s/g, ''))})`))
          .catch((err: unknown) => {
            if (__DEV__) console.warn('[proctor] screen capture', err);
          })
          .finally(() => {
            busySince = 0;
          });
      });
      // iOS chụp ảnh cỡ thật nên giãn nhịp, tránh làm chậm phần AI đang chạy trong trang.
    }, Platform.OS === 'ios' ? SCREEN_CAPTURE_INTERVAL_MS * 2 : SCREEN_CAPTURE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isStarted, ready, run, screenRef]);

  const recording = useCallback((durationSec: number): ProctoringRecording | null => {
    const file = fileRef.current;
    try {
      if (!file || !file.exists || !file.size) return null;
      return { uri: file.uri, durationSec: Math.max(1, durationSec) };
    } catch {
      return null;
    }
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      finish: () =>
        new Promise<ProctoringRecording | null>((resolve) => {
          if (!fileRef.current) {
            resolve(null);
            return;
          }
          const elapsed = () => videoOffsetSec() ?? 0;
          const timer = setTimeout(() => {
            doneRef.current = null;
            resolve(recording(elapsed()));
          }, 8000);
          doneRef.current = (durationSec) => {
            clearTimeout(timer);
            doneRef.current = null;
            resolve(recording(durationSec || elapsed()));
          };
          run('window.pvFinish()');
        }),
      offsetSec: videoOffsetSec,
    }),
    [recording, run, videoOffsetSec],
  );

  const handleMessage = (event: WebViewMessageEvent) => {
    let msg: ProctorPageMessage;
    try {
      msg = JSON.parse(event.nativeEvent.data) as ProctorPageMessage;
    } catch {
      return;
    }
    switch (msg.type) {
      case 'camera-ready':
        setReady(true);
        sendFrameRect();
        break;
      case 'rec-start':
        try {
          extRef.current = msg.ext;
          const file = new File(Paths.cache, `attempt-${attemptId}.${msg.ext}`);
          if (file.exists) file.delete();
          file.create();
          fileRef.current = file;
          recStartedAtRef.current = Date.now();
          timelineRef.current = { gapMs: 0, cutSec: null };
        } catch {
          fail('file-create');
        }
        break;
      case 'chunk':
        try {
          fileRef.current?.writeSync(msg.data, { encoding: 'base64', append: true });
        } catch (err) {
          if (__DEV__) console.warn('[proctor] write chunk', err);
        }
        break;
      case 'timeline':
        timelineRef.current = { gapMs: msg.gapMs, cutSec: msg.cutSec };
        break;
      case 'rec-done':
        doneRef.current?.(msg.durationSec);
        break;
      case 'fatal':
        if (__DEV__) console.warn('[proctor] fatal', msg.reason);
        fail(msg.reason);
        break;
      case 'vision':
        if (__DEV__ && msg.reason) console.warn('[proctor] vision', msg.reason);
        setVision(msg.state);
        break;
      case 'escalate':
        request(15_000);
        break;
      case 'frame':
        if (isStarted) void send(msg.data, msg.offsetSec);
        break;
      case 'violation': {
        if (!isStarted) break;
        const part = OVERLAY_PART_BY_VIOLATION[msg.vtype];
        void onViolationRef.current(msg.vtype, msg.detail, msg.offsetSec).then((recorded) => {
          if (recorded && part) run(`window.pvMarkRecordedParts(${JSON.stringify([part])})`);
        });
        break;
      }
      case 'log':
        if (__DEV__) console.log('[proctor]', msg.text);
        break;
      default:
        break;
    }
  };

  return (
    <DraggableCameraFrame
      width={expanded ? 234 : 108}
      height={expanded ? 312 : 144}
      onTap={toggleExpanded}
      onPlaced={placeFrame}
      style={styles.wrapper}
      accessibilityLabel="Khung camera: kéo để di chuyển, chạm để phóng to hoặc thu nhỏ"
    >
      <WebView
        ref={webRef}
        source={source}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        scrollEnabled={false}
        onMessage={handleMessage}
        onError={() => fail('load-error')}
        onContentProcessDidTerminate={() => fail('process-terminated')}
        onRenderProcessGone={() => fail('process-gone')}
        style={styles.web}
      />
      <View style={styles.badge} pointerEvents="none">
        <Text style={styles.badgeText}>{!ready ? 'Đang mở camera' : vision === 'loading' ? 'REC · đang tải AI' : vision === 'ready' ? 'REC · AI bật' : 'REC · AI chưa chạy'}</Text>
      </View>
    </DraggableCameraFrame>
  );
});

const styles = StyleSheet.create({
  wrapper: { borderRadius: 12, borderWidth: 2, borderColor: COLORS.accent, backgroundColor: COLORS.black },
  web: { flex: 1, backgroundColor: COLORS.black },
  badge: { position: 'absolute', top: 5, left: 5, backgroundColor: COLORS.danger, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  badgeText: { color: COLORS.white, fontSize: 9, fontWeight: 'bold' },
});
