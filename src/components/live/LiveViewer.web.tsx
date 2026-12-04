import * as WebBrowser from 'expo-web-browser';
import { Pressable, Text, View } from 'react-native';

import { livePath } from '@/lib/live/embed';
import { COLORS } from '@/lib/theme/colors';
import { WEB_URL } from '@/lib/webUrl';

/** Bản web: `react-native-webview` không chạy trên web nên mở buổi live ở trang web. */
export function LiveViewer({ sessionId }: { sessionId: number }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <Pressable
        onPress={() => void WebBrowser.openBrowserAsync(`${WEB_URL}${livePath(sessionId)}`)}
        style={{ paddingVertical: 10, paddingHorizontal: 20, borderRadius: 999, backgroundColor: COLORS.accent }}
      >
        <Text style={{ color: COLORS.white, fontWeight: '600' }}>Mở buổi live</Text>
      </Pressable>
    </View>
  );
}
