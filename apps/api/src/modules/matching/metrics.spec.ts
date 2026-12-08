import { matchingMetrics, SuggestionOutcome } from './metrics';

const row = (over: Partial<SuggestionOutcome>): SuggestionOutcome => ({
  version: 'rules-v2', rank: 1, breakdown: { schedule: 1, budget: 1 }, invited: false, trialBooked: false, trialDecided: false, continued: false, ...over,
});

describe('matchingMetrics', () => {
  it('tính phễu mời → học thử → học tiếp theo phiên bản và theo hạng', () => {
    const m = matchingMetrics([
      row({ rank: 1, invited: true, trialBooked: true, trialDecided: true, continued: true }),
      row({ rank: 1, invited: true, trialBooked: true, trialDecided: true, continued: false }),
      row({ rank: 2, invited: true }),
      row({ rank: 5 }),
      row({ version: 'rules-v1', rank: 1 }),
    ]);
    expect(m.total).toMatchObject({ shown: 5, invited: 3, trials: 2, decided: 2, continued: 1, continueRate: 0.5 });
    expect(m.byVersion.map((v) => [v.version, v.shown])).toEqual([['rules-v1', 1], ['rules-v2', 4]]);
    expect(m.byRank.find((b) => b.label === 'Hạng 1')).toMatchObject({ shown: 3, invited: 2, trialRate: 2 / 3 });
    expect(m.byRank.find((b) => b.label === 'Hạng 4–8')).toMatchObject({ shown: 1, invited: 0 });
    expect(m.enoughData).toBe(false);
  });

  it('chỉ ra tiêu chí tách được người học tiếp với người dừng', () => {
    const m = matchingMetrics([
      row({ breakdown: { schedule: 1, budget: 0.5 }, invited: true, trialBooked: true, trialDecided: true, continued: true }),
      row({ breakdown: { schedule: 0.5, budget: 0.5 }, invited: true, trialBooked: true, trialDecided: true, continued: false }),
      row({ breakdown: { schedule: 0.5, budget: 1 } }),
    ]);
    const schedule = m.criteria.find((c) => c.key === 'schedule')!;
    const budget = m.criteria.find((c) => c.key === 'budget')!;
    expect(schedule.continueLift).toBeCloseTo(0.5); // lịch khớp hơn → học tiếp nhiều hơn
    expect(budget.continueLift).toBeCloseTo(0);
    expect(budget.inviteLift).toBeCloseTo(-0.5);
    expect(m.criteria.find((c) => c.key === 'proximity')!.continuedAvg).toBeNull(); // không có dữ liệu
  });
});
