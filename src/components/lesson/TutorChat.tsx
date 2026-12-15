import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { Sparkles } from 'lucide-react-native';
import * as SecureStore from 'expo-secure-store';

import { ApiError } from '@/lib/api/client';
import { tutorApi } from '@/lib/api/tutor';
import { LockedFeatureNotice } from '@/components/lesson/LockedFeatureNotice';
import { TutorSuggestions } from '@/components/lesson/TutorSuggestions';
import { COLORS } from '@/lib/theme/colors';
import type { TutorSession } from '@/types/lessonPlayer';

/** Phiên chat học viên đang mở dở trong từng khóa. Đổi sang bài khác là màn hình được dựng lại từ đầu, nên phải nhớ ngoài component;
 * nếu không, mỗi lần đổi bài khung chat nhảy về phiên khác và trông như mỗi bài có lịch sử riêng (cùng lỗi đã sửa ở web 09/12/2026). */
const activeSessionKey = (courseId: number) => `tutor-active-session-${courseId}`;

async function readActiveSession(courseId: number): Promise<number | null> {
  try {
    return Number(await SecureStore.getItemAsync(activeSessionKey(courseId))) || null;
  } catch {
    return null; // không đọc được thì dùng phiên gần nhất
  }
}

function writeActiveSession(courseId: number, sessionId: number): void {
  SecureStore.setItemAsync(activeSessionKey(courseId), String(sessionId)).catch(() => {});
}

/** Phiên cần mở lại: phiên đang dở nếu còn tồn tại, không thì phiên có hoạt động GẦN NHẤT (danh sách xếp mục đã ghim lên đầu nên
 * không được lấy phần tử đầu tiên). */
function pickSessionToRestore(sessions: TutorSession[], rememberedId: number | null): TutorSession | undefined {
  return (
    sessions.find((s) => s.id === rememberedId) ??
    [...sessions].sort((a, b) => new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime())[0]
  );
}

interface ChatItem {
  id: string;
  sender: 'USER' | 'AI';
  content: string;
}

/** Port rút gọn từ `fe/components/tutor/TutorEmbedded.tsx` — bỏ lịch sử nhiều phiên (đổi
 * tên/ghim/tìm kiếm/xoá), bỏ đính kèm tệp/hình ảnh — chỉ còn hỏi-đáp 1 phiên liên tục, tự phục
 * hồi phiên gần nhất khi mở lại (giữ đúng tinh thần UC30, trim bớt tính năng phụ như các màn
 * khác đã làm trong mobile). */
export function TutorChat({
  courseId, lessonId, enrolled, courseSlug, onSeek, lessonTitleById,
}: {
  courseId: number; lessonId: number; enrolled: boolean; courseSlug: string;
  /** Bấm mốc thời gian trong câu trả lời: màn hình bài học tua video (cùng bài) hoặc chuyển sang bài được trích dẫn. */
  onSeek?: (targetLessonId: number, sec: number) => void;
  /** Tên các bài trong khóa, chỉ để ghi kèm nút mốc khi trích dẫn thuộc bài khác. */
  lessonTitleById?: Record<number, string>;
}) {
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [isRestoring, setIsRestoring] = useState(true);
  const listRef = useRef<FlatList<ChatItem>>(null);

  const sessionsQuery = useQuery({
    queryKey: ['tutor-sessions', courseId],
    queryFn: () => tutorApi.listSessions(courseId),
    enabled: enrolled,
  });

  useEffect(() => {
    if (!enrolled || !sessionsQuery.data || sessionId !== null) return;
    const sessions = sessionsQuery.data;
    if (sessions.length === 0) {
      // Chưa có phiên chat nào — không có gì để phục hồi, chỉ cần tắt cờ "đang phục hồi".
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsRestoring(false);
      return;
    }
    void readActiveSession(courseId).then((rememberedId) => {
      const latest = pickSessionToRestore(sessions, rememberedId);
      if (!latest) {
        setIsRestoring(false);
        return;
      }
      return tutorApi
        .getMessages(courseId, latest.id)
        .then((msgs) => {
          setSessionId(latest.id);
          setMessages(msgs.map((m) => ({ id: String(m.id), sender: m.sender, content: m.content })));
        })
        .catch(() => {})
        .finally(() => setIsRestoring(false));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsQuery.data, enrolled]);

  // Nhớ phiên đang mở để đổi sang bài khác trong cùng khóa vẫn tiếp tục đúng cuộc trò chuyện này.
  useEffect(() => {
    if (sessionId !== null) writeActiveSession(courseId, sessionId);
  }, [courseId, sessionId]);

  const ask = useMutation({
    mutationFn: (question: string) => tutorApi.ask(courseId, { question, sessionId, currentLessonId: lessonId }),
    onSuccess: (res) => {
      setSessionId(res.sessionId);
      setMessages((prev) => [...prev, { id: `ai-${Date.now()}`, sender: 'AI', content: res.answer }]);
    },
  });

  if (!enrolled) {
    return <LockedFeatureNotice feature="Gia sư AI" courseSlug={courseSlug} />;
  }

  const sendQuestion = (question: string) => {
    if (!question || ask.isPending) return;
    setMessages((prev) => [...prev, { id: `user-${Date.now()}`, sender: 'USER', content: question }]);
    ask.mutate(question);
  };

  const handleSend = () => {
    const question = input.trim();
    if (!question || ask.isPending) return;
    setInput('');
    sendQuestion(question);
  };

  if (isRestoring) {
    return (
      <View style={{ padding: 24, alignItems: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ height: 420 }}>
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(item) => item.id}
        // Danh sách chat có chiều cao cố định (420) nằm bên trong ScrollView lớn của cả màn hình
        // bài học — `nestedScrollEnabled` là cách chính thức RN khuyến nghị để 2 lớp cuộn cùng
        // hướng không giành gesture của nhau (chủ yếu ảnh hưởng Android, iOS vốn đã mượt).
        nestedScrollEnabled
        contentContainerStyle={{ padding: 12, gap: 10 }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        renderItem={({ item }) => <TutorBubble item={item} currentLessonId={lessonId} onSeek={onSeek} lessonTitleById={lessonTitleById} />}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', marginTop: 24, gap: 8 }}>
            <Sparkles size={28} color={COLORS.lineDot} strokeWidth={1.5} />
            <Text style={{ color: COLORS.lineDot, fontSize: 12.5, textAlign: 'center' }}>
              Hỏi Gia sư AI về bất kỳ điều gì trong bài học này.
            </Text>
            <TutorSuggestions lessonId={lessonId} onPick={sendQuestion} />
          </View>
        }
        ListFooterComponent={ask.isPending ? <ActivityIndicator style={{ marginTop: 8 }} /> : undefined}
      />
      {ask.error ? (
        <Text style={{ color: COLORS.danger, fontSize: 11.5, paddingHorizontal: 12 }}>
          {ask.error instanceof ApiError ? ask.error.message : 'Không gửi được câu hỏi, vui lòng thử lại.'}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: COLORS.lineSoft }}>
        <TextInput placeholderTextColor={COLORS.inkFaint}
          value={input}
          onChangeText={setInput}
          placeholder="Hỏi Gia sư AI..."
          style={{ color: COLORS.ink, flex: 1, borderWidth: 1, borderColor: COLORS.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, fontSize: 13 }}
          onSubmitEditing={handleSend}
        />
        <Pressable
          onPress={handleSend}
          disabled={!input.trim() || ask.isPending}
          style={{ backgroundColor: COLORS.accent, borderRadius: 999, paddingHorizontal: 16, justifyContent: 'center', opacity: !input.trim() || ask.isPending ? 0.5 : 1 }}
        >
          <Text style={{ color: COLORS.white, fontWeight: '700', fontSize: 12.5 }}>Gửi</Text>
        </Pressable>
      </View>
      <Text style={{ color: COLORS.inkFaint, fontSize: 11, textAlign: 'center', paddingHorizontal: 12, paddingBottom: 4 }}>
        AI có thể sai — hãy kiểm tra lại với nội dung bài giảng.
      </Text>
    </KeyboardAvoidingView>
  );
}

/** Mốc thời gian Gia sư trích dẫn: `[MM:SS]` (bài đang mở) hoặc `[mã bài|MM:SS]` (bài khác) — cùng định dạng với web (`MarkdownRenderer`). */
const TIMESTAMP_RE = /\[(?:(\d+)\|)?(\d{1,3}):([0-5]?\d)\]/g;

type BubblePart = { kind: 'text'; text: string } | { kind: 'time'; lessonId: number; sec: number; label: string };

function splitTimestamps(content: string, currentLessonId: number): BubblePart[] {
  const parts: BubblePart[] = [];
  let last = 0;
  for (const m of content.matchAll(TIMESTAMP_RE)) {
    const index = m.index ?? 0;
    if (index > last) parts.push({ kind: 'text', text: content.slice(last, index) });
    const sec = Number(m[2]) * 60 + Number(m[3]);
    parts.push({
      kind: 'time',
      lessonId: m[1] ? Number(m[1]) : currentLessonId,
      sec,
      label: `${m[2].padStart(2, '0')}:${m[3].padStart(2, '0')}`,
    });
    last = index + m[0].length;
  }
  if (last < content.length) parts.push({ kind: 'text', text: content.slice(last) });
  return parts;
}

function TutorBubble({
  item, currentLessonId, onSeek, lessonTitleById,
}: {
  item: ChatItem; currentLessonId: number;
  onSeek?: (targetLessonId: number, sec: number) => void; lessonTitleById?: Record<number, string>;
}) {
  const isUser = item.sender === 'USER';
  const textColor = isUser ? COLORS.white : COLORS.ink;
  // Tin của học viên giữ nguyên chữ; chỉ câu trả lời của AI mới biến mốc thành nút bấm.
  const parts: BubblePart[] = isUser || !onSeek ? [{ kind: 'text', text: item.content }] : splitTimestamps(item.content, currentLessonId);
  return (
    <View style={{ alignSelf: isUser ? 'flex-end' : 'flex-start', maxWidth: '85%' }}>
      <View style={{ backgroundColor: isUser ? COLORS.accent : COLORS.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 }}>
        <Text style={{ color: textColor, fontSize: 13 }}>
          {parts.map((part, idx) =>
            part.kind === 'text' ? (
              part.text
            ) : (
              <Text
                key={idx}
                onPress={() => onSeek?.(part.lessonId, part.sec)}
                accessibilityRole="button"
                accessibilityLabel={`Tua video tới ${part.label}`}
                style={{ color: COLORS.accent, fontWeight: '700', textDecorationLine: 'underline' }}
              >
                {`▶ ${part.label}`}
                {part.lessonId !== currentLessonId && lessonTitleById?.[part.lessonId] ? ` · ${lessonTitleById[part.lessonId]}` : ''}
              </Text>
            ),
          )}
        </Text>
      </View>
    </View>
  );
}
