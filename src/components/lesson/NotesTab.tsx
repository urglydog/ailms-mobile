import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';

import { LockedFeatureNotice } from '@/components/lesson/LockedFeatureNotice';
import { usePlayerTime } from '@/hooks/usePlayerTime';
import { formatTimestamp, NOTE_MAX_LENGTH, notesApi, type LessonNote, type NoteScope } from '@/lib/api/notes';
import { COLORS } from '@/lib/theme/colors';

interface Props {
  lessonId: number;
  enrolled: boolean;
  courseSlug: string;
  player: { currentTime: number };
  /** Bài không có video thì mốc ghi chú là 0:00. */
  hasPlayer: boolean;
  /** Bấm mốc thời gian: tua trong bài này hoặc chuyển sang bài của ghi chú. */
  onSeek: (lessonId: number, sec: number) => void;
}

const inputStyle = {
  color: COLORS.ink,
  borderWidth: 1,
  borderColor: COLORS.line,
  borderRadius: 12,
  padding: 12,
  minHeight: 88,
  fontSize: 14,
  textAlignVertical: 'top' as const,
};

/** Ghi chú theo mốc thời gian video — giống `fe/components/learn/NotesPanel.tsx`. */
export function NotesTab({ lessonId, enrolled, courseSlug, player, hasPlayer, onSeek }: Props) {
  const queryClient = useQueryClient();
  const currentSec = Math.floor(usePlayerTime(player, hasPlayer, 1000));
  const [scope, setScope] = useState<NoteScope>('lesson');
  // Mốc được chốt lúc bắt đầu viết, không chạy theo video.
  const [draftAt, setDraftAt] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: number; content: string } | null>(null);

  const notes = useQuery({
    queryKey: ['lesson-notes', lessonId, scope],
    queryFn: () => notesApi.list(lessonId, scope),
    enabled: enrolled,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['lesson-notes'] });

  const create = useMutation({
    mutationFn: (v: { at: number; content: string }) => notesApi.create(lessonId, v.at, v.content),
    onSuccess: () => {
      setDraft('');
      setDraftAt(null);
      void refresh();
    },
    onError: () => Alert.alert('Ghi chú', 'Không lưu được ghi chú, thử lại sau.'),
  });
  const update = useMutation({
    mutationFn: (v: { id: number; content: string }) => notesApi.update(v.id, v.content),
    onSuccess: () => {
      setEditing(null);
      void refresh();
    },
    onError: () => Alert.alert('Ghi chú', 'Không lưu được ghi chú, thử lại sau.'),
  });
  const remove = useMutation({
    mutationFn: (noteId: number) => notesApi.remove(noteId),
    onSuccess: () => void refresh(),
    onError: () => Alert.alert('Ghi chú', 'Không xoá được ghi chú, thử lại sau.'),
  });

  if (!enrolled) {
    return <LockedFeatureNotice feature="Ghi chú bài học" courseSlug={courseSlug} />;
  }

  const confirmDelete = (note: LessonNote) =>
    Alert.alert('Xoá ghi chú', 'Xoá ghi chú này?', [
      { text: 'Huỷ', style: 'cancel' },
      { text: 'Xoá', style: 'destructive', onPress: () => remove.mutate(note.id) },
    ]);

  return (
    <View style={{ padding: 16, gap: 12 }}>
      {draftAt === null ? (
        <Pressable
          onPress={() => setDraftAt(hasPlayer ? Math.floor(player.currentTime) : 0)}
          accessibilityRole="button"
          style={{ borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, padding: 14, backgroundColor: COLORS.surfaceRaised }}
        >
          <Text style={{ color: COLORS.inkMuted, fontSize: 14 }}>Tạo ghi chú tại {formatTimestamp(currentSec)}</Text>
        </Pressable>
      ) : (
        <View style={{ gap: 8 }}>
          <Text style={{ color: COLORS.ink, fontWeight: '700', fontSize: 13 }}>Ghi chú mới tại {formatTimestamp(draftAt)}</Text>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            multiline
            autoFocus
            maxLength={NOTE_MAX_LENGTH}
            placeholderTextColor={COLORS.inkFaint}
            placeholder="Nội dung ghi chú"
            style={inputStyle}
          />
          <FormActions
            saving={create.isPending}
            disabled={!draft.trim()}
            saveLabel="Lưu ghi chú"
            onSave={() => create.mutate({ at: draftAt, content: draft.trim() })}
            onCancel={() => {
              setDraft('');
              setDraftAt(null);
            }}
          />
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([['lesson', 'Bài hiện tại'], ['course', 'Mọi bài trong khoá']] as const).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setScope(key)}
            accessibilityRole="button"
            accessibilityState={{ selected: scope === key }}
            style={{ paddingHorizontal: 12, minHeight: 34, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: scope === key ? COLORS.accent : COLORS.line, backgroundColor: scope === key ? COLORS.tint : 'transparent' }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: scope === key ? COLORS.accentDark : COLORS.inkMuted }}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {notes.isLoading ? (
        <View style={{ alignItems: 'center', gap: 6 }}>
          <ActivityIndicator />
          <Text style={{ color: COLORS.inkFaint, fontSize: 12.5 }}>Đang tải ghi chú…</Text>
        </View>
      ) : notes.isError ? (
        <Pressable onPress={() => notes.refetch()}>
          <Text style={{ color: COLORS.danger, fontSize: 13 }}>Không tải được ghi chú. Chạm để thử lại.</Text>
        </Pressable>
      ) : notes.data?.length === 0 ? (
        <Text style={{ color: COLORS.inkFaint, fontSize: 13, textAlign: 'center' }}>
          Chưa có ghi chú nào. Bấm ô phía trên để ghi lại ý chính tại thời điểm đang xem.
        </Text>
      ) : (
        notes.data?.map((note) => (
          <View key={note.id} style={{ borderWidth: 1, borderColor: COLORS.lineSoft, borderRadius: 12, padding: 12, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pressable
                onPress={() => onSeek(note.lessonId, note.timestampSec)}
                accessibilityRole="button"
                accessibilityLabel={`Tua video tới ${formatTimestamp(note.timestampSec)}`}
                hitSlop={8}
                style={{ backgroundColor: COLORS.tint, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}
              >
                <Text style={{ color: COLORS.accentDark, fontWeight: '700', fontSize: 12 }}>{formatTimestamp(note.timestampSec)}</Text>
              </Pressable>
              <Text style={{ flex: 1, color: COLORS.inkFaint, fontSize: 12 }} numberOfLines={1}>
                {scope === 'course' ? note.lessonTitle : ''}
              </Text>
              <Pressable onPress={() => setEditing({ id: note.id, content: note.content })} hitSlop={10} accessibilityLabel="Sửa ghi chú">
                <Pencil size={16} color={COLORS.inkMuted} />
              </Pressable>
              <Pressable onPress={() => confirmDelete(note)} hitSlop={10} accessibilityLabel="Xoá ghi chú">
                <Trash2 size={16} color={COLORS.inkMuted} />
              </Pressable>
            </View>
            {editing?.id === note.id ? (
              <View style={{ gap: 8 }}>
                <TextInput
                  value={editing.content}
                  onChangeText={(content) => setEditing({ id: note.id, content })}
                  multiline
                  autoFocus
                  maxLength={NOTE_MAX_LENGTH}
                  accessibilityLabel="Nội dung ghi chú"
                  style={inputStyle}
                />
                <FormActions
                  saving={update.isPending}
                  disabled={!editing.content.trim()}
                  saveLabel="Lưu ghi chú"
                  onSave={() => update.mutate({ id: note.id, content: editing.content.trim() })}
                  onCancel={() => setEditing(null)}
                />
              </View>
            ) : (
              <Text style={{ color: COLORS.ink, fontSize: 13.5, lineHeight: 20 }}>{note.content}</Text>
            )}
          </View>
        ))
      )}
    </View>
  );
}

function FormActions({ saving, disabled, saveLabel, onSave, onCancel }: { saving: boolean; disabled: boolean; saveLabel: string; onSave: () => void; onCancel: () => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
      <Pressable onPress={onCancel} style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: 14 }}>
        <Text style={{ color: COLORS.inkMuted, fontWeight: '600' }}>Huỷ</Text>
      </Pressable>
      <Pressable
        onPress={onSave}
        disabled={disabled || saving}
        style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 999, backgroundColor: COLORS.accent, opacity: disabled || saving ? 0.5 : 1 }}
      >
        <Text style={{ color: COLORS.white, fontWeight: '700' }}>{saveLabel}</Text>
      </Pressable>
    </View>
  );
}
