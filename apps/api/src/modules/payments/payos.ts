import { createHmac, timingSafeEqual } from 'crypto';

/**
 * PayOS (payos.vn) — cổng thanh toán QR/chuyển khoản phổ biến tại VN.
 * Cần PAYOS_CLIENT_ID, PAYOS_API_KEY, PAYOS_CHECKSUM_KEY.
 */
const BASE = 'https://api-merchant.payos.vn';

function hmac(data: string, key: string) {
  return createHmac('sha256', key).update(data).digest('hex');
}

/** Chuỗi ký: sắp xếp key theo alphabet, nối key=value bằng & (null/undefined → rỗng). */
export function payosSignatureString(data: Record<string, unknown>) {
  return Object.keys(data)
    .sort()
    .map((k) => {
      const v = data[k];
      const s = v === null || v === undefined || v === 'null' || v === 'undefined' ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      return `${k}=${s}`;
    })
    .join('&');
}

export function verifyPayosWebhook(data: Record<string, unknown>, signature: string, checksumKey: string) {
  const expected = Buffer.from(hmac(payosSignatureString(data), checksumKey));
  const got = Buffer.from(String(signature ?? ''));
  return expected.length === got.length && timingSafeEqual(expected, got);
}

export async function createPayosLink(input: {
  orderCode: number; amount: number; description: string; returnUrl: string; cancelUrl: string; expiredAt?: number;
}) {
  const key = process.env.PAYOS_CHECKSUM_KEY!;
  const signature = hmac(payosSignatureString({
    amount: input.amount, cancelUrl: input.cancelUrl, description: input.description,
    orderCode: input.orderCode, returnUrl: input.returnUrl,
  }), key);
  const res = await fetch(`${BASE}/v2/payment-requests`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-client-id': process.env.PAYOS_CLIENT_ID!,
      'x-api-key': process.env.PAYOS_API_KEY!,
    },
    body: JSON.stringify({ ...input, signature }),
  });
  const body = (await res.json()) as { code: string; desc: string; data?: { checkoutUrl: string; paymentLinkId: string } };
  if (body.code !== '00' || !body.data) throw new Error(`PayOS lỗi: ${body.code} ${body.desc}`);
  return body.data;
}
