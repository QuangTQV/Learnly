import { spawn } from 'child_process';
import { pathToFileURL } from 'url';
import { badRequest } from '../../common/errors';

/**
 * Đọc chữ trong PDF ở một tiến trình Node riêng: unpdf chỉ có dạng ESM, và PDF lỗi/độc hại
 * (treo, ngốn bộ nhớ) chỉ làm hỏng tiến trình con, không ảnh hưởng API. Giới hạn 20 giây, 256 MB.
 */
function pdfText(buf: Buffer): Promise<string> {
  const lib = pathToFileURL(require.resolve('unpdf')).href;
  const script = `
    const { extractText, getDocumentProxy } = await import(${JSON.stringify(lib)});
    const chunks = []; for await (const c of process.stdin) chunks.push(c);
    const pdf = await getDocumentProxy(new Uint8Array(Buffer.concat(chunks)));
    const { text } = await extractText(pdf, { mergePages: true });
    process.stdout.write(JSON.stringify(text));`;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--max-old-space-size=256', '--input-type=module', '-e', script], { stdio: ['pipe', 'pipe', 'ignore'] });
    const out: Buffer[] = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
    child.stdout.on('data', (c: Buffer) => out.push(c));
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`pdf exit ${code}`));
      try { resolve(JSON.parse(Buffer.concat(out).toString('utf8')) as string); } catch (e) { reject(e as Error); }
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(buf);
  });
}

/** Định dạng CV nhận được và giới hạn kích thước. */
export const CV_MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const CV_ACCEPT = ['application/pdf', DOCX, ...IMAGE_TYPES];

export type CvContent =
  | { kind: 'text'; text: string }
  | { kind: 'image'; mediaType: (typeof IMAGE_TYPES)[number]; base64: string };

/** Nhận diện theo nội dung file (magic bytes), không tin vào tên file/mimetype trình duyệt gửi lên. */
function sniff(buf: Buffer): string | null {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf.includes(Buffer.from('word/'))) return DOCX;
  return null;
}

/** Lấy nội dung CV: PDF/Word → văn bản; ảnh → gửi thẳng cho model đọc. PDF scan (không có chữ) → yêu cầu gửi ảnh. */
export async function extractCv(buf: Buffer): Promise<CvContent> {
  if (buf.length > CV_MAX_BYTES) throw badRequest('File CV tối đa 8 MB');
  const type = sniff(buf);
  if (!type) throw badRequest('Chỉ nhận CV dạng PDF, Word (.docx) hoặc ảnh JPG/PNG');
  if ((IMAGE_TYPES as readonly string[]).includes(type)) return { kind: 'image', mediaType: type as (typeof IMAGE_TYPES)[number], base64: buf.toString('base64') };
  let text = '';
  try {
    if (type === 'application/pdf') {
      text = await pdfText(buf);
    } else {
      const mammoth = await import('mammoth');
      text = (await mammoth.extractRawText({ buffer: buf })).value;
    }
  } catch {
    throw badRequest('Không đọc được file CV. Thử lưu lại thành PDF hoặc chụp ảnh CV rồi tải lên.');
  }
  text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 80) throw badRequest('File không có chữ đọc được (có thể là bản scan). Hãy chụp ảnh CV rồi tải lên.');
  return { kind: 'text', text: text.slice(0, 15_000) };
}
