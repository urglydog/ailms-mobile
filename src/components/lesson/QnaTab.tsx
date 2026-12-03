import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type ComponentRef } from 'react';
import { Alert, Image, Pressable, Text, TextInput, View } from 'react-native';

import { LockedFeatureNotice } from '@/components/lesson/LockedFeatureNotice';
import { useLessonChat } from '@/hooks/useLessonChat';
import { usersApi } from '@/lib/api/users';
import { COLORS } from '@/lib/theme/colors';
import type { LessonChatMessage } from '@/types/lessonPlayer';

const QUESTIONS_PAGE_SIZE = 10;
const REPLIES_PAGE_SIZE = 3;

const time = (m: LessonChatMessage) => new Date(m.timestamp).getTime();

/**
 * Hỏi đáp theo luồng như `fe/components/community/LiveChatPanel.tsx`: câu hỏi mới nhất ở trên, câu trả lời cũ trước,
 * câu trả lời hay nhất được ghim đầu. Chỉ người hỏi hoặc giảng viên khoá học được chọn câu hay nhất.
 */
export function QnaTab({ lessonId, enrolled, courseSlug }: { lessonId: number; enrolled: boolean; courseSlug: string }) {
  const { data: me } = useQuery({ queryKey: ['users', 'me'], queryFn: () => usersApi.getMe(), enabled: enrolled });
  const { messages, sendMessage, setBestAnswer } = useLessonChat(enrolled ? lessonId : null);
  const [input, setInput] = useState('');
  const [replyingTo, setReplyingTo] = useState<LessonChatMessage | null>(null);
  const [questionCount, setQuestionCount] = useState(QUESTIONS_PAGE_SIZE);
  const [replyCounts, setReplyCounts] = useState<Record<string, number>>({});
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  if (!enrolled) {
    return <LockedFeatureNotice feature="Hỏi đáp bài học" courseSlug={courseSlug} />;
  }

  const myId = me ? String(me.id) : null;
  const isCourseInstructor = !!myId && messages.some((m) => m.isInstructor && m.senderId === myId);
  const questions = messages.filter((m) => !m.parentId).sort((a, b) => time(b) - time(a));
  const repliesOf = (question: LessonChatMessage) =>
    messages
      .filter((m) => m.parentId === question.id)
      .sort((a, b) => {
        const best = question.bestAnswerId;
        if (best && (a.id === best) !== (b.id === best)) return a.id === best ? -1 : 1;
        return time(a) - time(b);
      });

  const handleSend = () => {
    if (!input.trim() || !me) return;
    if (!sendMessage(input.trim(), String(me.id), me.fullName, replyingTo?.id)) {
      Alert.alert('Hỏi đáp', 'Chưa kết nối được tới Hỏi đáp. Vui lòng thử lại sau giây lát.');
      return;
    }
    setInput('');
    setReplyingTo(null);
  };

  const handleReply = (message: LessonChatMessage) => {
    if (message.senderId === myId) {
      Alert.alert('Hỏi đáp', 'Bạn không thể trả lời tin nhắn của chính mình.');
      return;
    }
    // Luồng chỉ có một cấp: trả lời một câu trả lời cũng gắn vào câu hỏi gốc.
    setReplyingTo(messages.find((m) => m.id === (message.parentId ?? message.id)) ?? message);
    inputRef.current?.focus();
  };

  const toggleBest = (question: LessonChatMessage, reply: LessonChatMessage) => {
    setBestAnswer(question.id, question.bestAnswerId === reply.id ? null : reply.id).catch(() =>
      Alert.alert('Hỏi đáp', 'Không cập nhật được câu trả lời hay nhất, thử lại sau.'),
    );
  };

  return (
    <View style={{ padding: 12, gap: 14 }}>
      <View style={{ borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, overflow: 'hidden' }}>
        {replyingTo ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: COLORS.surface }}>
            <Text style={{ flex: 1, color: COLORS.inkMuted, fontSize: 12 }} numberOfLines={1}>
              Đang trả lời <Text style={{ fontWeight: '700' }}>{replyingTo.senderName}</Text>
            </Text>
            <Pressable onPress={() => setReplyingTo(null)} hitSlop={10}>
              <Text style={{ color: COLORS.danger, fontWeight: '700', fontSize: 12 }}>Huỷ</Text>
            </Pressable>
          </View>
        ) : null}
        <TextInput
          ref={inputRef}
          value={input}
          onChangeText={setInput}
          multiline
          placeholderTextColor={COLORS.inkFaint}
          placeholder={replyingTo ? 'Nhập câu trả lời...' : 'Đặt câu hỏi về bài học...'}
          style={{ color: COLORS.ink, minHeight: 64, padding: 12, fontSize: 13.5, textAlignVertical: 'top' }}
        />
        <View style={{ alignItems: 'flex-end', padding: 8, borderTopWidth: 1, borderTopColor: COLORS.lineSoft }}>
          <Pressable
            onPress={handleSend}
            disabled={!input.trim()}
            style={{ minHeight: 38, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 999, backgroundColor: COLORS.accent, opacity: input.trim() ? 1 : 0.5 }}
          >
            <Text style={{ color: COLORS.white, fontWeight: '700', fontSize: 12.5 }}>Gửi</Text>
          </Pressable>
        </View>
      </View>

      {questions.length === 0 ? (
        <Text style={{ color: COLORS.inkFaint, fontSize: 12.5, textAlign: 'center', marginVertical: 16 }}>
          Chưa có câu hỏi nào — hãy là người đầu tiên hỏi về bài học này!
        </Text>
      ) : null}

      {questions.slice(0, questionCount).map((question) => {
        const replies = repliesOf(question);
        const shown = replyCounts[question.id] ?? REPLIES_PAGE_SIZE;
        const canMarkBest = !!myId && (question.senderId === myId || isCourseInstructor);
        return (
          <View key={question.id} style={{ gap: 10, borderBottomWidth: 1, borderBottomColor: COLORS.lineSoft, paddingBottom: 12 }}>
            <Message message={question} onReply={() => handleReply(question)} />
            {replies.length > 0 ? (
              <View style={{ marginLeft: 18, paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: COLORS.lineSoft, gap: 12 }}>
                {replies.slice(0, shown).map((reply) => (
                  <Message
                    key={reply.id}
                    message={reply}
                    isBest={question.bestAnswerId === reply.id}
                    onReply={() => handleReply(reply)}
                    onToggleBest={canMarkBest ? () => toggleBest(question, reply) : undefined}
                  />
                ))}
                {replies.length > shown ? (
                  <Pressable onPress={() => setReplyCounts((prev) => ({ ...prev, [question.id]: shown + REPLIES_PAGE_SIZE }))} hitSlop={8}>
                    <Text style={{ color: COLORS.accentDark, fontWeight: '700', fontSize: 12.5 }}>
                      Xem thêm {Math.min(REPLIES_PAGE_SIZE, replies.length - shown)} câu trả lời
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}

      {questions.length > questionCount ? (
        <Pressable onPress={() => setQuestionCount((n) => n + QUESTIONS_PAGE_SIZE)} style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: COLORS.accentDark, fontWeight: '700', fontSize: 13 }}>Xem thêm câu hỏi</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Message({ message, isBest, onReply, onToggleBest }: { message: LessonChatMessage; isBest?: boolean; onReply: () => void; onToggleBest?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {message.senderAvatarUrl ? (
        <Image source={{ uri: message.senderAvatarUrl }} style={{ width: 30, height: 30, borderRadius: 15 }} />
      ) : (
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: COLORS.tint, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: COLORS.accentDark, fontWeight: '700', fontSize: 12 }}>{message.senderName.trim().charAt(0).toUpperCase()}</Text>
        </View>
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <Text style={{ color: COLORS.ink, fontWeight: '700', fontSize: 13 }}>{message.senderName}</Text>
          {message.isInstructor ? (
            <View style={{ backgroundColor: COLORS.ink, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1 }}>
              <Text style={{ color: COLORS.surfaceRaised, fontSize: 10, fontWeight: '700' }}>Giảng viên</Text>
            </View>
          ) : null}
          {isBest ? (
            <View style={{ backgroundColor: COLORS.successTint, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}>
              <Text style={{ color: COLORS.success, fontSize: 10.5, fontWeight: '700' }}>✓ Câu trả lời hay nhất</Text>
            </View>
          ) : null}
          <Text style={{ color: COLORS.inkFaint, fontSize: 11 }}>{new Date(message.timestamp).toLocaleDateString('vi-VN')}</Text>
        </View>
        <Text style={{ color: COLORS.ink, fontSize: 13.5, lineHeight: 19 }}>{message.content}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingTop: 2 }}>
          <Pressable onPress={onReply} hitSlop={8}>
            <Text style={{ color: COLORS.accentDark, fontSize: 12.5, fontWeight: '600' }}>Trả lời</Text>
          </Pressable>
          {onToggleBest ? (
            <Pressable onPress={onToggleBest} hitSlop={8} accessibilityState={{ selected: !!isBest }}>
              <Text style={{ color: COLORS.inkMuted, fontSize: 12.5, fontWeight: '600' }}>
                {isBest ? 'Bỏ đánh dấu hay nhất' : 'Đánh dấu là câu trả lời hay nhất'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}
