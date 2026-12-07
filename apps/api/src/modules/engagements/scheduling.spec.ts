import { generateOccurrences } from './scheduling';

describe('generateOccurrences', () => {
  it('sinh đúng buổi theo thứ và giờ VN', () => {
    // 2026-12-07 là Thứ 2
    const out = generateOccurrences(
      [{ dayOfWeek: 2, startMinute: 19 * 60, durationMinutes: 90, effectiveFrom: '2026-12-07', effectiveTo: null },
       { dayOfWeek: 5, startMinute: 18 * 60, durationMinutes: 90, effectiveFrom: '2026-12-07', effectiveTo: null }],
      '2026-12-07', '2026-12-20',
    );
    expect(out.map((o) => o.startsAt.toISOString())).toEqual([
      '2026-12-08T12:00:00.000Z', '2026-12-11T11:00:00.000Z', '2026-12-15T12:00:00.000Z', '2026-12-18T11:00:00.000Z',
    ]);
    expect(out[0].endsAt.toISOString()).toBe('2026-12-08T13:30:00.000Z');
  });

  it('tôn trọng ngày hiệu lực', () => {
    const out = generateOccurrences(
      [{ dayOfWeek: 2, startMinute: 600, durationMinutes: 60, effectiveFrom: '2026-12-10', effectiveTo: '2026-12-16' }],
      '2026-12-01', '2026-12-31',
    );
    expect(out).toHaveLength(1);
  });
});
