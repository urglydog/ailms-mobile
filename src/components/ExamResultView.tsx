import { router, type Href } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { ExplainWrongAnswer } from '@/components/quiz/ExplainWrongAnswer';
import type { QuizAttemptResult } from '@/types/quiz';
import { COLORS } from '@/lib/theme/colors';
import { formatScore } from '@/lib/formatScore';

/** Hiển thị kết quả 1 lượt làm bài — dùng chung cho lúc vừa nộp bài VÀ lúc xem lại lịch sử. */
export function ExamResultView({ result, elapsedSec, submittedAt }: { result: QuizAttemptResult; elapsedSec?: number; submittedAt?: Date }) {
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 16 }}>
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Text style={{ fontSize: 36, fontWeight: '800', color: COLORS.accentDark }}>{formatScore(result.score)}/10</Text>
        {result.timedOut ? (
          <Text style={{ color: COLORS.danger, textAlign: 'center' }}>
            Bài thi được nộp sau khi đã hết thời gian làm bài nên không được tính điểm. Nếu bạn gặp sự cố mạng hoặc thiết bị, vui lòng liên hệ giảng viên để được hỗ trợ.
          </Text>
        ) : (
          <Text style={{ color: COLORS.inkMuted }}>
            Đúng {result.correctCount}/{result.totalQuestions} câu
          </Text>
        )}
        {elapsedSec !== undefined && elapsedSec > 0 ? (
          <Text style={{ color: COLORS.inkFaint, fontSize: 12 }}>
            Thời gian làm bài: {Math.floor(elapsedSec / 60)} phút {elapsedSec % 60} giây
          </Text>
        ) : null}
        {submittedAt ? <Text style={{ color: COLORS.inkFaint, fontSize: 12 }}>Nộp lúc {submittedAt.toLocaleString('vi-VN')}</Text> : null}
      </View>

      {!result.timedOut && result.details.length === 0 ? (
        <Text style={{ color: COLORS.inkMuted, fontSize: 13, borderWidth: 1, borderColor: COLORS.line, borderRadius: 8, padding: 12 }}>
          Lượt làm này không còn lưu chi tiết từng câu trả lời vì được ghi nhận từ phiên bản cũ của hệ thống. Điểm của lượt làm vẫn được giữ nguyên.
        </Text>
      ) : null}

      {result.details.map((d, idx) => (
        <View
          key={d.questionId}
          style={{
            gap: 6,
            borderWidth: 1,
            borderColor: d.isCorrect ? COLORS.success : COLORS.dangerOnNight,
            backgroundColor: d.isCorrect ? COLORS.successTint : COLORS.dangerTint,
            borderRadius: 8,
            padding: 12,
          }}
        >
          <Text style={{ color: COLORS.ink, fontWeight: '600' }}>
            Câu {idx + 1}. {d.content}
          </Text>
          {d.options.map((opt) => {
            const wasSelected = d.selectedOptionIds.includes(opt.id);
            const isCorrectOption = d.correctOptionIds.includes(opt.id);
            return (
              <Text
                key={opt.id}
                style={{
                  color: isCorrectOption ? COLORS.success : wasSelected ? COLORS.danger : COLORS.ink,
                  fontWeight: isCorrectOption || wasSelected ? '600' : '400',
                }}
              >
                {isCorrectOption ? '✓ ' : wasSelected ? '✗ ' : '• '}
                {opt.content}
              </Text>
            );
          })}
          {!d.isCorrect ? (
            <ExplainWrongAnswer
              questionId={d.questionId}
              selectedOptionId={d.selectedOptionIds[0] ?? null}
              referenceLessonId={d.referenceLessonId}
              videoTimestamp={d.videoTimestamp}
            />
          ) : null}
        </View>
      ))}

      <Pressable onPress={() => router.replace('/my-courses' as Href)} style={{ alignItems: 'center', padding: 12 }}>
        <Text style={{ color: COLORS.accentDark, fontWeight: '600' }}>Về khoá học của tôi</Text>
      </Pressable>
    </ScrollView>
  );
}
