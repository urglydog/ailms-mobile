import { useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';

import { ApiError } from '@/lib/api/client';
import { quizzesApi } from '@/lib/api/quizzes';
import { BackButton } from '@/components/BackButton';
import type { QuizAttemptHistoryItem } from '@/types/quiz';
import { COLORS } from '@/lib/theme/colors';

/** Chỉ hiện vài lượt gần nhất, còn lại mở thêm khi cần. */
const HISTORY_PREVIEW = 5;

export default function ExamHistoryScreen() {
  const { quizId } = useLocalSearchParams<{ quizId: string }>();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['exam-history', quizId],
    queryFn: () => quizzesApi.getAttemptHistory(Number(quizId)),
    enabled: !!quizId,
  });
  const [showAll, setShowAll] = useState(false);
  // Lượt mới nhất lên đầu.
  const rows = [...(data ?? [])].sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ headerShown: true, title: 'Lịch sử làm bài', headerLeft: () => <BackButton /> }} />

      {isLoading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator />
        </View>
      ) : error ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
          <Text style={{ color: COLORS.ink }}>{error instanceof ApiError ? error.message : 'Không tải được lịch sử.'}</Text>
          <Pressable onPress={() => refetch()}>
            <Text style={{ color: COLORS.accentDark }}>Thử lại</Text>
          </Pressable>
        </View>
      ) : !data || data.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ color: COLORS.inkFaint }}>Chưa có lượt làm bài nào.</Text>
        </View>
      ) : (
        <FlatList
          data={showAll ? rows : rows.slice(0, HISTORY_PREVIEW)}
          ListFooterComponent={
            rows.length > HISTORY_PREVIEW ? (
              <Pressable onPress={() => setShowAll((v) => !v)} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: COLORS.accentDark, fontWeight: '700' }}>
                  {showAll ? 'Thu gọn lịch sử' : `Xem thêm ${rows.length - HISTORY_PREVIEW} lượt cũ hơn`}
                </Text>
              </Pressable>
            ) : undefined
          }
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          renderItem={({ item }) => <HistoryRow item={item} />}
        />
      )}
    </View>
  );
}

/** Điểm thang 10 với 2 chữ số thập phân, dấu phẩy kiểu Việt (8,50) — cùng cách hiển thị với web. */
function formatScore(score: number): string {
  return score.toFixed(2).replace('.', ',');
}

function HistoryRow({ item }: { item: QuizAttemptHistoryItem }) {
  // Giảng viên đã sửa điểm hoặc hủy kết quả của lượt này.
  const reviewLine =
    item.originalScore == null
      ? null
      : item.reviewStatus === 'INVALIDATED'
        ? `Kết quả đã bị hủy (điểm trước khi hủy: ${formatScore(item.originalScore)}/10)`
        : `Giảng viên đã điều chỉnh từ ${formatScore(item.originalScore)}/10`;
  return (
    <Pressable
      onPress={() => item.allowReview && router.push(`/exam/attempt/${item.id}` as Href)}
      style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderColor: COLORS.line, borderRadius: 8, padding: 12 }}
    >
      <View>
        <Text style={{ color: COLORS.ink, fontWeight: '600' }}>{new Date(item.submittedAt).toLocaleString('vi-VN')}</Text>
        <Text style={{ color: COLORS.lineDot, fontSize: 12 }}>
          {item.correctCount}/{item.totalQuestions} câu đúng
          {item.isArchived ? ' · Đã lưu trữ' : ''}
        </Text>
        {reviewLine ? <Text style={{ color: COLORS.warning, fontSize: 12, marginTop: 2 }}>{reviewLine}</Text> : null}
        {item.originalScore != null && item.reviewNote ? <Text style={{ color: COLORS.inkMuted, fontSize: 12 }}>Ghi chú của giảng viên: {item.reviewNote}</Text> : null}
      </View>
      <Text style={{ fontSize: 18, fontWeight: '700', color: COLORS.accentDark }}>{formatScore(item.score)}/10</Text>
    </Pressable>
  );
}
