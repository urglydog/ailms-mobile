import { type Href, router } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { getAccessToken } from '@/lib/api/client';
import { usersApi } from '@/lib/api/users';
import { useAuth } from '@/lib/auth/AuthContext';
import { afterLoadScript, beforeLoadScript, livePath, tokenScript, webPathOf } from '@/lib/live/embed';
import { COLORS } from '@/lib/theme/colors';
import { WEB_URL } from '@/lib/webUrl';

/** Chu kỳ kiểm tra token trong lúc xem. */
const TOKEN_SYNC_MS = 30_000;

/** Xem buổi Live ngay trong app, dùng đúng phiên đăng nhập của app (không bắt đăng nhập lại). */
export function LiveViewer({ sessionId }: { sessionId: number }) {
  useKeepAwake();
  const { isAuthenticated } = useAuth();
  const webRef = useRef<WebView<object>>(null);
  /** `undefined` = đang lấy token; `null` = khách chưa đăng nhập. */
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [pageVersion, setPageVersion] = useState(0);

  useEffect(() => {
    if (isAuthenticated === null) return;
    let cancelled = false;
    const sync = async () => {
      // Gọi một API cần đăng nhập: access token đã hết hạn thì `client.ts` tự làm mới trước khi ta đọc lại.
      if (isAuthenticated) await usersApi.getMe().catch(() => {});
      const next = isAuthenticated ? await getAccessToken() : null;
      if (!cancelled) setToken(next);
    };
    void sync();
    const timer = setInterval(() => void sync(), TOKEN_SYNC_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [isAuthenticated]);

  // Token đổi trong lúc đang xem → ghi vào trang, không tải lại nên buổi live không bị gián đoạn.
  useEffect(() => {
    if (token !== undefined) webRef.current?.injectJavaScript(tokenScript(token));
  }, [token]);

  const openAccountScreen = useCallback((path: string) => {
    if (path === '/login' || path === '/register') router.push(path as Href);
  }, []);

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      if (webPathOf(event.nativeEvent.url) === null) return;
      let message: { type?: string; path?: string };
      try {
        message = JSON.parse(event.nativeEvent.data) as { type?: string; path?: string };
      } catch {
        return;
      }
      if (message.type !== 'left' || !message.path) return;
      openAccountScreen(message.path);
      setPageVersion((v) => v + 1); // đưa khung xem về lại đúng buổi live
    },
    [openAccountScreen],
  );

  if (token === undefined) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <WebView
      // Đăng nhập/đăng xuất giữa chừng thì tải lại trang từ đầu.
      key={`${token === null ? 'guest' : 'user'}-${pageVersion}`}
      ref={webRef}
      source={{ uri: `${WEB_URL}${livePath(sessionId)}` }}
      style={styles.web}
      incognito
      domStorageEnabled
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      allowsFullscreenVideo
      setSupportMultipleWindows={false}
      injectedJavaScriptBeforeContentLoaded={beforeLoadScript(sessionId, token)}
      injectedJavaScript={afterLoadScript(token)}
      onMessage={onMessage}
      onShouldStartLoadWithRequest={(request) => {
        if (request.isTopFrame === false || request.url === 'about:blank') return true;
        const path = webPathOf(request.url);
        if (path === livePath(sessionId)) return true;
        if (path !== null) openAccountScreen(path);
        return false;
      }}
      onContentProcessDidTerminate={() => setPageVersion((v) => v + 1)}
      startInLoadingState
      renderLoading={() => (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <ActivityIndicator />
        </View>
      )}
      renderError={() => (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <Text style={styles.errorText}>Bạn chưa tải được buổi live. Vui lòng kiểm tra kết nối mạng rồi thử lại.</Text>
          <Pressable onPress={() => setPageVersion((v) => v + 1)} style={styles.retry}>
            <Text style={styles.retryText}>Thử lại</Text>
          </Pressable>
        </View>
      )}
    />
  );
}

// Dùng hàm lấy màu trong style để chế độ sáng/tối cập nhật đúng lúc vẽ.
const styles = {
  get web() {
    return { flex: 1, backgroundColor: COLORS.surface } as const;
  },
  get center() {
    return { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, backgroundColor: COLORS.surface } as const;
  },
  get errorText() {
    return { textAlign: 'center', color: COLORS.inkMuted } as const;
  },
  get retry() {
    return { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 999, backgroundColor: COLORS.accent } as const;
  },
  get retryText() {
    return { color: COLORS.white, fontWeight: '600' } as const;
  },
};
