// Giá trị phải khớp với enum trong apps/api/prisma/schema.prisma.

export const ROLES = ['PARENT', 'TUTOR', 'STUDENT', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const TUTOR_TYPES = ['UNIVERSITY_STUDENT', 'TEACHER', 'PROFESSIONAL', 'OTHER'] as const;
export type TutorType = (typeof TUTOR_TYPES)[number];

export const TUTOR_STATUSES = ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;
export type TutorStatus = (typeof TUTOR_STATUSES)[number];

export const CREDENTIAL_TYPES = ['IDENTITY', 'DEGREE', 'STUDENT_CARD', 'TEACHING_CERT', 'LANGUAGE_CERT', 'TRANSCRIPT', 'AWARD'] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

export const CREDENTIAL_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type CredentialStatus = (typeof CREDENTIAL_STATUSES)[number];

export const LEARNING_MODES = ['ONLINE', 'OFFLINE', 'EITHER'] as const;
export type LearningMode = (typeof LEARNING_MODES)[number];

export const REQUEST_STATUSES = ['OPEN', 'MATCHED', 'CLOSED', 'EXPIRED', 'CANCELLED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const APPLICATION_ORIGINS = ['TUTOR_APPLIED', 'PARENT_INVITED', 'ADMIN_PROPOSED', 'DIRECT_BOOKING'] as const;
export type ApplicationOrigin = (typeof APPLICATION_ORIGINS)[number];

export const APPLICATION_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const ENGAGEMENT_STATUSES = ['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE', 'PAUSED', 'ENDED', 'CANCELLED'] as const;
export type EngagementStatus = (typeof ENGAGEMENT_STATUSES)[number];

export const SESSION_STATUSES = ['SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW_TUTOR', 'NO_SHOW_STUDENT', 'DISPUTED'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const ORDER_STATUSES = ['PENDING', 'PAID', 'CANCELLED', 'REFUNDED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const DISPUTE_TYPES = ['NO_SHOW', 'QUALITY', 'PAYMENT', 'BEHAVIOR', 'OTHER'] as const;
export type DisputeType = (typeof DISPUTE_TYPES)[number];

export const CASE_STATUSES = ['OPEN', 'RESOLVED', 'REJECTED'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const REPORT_TARGETS = ['USER', 'MESSAGE', 'REVIEW'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const LABELS = {
  tutorType: {
    UNIVERSITY_STUDENT: 'Sinh viên',
    TEACHER: 'Giáo viên',
    PROFESSIONAL: 'Chuyên gia / Người đi làm',
    OTHER: 'Khác',
  } satisfies Record<TutorType, string>,
  tutorStatus: {
    DRAFT: 'Bản nháp',
    PENDING_REVIEW: 'Đang chờ duyệt',
    APPROVED: 'Đã duyệt',
    REJECTED: 'Cần bổ sung',
    SUSPENDED: 'Tạm khóa',
  } satisfies Record<TutorStatus, string>,
  credentialType: {
    IDENTITY: 'CCCD / Danh tính',
    DEGREE: 'Bằng cấp',
    STUDENT_CARD: 'Thẻ sinh viên',
    TEACHING_CERT: 'Chứng chỉ sư phạm',
    LANGUAGE_CERT: 'Chứng chỉ ngoại ngữ',
    TRANSCRIPT: 'Bảng điểm',
    AWARD: 'Giải thưởng',
  } satisfies Record<CredentialType, string>,
  credentialStatus: {
    PENDING: 'Chờ xác minh',
    VERIFIED: 'Đã xác minh',
    REJECTED: 'Bị từ chối',
  } satisfies Record<CredentialStatus, string>,
  mode: {
    ONLINE: 'Online',
    OFFLINE: 'Tại nhà',
    EITHER: 'Online hoặc tại nhà',
  } satisfies Record<LearningMode, string>,
  requestStatus: {
    OPEN: 'Đang tìm gia sư',
    MATCHED: 'Đã chọn gia sư',
    CLOSED: 'Đã đóng',
    EXPIRED: 'Hết hạn',
    CANCELLED: 'Đã hủy',
  } satisfies Record<RequestStatus, string>,
  applicationOrigin: {
    TUTOR_APPLIED: 'Gia sư ứng tuyển',
    PARENT_INVITED: 'Phụ huynh mời',
    ADMIN_PROPOSED: 'Learnly đề xuất',
    DIRECT_BOOKING: 'Đặt trực tiếp',
  } satisfies Record<ApplicationOrigin, string>,
  applicationStatus: {
    PENDING: 'Đang chờ',
    ACCEPTED: 'Đã chấp nhận',
    DECLINED: 'Không được chọn',
    WITHDRAWN: 'Đã rút',
    EXPIRED: 'Hết hạn',
  } satisfies Record<ApplicationStatus, string>,
  engagementStatus: {
    TRIAL_SCHEDULED: 'Đã hẹn học thử',
    TRIAL_COMPLETED: 'Chờ quyết định sau học thử',
    ACTIVE: 'Đang học',
    PAUSED: 'Tạm dừng',
    ENDED: 'Đã kết thúc',
    CANCELLED: 'Không tiếp tục',
  } satisfies Record<EngagementStatus, string>,
  sessionStatus: {
    SCHEDULED: 'Sắp diễn ra',
    COMPLETED: 'Đã học',
    CANCELLED: 'Đã hủy',
    NO_SHOW_TUTOR: 'Gia sư vắng',
    NO_SHOW_STUDENT: 'Học sinh vắng',
    DISPUTED: 'Đang khiếu nại',
  } satisfies Record<SessionStatus, string>,
  orderStatus: {
    PENDING: 'Chờ thanh toán',
    PAID: 'Đã thanh toán',
    CANCELLED: 'Đã hủy',
    REFUNDED: 'Đã hoàn tiền',
  } satisfies Record<OrderStatus, string>,
  disputeType: {
    NO_SHOW: 'Vắng mặt / buổi học không diễn ra',
    QUALITY: 'Chất lượng giảng dạy',
    PAYMENT: 'Thanh toán',
    BEHAVIOR: 'Hành vi không phù hợp',
    OTHER: 'Khác',
  } satisfies Record<DisputeType, string>,
  caseStatus: {
    OPEN: 'Đang xử lý',
    RESOLVED: 'Đã giải quyết',
    REJECTED: 'Không chấp nhận',
  } satisfies Record<CaseStatus, string>,
};
