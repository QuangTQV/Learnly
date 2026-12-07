/** Bỏ dấu tiếng Việt và chuẩn hóa để tìm kiếm: "Toán Lớp 9" → "toan lop 9". */
export function normalizeVi(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugify(input: string): string {
  return normalizeVi(input).replace(/\s/g, '-');
}

/**
 * Chuẩn hóa SĐT Việt Nam về dạng E.164 (+84xxxxxxxxx).
 * Trả về null nếu không hợp lệ (di động: đầu số 3, 5, 7, 8, 9 sau mã quốc gia).
 */
export function normalizePhoneVN(input: string): string | null {
  const digits = input.replace(/[\s.\-()]/g, '');
  let national: string;
  if (/^\+84\d{9}$/.test(digits)) national = digits.slice(3);
  else if (/^84\d{9}$/.test(digits)) national = digits.slice(2);
  else if (/^0\d{9}$/.test(digits)) national = digits.slice(1);
  else return null;
  if (!/^[35789]\d{8}$/.test(national)) return null;
  return `+84${national}`;
}

/** Hiển thị SĐT dạng 0912 345 678. */
export function formatPhoneVN(e164: string): string {
  const n = '0' + e164.replace(/^\+84/, '');
  return `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}`;
}

export function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(amount) + 'đ';
}

const NUMBER_WORDS: Record<string, string> = {
  khong: '0', mot: '1', hai: '2', ba: '3', bon: '4', tu: '4',
  nam: '5', lam: '5', sau: '6', bay: '7', tam: '8', chin: '9',
};

/** Ghép các từ số liên tiếp ("không chín một hai ...") thành chuỗi chữ số. */
function spelledDigitRuns(text: string): string[] {
  const runs: string[] = [];
  let current = '';
  for (const token of normalizeVi(text).split(' ')) {
    const digit = /^\d+$/.test(token) ? token : NUMBER_WORDS[token];
    if (digit !== undefined) current += digit;
    else {
      if (current) runs.push(current);
      current = '';
    }
  }
  if (current) runs.push(current);
  return runs;
}

/**
 * Phát hiện thông tin liên hệ trong tin nhắn (dùng trước khi đặt học thử).
 * Chỉ để cảnh báo, không chặn: chặn cứng gây khó chịu và dễ lách.
 */
export function detectContactInfo(text: string): boolean {
  const compact = text.replace(/[\s.\-_()]/g, '');
  return (
    /(\+?84|0)[35789]\d{8}/.test(compact) ||
    spelledDigitRuns(text).some((run) => /^0?[35789]\d{8}$/.test(run)) ||
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text) ||
    /zalo\.me|fb\.com|facebook\.com|m\.me\//i.test(text)
  );
}
