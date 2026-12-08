import { Tx } from '../../common/prisma.service';

/**
 * Tính lại số liệu tổng hợp của gia sư từ dữ liệu gốc (luôn nhất quán, không cộng dồn sai).
 * Số buổi đã dạy và số lớp đang dạy hiển thị công khai chỉ tính lớp kết nối qua Learnly (lớp tự mời không kiểm chứng được);
 * số lần hủy muộn thì tính mọi lớp.
 */
export async function recomputeTutorStats(tx: Tx, tutorId: string) {
  const [completed, active, lateCancels, rating] = await Promise.all([
    tx.lessonSession.count({ where: { tutorId, status: 'COMPLETED', engagement: { origin: 'MARKETPLACE' } } }),
    tx.engagement.count({ where: { tutorId, status: 'ACTIVE', origin: 'MARKETPLACE' } }),
    tx.lessonSession.count({ where: { tutorId, isLateCancel: true, cancelledById: tutorId } }),
    tx.review.aggregate({ where: { tutorId, status: 'PUBLISHED' }, _avg: { rating: true }, _count: true }),
  ]);
  await tx.tutorProfile.update({
    where: { userId: tutorId },
    data: {
      completedSessions: completed,
      activeEngagements: active,
      lateCancelCount: lateCancels,
      ratingAvg: rating._avg.rating ?? 0,
      ratingCount: rating._count,
    },
  });
}
