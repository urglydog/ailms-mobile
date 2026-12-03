import { Text, View } from 'react-native';

import type { OrderBreakdown } from '@/lib/shop/orderPricing';
import { COLORS } from '@/lib/theme/colors';

const money = (v: number) => `${v.toLocaleString('vi-VN')}đ`;

/** Tóm tắt đơn: tạm tính, từng nguồn giảm giá (khuyến mãi / mã / gói) và tổng cộng — như web `OrderTotals`. */
export function OrderTotals({ count, breakdown, couponCode }: { count: number; breakdown: OrderBreakdown; couponCode?: string | null }) {
  const code = (couponCode ?? '').toUpperCase();
  return (
    <View style={{ gap: 8, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, padding: 14, backgroundColor: COLORS.surfaceRaised }}>
      <Row label={count > 1 ? `Tạm tính (${count} khóa học)` : 'Tạm tính'} value={money(breakdown.original)} />
      {breakdown.promotionDiscount > 0 ? <Row label="Khuyến mãi khóa học" value={`-${money(breakdown.promotionDiscount)}`} discount /> : null}
      {breakdown.couponDiscount > 0 ? <Row label={`Mã ${code}`} value={`-${money(breakdown.couponDiscount)}`} discount /> : null}
      {breakdown.bundleDiscount > 0 ? <Row label="Giảm giá gói khóa học" value={`-${money(breakdown.bundleDiscount)}`} discount /> : null}
      {breakdown.couponNotApplied && code ? (
        <Text style={{ color: COLORS.inkMuted, fontSize: 12, lineHeight: 17, backgroundColor: COLORS.tint, borderRadius: 8, padding: 10 }}>
          Mã {code} không cộng dồn với khuyến mãi và không cho giá thấp hơn nên chưa được áp dụng. Mỗi khóa chỉ được hưởng 1 ưu đãi tốt nhất.
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: COLORS.lineSoft, paddingTop: 10 }}>
        <Text style={{ color: COLORS.ink, fontWeight: '700', fontSize: 15 }}>Tổng cộng</Text>
        <Text style={{ color: COLORS.accentDark, fontWeight: '800', fontSize: 20 }}>{money(breakdown.total)}</Text>
      </View>
    </View>
  );
}

function Row({ label, value, discount }: { label: string; value: string; discount?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ flex: 1, color: COLORS.inkMuted, fontSize: 13.5 }}>{label}</Text>
      <Text style={{ color: discount ? COLORS.danger : COLORS.ink, fontWeight: '700', fontSize: 13.5 }}>{value}</Text>
    </View>
  );
}
