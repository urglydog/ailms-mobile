import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View, Image } from 'react-native';
import { Check, Heart, Trash2 } from 'lucide-react-native';

import { cartApi } from '@/lib/api/cart';
import { wishlistApi } from '@/lib/api/wishlist';
import { ApiError } from '@/lib/api/client';
import { BackButton } from '@/components/BackButton';
import { useCartBundleMatches } from '@/hooks/useCartBundleMatches';
import type { CartItem } from '@/types/cart';
import { COLORS } from '@/lib/theme/colors';

export default function CartScreen() {
  const queryClient = useQueryClient();

  const { data: cartItems, isLoading, error } = useQuery({
    queryKey: ['cart'],
    queryFn: () => cartApi.list(),
  });

  const removeMutation = useMutation({
    mutationFn: (courseId: number) => cartApi.remove(courseId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cart'] }),
  });

  // Thêm vào yêu thích xong mới bỏ khỏi giỏ — lỗi thì giỏ giữ nguyên.
  const moveToWishlist = useMutation({
    mutationFn: async (courseId: number) => {
      await wishlistApi.addItem(courseId);
      await cartApi.remove(courseId);
    },
    onSuccess: () => {
      Alert.alert('Giỏ hàng', 'Đã chuyển vào danh sách yêu thích.');
    },
    onError: () => Alert.alert('Giỏ hàng', 'Chưa chuyển được vào danh sách yêu thích, vui lòng thử lại.'),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
      void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
    },
  });

  // Chọn khóa để thanh toán (checkbox giống web): `deselected` chứa khóa đã bỏ chọn, mặc định chọn hết.
  const [deselected, setDeselected] = useState<Set<number>>(new Set());
  const selectedItems = useMemo(
    () => (cartItems ?? []).filter((i) => !deselected.has(i.courseId)),
    [cartItems, deselected],
  );
  const selectedIds = useMemo(() => selectedItems.map((i) => i.courseId), [selectedItems]);
  const bundleMatch = useCartBundleMatches(selectedIds);
  const priceOf = (item: CartItem) => bundleMatch.priceByCartCourseId.get(item.courseId) ?? item.finalPrice;

  const toggle = (courseId: number) =>
    setDeselected((prev) => {
      const next = new Set(prev);
      if (next.has(courseId)) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
  const allSelected = (cartItems?.length ?? 0) > 0 && deselected.size === 0;

  const totalOriginalPrice = selectedItems.reduce((sum, item) => sum + item.price, 0);
  const totalFinalPrice = selectedItems.reduce((sum, item) => sum + priceOf(item), 0);
  const isDiscounted = totalFinalPrice < totalOriginalPrice;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surface }}>
      <Stack.Screen options={{ headerShown: true, title: 'Giỏ hàng', headerLeft: () => <BackButton /> }} />

      {isLoading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator />
        </View>
      ) : error ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
          <Text style={{ color: COLORS.ink }}>{error instanceof ApiError ? error.message : 'Không tải được giỏ hàng.'}</Text>
        </View>
      ) : !cartItems || cartItems.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ color: COLORS.inkFaint, fontSize: 16 }}>Giỏ hàng của bạn đang trống.</Text>
          <Pressable onPress={() => router.push('/courses' as Href)} style={{ marginTop: 16, backgroundColor: COLORS.accent, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 }}>
            <Text style={{ color: 'white', fontWeight: '600' }}>Khám phá khoá học</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
            <Pressable
              onPress={() => setDeselected(allSelected ? new Set(cartItems.map((i) => i.courseId)) : new Set())}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
            >
              <View style={{ width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: COLORS.accent, backgroundColor: allSelected ? COLORS.accent : COLORS.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}>
                {allSelected ? <Check size={14} color={COLORS.white} /> : null}
              </View>
              <Text style={{ color: COLORS.ink, fontWeight: '600' }}>Chọn tất cả ({selectedItems.length}/{cartItems.length})</Text>
            </Pressable>
            {cartItems.map((item) => (
              <View key={item.courseId} style={{ flexDirection: 'row', backgroundColor: COLORS.surfaceRaised, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: COLORS.lineSoft, gap: 12, opacity: deselected.has(item.courseId) ? 0.55 : 1 }}>
                <Pressable onPress={() => toggle(item.courseId)} style={{ justifyContent: 'center' }}>
                  <View style={{ width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: COLORS.accent, backgroundColor: deselected.has(item.courseId) ? COLORS.surfaceRaised : COLORS.accent, alignItems: 'center', justifyContent: 'center' }}>
                    {deselected.has(item.courseId) ? null : <Check size={14} color={COLORS.white} />}
                  </View>
                </Pressable>
                {item.thumbnailUrl ? (
                  <Image source={{ uri: item.thumbnailUrl }} style={{ width: 80, height: 80, borderRadius: 8 }} />
                ) : (
                  <View style={{ width: 80, height: 80, borderRadius: 8, backgroundColor: COLORS.lineSoft }} />
                )}
                <View style={{ flex: 1, justifyContent: 'space-between' }}>
                  <View>
                    <Text numberOfLines={2} style={{ fontWeight: '700', fontSize: 14, color: COLORS.ink }}>{item.courseTitle}</Text>
                    <Text style={{ fontSize: 12, color: COLORS.inkFaint, marginTop: 4 }}>{item.instructorName}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
                    <View>
                      <Text style={{ fontWeight: '800', fontSize: 16, color: COLORS.accentDark }}>
                        {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(priceOf(item))}
                      </Text>
                      {bundleMatch.bundleByCartCourseId.get(item.courseId) ? (
                        <Text style={{ fontSize: 11, color: COLORS.cyanInk, backgroundColor: COLORS.cyan, alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, marginTop: 2 }}>
                          Gói combo -{bundleMatch.bundleByCartCourseId.get(item.courseId)?.discountPercent}%
                        </Text>
                      ) : null}
                      {priceOf(item) < item.price ? (
                        <Text style={{ fontSize: 12, color: COLORS.lineDot, textDecorationLine: 'line-through' }}>
                          {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(item.price)}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      onPress={() => moveToWishlist.mutate(item.courseId)}
                      disabled={moveToWishlist.isPending}
                      accessibilityRole="button"
                      accessibilityLabel="Chuyển vào yêu thích"
                      style={{ padding: 8, marginLeft: 'auto', opacity: moveToWishlist.isPending ? 0.5 : 1 }}
                    >
                      <Heart size={18} color={COLORS.accentDark} />
                    </Pressable>
                    <Pressable
                      accessibilityLabel="Xoá khỏi giỏ hàng"
                      onPress={() => removeMutation.mutate(item.courseId)}
                      disabled={removeMutation.isPending}
                      style={{ padding: 8 }}
                    >
                      <Trash2 size={18} color={removeMutation.isPending ? COLORS.lineDot : COLORS.danger} />
                    </Pressable>
                  </View>
                </View>
              </View>
            ))}
          </ScrollView>

          <View style={{ padding: 16, backgroundColor: COLORS.surfaceRaised, borderTopWidth: 1, borderTopColor: COLORS.lineSoft, gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 15, color: COLORS.inkMuted, fontWeight: '600' }}>Tổng cộng:</Text>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontSize: 22, fontWeight: '800', color: COLORS.accentDark }}>
                  {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(totalFinalPrice)}
                </Text>
                {isDiscounted ? (
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                    <Text style={{ fontSize: 13, color: COLORS.lineDot, textDecorationLine: 'line-through' }}>
                      {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(totalOriginalPrice)}
                    </Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.danger }}>
                      Giảm {Math.round(((totalOriginalPrice - totalFinalPrice) / totalOriginalPrice) * 100)}%
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
            {bundleMatch.partialSuggestions.map((sug) => (
              <Text key={sug.bundle.id} style={{ fontSize: 12, color: COLORS.successInk, backgroundColor: COLORS.successTint, borderRadius: 8, padding: 8 }}>
                {`Thêm khóa "${sug.missingCourse.title}" để mua gói "${sug.bundle.title}" giảm ${sug.bundle.discountPercent}%.`}
              </Text>
            ))}
            <Pressable
              disabled={selectedIds.length === 0}
              onPress={() => router.push(`/checkout/cart?courseIds=${selectedIds.join(',')}` as Href)}
              style={{ backgroundColor: COLORS.accent, paddingVertical: 14, borderRadius: 8, alignItems: 'center', opacity: selectedIds.length === 0 ? 0.5 : 1 }}
            >
              <Text style={{ color: 'white', fontWeight: '700', fontSize: 15 }}>Tiến hành thanh toán</Text>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}
