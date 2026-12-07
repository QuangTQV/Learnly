/**
 * Phí kết nối: gia sư trả một lần khi lớp được xác nhận sau buổi học thử thành công.
 * Mặc định 25% học phí 4 tuần đầu (trung tâm truyền thống thường thu 30–45%),
 * có mức sàn và mức trần để công bằng với lớp rất rẻ hoặc rất đắt.
 */
export const CONNECTION_FEE = {
  rate: 0.25,
  weeks: 4,
  min: 100_000,
  max: 1_500_000,
  /** Gia sư có 72h để thanh toán sau khi lớp được xác nhận. */
  dueHours: 72,
  /** Hoàn phí nếu lớp kết thúc trong N ngày đầu không do lỗi gia sư. */
  refundWindowDays: 14,
} as const;

export function calcConnectionFee(input: {
  hourlyRate: number;
  sessionMinutes: number;
  sessionsPerWeek: number;
}): { amount: number; monthlyTuition: number } {
  const monthlyTuition = Math.round(
    (input.hourlyRate * input.sessionMinutes * input.sessionsPerWeek * CONNECTION_FEE.weeks) / 60,
  );
  const raw = monthlyTuition * CONNECTION_FEE.rate;
  const clamped = Math.min(CONNECTION_FEE.max, Math.max(CONNECTION_FEE.min, raw));
  // Làm tròn tới 1.000đ cho dễ chuyển khoản
  return { amount: Math.round(clamped / 1000) * 1000, monthlyTuition };
}
