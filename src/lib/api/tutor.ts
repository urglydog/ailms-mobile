import { api } from '@/lib/api/client';
import type { TutorAskReq, TutorAskRes, TutorRawMessage, TutorSession } from '@/types/lessonPlayer';

/** Port từ `fe/lib/api/tutor.ts` — hỏi/trả lời, lịch sử nhiều cuộc trò chuyện (mở lại, tạo mới, ghim, xoá).
 * Chưa có đổi tên và đính kèm tệp. */
export interface TutorSuggestion {
  /** Câu hỏi sẵn có; `null` thì ghép từ mẫu theo `key` + `params`. */
  text: string | null;
  source: 'POPULAR' | 'AI' | 'TEMPLATE';
  key: 'summary' | 'quiz' | 'hardest' | 'relation' | 'chapter' | null;
  params: { lesson?: string; previous?: string; chapter?: string };
}

export const tutorApi = {
  suggestions(lessonId: number): Promise<TutorSuggestion[]> {
    return api.get<TutorSuggestion[]>(`/api/v1/lessons/${lessonId}/tutor-suggestions`);
  },

  ask(courseId: number, req: TutorAskReq): Promise<TutorAskRes> {
    return api.post<TutorAskRes>(`/api/v1/courses/${courseId}/tutor/ask`, req);
  },

  listSessions(courseId: number): Promise<TutorSession[]> {
    return api.get<TutorSession[]>(`/api/v1/courses/${courseId}/tutor/sessions`);
  },

  getMessages(courseId: number, sessionId: number): Promise<TutorRawMessage[]> {
    return api.get<TutorRawMessage[]>(`/api/v1/courses/${courseId}/tutor/sessions/${sessionId}/messages`);
  },

  startNewSession(courseId: number): Promise<TutorSession> {
    return api.post<TutorSession>(`/api/v1/courses/${courseId}/tutor/sessions`);
  },

  pinSession(courseId: number, sessionId: number, pinned: boolean): Promise<void> {
    return api.patch<void>(`/api/v1/courses/${courseId}/tutor/sessions/${sessionId}/pin`, { pinned });
  },

  deleteSession(courseId: number, sessionId: number): Promise<void> {
    return api.delete<void>(`/api/v1/courses/${courseId}/tutor/sessions/${sessionId}`);
  },
};
