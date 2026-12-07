import { createHmac } from 'crypto';
import { payosSignatureString, verifyPayosWebhook } from './payos';

describe('PayOS signature', () => {
  it('sắp xếp key và bỏ giá trị null', () => {
    expect(payosSignatureString({ orderCode: 12, amount: 1000, desc: null, code: '00' })).toBe('amount=1000&code=00&desc=&orderCode=12');
  });

  it('xác thực chữ ký webhook đúng, từ chối chữ ký sai', () => {
    const data = { orderCode: 5, amount: 300000, description: 'LEARNLY 5', reference: 'FT123', code: '00' };
    const sig = createHmac('sha256', 'k').update(payosSignatureString(data)).digest('hex');
    expect(verifyPayosWebhook(data, sig, 'k')).toBe(true);
    expect(verifyPayosWebhook({ ...data, amount: 1 }, sig, 'k')).toBe(false);
    expect(verifyPayosWebhook(data, 'abc', 'k')).toBe(false);
  });
});
