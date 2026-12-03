import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Redirect, router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { ChevronRight, Search } from 'lucide-react-native';

import { TopNav } from '@/components/TopNav';
import { StreakChip } from '@/components/streak/StreakChip';
import { FeaturedShelf } from '@/components/course/FeaturedShelf';
import { BottomNav } from '@/components/BottomNav';
import { HomeShelf, SHELVES } from '@/components/course/HomeShelves';
import { CategoryTiles } from '@/components/course/CategoryTiles';
import { ContinueLearning } from '@/components/course/ContinueLearning';
import { RankingBanner } from '@/components/ranking/RankingBanner';
import { SystemAnnouncementBanner } from '@/components/system/SystemAnnouncementBanner';
import { enrollmentsApi } from '@/lib/api/enrollments';
import { usersApi } from '@/lib/api/users';
import { useAuth } from '@/lib/auth/AuthContext';
import { COLORS } from '@/lib/theme/colors';

/**
 * Trang Khám phá (UI v3, tham khảo Udemy mobile). Thứ tự theo mức ưu tiên của người học:
 * chào + tìm kiếm → TIẾP TỤC HỌC → kệ khoá học (vuốt ngang, "Xem tất cả") → chủ đề (ở giữa,
 * không chiếm đầu trang) → thêm kệ → bảng xếp hạng ở cuối. Danh sách đầy đủ + bộ lọc nằm ở `/search`.
 */
export default function HomeScreen() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const enabled = isAuthenticated === true;

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => usersApi.getMe(), enabled });
  const { data: enrollments } = useQuery({ queryKey: ['enrollments'], queryFn: () => enrollmentsApi.getMine(), enabled });

  if (isAuthenticated === false) return <Redirect href="/login" />;

  const firstName = me?.fullName?.trim().split(/\s+/).pop();

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surface }}>
      <TopNav />
      <ScrollView
        contentContainerStyle={{ paddingBottom: 96, gap: 28 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await queryClient.invalidateQueries();
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={{ gap: 14 }}>
          <SystemAnnouncementBanner />
          <View style={{ paddingHorizontal: 16, gap: 12, paddingTop: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 24, fontWeight: '800', color: COLORS.ink }} accessibilityRole="header">
                  {firstName ? `Chào ${firstName} 👋` : 'Chào bạn 👋'}
                </Text>
                <Text style={{ fontSize: 14, color: COLORS.inkMuted }}>Hôm nay bạn muốn học gì?</Text>
              </View>
              <StreakChip enabled={enabled} />
            </View>
            <Pressable
              onPress={() => router.push('/search' as Href)}
              accessibilityRole="search"
              accessibilityLabel="Tìm khoá học"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.surfaceRaised }}
            >
              <Search size={18} color={COLORS.inkFaint} />
              <Text style={{ color: COLORS.inkFaint, fontSize: 15 }}>Tìm khoá học, chủ đề, giảng viên…</Text>
            </Pressable>
          </View>
        </View>

        {enrollments ? <ContinueLearning enrollments={enrollments} /> : null}

        <FeaturedShelf />
        <HomeShelf def={SHELVES.trending} />
        <HomeShelf def={SHELVES.newest} />

        <CategoryTiles onPick={(slug) => router.push(`/search?category=${encodeURIComponent(slug)}` as Href)} />

        <HomeShelf def={SHELVES.free} />
        <HomeShelf def={SHELVES.beginner} />

        <Pressable
          onPress={() => router.push('/search' as Href)}
          style={{ marginHorizontal: 16, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: COLORS.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}
        >
          <Text style={{ color: COLORS.accentDark, fontWeight: '700', fontSize: 15 }}>Xem tất cả khoá học</Text>
          <ChevronRight size={18} color={COLORS.accentDark} />
        </Pressable>

        <RankingBanner />

        {/* Web có chân trang; app gom các liên kết đó thành một dòng cuối trang (đầy đủ hơn ở Tài khoản → Trợ giúp / Thông tin & Chính sách). */}
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
          <Pressable onPress={() => router.push('/help' as Href)} hitSlop={8}>
            <Text style={{ fontSize: 12.5, color: COLORS.inkMuted, fontWeight: '600' }}>Trợ giúp & Hỗ trợ</Text>
          </Pressable>
          <Text style={{ color: COLORS.lineDot }}>·</Text>
          <Pressable onPress={() => router.push('/legal' as Href)} hitSlop={8}>
            <Text style={{ fontSize: 12.5, color: COLORS.inkMuted, fontWeight: '600' }}>Điều khoản & Chính sách</Text>
          </Pressable>
        </View>
      </ScrollView>
      <BottomNav />
    </View>
  );
}
