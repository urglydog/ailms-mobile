import { useQuery } from '@tanstack/react-query';
import { Sparkles, Users } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { tutorApi, type TutorSuggestion } from '@/lib/api/tutor';
import { COLORS } from '@/lib/theme/colors';

/** Máy chủ bổ sung câu hỏi AI ở chế độ nền: hỏi lại tối đa từng này lần. */
const MAX_UPDATES = 4;

function suggestionText({ text, key, params }: TutorSuggestion): string {
  if (text) return text;
  switch (key) {
    case 'summary':
      return `Tóm tắt bài ${params.lesson}`;
    case 'quiz':
      return `Đố tôi 3 câu về ${params.lesson}`;
    case 'hardest':
      return `Giải thích khái niệm khó nhất trong ${params.lesson}`;
    case 'relation':
      return `Bài này liên quan gì tới ${params.previous}?`;
    case 'chapter':
      return `Ý chính của chương ${params.chapter} là gì?`;
    default:
      return '';
  }
}

/** Thẻ gợi ý câu hỏi khi khung chat còn trống — giống `fe/components/tutor/TutorSuggestions.tsx`. */
export function TutorSuggestions({ lessonId, onPick }: { lessonId: number; onPick: (question: string) => void }) {
  const { data } = useQuery({
    queryKey: ['tutor-suggestions', lessonId],
    queryFn: () => tutorApi.suggestions(lessonId),
    staleTime: 10 * 60_000,
    refetchInterval: (query) => {
      const items = query.state.data ?? [];
      const waiting = !items.some((s) => s.source === 'AI') && items.filter((s) => s.source === 'POPULAR').length < 4;
      return waiting && query.state.dataUpdateCount <= MAX_UPDATES ? 45_000 : false;
    },
  });

  const cards = (data ?? []).map((s) => ({ source: s.source, label: suggestionText(s) })).filter((s) => s.label).slice(0, 4);
  if (cards.length === 0) return null;

  return (
    <View style={{ alignSelf: 'stretch', gap: 8, marginTop: 8 }}>
      <Text style={{ color: COLORS.inkMuted, fontSize: 12.5, fontWeight: '700' }}>Gợi ý câu hỏi</Text>
      {cards.map((card) => {
        const Icon = card.source === 'POPULAR' ? Users : Sparkles;
        return (
          <Pressable
            key={card.label}
            onPress={() => onPick(card.label)}
            accessibilityRole="button"
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, backgroundColor: pressed ? COLORS.tint : COLORS.surfaceRaised })}
          >
            <Icon size={16} color={COLORS.accentDark} />
            <Text style={{ flex: 1, color: COLORS.ink, fontSize: 13 }}>{card.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
