import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Brain, Check, ChevronDown, ChevronUp, FileText, Layers, ListChecks, Plus, Timer, X } from 'lucide-react-native';

import { ApiError } from '@/lib/api/client';
import { materialsApi, type LanguageAvailability } from '@/lib/api/materials';
import { courseResourcesApi } from '@/lib/api/courseResources';
import { AssignmentsTab } from '@/components/lesson/AssignmentsTab';
import { LockedFeatureNotice } from '@/components/lesson/LockedFeatureNotice';
import type { MaterialAssignment, MaterialListItem, MaterialType, SharedMaterialListItem } from '@/types/material';
import type { CourseResource } from '@/types/courseResource';
import type { ChapterNav } from '@/types/lesson';
import { COLORS } from '@/lib/theme/colors';

const TYPE_ICON: Record<MaterialType, typeof Brain> = {
  MINDMAP: Brain,
  FLASHCARD: Layers,
  QUIZ: ListChecks,
};

const TYPE_LABEL: Record<MaterialType, string> = {
  MINDMAP: 'Sơ đồ tư duy',
  FLASHCARD: 'Flashcard',
  QUIZ: 'Câu hỏi ôn tập',
};

type Row = (MaterialListItem | SharedMaterialListItem) | CourseResource;

type TypeFilter = 'ALL' | MaterialType | 'RESOURCE';
type SortKey = 'NEWEST' | 'OLDEST' | 'NAME_ASC';
const SORT_ORDER: SortKey[] = ['NEWEST', 'OLDEST', 'NAME_ASC'];
const SORT_LABEL: Record<SortKey, string> = { NEWEST: 'Mới nhất', OLDEST: 'Cũ nhất', NAME_ASC: 'Tên A–Z' };

function isResource(item: Row): item is CourseResource {
  return 'fileUrl' in item;
}

/** QUIZ cần phân biệt thêm theo quizType — icon/label khác cho bài thi chính thức (có giờ) so
 * với ôn tập thường, tránh nhầm (bug thật 07/10/2026: 2 loại từng hiện giống hệt nhau).
 *
 * (12/10/2026, sửa lỗi) — BE có bug data: quiz cá nhân tạo ở scope KHÓA HỌC/CHƯƠNG từng bị mặc
 * định `quizType='OFFICIAL_EXAM'` dù không phải quiz chính thức thật. Quiz cá nhân KHÔNG THỂ là
 * thi chính thức thật theo định nghĩa (chỉ giảng viên publish mới thành Official) — chỉ tin
 * `quizType === 'OFFICIAL_EXAM'` khi item có field `isOfficial` thật và cũng là `true`. */
function displayFor(item: Row): { Icon: typeof Brain; label: string } {
  if (isResource(item)) {
    return { Icon: FileText, label: formatFileSize(item.fileSize) };
  }
  if (item.materialType === 'QUIZ') {
    const isRealOfficialExam = item.quizType === 'OFFICIAL_EXAM' && 'isOfficial' in item && item.isOfficial === true;
    return isRealOfficialExam
      ? { Icon: Timer, label: 'Bài thi chính thức · có tính giờ' }
      : { Icon: ListChecks, label: 'Câu hỏi ôn tập · không tính giờ' };
  }
  return { Icon: TYPE_ICON[item.materialType], label: TYPE_LABEL[item.materialType] };
}

/** Bài thi chính thức mở thẳng màn thi (kèm thông tin để hiện trang giới thiệu bài thi như web `MaterialManager`);
 * học liệu khác mở màn chi tiết học liệu. */
function hrefFor(item: MaterialListItem | SharedMaterialListItem): Href {
  const shared = item as SharedMaterialListItem;
  if (item.materialType === 'QUIZ' && item.quizType === 'OFFICIAL_EXAM' && shared.isOfficial === true && shared.materialId) {
    const q = new URLSearchParams({
      title: item.title ?? '',
      duration: String(shared.durationMinutes ?? ''),
      attempts: String(shared.maxAttempts ?? ''),
      count: String(shared.randomPickCount || shared.questionCount || ''),
      start: shared.startTime ?? '',
      end: shared.endTime ?? '',
      attemptCount: String(shared.attemptCount ?? 0),
      proctored: String(shared.isProctored ?? false),
    });
    return `/exam/${shared.materialId}?${q.toString()}` as Href;
  }
  return `/material/${item.id}` as Href;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function titleFor(item: Row): string {
  if (isResource(item)) return item.title;
  return item.title || TYPE_LABEL[item.materialType];
}

/** Lọc học liệu Official theo ngữ cảnh đang xem — khớp CHÍNH XÁC `fe`'s
 * `filteredOfficialMaterials`/`filteredCourseResources` (`MaterialManager.tsx`). Không truyền
 * `lessonId` (xem ở mức khoá học) → chỉ hiện học liệu KHÔNG gán riêng bài/chương nào (mức cả
 * khoá). Có `lessonId` (xem trong 1 bài học) → hiện học liệu gán trực tiếp cho bài đó, HOẶC gán
 * cho chương chứa bài đó. */
export function matchesLessonContext(assignments: MaterialAssignment[], lessonId: number | undefined, chapters: ChapterNav[] | undefined): boolean {
  if (lessonId == null) {
    return !assignments.some((a) => a.lessonId != null) && !assignments.some((a) => a.chapterId != null);
  }
  if (assignments.some((a) => a.lessonId === lessonId)) return true;
  const chapterAssignment = assignments.find((a) => a.chapterId != null);
  if (chapterAssignment && chapters) {
    const chapter = chapters.find((c) => c.chapterId === chapterAssignment.chapterId);
    if (chapter && chapter.lessons.some((l) => l.lessonId === lessonId)) return true;
  }
  return false;
}

/** Port từ `fe/components/materials/MaterialManager.tsx` + `LessonAssignmentsList` (12/10/2026,
 * sửa theo phản hồi) — web KHÔNG có 4 tab tách riêng như bản mobile cũ (Bài tập GV giao/Kho Học
 * Liệu Official/Tài nguyên/Lịch sử cá nhân). Cấu trúc thật của web: Bài tập GV giao đứng XẾP
 * CHỒNG (không phải tab) phía trên, rồi `MaterialManager` chỉ có ĐÚNG 2 tab — "Kho Học Liệu
 * Official" (gộp chung tài nguyên tĩnh + học liệu official, KHÔNG tách riêng) và "Kho Học Liệu Cá
 * Nhân". Dùng chung component này cho cả màn `/materials/[courseId]` (điều hướng độc lập) lẫn tab
 * "Học liệu" lồng trong lesson player (`lessons/[id].tsx`). */
export function MaterialsWorkspace({
  courseId, lessonId, chapters, enrolled, courseSlug, initialType,
}: {
  /** Mở sẵn bộ lọc theo loại (vd từ thông báo nhắc ôn flashcard). */
  initialType?: MaterialType;
  courseId: number;
  lessonId?: number;
  /** Để resolve "học liệu gán theo CHƯƠNG chứa bài học hiện tại" — không truyền thì bỏ qua nhánh
   * đó, chỉ khớp theo gán trực tiếp lessonId (xem {@link filterByLessonContext}). */
  chapters?: ChapterNav[];
  enrolled: boolean;
  courseSlug: string;
}) {
  const [activeTab, setActiveTab] = useState<'official' | 'personal'>('official');
  const [createOpen, setCreateOpen] = useState(false);
  const [filterType, setFilterType] = useState<TypeFilter>(initialType ?? 'ALL');
  const [sortBy, setSortBy] = useState<SortKey>('NEWEST');

  const personalQuery = useQuery({
    queryKey: ['materials', courseId, 'personal'],
    queryFn: () => materialsApi.listForCourse(courseId),
    enabled: !!courseId && enrolled,
    // Port từ `fe`'s `useCourseMaterials` — tự poll lại khi còn item đang xử lý AI, để học liệu
    // vừa yêu cầu tạo tự xuất hiện trong list mà không cần người dùng tự kéo-làm-mới.
    refetchInterval: (query) => {
      const data = query.state.data;
      if (data?.some((m) => m.status === 'PENDING' || m.status === 'PROCESSING')) return 3000;
      return false;
    },
  });

  const sharedQuery = useQuery({
    queryKey: ['materials', courseId, 'shared'],
    queryFn: () => materialsApi.listSharedForCourse(courseId),
    enabled: !!courseId && enrolled,
  });

  const resourcesQuery = useQuery({
    queryKey: ['course-resources', courseId],
    queryFn: () => courseResourcesApi.listForCourse(courseId),
    enabled: !!courseId && enrolled,
  });

  if (!enrolled) {
    return <LockedFeatureNotice feature="Học liệu" courseSlug={courseSlug} />;
  }

  const isLoading = personalQuery.isLoading || sharedQuery.isLoading || resourcesQuery.isLoading;
  const error = personalQuery.error || sharedQuery.error || resourcesQuery.error;

  if (isLoading) {
    return (
      <View style={{ alignItems: 'center', paddingVertical: 40 }}>
        <ActivityIndicator />
      </View>
    );
  }

  if (error) {
    return (
      <View style={{ alignItems: 'center', gap: 12, paddingVertical: 24 }}>
        <Text style={{ color: COLORS.ink }}>{error instanceof ApiError ? error.message : 'Không tải được học liệu.'}</Text>
        <Pressable
          onPress={() => {
            personalQuery.refetch();
            sharedQuery.refetch();
            resourcesQuery.refetch();
          }}
        >
          <Text style={{ color: COLORS.accentDark }}>Thử lại</Text>
        </Pressable>
      </View>
    );
  }

  const personal = (personalQuery.data ?? []).filter((m) => m.status === 'COMPLETED');
  const shared = (sharedQuery.data ?? [])
    .filter((m) => m.status === 'COMPLETED')
    .filter((m) => matchesLessonContext(m.assignments, lessonId, chapters));
  const resources = (resourcesQuery.data ?? []).filter((r) =>
    matchesLessonContext(
      r.chapterId != null || r.lessonId != null ? [{ id: 0, chapterId: r.chapterId ?? undefined, lessonId: r.lessonId ?? undefined }] : [],
      lessonId,
      chapters,
    ),
  );
  // "Kho Học Liệu Official" gộp chung tài nguyên tĩnh + học liệu official vào 1 danh sách, khớp
  // đúng `fe`'s `filteredCourseResources.map(...)` rồi `filteredOfficialMaterials.map(...)` nối
  // tiếp nhau trong CÙNG `<div className="space-y-4">`.
  const official: Row[] = [...resources, ...shared];
  // Lọc theo loại học liệu như trang Học liệu trên web (Tất cả / Sơ đồ tư duy / Flashcard / Trắc nghiệm); kho Official có thêm "Tài liệu".
  // Kho cá nhân sắp xếp được theo ngày tạo hoặc tên.
  const matchesType = (item: Row) =>
    filterType === 'ALL' || (filterType === 'RESOURCE' ? isResource(item) : !isResource(item) && item.materialType === filterType);
  const visibleOfficial = official.filter(matchesType);
  const visiblePersonal = personal
    .filter(matchesType)
    .sort((a, b) => {
      if (sortBy === 'OLDEST') return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (sortBy === 'NAME_ASC') return titleFor(a).localeCompare(titleFor(b), 'vi');
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  const currentData: Row[] = activeTab === 'official' ? visibleOfficial : visiblePersonal;
  const filters: { id: TypeFilter; label: string }[] = [
    { id: 'ALL', label: 'Tất cả' },
    { id: 'FLASHCARD', label: 'Flashcard' },
    { id: 'QUIZ', label: 'Trắc nghiệm' },
    { id: 'MINDMAP', label: 'Sơ đồ tư duy' },
    ...(activeTab === 'official' ? [{ id: 'RESOURCE' as const, label: 'Tài liệu' }] : []),
  ];

  return (
    <View style={{ gap: 16 }}>
      {lessonId != null ? <AssignmentsTab lessonId={lessonId} enrolled={enrolled} courseSlug={courseSlug} /> : null}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TabPill
          label="Kho Học Liệu Official"
          count={official.length}
          active={activeTab === 'official'}
          onPress={() => setActiveTab('official')}
        />
        <TabPill label="Kho Học Liệu Cá Nhân" count={personal.length || undefined} active={activeTab === 'personal'} onPress={() => setActiveTab('personal')} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, alignItems: 'center' }}>
        {filters.map((f) => (
          <Pressable
            key={f.id}
            onPress={() => setFilterType(f.id)}
            accessibilityState={{ selected: filterType === f.id }}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: filterType === f.id ? COLORS.accent : COLORS.line,
              backgroundColor: filterType === f.id ? COLORS.tint : COLORS.surfaceRaised,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: filterType === f.id ? COLORS.accentDark : COLORS.inkMuted }}>{f.label}</Text>
          </Pressable>
        ))}
        {activeTab === 'personal' ? (
          <Pressable
            onPress={() => setSortBy((cur) => SORT_ORDER[(SORT_ORDER.indexOf(cur) + 1) % SORT_ORDER.length] ?? 'NEWEST')}
            accessibilityLabel="Đổi cách sắp xếp"
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.surface }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: COLORS.ink }}>{SORT_LABEL[sortBy]}</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      {activeTab === 'personal' ? (
        <Pressable
          onPress={() => setCreateOpen(true)}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: COLORS.accent, borderRadius: 10, paddingVertical: 10, backgroundColor: COLORS.tint }}
        >
          <Plus size={16} color={COLORS.accent} strokeWidth={2.5} />
          <Text style={{ color: COLORS.accentDark, fontWeight: '700', fontSize: 13 }}>Tạo học liệu AI mới</Text>
        </Pressable>
      ) : null}

      {createOpen ? (
        <CreateMaterialModal courseId={courseId} onClose={() => setCreateOpen(false)} />
      ) : null}

      {currentData.length === 0 ? (
        <Text style={{ color: COLORS.inkFaint, textAlign: 'center', paddingVertical: 24 }}>Không có dữ liệu trong mục này.</Text>
      ) : (
        <View style={{ gap: 10 }}>
          {currentData.map((item, index) => {
            const { Icon, label } = displayFor(item);
            return (
              <Pressable
                key={`${item.id}-${index}`}
                onPress={() => (isResource(item) ? Linking.openURL(item.fileUrl) : router.push(hrefFor(item)))}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  borderWidth: 1,
                  borderColor: COLORS.lineSoft,
                  borderRadius: 10,
                  padding: 14,
                  backgroundColor: COLORS.surface,
                }}
              >
                <Icon size={22} color={COLORS.accent} strokeWidth={1.75} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '600', fontSize: 14, color: COLORS.ink }}>{titleFor(item)}</Text>
                  <Text style={{ color: COLORS.inkFaint, fontSize: 12, marginTop: 2 }}>{label}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const CREATE_TYPES: { id: MaterialType; label: string; Icon: typeof Brain }[] = [
  { id: 'MINDMAP', label: 'Sơ đồ tư duy', Icon: Brain },
  { id: 'FLASHCARD', label: 'Flashcard', Icon: Layers },
  { id: 'QUIZ', label: 'Câu hỏi ôn tập', Icon: ListChecks },
];

/** Port MVP từ `fe/components/materials/MaterialManager.tsx` (phần "Tạo học liệu AI mới") — chỉ
 * hỗ trợ scope "Toàn bộ khoá học" (web có thêm chọn theo chương/bài lẻ — ngoài phạm vi lần này).
 * Dùng chung logic polling trạng thái PENDING/PROCESSING đã có sẵn trong `MaterialsWorkspace`
 * (list tự ẩn item chưa COMPLETED), không cần thêm UI trạng thái riêng ở đây. */
function CreateMaterialModal({ courseId, onClose }: { courseId: number; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [materialType, setMaterialType] = useState<MaterialType>('MINDMAP');
  const [language, setLanguage] = useState<string | null>(null);
  const [languagePickerOpen, setLanguagePickerOpen] = useState(false);
  const [languageSearch, setLanguageSearch] = useState('');

  const languagesQuery = useQuery({
    queryKey: ['materials', courseId, 'available-languages'],
    queryFn: () => materialsApi.getAvailableLanguages(courseId),
  });

  const languages: LanguageAvailability[] = languagesQuery.data ?? [];
  const selectedLanguage = language ?? languages[0]?.code ?? null;
  const selectedLanguageLabel = languages.find((l) => l.code === selectedLanguage)?.label ?? null;

  // Gõ tìm tương đối — bỏ dấu tiếng Việt để "tieng" vẫn khớp được "Tiếng Việt".
  const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const filteredLanguages = languageSearch.trim()
    ? languages.filter((lang) => normalize(lang.label).includes(normalize(languageSearch)))
    : languages;

  const createMutation = useMutation({
    mutationFn: () => {
      if (!selectedLanguage) throw new Error('Chưa chọn ngôn ngữ.');
      return materialsApi.requestGeneration({ courseId, materialType, language: selectedLanguage, scopeType: 'WHOLE_COURSE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['materials', courseId, 'personal'] });
      Alert.alert('Đã gửi yêu cầu', 'AI đang tạo học liệu — chờ vài phút rồi quay lại tab "Kho Học Liệu Cá Nhân" để xem.');
      onClose();
    },
    onError: (err) => {
      Alert.alert('Lỗi', err instanceof ApiError ? err.message : 'Không gửi được yêu cầu tạo học liệu.');
    },
  });

  return (
    <Modal visible transparent presentationStyle="overFullScreen" animationType="slide" onRequestClose={onClose}>
      {/* (16/10/2026, sửa theo phản hồi) — thiếu `KeyboardAvoidingView` nên bàn phím (khi gõ tìm
          ngôn ngữ) đè thẳng lên ô nhập, không đẩy sheet lên được. Bọc ở ĐÂY (ngoài cùng, không
          phải riêng ô input) để cả sheet trượt lên theo bàn phím, giữ `justifyContent:'flex-end'`
          nên sheet vẫn áp sát đáy phần còn lại phía trên bàn phím. */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'flex-end' }}
      >
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        {/* (16/10/2026, sửa theo phản hồi) — trước đây không giới hạn chiều cao: list ngôn ngữ dài
            (nhiều ngôn ngữ) đẩy cả sheet cao quá màn hình, đẩy luôn nút X/tiêu đề ra NGOÀI màn
            hình phía trên, không bấm đóng được nữa. Giới hạn `maxHeight` + list ngôn ngữ cuộn
            riêng trong khung cố định thay vì để tự giãn theo nội dung. */}
        <View style={{ maxHeight: '85%', backgroundColor: COLORS.surfaceRaised, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.ink }}>Tạo học liệu AI mới</Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} color={COLORS.inkFaint} />
            </Pressable>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.inkMuted }}>Loại học liệu</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {CREATE_TYPES.map(({ id, label, Icon }) => {
                const active = materialType === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => setMaterialType(id)}
                    style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: active ? COLORS.accent : COLORS.lineSoft, backgroundColor: active ? COLORS.tint : COLORS.surfaceRaised }}
                  >
                    <Icon size={18} color={active ? COLORS.accent : COLORS.inkFaint} strokeWidth={1.75} />
                    <Text style={{ fontSize: 11, fontWeight: '600', color: active ? COLORS.accent : COLORS.inkMuted }}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.inkMuted }}>Ngôn ngữ</Text>
            {languagesQuery.isLoading ? (
              <ActivityIndicator />
            ) : languages.length === 0 ? (
              <Text style={{ color: COLORS.lineDot, fontSize: 12.5 }}>Khoá học chưa có ngôn ngữ nào khả dụng.</Text>
            ) : (
              <View>
                <Pressable
                  onPress={() => setLanguagePickerOpen((o) => !o)}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 12, borderRadius: 8, borderWidth: 1, borderColor: languagePickerOpen ? COLORS.accent : COLORS.lineSoft, backgroundColor: COLORS.surfaceRaised }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: '600', color: COLORS.ink }}>{selectedLanguageLabel ?? 'Chọn ngôn ngữ'}</Text>
                  {languagePickerOpen ? <ChevronUp size={16} color={COLORS.inkFaint} /> : <ChevronDown size={16} color={COLORS.inkFaint} />}
                </Pressable>

                {languagePickerOpen ? (
                  <View style={{ marginTop: 6, borderWidth: 1, borderColor: COLORS.lineSoft, borderRadius: 8, padding: 8, gap: 8 }}>
                    <TextInput placeholderTextColor={COLORS.inkFaint}
                      value={languageSearch}
                      onChangeText={setLanguageSearch}
                      placeholder="Gõ để tìm ngôn ngữ..."
                      autoCapitalize="none"
                      returnKeyType="done"
                      onSubmitEditing={() => Keyboard.dismiss()}
                      style={{ color: COLORS.ink, borderWidth: 1, borderColor: COLORS.lineSoft, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13 }}
                    />
                    <ScrollView style={{ maxHeight: 160 }} contentContainerStyle={{ gap: 4 }} keyboardShouldPersistTaps="handled">
                      {filteredLanguages.length === 0 ? (
                        <Text style={{ color: COLORS.lineDot, fontSize: 12.5, textAlign: 'center', paddingVertical: 8 }}>Không tìm thấy ngôn ngữ phù hợp.</Text>
                      ) : (
                        filteredLanguages.map((lang) => {
                          const active = selectedLanguage === lang.code;
                          return (
                            <Pressable
                              key={lang.code}
                              onPress={() => {
                                setLanguage(lang.code);
                                setLanguagePickerOpen(false);
                                setLanguageSearch('');
                              }}
                              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 6, backgroundColor: active ? COLORS.tint : 'transparent' }}
                            >
                              <Text style={{ fontSize: 13.5, fontWeight: '600', color: active ? COLORS.accent : COLORS.ink }}>{lang.label}</Text>
                              {active ? <Check size={16} color={COLORS.accent} strokeWidth={2.5} /> : null}
                            </Pressable>
                          );
                        })
                      )}
                    </ScrollView>
                  </View>
                ) : null}
              </View>
            )}
          </View>

          <Pressable
            onPress={() => createMutation.mutate()}
            disabled={!selectedLanguage || createMutation.isPending}
            style={{ alignItems: 'center', paddingVertical: 12, borderRadius: 10, backgroundColor: COLORS.accent, opacity: !selectedLanguage || createMutation.isPending ? 0.6 : 1 }}
          >
            {createMutation.isPending ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <Text style={{ color: COLORS.white, fontWeight: '700', fontSize: 14 }}>Tạo ngay</Text>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function TabPill({ label, count, active, onPress }: { label: string; count?: number; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: active ? COLORS.accent : COLORS.surface,
      }}
    >
      <Text style={{ fontSize: 13, fontWeight: '700', color: active ? COLORS.white : COLORS.inkMuted }}>{label}</Text>
      {!!count && (
        <View style={{ backgroundColor: active ? 'rgba(255,255,255,0.25)' : COLORS.line, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 }}>
          <Text style={{ fontSize: 11, fontWeight: '700', color: active ? COLORS.white : COLORS.ink }}>{count}</Text>
        </View>
      )}
    </Pressable>
  );
}
