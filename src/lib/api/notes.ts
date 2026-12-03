import { api } from '@/lib/api/client';

/** Ghi chú riêng của học viên trong bài học — khớp `fe/lib/api/notes.ts`. */
export interface LessonNote {
  id: number;
  lessonId: number;
  lessonTitle: string;
  courseId: number;
  timestampSec: number;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export type NoteScope = 'lesson' | 'course';

export const NOTE_MAX_LENGTH = 2000;

export const notesApi = {
  list(lessonId: number, scope: NoteScope): Promise<LessonNote[]> {
    return api.get<LessonNote[]>(`/api/v1/lessons/${lessonId}/notes?scope=${scope}`);
  },
  create(lessonId: number, timestampSec: number, content: string): Promise<LessonNote> {
    return api.post<LessonNote>(`/api/v1/lessons/${lessonId}/notes`, { timestampSec, content });
  },
  update(noteId: number, content: string): Promise<LessonNote> {
    return api.put<LessonNote>(`/api/v1/notes/${noteId}`, { content });
  },
  remove(noteId: number): Promise<void> {
    return api.delete<void>(`/api/v1/notes/${noteId}`);
  },
};

/** `75` → `1:15`, `3725` → `1:02:05`. */
export function formatTimestamp(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
