import { Check } from 'lucide-react-native';
import { Text, View } from 'react-native';

import { COLORS } from '@/lib/theme/colors';

const title = { fontSize: 18, fontWeight: '800' as const, color: COLORS.ink };

/** "Bạn sẽ học được gì" — chỉ hiện khi giảng viên đã điền. */
export function CourseOutcomes({ lines }: { lines?: string[] | null }) {
  if (!lines?.length) return null;
  return (
    <View style={{ borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, backgroundColor: COLORS.surfaceRaised, padding: 14, gap: 10 }}>
      <Text style={title}>Bạn sẽ học được gì</Text>
      {lines.map((line) => (
        <View key={line} style={{ flexDirection: 'row', gap: 10 }}>
          <Check size={17} color={COLORS.success} />
          <Text style={{ flex: 1, color: COLORS.ink, fontSize: 13.5, lineHeight: 19 }}>{line}</Text>
        </View>
      ))}
    </View>
  );
}

/** Danh sách gạch đầu dòng dùng cho "Yêu cầu" và "Khoá học này dành cho ai". */
export function CourseBulletSection({ heading, lines }: { heading: string; lines?: string[] | null }) {
  if (!lines?.length) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text style={title}>{heading}</Text>
      {lines.map((line) => (
        <View key={line} style={{ flexDirection: 'row', gap: 8 }}>
          <Text style={{ color: COLORS.inkMuted }}>•</Text>
          <Text style={{ flex: 1, color: COLORS.ink, fontSize: 13.5, lineHeight: 19 }}>{line}</Text>
        </View>
      ))}
    </View>
  );
}
