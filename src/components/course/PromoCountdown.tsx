import { AlarmClock } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { COLORS } from '@/lib/theme/colors';

const SHOW_WITHIN_MS = 30 * 24 * 3600 * 1000;
const pad = (n: number) => String(n).padStart(2, '0');

/** "Ưu đãi kết thúc sau …" — chỉ khi ưu đãi tự áp dụng còn hạn trong vòng 30 ngày. */
export function PromoCountdown({ endsAt }: { endsAt: string | null | undefined }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endsAt]);

  const ms = endsAt ? new Date(endsAt).getTime() - now : NaN;
  if (!Number.isFinite(ms) || ms <= 0 || ms > SHOW_WITHIN_MS) return null;
  const sec = Math.floor(ms / 1000);
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const left = days > 0 ? `${days} ngày ${hours} giờ` : `${pad(hours)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <AlarmClock size={15} color={COLORS.danger} />
      <Text style={{ color: COLORS.danger, fontWeight: '700', fontSize: 13, fontVariant: ['tabular-nums'] }}>Ưu đãi kết thúc sau {left}</Text>
    </View>
  );
}
