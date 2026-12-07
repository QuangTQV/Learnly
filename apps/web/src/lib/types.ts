import type { WeeklySlot } from '@learnly/shared';

export interface Me {
  id: string;
  phone: string;
  email: string | null;
  fullName: string;
  avatarUrl: string | null;
  roles: ('PARENT' | 'TUTOR' | 'STUDENT' | 'ADMIN')[];
  phoneVerified: boolean;
  tutor: { status: string; slug: string } | null;
}

export interface Catalog {
  subjects: { id: string; name: string; category: string }[];
  grades: { id: string; name: string; stage: string }[];
  goals: { id: string; name: string }[];
  provinces: { code: number; name: string }[];
}

export interface TutorCardData {
  id: string;
  slug: string;
  fullName: string;
  avatarUrl: string | null;
  headline: string;
  tutorType: string;
  educationSummary: string;
  yearsExperience: number;
  hourlyRate: number;
  ratingAvg: number;
  ratingCount: number;
  completedSessions: number;
  verifiedBadges: string[];
  teachesOnline: boolean;
  teachesOffline: boolean;
  provinceName: string | null;
  subjects: string[];
}

export interface RequestView {
  id: string;
  status: string;
  createdAt: string;
  expiresAt: string;
  isDirect: boolean;
  subjectId: string;
  subjectName: string;
  gradeLevelId: string;
  gradeName: string;
  goals: string[];
  description: string;
  mode: 'ONLINE' | 'OFFLINE' | 'EITHER';
  provinceName: string | null;
  wardName: string | null;
  budgetMin: number;
  budgetMax: number;
  sessionsPerWeek: number;
  sessionMinutes: number;
  preferredSlots: WeeklySlot[];
}

export interface Session {
  id: string;
  isTrial: boolean;
  startsAt: string;
  endsAt: string;
  status: string;
  cancelReason: string | null;
  isLateCancel: boolean;
  tutorSummary: string | null;
  topicsCovered: string[];
  homework: string | null;
  completedAt: string | null;
  parentConfirmedAt: string | null;
  autoConfirmedAt: string | null;
}

export interface Order {
  id: string;
  orderCode: number;
  amount: number;
  description: string;
  status: string;
  dueAt: string;
  paidAt: string | null;
  createdAt: string;
  engagementId: string | null;
  refundReason: string | null;
}
