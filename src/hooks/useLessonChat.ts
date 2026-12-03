import { useEffect, useRef, useState } from 'react';
import { Client } from '@stomp/stompjs';

import { getAccessToken, resolveBaseUrl } from '@/lib/api/client';
import { lessonChatApi } from '@/lib/api/communication';
import type { LessonChatMessage } from '@/types/lessonPlayer';

function applyBestAnswer(messages: LessonChatMessage[], questionId: string, bestAnswerId: string | null): LessonChatMessage[] {
  return messages.map((m) => (m.id === questionId ? { ...m, bestAnswerId: bestAnswerId || null } : m));
}

/**
 * Port từ `fe/hooks/useCommunitySocket.ts` — Hỏi đáp realtime dưới mỗi bài học.
 *
 * Backend bật STOMP qua endpoint SockJS (`WebSocketConfig.registerStompEndpoints` dùng
 * `.withSockJS()`) — nhưng SockJS JS client (dùng ở web) dựa vào API trình duyệt (XHR
 * streaming/polling) không có trên React Native. Spring's SockJS endpoint vẫn chấp nhận
 * WebSocket THUẦN kết nối thẳng vào sub-path `/websocket` (bỏ qua lớp đàm phán SockJS) — RN có
 * sẵn `WebSocket` toàn cục nên dùng `brokerURL` (không phải `webSocketFactory`) trỏ thẳng vào đó.
 */
export function useLessonChat(lessonId: number | null) {
  const [messages, setMessages] = useState<LessonChatMessage[]>([]);
  const clientRef = useRef<Client | null>(null);

  useEffect(() => {
    if (lessonId == null) return;

    let cancelled = false;
    lessonChatApi.getHistory(lessonId).then((history) => {
      if (!cancelled) setMessages(history);
    }).catch(() => {
      // Lịch sử chat lỗi không nghiêm trọng — vẫn kết nối WS để nhận tin mới.
    });

    let client: Client | null = null;
    (async () => {
      const token = await getAccessToken();
      const wsUrl = resolveBaseUrl().replace(/^http/, 'ws') + '/ws/websocket';

      client = new Client({
        brokerURL: wsUrl,
        connectHeaders: { Authorization: `Bearer ${token ?? ''}` },
        reconnectDelay: 3000,
      });

      client.onConnect = () => {
        client?.subscribe(`/topic/lesson/${lessonId}/chat`, (message) => {
          try {
            const msg = JSON.parse(message.body) as LessonChatMessage;
            setMessages((prev) => [...prev, msg]);
          } catch {
            // Ignore invalid messages
          }
        });
        client?.subscribe(`/topic/lesson/${lessonId}/best-answer`, (message) => {
          try {
            const evt = JSON.parse(message.body) as { questionId: string; bestAnswerId: string };
            setMessages((prev) => applyBestAnswer(prev, evt.questionId, evt.bestAnswerId));
          } catch {
            // Ignore invalid messages
          }
        });
      };

      client.activate();
      clientRef.current = client;
    })();

    return () => {
      cancelled = true;
      client?.deactivate();
      clientRef.current = null;
    };
  }, [lessonId]);

  const sendMessage = (content: string, senderId: string, senderName: string, parentId?: string) => {
    if (!content.trim() || !clientRef.current?.connected || lessonId == null) return false;
    const payload: Record<string, string> = { senderId, senderName, content };
    if (parentId) payload.parentId = parentId;
    clientRef.current.publish({
      destination: `/app/chat/${lessonId}`,
      body: JSON.stringify(payload),
    });
    return true;
  };

  /** Cập nhật ngay trên màn hình, máy chủ báo lỗi thì hoàn tác. */
  const setBestAnswer = async (questionId: string, answerId: string | null) => {
    if (lessonId == null) return;
    const previous = messages.find((m) => m.id === questionId)?.bestAnswerId ?? null;
    setMessages((prev) => applyBestAnswer(prev, questionId, answerId));
    try {
      await lessonChatApi.setBestAnswer(lessonId, questionId, answerId);
    } catch (err) {
      setMessages((prev) => applyBestAnswer(prev, questionId, previous));
      throw err;
    }
  };

  return { messages, sendMessage, setBestAnswer };
}
