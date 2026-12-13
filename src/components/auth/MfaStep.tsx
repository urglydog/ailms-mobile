import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { ShieldCheck } from 'lucide-react-native';

import { ApiError } from '@/lib/api/client';
import { COLORS } from '@/lib/theme/colors';
import { PressableScale } from '@/components/ui/PressableScale';

interface MfaStepProps {
  /** Gọi API xác minh mã; ném lỗi nếu mã sai/hết hạn. */
  onVerify: (code: string) => Promise<void>;
  onCancel: () => void;
}

/** Bước đăng nhập thứ hai: tài khoản bật xác thực hai bước nên cần mã 6 số từ ứng dụng xác thực hoặc một mã khôi phục (khớp bản web). */
export function MfaStep({ onVerify, onCancel }: MfaStepProps) {
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSubmit = code.trim().length >= 6 && !pending;

  const submit = async () => {
    if (!canSubmit) return;
    setPending(true);
    setError(null);
    try {
      await onVerify(code.trim());
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : 'Mã chưa đúng hoặc đã hết hạn. Bạn vui lòng thử lại.');
      setPending(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <ShieldCheck size={22} color={COLORS.accent} />
        <Text style={{ fontSize: 20, fontWeight: '800', color: COLORS.ink }} accessibilityRole="header">Xác thực hai bước</Text>
      </View>
      <Text style={{ color: COLORS.inkMuted, fontSize: 14, lineHeight: 20 }}>
        Tài khoản của bạn đã bật xác thực hai bước. Vui lòng nhập mã 6 số trong ứng dụng xác thực, hoặc một mã khôi phục.
      </Text>
      <TextInput
        placeholder="Mã xác thực"
        value={code}
        onChangeText={setCode}
        autoFocus
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={32}
        placeholderTextColor={COLORS.inkFaint}
        accessibilityLabel="Mã xác thực"
        onSubmitEditing={submit}
        style={{ borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, paddingHorizontal: 14, minHeight: 48, fontSize: 18, letterSpacing: 2, color: COLORS.ink, backgroundColor: COLORS.surfaceRaised }}
      />
      {error ? <Text style={{ color: COLORS.danger }}>{error}</Text> : null}
      <PressableScale
        onPress={submit}
        disabled={!canSubmit}
        accessibilityRole="button"
        style={{ backgroundColor: COLORS.accent, borderRadius: 10, minHeight: 48, alignItems: 'center', justifyContent: 'center', opacity: canSubmit ? 1 : 0.5 }}
      >
        {pending ? <ActivityIndicator color={COLORS.white} /> : <Text style={{ color: COLORS.white, fontWeight: '700', fontSize: 15 }}>Xác nhận</Text>}
      </PressableScale>
      <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'center', paddingVertical: 4 }}>
        <Text style={{ color: COLORS.accentDark, fontWeight: '600' }}>Quay lại đăng nhập</Text>
      </Pressable>
    </View>
  );
}
