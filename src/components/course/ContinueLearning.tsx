import { useQuery } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { Play } from 'lucide-react-native';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';

import { CourseShelf } from '@/components/course/CourseShelf';
import { CourseThumb } from '@/components/ui/CourseThumb';
import { PressableScale } from '@/components/ui/PressableScale';
import { categoriesApi, coursesApi } from '@/lib/api/courses';
import { lessonTarget, pickInProgress } from '@/lib/myCourses';
import { COLORS } from '@/lib/theme/colors';
import type { Enrollment } from '@/types/enrollment';

const CONTINUE_LIMIT = 8;

/** Hàng thẻ bài học đang dở và kệ "Vì bạn đã xem" — như `fe/components/home/HomeContinue.tsx`. */
export function ContinueLearning({ enrollments }: { enrollments: Enrollment[] }) {
  const { width } = useWindowDimensions();
  const courses = pickInProgress(enrollments).slice(0, CONTINUE_LIMIT);
  const latest = courses[0];
  const cardWidth = courses.length === 1 ? width - 32 : Math.min(300, Math.round((width - 32) * 0.82));

  const { data: categories } = useQuery({ queryKey: ['categories'], queryFn: () => categoriesApi.list(), enabled: !!latest, staleTime: 5 * 60_000 });
  const categorySlug = categories?.find((c) => c.name === latest?.categoryName)?.slug;
  const { data: related } = useQuery({
    queryKey: ['home-shelf', 'because-viewed', categorySlug],
    queryFn: async () => (await coursesApi.search({ categorySlug, sortBy: 'rating' })).content,
    enabled: !!categorySlug,
    staleTime: 60_000,
  });

  if (!latest) return null;

  return (
    <View style={{ gap: 28 }}>
      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 }}>
          <Text style={{ fontSize: 19, fontWeight: '800', color: COLORS.ink }} accessibilityRole="header">Tiếp tục học</Text>
          <Pressable onPress={() => router.push('/my-courses' as Href)} hitSlop={8}>
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: COLORS.accentDark }}>Khoá của tôi</Text>
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={cardWidth + 12} decelerationRate="fast" contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}>
          {courses.map((course) => (
            <ContinueCard key={course.courseId} course={course} width={cardWidth} />
          ))}
        </ScrollView>
      </View>
      <CourseShelf
        title={`Vì bạn đã xem “${latest.courseTitle}”`}
        courses={(related ?? []).filter((c) => c.slug !== latest.courseSlug).slice(0, 10)}
        seeAllHref={categorySlug ? (`/search?category=${encodeURIComponent(categorySlug)}` as Href) : undefined}
      />
    </View>
  );
}

function ContinueCard({ course, width }: { course: Enrollment; width: number }) {
  const minutes = course.resumeLessonDurationSec ? Math.max(1, Math.round(course.resumeLessonDurationSec / 60)) : null;
  const title = course.resumeLessonTitle ?? 'Học tiếp bài đang dở';
  return (
    <PressableScale
      onPress={() => router.push(lessonTarget(course) as Href)}
      accessibilityRole="button"
      accessibilityLabel={`Tiếp tục học ${course.courseTitle}`}
      style={{ width, flexDirection: 'row', gap: 12, padding: 10, backgroundColor: COLORS.surfaceRaised, borderWidth: 1, borderColor: COLORS.line, borderRadius: 14 }}
    >
      <View style={{ width: 96, alignSelf: 'center' }}>
        <View style={{ borderRadius: 8, overflow: 'hidden' }}>
          <CourseThumb url={course.thumbnailUrl} title={course.courseTitle} height={58} />
        </View>
        <View style={{ position: 'absolute', left: 33, top: 14, width: 30, height: 30, borderRadius: 15, backgroundColor: COLORS.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Play size={14} color={COLORS.white} fill={COLORS.white} />
        </View>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: COLORS.inkMuted, fontSize: 11.5 }} numberOfLines={1}>{course.courseTitle}</Text>
        <Text style={{ color: COLORS.ink, fontSize: 14, fontWeight: '700', lineHeight: 18 }} numberOfLines={2}>{title}</Text>
        <Text style={{ color: COLORS.inkFaint, fontSize: 11.5 }}>
          {minutes !== null ? `Bài giảng · ${minutes} phút` : 'Bài giảng'} · {Math.round(course.progressPct)}% khoá
        </Text>
      </View>
    </PressableScale>
  );
}
