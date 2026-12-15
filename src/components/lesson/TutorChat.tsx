import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { History, Pin, PinOff, Plus, Sparkles, Trash2 } from 'lucide-react-native';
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

/** Port rút gọn từ `fe/components/tutor/TutorEmbedded.tsx` — có lịch sử nhiều cuộc trò chuyện (mở lại, tạo mới, ghim, xoá),
 * chưa có đổi tên và đính kèm tệp. Mở màn hình sẽ tự phục hồi cuộc trò chuyện đang dở (UC30). */
export function TutorChat({
  courseId, lessonId, enrolled, courseSlug, onSeek, lessonTitleById,
}: {
  courseId: number; lessonId: number; enrolled: boolean; courseSlug: string;
  /** Bấm mốc thời gian trong câu trả lời: màn hình bài học tua video (cùng bài) hoặc chuyển sang bài được trích dẫn. */
  onSeek?: (targetLessonId: number, sec: number) => void;
  /** Tên các bài trong khóa, chỉ để ghi kèm nút mốc khi trích dẫn thuộc bài khác. */
  lessonTitleById?: Record<number, string>;
}) {
  const queryClient = useQueryClient();
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [isRestoring, setIsRestoring] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const restoredRef = useRef(false);
  const listRef = useRef<FlatList<ChatItem>>(null);

  const sessionsQuery = useQuery({
    queryKey: ['tutor-sessions', courseId],
    queryFn: () => tutorApi.listSessions(courseId),
    enabled: enrolled,
  });
  const refreshSessions = () => void queryClient.invalidateQueries({ queryKey: ['tutor-sessions', courseId] });

  // Chỉ phục hồi MỘT lần khi mở màn hình; các lần danh sách đổi sau đó (tạo mới, xoá, ghim) không được tự đổi cuộc trò chuyện đang xem.
  useEffect(() => {
    if (!enrolled || !sessionsQuery.data || restoredRef.current) return;
    restoredRef.current = true;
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
  }, [sessionsQuery.data, enrolled, courseId]);

  // Nhớ phiên đang mở để đổi sang bài khác trong cùng khóa vẫn tiếp tục đúng cuộc trò chuyện này.
  useEffect(() => {
    if (sessionId !== null) writeActiveSession(courseId, sessionId);
  }, [courseId, sessionId]);

  const ask = useMutation({
    mutationFn: (question: string) => tutorApi.ask(courseId, { question, sessionId, currentLessonId: lessonId }),
    onSuccess: (res) => {
      setSessionId(res.sessionId);
      setMessages((prev) => [...prev, { id: `ai-${Date.now()}`, sender: 'AI', content: res.answer }]);
      refreshSessions(); // cuộc trò chuyện mới cần hiện trong lịch sử; tiêu đề có thể vừa được AI đặt
    },
  });

  const openSession = useMutation({
    mutationFn: async (target: TutorSession) => ({ target, msgs: await tutorApi.getMessages(courseId, target.id) }),
    onSuccess: ({ target, msgs }) => {
      setSessionId(target.id);
      setMessages(msgs.map((m) => ({ id: String(m.id), sender: m.sender, content: m.content })));
      setShowHistory(false);
      setActionError(null);
    },
    onError: (err) => setActionError(err instanceof ApiError ? err.message : 'Không mở được cuộc trò chuyện này, vui lòng thử lại.'),
  });

  const startNew = useMutation({
    mutationFn: () => tutorApi.startNewSession(courseId),
    onSuccess: (session) => {
      setSessionId(session.id);
      setMessages([]);
      setShowHistory(false);
      setActionError(null);
      refreshSessions();
    },
    onError: (err) => setActionError(err instanceof ApiError ? err.message : 'Không tạo được cuộc trò chuyện mới, vui lòng thử lại.'),
  });

  const pin = useMutation({
    mutationFn: ({ target, pinned }: { target: TutorSession; pinned: boolean }) => tutorApi.pinSession(courseId, target.id, pinned),
    onSuccess: refreshSessions,
    onError: (err) => setActionError(err instanceof ApiError ? err.message : 'Không ghim được cuộc trò chuyện này, vui lòng thử lại.'),
  });

  const remove = useMutation({
    mutationFn: (target: TutorSession) => tutorApi.deleteSession(courseId, target.id),
    onSuccess: (_res, target) => {
      if (target.id === sessionId) {
        setSessionId(null);
        setMessages([]);
        SecureStore.deleteItemAsync(activeSessionKey(courseId)).catch(() => {});
      }
      refreshSessions();
    },
    onError: (err) => setActionError(err instanceof ApiError ? err.message : 'Không xoá được cuộc trò chuyện này, vui lòng thử lại.'),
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

  const confirmRemove = (target: TutorSession) =>
    Alert.alert('Xoá cuộc trò chuyện', `Bạn có muốn xoá "${target.title || 'Cuộc trò chuyện'}" không? Nội dung đã xoá sẽ không khôi phục được.`, [
      { text: 'Giữ lại', style: 'cancel' },
      { text: 'Xoá', style: 'destructive', onPress: () => remove.mutate(target) },
    ]);

  if (isRestoring) {
    return (
      <View style={{ padding: 24, alignItems: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }

  const sessions = sessionsQuery.data ?? [];
  const activeTitle = sessions.find((s) => s.id === sessionId)?.title;
  // Mục đã ghim lên đầu, còn lại mới hoạt động nhất lên trước.
  const sortedSessions = [...sessions].sort(
    (a, b) => Number(b.isPinned) - Number(a.isPinned) || new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime(),
  );
  const busy = ask.isPending || openSession.isPending || startNew.isPending;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ height: 420 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: COLORS.lineSoft }}>
        <Pressable
          onPress={() => setShowHistory((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel="Lịch sử trò chuyện"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 999, backgroundColor: showHistory ? COLORS.tint : COLORS.surface }}
        >
          <History size={14} color={COLORS.accent} strokeWidth={2} />
          <Text style={{ color: COLORS.accent, fontSize: 12, fontWeight: '600' }}>Lịch sử</Text>
        </Pressable>
        <Text numberOfLines={1} style={{ flex: 1, color: COLORS.inkFaint, fontSize: 11.5, textAlign: 'center' }}>
          {activeTitle || (sessionId ? 'Cuộc trò chuyện' : 'Cuộc trò chuyện mới')}
        </Text>
        <Pressable
          onPress={() => startNew.mutate()}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Bắt đầu cuộc trò chuyện mới"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 999, backgroundColor: COLORS.surface, opacity: busy ? 0.5 : 1 }}
        >
          <Plus size={14} color={COLORS.accent} strokeWidth={2} />
          <Text style={{ color: COLORS.accent, fontSize: 12, fontWeight: '600' }}>Mới</Text>
        </Pressable>
      </View>
      {actionError ? (
        <Text style={{ color: COLORS.danger, fontSize: 11.5, paddingHorizontal: 12, paddingTop: 4 }}>{actionError}</Text>
      ) : null}
      {showHistory ? (
        <FlatList
          data={sortedSessions}
          keyExtractor={(item) => String(item.id)}
          nestedScrollEnabled
          contentContainerStyle={{ padding: 10, gap: 8 }}
          ListEmptyComponent={
            <Text style={{ color: COLORS.inkFaint, fontSize: 12.5, textAlign: 'center', marginTop: 24 }}>
              Bạn chưa có cuộc trò chuyện nào trong khóa học này.
            </Text>
          }
          renderItem={({ item }) => (
            <View
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 12, paddingLeft: 12, paddingRight: 4,
                borderColor: item.id === sessionId ? COLORS.accent : COLORS.line,
                backgroundColor: item.id === sessionId ? COLORS.tint : COLORS.surfaceRaised,
              }}
            >
              <Pressable
                onPress={() => openSession.mutate(item)}
                disabled={busy}
                accessibilityRole="button"
                style={{ flex: 1, paddingVertical: 10 }}
              >
                <Text numberOfLines={1} style={{ color: COLORS.ink, fontSize: 13, fontWeight: '600' }}>
                  {item.title || 'Cuộc trò chuyện mới'}
                </Text>
                <Text style={{ color: COLORS.inkFaint, fontSize: 11, marginTop: 2 }}>
                  {new Date(item.lastActivityAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => pin.mutate({ target: item, pinned: !item.isPinned })}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={item.isPinned ? 'Bỏ ghim' : 'Ghim'}
                style={{ padding: 8 }}
              >
                {item.isPinned ? <PinOff size={16} color={COLORS.accent} strokeWidth={2} /> : <Pin size={16} color={COLORS.inkFaint} strokeWidth={2} />}
              </Pressable>
              <Pressable
                onPress={() => confirmRemove(item)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Xoá cuộc trò chuyện"
                style={{ padding: 8 }}
              >
                <Trash2 size={16} color={COLORS.inkFaint} strokeWidth={2} />
              </Pressable>
            </View>
          )}
        />
      ) : (
        <>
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
        </>
      )}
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
