/**
 * Đo chất lượng đề xuất bằng kết quả thật, để hiệu chỉnh trọng số WEIGHTS bằng số liệu thay vì cảm tính.
 * Hàm thuần: nhận các dòng đề xuất kèm kết quả, trả về tỉ lệ chuyển đổi và "độ tách" của từng tiêu chí.
 */
import { Criterion, WEIGHTS } from './scoring';

export interface SuggestionOutcome {
  version: string;
  rank: number;
  breakdown: Partial<Record<Criterion, number>>;
  invited: boolean;
  /** Đã đặt học thử */
  trialBooked: boolean;
  /** Buổi học thử đã có kết quả (học tiếp hoặc dừng) */
  trialDecided: boolean;
  /** Học tiếp sau buổi thử */
  continued: boolean;
}

/** Dưới ngưỡng này, chênh lệch giữa các nhóm chủ yếu là nhiễu — chưa nên chỉnh trọng số. */
export const MIN_DECIDED_TRIALS = 30;

const rate = (a: number, b: number) => (b ? a / b : null);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const diff = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);

function funnel(rows: SuggestionOutcome[]) {
  const invited = rows.filter((r) => r.invited).length;
  const trials = rows.filter((r) => r.trialBooked).length;
  const decided = rows.filter((r) => r.trialDecided);
  const continued = decided.filter((r) => r.continued).length;
  return {
    shown: rows.length, invited, trials, decided: decided.length, continued,
    inviteRate: rate(invited, rows.length), trialRate: rate(trials, rows.length), continueRate: rate(continued, decided.length),
  };
}

export function matchingMetrics(rows: SuggestionOutcome[]) {
  const versions = [...new Set(rows.map((r) => r.version))].sort();
  const buckets: [string, (rank: number) => boolean][] = [['Hạng 1', (r) => r === 1], ['Hạng 2', (r) => r === 2], ['Hạng 3', (r) => r === 3], ['Hạng 4–8', (r) => r >= 4]];
  const decided = rows.filter((r) => r.trialDecided);

  const criteria = (Object.keys(WEIGHTS) as Criterion[]).map((key) => {
    const val = (r: SuggestionOutcome) => r.breakdown[key];
    const pick = (xs: SuggestionOutcome[]) => xs.map(val).filter((v): v is number => typeof v === 'number');
    const invitedAvg = mean(pick(rows.filter((r) => r.invited)));
    const notInvitedAvg = mean(pick(rows.filter((r) => !r.invited)));
    const continuedAvg = mean(pick(decided.filter((r) => r.continued)));
    const stoppedAvg = mean(pick(decided.filter((r) => !r.continued)));
    return {
      key, weight: WEIGHTS[key],
      invitedAvg, notInvitedAvg, inviteLift: diff(invitedAvg, notInvitedAvg),
      continuedAvg, stoppedAvg, continueLift: diff(continuedAvg, stoppedAvg),
    };
  });

  return {
    total: funnel(rows),
    byVersion: versions.map((v) => ({ version: v, ...funnel(rows.filter((r) => r.version === v)) })),
    byRank: buckets.map(([label, test]) => ({ label, ...funnel(rows.filter((r) => test(r.rank))) })),
    criteria,
    decidedTrials: decided.length,
    enoughData: decided.length >= MIN_DECIDED_TRIALS,
    minDecidedTrials: MIN_DECIDED_TRIALS,
  };
}
