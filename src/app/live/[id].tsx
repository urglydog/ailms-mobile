import { Stack, useLocalSearchParams } from 'expo-router';
import { RotateCw } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { BackButton } from '@/components/BackButton';
import { LiveViewer } from '@/components/live/LiveViewer';
import { COLORS } from '@/lib/theme/colors';

/** Phòng xem một buổi Live. */
export default function LiveSessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [reload, setReload] = useState(0);
  const sessionId = /^\d+$/.test(id ?? '') ? Number(id) : null;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surface }}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Buổi live',
          headerLeft: () => <BackButton />,
          headerRight: () => (
            <Pressable onPress={() => setReload((v) => v + 1)} hitSlop={8} accessibilityLabel="Tải lại buổi live" style={{ paddingHorizontal: 4 }}>
              <RotateCw size={20} color={COLORS.accent} />
            </Pressable>
          ),
        }}
      />
      {sessionId === null ? (
        <Text style={{ textAlign: 'center', color: COLORS.inkFaint, marginTop: 40 }}>Không tìm thấy buổi live này.</Text>
      ) : (
        <LiveViewer key={reload} sessionId={sessionId} />
      )}
    </View>
  );
}
