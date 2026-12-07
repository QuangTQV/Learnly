import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeVi, normalizePhoneVN, detectContactInfo, calcConnectionFee,
  fromVnLocal, toVnParts, countFittingSessions,
} from './index';

test('normalizeVi bỏ dấu và chuẩn hóa', () => {
  assert.equal(normalizeVi('  Toán   Lớp 9 – Đà Nẵng '), 'toan lop 9 da nang');
});

test('normalizePhoneVN', () => {
  assert.equal(normalizePhoneVN('0912 345 678'), '+84912345678');
  assert.equal(normalizePhoneVN('+84 912.345.678'), '+84912345678');
  assert.equal(normalizePhoneVN('0212345678'), null);
  assert.equal(normalizePhoneVN('12345'), null);
});

test('detectContactInfo', () => {
  assert.ok(detectContactInfo('gọi mình 0912 345 678 nhé'));
  assert.ok(detectContactInfo('không chín một hai ba bốn năm sáu bảy tám'));
  assert.ok(detectContactInfo('add zalo.me/abc'));
  assert.ok(detectContactInfo('mail: a.b@gmail.com'));
  assert.ok(!detectContactInfo('Con học lớp 9, ba năm nay mất gốc, học phí 300.000 một buổi, tối thứ hai và thứ sáu'));
});

test('calcConnectionFee có sàn và trần', () => {
  // 200k/h × 1.5h × 2 buổi × 4 tuần = 2.4tr → 25% = 600k
  assert.deepEqual(calcConnectionFee({ hourlyRate: 200_000, sessionMinutes: 90, sessionsPerWeek: 2 }), { amount: 600_000, monthlyTuition: 2_400_000 });
  assert.equal(calcConnectionFee({ hourlyRate: 50_000, sessionMinutes: 60, sessionsPerWeek: 1 }).amount, 100_000);
  assert.equal(calcConnectionFee({ hourlyRate: 1_000_000, sessionMinutes: 120, sessionsPerWeek: 5 }).amount, 1_500_000);
});

test('giờ VN', () => {
  const d = fromVnLocal('2026-12-07', 19 * 60);
  assert.equal(d.toISOString(), '2026-12-07T12:00:00.000Z');
  assert.deepEqual(toVnParts(d).minuteOfDay, 19 * 60);
  assert.equal(toVnParts(d).dayOfWeek, 1);
});

test('countFittingSessions', () => {
  const tutor = [{ dayOfWeek: 2, startMinute: 1080, endMinute: 1260 }, { dayOfWeek: 4, startMinute: 1140, endMinute: 1200 }];
  const want = [{ dayOfWeek: 2, startMinute: 1140, endMinute: 1260 }, { dayOfWeek: 4, startMinute: 1080, endMinute: 1260 }];
  assert.equal(countFittingSessions(tutor, want, 90), 1);
  assert.equal(countFittingSessions(tutor, want, 60), 2);
});
