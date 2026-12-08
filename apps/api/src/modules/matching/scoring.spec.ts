import { rankWithDiversity, RequestForMatching, scoreTutor, TutorForMatching } from './scoring';

const evening = (dow: number) => ({ dayOfWeek: dow, startMinute: 18 * 60, endMinute: 21 * 60 });

const req: RequestForMatching = {
  subjectId: 'toan', gradeLevelId: 'lop_9', goalTagIds: ['on_thi_vao_10'], mode: 'OFFLINE', wardCode: 4,
  budgetMin: 150_000, budgetMax: 250_000, sessionsPerWeek: 2, sessionMinutes: 90,
  preferredSlots: [evening(2), evening(4)], tutorGenderPref: null,
};

const tutor = (over: Partial<TutorForMatching> = {}): TutorForMatching => ({
  id: 't1', hourlyRate: 200_000, yearsExperience: 3, teachesOnline: true, teachesOffline: true, servesWard: true,
  gradeLevelIds: ['lop_8', 'lop_9'], goalTagIds: ['on_thi_vao_10'], availability: [evening(2), evening(4)],
  ratingAvg: 4.8, ratingCount: 12, completedSessions: 80, verifiedBadges: ['IDENTITY', 'DEGREE'],
  lateCancelCount: 0, responseRate: 0.9, gender: 'FEMALE', ...over,
});

describe('scoreTutor', () => {
  it('gia sư phù hợp hoàn toàn đạt điểm cao và có lý do rõ ràng', () => {
    const r = scoreTutor(req, tutor(), new Map([['on_thi_vao_10', 'Ôn thi vào lớp 10']]));
    expect(r.eligible).toBe(true);
    expect(r.score).toBeGreaterThan(0.85);
    expect(r.reasons).toContain('Lịch rảnh khớp đủ 2 buổi/tuần bạn cần');
    expect(r.reasons.join(' ')).toContain('ôn thi vào lớp 10');
  });

  it('loại gia sư không dạy đúng cấp lớp', () => {
    expect(scoreTutor(req, tutor({ gradeLevelIds: ['lop_10'] })).rejectReason).toBe('grade');
  });

  it('học tại nhà: loại gia sư không nhận dạy ở phường đó', () => {
    expect(scoreTutor(req, tutor({ servesWard: false })).rejectReason).toBe('mode');
    expect(scoreTutor({ ...req, mode: 'EITHER' }, tutor({ servesWard: false })).eligible).toBe(true);
  });

  it('loại gia sư vượt ngân sách quá 20%, chấm thấp hơn nếu vượt ít', () => {
    expect(scoreTutor(req, tutor({ hourlyRate: 310_000 })).rejectReason).toBe('budget');
    const slightly = scoreTutor(req, tutor({ hourlyRate: 275_000 }));
    expect(slightly.eligible).toBe(true);
    expect(slightly.breakdown.budget).toBeCloseTo(0.5);
  });

  it('loại gia sư không có buổi nào khớp lịch; khớp một phần thì điểm lịch giảm', () => {
    expect(scoreTutor(req, tutor({ availability: [evening(6)] })).rejectReason).toBe('schedule');
    expect(scoreTutor(req, tutor({ availability: [evening(2)] })).breakdown.schedule).toBe(0.5);
  });

  it('khung giờ giao nhau ngắn hơn thời lượng buổi học thì không tính', () => {
    const t = tutor({ availability: [{ dayOfWeek: 2, startMinute: 20 * 60, endMinute: 22 * 60 }] });
    expect(scoreTutor(req, t).rejectReason).toBe('schedule');
  });

  it('tôn trọng yêu cầu giới tính gia sư', () => {
    expect(scoreTutor({ ...req, tutorGenderPref: 'MALE' }, tutor()).rejectReason).toBe('gender');
  });

  it('1 đánh giá 5★ không vượt gia sư có nhiều đánh giá 4.8★ (Bayes)', () => {
    const one = scoreTutor(req, tutor({ ratingAvg: 5, ratingCount: 1, completedSessions: 2 }));
    const many = scoreTutor(req, tutor());
    expect(many.breakdown.reputation).toBeGreaterThan(one.breakdown.reputation);
  });

  it('học tại nhà: gia sư cùng tỉnh chưa đăng ký phường vẫn được đề xuất nhưng xếp sau người nhận đúng phường', () => {
    const atWard = scoreTutor(req, tutor());
    const nearby = scoreTutor(req, tutor({ servesWard: false, servesProvince: true }));
    expect(nearby.eligible).toBe(true);
    expect(nearby.breakdown.proximity).toBeCloseTo(0.35);
    expect(atWard.score).toBeGreaterThan(nearby.score);
    expect(nearby.reasons.join(' ')).toContain('cùng tỉnh/thành');
    // Khác tỉnh và không dạy online → loại
    expect(scoreTutor(req, tutor({ servesWard: false, servesProvince: false })).rejectReason).toBe('mode');
    // Không dạy tại nhà thì cùng tỉnh cũng không tính
    expect(scoreTutor(req, tutor({ servesWard: false, servesProvince: true, teachesOffline: false })).rejectReason).toBe('mode');
  });

  it('nhận cả hai hình thức: gia sư dạy online được điểm khoảng cách cao hơn người chỉ cùng tỉnh', () => {
    const either = { ...req, mode: 'EITHER' as const };
    const onlineOnly = scoreTutor(either, tutor({ servesWard: false, teachesOffline: false }));
    const nearbyOffline = scoreTutor(either, tutor({ servesWard: false, servesProvince: true, teachesOnline: false }));
    expect(onlineOnly.breakdown.proximity).toBeCloseTo(0.6);
    expect(nearbyOffline.breakdown.proximity).toBeCloseTo(0.35);
  });

  it('gia sư đang ngập lời mời chưa trả lời bị giảm hạng có giới hạn', () => {
    const free = scoreTutor(req, tutor());
    const busy = scoreTutor(req, tutor({ pendingInvites: 3 }));
    const flooded = scoreTutor(req, tutor({ pendingInvites: 50 }));
    expect(busy.loadFactor).toBeCloseTo(0.9);
    expect(flooded.loadFactor).toBeCloseTo(0.8); // tối đa giảm 20%
    expect(free.score).toBeGreaterThan(busy.score);
    expect(busy.score).toBeGreaterThan(flooded.score);
  });

  it('gia sư đã kín lịch (lịch rảnh đã trừ lớp đang dạy) không còn được coi là khớp lịch', () => {
    // MatchingService truyền lịch rảnh đã trừ lớp cố định (subtractBusy); ở đây mô phỏng T3 đã kín
    const t = tutor({ availability: [{ dayOfWeek: 2, startMinute: 18 * 60, endMinute: 18 * 60 + 30 }, evening(4)] });
    const r = scoreTutor(req, t);
    expect(r.breakdown.schedule).toBe(0.5);
    expect(r.reasons).toContain('Lịch rảnh khớp 1/2 buổi/tuần bạn cần');
  });
});

describe('rankWithDiversity', () => {
  it('dành chỗ cho gia sư mới có điểm tốt', () => {
    const veterans = Array.from({ length: 10 }, (_, i) => scoreTutor(req, tutor({ id: `v${i}`, ratingAvg: 4.9 - i * 0.01 })));
    const newbie = scoreTutor(req, tutor({ id: 'new', ratingAvg: 0, ratingCount: 0, completedSessions: 0 }));
    const ranked = rankWithDiversity([...veterans, newbie], 8, 2);
    expect(ranked).toHaveLength(8);
    expect(ranked.map((r) => r.tutorId)).toContain('new');
  });

  it('không chèn gia sư mới có điểm thấp', () => {
    const veterans = Array.from({ length: 10 }, (_, i) => scoreTutor(req, tutor({ id: `v${i}` })));
    const weakNew = scoreTutor(req, tutor({
      id: 'weak', ratingCount: 0, ratingAvg: 0, completedSessions: 0, availability: [evening(2)],
      hourlyRate: 290_000, yearsExperience: 0, goalTagIds: [], verifiedBadges: [], responseRate: 0.1,
    }));
    expect(rankWithDiversity([...veterans, weakNew], 8).map((r) => r.tutorId)).not.toContain('weak');
  });
});
