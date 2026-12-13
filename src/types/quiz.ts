// Khớp QuizAttemptDto phía BE (`be/src/main/java/com/lms/material/dto/QuizAttemptDto.java`).
export interface QuizOption {
  id: number;
  content: string;
}

export interface QuizQuestion {
  id: number;
  content: string;
  displayOrder: number;
  isMultipleChoice: boolean;
  options: QuizOption[];
}

export interface QuizAttemptStart {
  attemptId: number;
  quizId: number;
  questions: QuizQuestion[];
  /** Thi có giám sát camera — `ProctoringCameraView` quay video + chụp frame định kỳ gửi
   * `/proctor-frame` để BE (Gemini Vision) xác minh. */
  isProctored: boolean;
  maxViolations: number;
  durationMinutes: number | null;
  startedAt: string;
  /** Số vi phạm đã ghi nhận của lượt thi (để hiện đúng khi vào làm tiếp). */
  violationCount?: number | null;
  /** Số giây còn lại theo đồng hồ máy chủ (null = không giới hạn giờ). */
  remainingSeconds?: number | null;
}

/** Khớp `ViolationRes`/`ProctorFrameRes` phía web (`fe/lib/api/quizzes.ts`) — cả vi phạm hành vi
 * (tab switch...) và vi phạm hình ảnh (Gemini Vision) đều trả chung dạng này để màn thi quyết
 * định có tự động nộp bài hay không. */
export interface ViolationRes {
  violationCount: number;
  maxViolations: number | null;
  shouldAutoSubmit: boolean;
}

/** Khớp `ViolationType` của web. Sáu loại thị giác/âm thanh mới chỉ được BE ghi nhận cho giảng viên, không cộng vào số lần tự nộp bài. */
export type ViolationType =
  | 'TAB_SWITCH'
  | 'SCREENSHOT'
  | 'AUDIO_VOICE_DETECTED'
  | 'EYE_GAZE_AWAY'
  | 'TALKING_DETECTED'
  | 'LIP_MOVEMENT'
  | 'PHONE_DETECTED'
  | 'BOOK_DETECTED'
  | 'SOUND_DETECTED'
  | 'NO_FACE'
  | 'MULTIPLE_FACES';

export interface ProctorFrameReq {
  imageBase64: string;
  mimeType: string;
  clientOffsetSec?: number;
}

export interface ProctorFrameRes extends ViolationRes {
  personCount: number | null;
  gazeDirection: string | null;
  flagged: boolean;
}

export interface QuizAnswerDetail {
  questionId: number;
  content: string;
  topicTag: string | null;
  videoTimestamp: number | null;
  referenceLessonId: number | null;
  selectedOptionIds: number[];
  correctOptionIds: number[];
  isCorrect: boolean;
  options: QuizOption[];
}

export interface QuizAttemptResult {
  attemptId: number;
  score: number;
  correctCount: number;
  totalQuestions: number;
  details: QuizAnswerDetail[];
  isArchived: boolean;
  aiRiskLevel: string | null;
  aiRiskExplanation: string | null;
  /** true khi bài nộp sau hạn làm bài nên không được tính điểm. */
  timedOut?: boolean;
}

export interface QuizAttemptHistoryItem {
  id: number;
  score: number;
  correctCount: number;
  totalQuestions: number;
  submittedAt: string;
  quizId: number;
  status: string;
  isArchived: boolean;
  allowReview: boolean;
  /** Điểm máy chấm, chỉ có khi giảng viên đã sửa hoặc hủy điểm của lượt này (lúc đó `score` là điểm chính thức). */
  originalScore?: number | null;
  reviewStatus?: 'NONE' | 'ACCEPTED' | 'FALSE_POSITIVE' | 'INVALIDATED';
  reviewNote?: string | null;
}

// Khớp StudentGradebookController.QuizGradeDto / StudentCourseGradebookRes.
export interface QuizGradeAttempt {
  id: number;
  score: number;
  correctCount: number;
  totalQuestions: number;
  submittedAt: string;
}

export interface QuizGrade {
  quizId: number;
  quizTitle: string;
  location: string;
  isOfficial: boolean;
  isDeleted: boolean;
  attemptCount: number;
  maxAttempts: number | null;
  highestScore: number;
  latestScore: number;
  latestSubmittedAt: string;
  latestAttemptId: number;
  passed: boolean;
  attempts: QuizGradeAttempt[];
}

export interface CourseGradebook {
  courseId: number;
  courseTitle: string;
  quizzes: QuizGrade[];
}
