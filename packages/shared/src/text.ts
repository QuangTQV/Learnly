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

/**
 * Che thông tin liên hệ trước khi gửi văn bản (VD nội dung CV) cho AI: số điện thoại, email, đường link, mạng xã hội.
 * Không cần hoàn hảo — đầu ra của AI vẫn được kiểm tra lại bằng detectContactInfo.
 */
export function redactContacts(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[đã ẩn]')
    .replace(/(https?:\/\/|www\.)\S+/gi, '[đã ẩn]')
    .replace(/\b(zalo|facebook|fb|skype|telegram|linkedin)\b\s*[:\-]?\s*\S*/gi, '[đã ẩn]')
    .replace(/(\+?84|0)[\s.\-]?\d{2,3}[\s.\-]?\d{3}[\s.\-]?\d{3,4}/g, '[đã ẩn]');
}

// ---------- Hiểu câu tìm kiếm tự nhiên ----------
// VD "toán lớp 11, yếu phần hình học không gian" → môn Toán, Lớp 11, còn lại "hinh hoc khong gian" để xếp hạng.

/** Cụm từ (đã bỏ dấu) → mã môn. Cụm dài đặt trước để khớp trước. */
const SUBJECT_PHRASES: [string, string][] = [
  ['khoa hoc tu nhien', 'khtn'], ['khtn', 'khtn'],
  ['tieng anh', 'tieng_anh'], ['anh van', 'tieng_anh'], ['ielts', 'tieng_anh'], ['toeic', 'tieng_anh'], ['toefl', 'tieng_anh'],
  ['tieng nhat', 'tieng_nhat'], ['jlpt', 'tieng_nhat'], ['tieng han', 'tieng_han'], ['topik', 'tieng_han'],
  ['tieng trung', 'tieng_trung'], ['hsk', 'tieng_trung'], ['tieng viet', 'tieng_viet'],
  ['ngu van', 'ngu_van'], ['van hoc', 'ngu_van'], ['tap lam van', 'ngu_van'],
  ['vat ly', 'vat_ly'], ['vat li', 'vat_ly'], ['hoa hoc', 'hoa_hoc'], ['sinh hoc', 'sinh_hoc'],
  ['lich su', 'lich_su'], ['dia ly', 'dia_ly'], ['dia li', 'dia_ly'],
  ['tin hoc', 'tin_hoc'], ['lap trinh', 'tin_hoc'], ['python', 'tin_hoc'], ['scratch', 'tin_hoc'],
  ['toan', 'toan'], ['dai so', 'toan'], ['giai tich', 'toan'],
];
/** Tên môn một chữ dễ trùng tên người ("Văn", "Hòa", "Anh") — chỉ tính khi đi sau "môn" hoặc câu có nhắc lớp. */
const SHORT_SUBJECTS: Record<string, string> = {
  van: 'ngu_van', ly: 'vat_ly', li: 'vat_ly', hoa: 'hoa_hoc', anh: 'tieng_anh', sinh: 'sinh_hoc', su: 'lich_su', dia: 'dia_ly', tin: 'tin_hoc',
};
/** Từ đệm không giúp tìm gia sư. */
const STOPWORDS = new Set(
  ('con em minh toi tui be chau nha nhe a ah ha oi can tim kiem muon gia su thay co giao vien hoc sinh day hoc mon lop '
    + 'yeu kem chua tot gioi kha mat goc phan bi bo ve va voi cho de la thi o tai tren duoc khong co the nao '
    + 'mot hai ba buoi tuan gio khoang tam ').trim().split(/\s+/),
);

/** 34 tỉnh/thành (sau sáp nhập 2025): mã → tên đã bỏ dấu và các cách gọi tắt phổ biến. */
const PROVINCE_ALIASES: [number, string[]][] = [
  [1, ['ha noi', 'hn']], [4, ['cao bang']], [8, ['tuyen quang']], [11, ['dien bien']], [12, ['lai chau']], [14, ['son la']],
  [15, ['lao cai']], [19, ['thai nguyen']], [20, ['lang son']], [22, ['quang ninh', 'ha long']], [24, ['bac ninh', 'bac giang']],
  [25, ['phu tho', 'viet tri']], [31, ['hai phong']], [33, ['hung yen']], [37, ['ninh binh']], [38, ['thanh hoa']], [40, ['nghe an', 'vinh']],
  [42, ['ha tinh']], [44, ['quang tri']], [46, ['hue', 'thua thien hue']], [48, ['da nang']], [51, ['quang ngai']], [52, ['gia lai', 'quy nhon']],
  [56, ['khanh hoa', 'nha trang']], [66, ['dak lak', 'dac lac', 'buon ma thuot']], [68, ['lam dong', 'da lat']], [75, ['dong nai', 'bien hoa']],
  [79, ['ho chi minh', 'tp hcm', 'tphcm', 'hcm', 'sai gon', 'sg']], [80, ['tay ninh']], [82, ['dong thap']], [86, ['vinh long']],
  [91, ['an giang']], [92, ['can tho']], [96, ['ca mau']],
];

/** Khoảng cách Levenshtein ≤ 1 (gõ thiếu/thừa/sai/đảo một ký tự). */
function within1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length && a[i + 1] === b[i] && a[i] === b[i + 1] && a.slice(i + 2) === b.slice(i + 2)) return true; // đảo chữ
  return a.slice(i + (a.length >= b.length ? 1 : 0)) === b.slice(i + (b.length >= a.length ? 1 : 0));
}

export interface ParsedTutorQuery {
  subjectId?: string;
  gradeLevelId?: string;
  mode?: 'ONLINE' | 'OFFLINE';
  provinceCode?: number;
  /** Học phí tối đa (đ/giờ), từ "dưới 200k", "khoảng 200 nghìn"… */
  maxRate?: number;
  tutorType?: 'TEACHER' | 'UNIVERSITY_STUDENT';
  /** Từ còn lại (đã bỏ dấu, bỏ từ đệm) */
  terms: string[];
  /** Cụm còn lại giữ nguyên thứ tự, cắt từ đệm ở hai đầu — VD "hinh hoc khong gian", dùng đo độ gần */
  phrase: string;
}

export function parseTutorQuery(input: string): ParsedTutorQuery {
  let s = ` ${normalizeVi(input)} `;
  const out: ParsedTutorQuery = { terms: [], phrase: '' };
  const take = (re: RegExp) => {
    const m = s.match(re);
    if (m) s = s.replace(re, ' ');
    return m;
  };

  // Lớp: "thi vào (lớp) 10" là đang học lớp 9; "thi đại học / tốt nghiệp" là lớp 12
  if (take(/ (on )?thi vao (lop )?10 /)) out.gradeLevelId = 'lop_9';
  else if (take(/ (on )?thi (dai hoc|tot nghiep|thpt( quoc gia)?) /)) out.gradeLevelId = 'lop_12';
  const g = take(/ (?:lop|khoi) (1[0-2]|[1-9]) /);
  if (g && !out.gradeLevelId) out.gradeLevelId = `lop_${g[1]}`;

  if (take(/ (online|truc tuyen|hoc qua mang) /)) out.mode = 'ONLINE';
  else if (take(/ (tai nha|offline|truc tiep) /)) out.mode = 'OFFLINE';

  // Học phí: "dưới 200k", "200k/giờ", "khoảng 250 nghìn", "300.000đ"
  const price = take(/ (?:(duoi|toi da|khong qua|max)|(khoang|tam|gia|hoc phi))? ?(\d{2,3})(?: ?(k|nghin|ngan)| ?000 ?d?)(?: ?(?:1 |mot )?(?:gio|h|buoi))? /);
  if (price) out.maxRate = Number(price[3]) * 1000 * (price[1] ? 1 : 1.2);

  if (take(/ (giao vien|thay giao|co giao) /)) out.tutorType = 'TEACHER';
  else if (take(/ (sinh vien|sv) /)) out.tutorType = 'UNIVERSITY_STUDENT';

  for (const [code, names] of PROVINCE_ALIASES) {
    const name = names.find((n) => s.includes(` ${n} `));
    if (name) { out.provinceCode = code; take(new RegExp(` (o |tai |khu vuc )?(tp |thanh pho |tinh )?${name} `)); break; }
  }

  for (const [phrase, id] of SUBJECT_PHRASES) {
    if (take(new RegExp(` ${phrase} `))) { out.subjectId ??= id; break; }
  }
  // Gõ sai một ký tự với tên môn dài ≥ 4 chữ cái: "toná", "tieng ang", "hoa hco"
  if (!out.subjectId) {
    const words = s.trim().split(' ');
    outer: for (const [phrase, id] of SUBJECT_PHRASES) {
      const pw = phrase.split(' ');
      if (pw.join('').length < 4) continue;
      for (let i = 0; i + pw.length <= words.length; i++) {
        const cand = words.slice(i, i + pw.length);
        // Chỉ một chữ được sai; chữ gõ sai dài ≥ 3 (cụm nhiều chữ) hoặc ≥ 4 (môn một chữ) và không phải một từ có nghĩa khác
        // (VD "Nguyễn Văn Hòa": "hoa" là từ thật, không sửa thành "văn học")
        const diff = cand.map((w, j) => w !== pw[j]);
        const k = diff.indexOf(true);
        if (k >= 0 && diff.filter(Boolean).length === 1 && cand[k].length >= (pw.length > 1 ? 3 : 4)
          && !SHORT_SUBJECTS[cand[k]] && !STOPWORDS.has(cand[k]) && within1(cand[k], pw[k])) {
          out.subjectId = id;
          s = ` ${[...words.slice(0, i), ...words.slice(i + pw.length)].join(' ')} `;
          break outer;
        }
      }
    }
  }
  if (!out.subjectId) {
    const viaMon = s.match(/ mon (\w+) /);
    const word = viaMon?.[1] && SHORT_SUBJECTS[viaMon[1]] ? viaMon[1]
      : out.gradeLevelId ? s.trim().split(' ').find((w) => SHORT_SUBJECTS[w]) : undefined;
    if (word) { out.subjectId = SHORT_SUBJECTS[word]; s = s.replace(new RegExp(` ${word} `), ' '); }
  }

  const words = s.trim().split(' ').filter(Boolean);
  const keep = (w: string) => w.length > 1 && !STOPWORDS.has(w);
  out.terms = words.filter(keep).slice(0, 8);
  const first = words.findIndex(keep);
  const last = words.length - 1 - [...words].reverse().findIndex(keep);
  out.phrase = first < 0 ? '' : words.slice(first, last + 1).slice(0, 12).join(' ');
  return out;
}
