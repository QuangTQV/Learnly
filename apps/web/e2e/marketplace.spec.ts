/**
 * Kiểm thử giao diện trên trình duyệt thật, dữ liệu thật (API + Postgres tạm, không mock):
 * gia sư đăng ký → hoàn thiện hồ sơ → admin xác minh & duyệt → hồ sơ xuất hiện ở tìm kiếm, trang SEO, sitemap
 * → phụ huynh đăng ký → tạo hồ sơ học sinh → đăng nhu cầu → thấy gia sư được đề xuất.
 */
import { expect, Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const HEADLINE = 'Gia sư Toán THCS – ôn thi vào 10, giúp mất gốc lấy lại căn bản';
const suffix = String(Date.now()).slice(-7);
const TUTOR_PHONE = `091${suffix}`;
const PARENT_PHONE = `098${suffix}`;
const PASSWORD = 'MatKhau@123';
let tutorSlug = '';
let classUrl = '';

test.describe.configure({ mode: 'serial' });

/** OTP môi trường dev được in ra log API (OTP_PROVIDER=console). */
async function otpFor(phone: string) {
  const e164 = '+84' + phone.slice(1);
  for (let i = 0; i < 40; i++) {
    const log = readFileSync(process.env.E2E_API_LOG!, 'utf8');
    const matches = [...log.matchAll(new RegExp(`\\[DEV SMS\\] \\${e164}: .*? la (\\d{6})`, 'g'))];
    if (matches.length) return matches[matches.length - 1][1];
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Không thấy OTP cho ${phone}`);
}

async function registerAndVerify(page: Page, role: 'Phụ huynh' | 'Gia sư', fullName: string, phone: string) {
  await page.goto('/dang-ky');
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^${role}`) })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Họ và tên').fill(fullName);
  await page.getByLabel('Số điện thoại').fill(phone);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Tạo tài khoản' }).click();
  await page.waitForURL(/\/xac-minh/);
  await page.getByPlaceholder('••••••').fill(await otpFor(phone));
  await page.getByRole('button', { name: 'Xác minh' }).click();
}

async function api(page: Page, method: 'post' | 'put' | 'patch', path: string, data?: unknown) {
  const res = await page.request[method](`/api${path}`, { data });
  expect(res.ok(), `${method.toUpperCase()} ${path}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.json();
}

async function upload(page: Page, purpose: string, name: string) {
  const res = await page.request.post(`/api/files?purpose=${purpose}`, { multipart: { file: { name, mimeType: 'image/png', buffer: PNG } } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()).id as string;
}

test('gia sư đăng ký qua giao diện, hoàn thiện hồ sơ và gửi duyệt', async ({ page }) => {
  await registerAndVerify(page, 'Gia sư', 'Nguyễn Thị Lan', TUTOR_PHONE);
  await page.waitForURL(/\/gia-su-panel/);

  // Hồ sơ chi tiết điền qua API cùng phiên đăng nhập của trình duyệt (form hồ sơ đã có test API riêng)
  await api(page, 'patch', '/auth/me', { avatarFileId: await upload(page, 'AVATAR', 'a.png') });
  await api(page, 'put', '/tutor/me', {
    headline: HEADLINE,
    bio: 'Sinh viên năm 3 ĐH Sư phạm Hà Nội, 3 năm kèm Toán lớp 8–9, giúp nhiều bạn mất gốc lấy lại căn bản và đỗ vào lớp 10 công lập.',
    tutorType: 'UNIVERSITY_STUDENT', educationSummary: 'SV năm 3 ĐH Sư phạm Hà Nội – Sư phạm Toán',
    yearsExperience: 3, teachesOnline: true, teachesOffline: true, hourlyRate: 200_000, provinceCode: 1, isAcceptingStudents: true,
  });
  await api(page, 'put', '/tutor/me/subjects', { items: [{ subjectId: 'toan', gradeLevelIds: ['lop_8', 'lop_9'] }], goalTagIds: ['on_thi_vao_10', 'mat_goc'] });
  await api(page, 'put', '/tutor/me/availability', { slots: [2, 4, 6].map((d) => ({ dayOfWeek: d, startMinute: 1080, endMinute: 1260 })) });
  await api(page, 'put', '/tutor/me/areas', { wardCodes: [4, 8] });
  await api(page, 'post', '/tutor/me/credentials', { type: 'IDENTITY', title: 'CCCD', fileIds: [await upload(page, 'CREDENTIAL', 'cccd.png')] });
  await api(page, 'post', '/tutor/me/credentials', { type: 'STUDENT_CARD', title: 'Thẻ sinh viên ĐHSP HN', issuer: 'ĐHSP Hà Nội', fileIds: [await upload(page, 'CREDENTIAL', 'the.png')] });
  const submitted = await api(page, 'post', '/tutor/me/submit');
  tutorSlug = submitted.slug;

  await page.goto('/gia-su-panel');
  await expect(page.getByText('Đang chờ duyệt').first()).toBeVisible();
});

test('admin xác minh giấy tờ và duyệt hồ sơ trên giao diện', async ({ page }) => {
  await page.goto('/dang-nhap');
  await page.getByLabel('Số điện thoại').fill('0900000001');
  await page.getByLabel('Mật khẩu').fill('Admin@12345');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await page.waitForURL(/\/admin$/);

  await page.goto('/admin/gia-su');
  await page.getByText('Nguyễn Thị Lan').first().click();
  await page.waitForURL(/\/admin\/gia-su\/[0-9a-f-]+/);
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Xác minh', exact: true }).first().click();
    await expect(page.getByText('Đã xác minh')).toHaveCount(i + 1);
  }
  await page.getByRole('button', { name: 'Duyệt hồ sơ' }).click();
  await expect(page.getByRole('link', { name: /Hồ sơ công khai/ })).toBeVisible();
});

test('hồ sơ đã duyệt xuất hiện ở tìm kiếm, trang hồ sơ, trang SEO và sitemap', async ({ page, request }) => {
  await page.goto('/gia-su?subjectId=toan');
  await expect(page.getByText(HEADLINE)).toBeVisible();

  await page.goto(`/gia-su/${tutorSlug}`);
  await expect(page.getByText(HEADLINE).first()).toBeVisible();
  await expect(page).toHaveTitle(/Gia sư Toán/);

  await page.goto('/tim-gia-su/toan/ha-noi');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gia sư Toán tại Hà Nội');
  await expect(page.getByText(HEADLINE)).toBeVisible();
  expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toContain('/tim-gia-su/toan/ha-noi');

  // Tỉnh chưa có gia sư: vẫn hiển thị hướng dẫn đăng nhu cầu nhưng không cho index (tránh trang mỏng)
  await page.goto('/tim-gia-su/toan/lao-cai');
  await expect(page.getByRole('link', { name: 'Đăng nhu cầu miễn phí' })).toBeVisible();
  expect(await page.locator('meta[name="robots"]').getAttribute('content')).toContain('noindex');
  expect((await request.get('/tim-gia-su/khong-ton-tai')).status()).toBe(404);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain(`/gia-su/${tutorSlug}`);
  expect(sitemap).toContain('/tim-gia-su/toan/ha-noi');
  expect(sitemap).not.toContain('/tim-gia-su/toan/lao-cai');
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /admin');
});

test('phụ huynh đăng nhu cầu, mời gia sư, gia sư nhận lời, đặt học thử và hai bên thấy liên hệ', async ({ page, browser }) => {
  await registerAndVerify(page, 'Phụ huynh', 'Trần Văn Minh', PARENT_PHONE);
  await page.waitForURL(/\/phu-huynh/);

  await page.goto('/phu-huynh/dang-yeu-cau?subjectId=toan');
  // Form rút gọn: tên con, môn/lớp, nơi học, ngày + buổi, học phí — không cần tạo hồ sơ học sinh riêng
  await page.getByLabel('Tên con').fill('Trần Minh Anh');
  await page.getByLabel('Lớp', { exact: true }).selectOption({ label: 'Lớp 9' });
  await page.getByRole('button', { name: 'Online', exact: true }).click();
  for (const d of ['T2', 'T3', 'T4', 'T5', 'T6']) await page.getByRole('button', { name: d, exact: true }).click();
  await expect(page.getByRole('button', { name: /^Tối/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Xem gia sư phù hợp' }).click();

  await page.waitForURL(/\/phu-huynh\/yeu-cau\/[0-9a-f-]+/);
  await expect(page.getByText('Đã đăng yêu cầu!')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Gia sư phù hợp nhất/ })).toBeVisible();
  await expect(page.getByText(HEADLINE)).toBeVisible();

  // Mời gia sư được đề xuất
  await page.locator('.card', { hasText: HEADLINE }).getByRole('button', { name: 'Mời dạy' }).click();
  await page.getByRole('dialog').getByLabel('Lời nhắn (không bắt buộc)').fill('Chào cô, con em cần ôn hình học, cô nhận lớp tối thứ 3 được không ạ?');
  await page.getByRole('dialog').getByRole('button', { name: 'Gửi lời mời' }).click();
  await expect(page.getByRole('heading', { name: /Đang chờ gia sư phản hồi \(1\)/ })).toBeVisible();

  // Gia sư (trình duyệt riêng) nhận lời
  const tutorCtx = await browser.newContext();
  const tutor = await tutorCtx.newPage();
  await tutor.goto('/dang-nhap');
  await tutor.getByLabel('Số điện thoại').fill(TUTOR_PHONE);
  await tutor.getByLabel('Mật khẩu').fill(PASSWORD);
  await tutor.getByRole('button', { name: 'Đăng nhập' }).click();
  await tutor.waitForURL(/\/gia-su-panel/);
  await tutor.goto('/gia-su-panel/ung-tuyen');
  await tutor.getByRole('button', { name: 'Nhận lời' }).click();
  await tutor.getByRole('dialog').getByRole('button', { name: 'Xác nhận nhận lời' }).click();
  await expect(tutor.getByRole('dialog')).toBeHidden();

  // Phụ huynh chọn gia sư và đặt lịch học thử trong khung giờ trống thật của gia sư
  await page.reload();
  await expect(page.getByRole('heading', { name: /Gia sư sẵn sàng nhận lớp \(1\)/ })).toBeVisible();
  await page.getByRole('button', { name: 'Chọn & đặt học thử' }).click();
  const booking = page.getByRole('dialog');
  await booking.locator('button[aria-pressed]').first().click();
  await booking.getByRole('button', { name: /^Xác nhận học thử/ }).click();
  await page.waitForURL(/\/lop-hoc\/[0-9a-f-]+/);
  classUrl = new URL(page.url()).pathname;
  // Sau khi đặt học thử, thông tin liên hệ của hai bên mới được chia sẻ
  await expect(page.getByText(TUTOR_PHONE)).toBeVisible();

  await tutor.goto(classUrl);
  await expect(tutor.getByText(PARENT_PHONE)).toBeVisible();
  await tutorCtx.close();
});

async function login(page: Page, phone: string, home: RegExp) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Số điện thoại').fill(phone);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await page.waitForURL(home);
}

test('AI: phụ huynh mô tả nhu cầu bằng lời, AI điền sẵn biểu mẫu', async ({ page }) => {
  await login(page, PARENT_PHONE, /\/phu-huynh/);
  await page.goto('/phu-huynh/dang-yeu-cau');
  await page.getByRole('button', { name: /Mô tả nhanh, AI điền giúp/ }).click();
  await page.getByPlaceholder(/^VD: Con mình lớp 9/).fill('Con mình lớp 9 yếu hình, cần ôn thi vào 10, học online tối thứ 3 và thứ 5, khoảng 200k/giờ, muốn cô giáo');
  await page.getByRole('button', { name: 'Điền vào biểu mẫu' }).click();
  await expect(page.getByText('Đã điền sẵn các mục bên dưới')).toBeVisible();
  await expect(page.getByLabel('Môn học')).toHaveValue('toan');
  await expect(page.getByLabel('Lớp', { exact: true })).toHaveValue('lop_9');
  await expect(page.getByRole('button', { name: 'Online', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /Thêm chi tiết/ }).click();
  await expect(page.getByLabel('Ghi chú cho gia sư')).toHaveValue(/yếu phần hình học/);
});

test('AI: gia sư soạn giáo án, tạo phiếu bài tập, gửi cho lớp; phụ huynh xem đề không kèm đáp án', async ({ page, browser }) => {
  await login(page, TUTOR_PHONE, /\/gia-su-panel/);
  await page.goto('/gia-su-panel/tro-ly-ai');
  await expect(page.getByText(/Còn \d+\/40 lượt AI hôm nay/)).toBeVisible();
  await expect(page.getByLabel('Dạy cho lớp')).toHaveValue(/[0-9a-f-]{36}/); // mặc định chọn lớp đang dạy

  await page.getByLabel('Chủ đề / bài học').fill('Hệ thức Vi-ét');
  await page.getByRole('button', { name: 'Soạn giáo án' }).click();
  await expect(page.getByRole('heading', { name: 'Giáo án: Hệ thức Vi-ét' })).toBeVisible();
  await page.getByRole('button', { name: 'Lưu vào thư viện' }).click();
  await expect(page.getByRole('button', { name: 'Đã lưu' })).toBeVisible();

  await page.getByRole('button', { name: 'Phiếu bài tập', exact: true }).click();
  await page.getByLabel('Chủ đề / bài học').fill('Hệ thức Vi-ét');
  await page.getByRole('button', { name: 'Tạo phiếu bài tập' }).click();
  await expect(page.getByText('Tổng hai nghiệm của x² − 5x + 6 = 0 là')).toBeVisible();
  await expect(page.getByText('Đáp án:')).toHaveCount(0);
  await page.getByRole('button', { name: 'Kèm đáp án & lời giải' }).click();
  await expect(page.getByText('Đáp án:')).toHaveCount(2);
  await expect(page.getByText('Hai nghiệm trái dấu ⇔ ac < 0 ⇔ m < 0')).toBeVisible();
  await page.getByRole('button', { name: 'Gửi cho học sinh' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(page.getByText(/Đã gửi phiếu bài tập \(không kèm đáp án\)/)).toBeVisible();

  await page.getByRole('button', { name: 'Thư viện của tôi' }).click();
  await expect(page.getByRole('link', { name: /Hệ thức Vi-ét/ })).toHaveCount(2);

  // Phụ huynh thấy phiếu bài tập trong trang lớp, mở ra không có đáp án
  const parentCtx = await browser.newContext();
  const parent = await parentCtx.newPage();
  await login(parent, PARENT_PHONE, /\/phu-huynh/);
  await parent.goto(classUrl);
  await parent.getByRole('link', { name: /Hệ thức Vi-ét/ }).click();
  await expect(parent.getByText('Tổng hai nghiệm của x² − 5x + 6 = 0 là')).toBeVisible();
  await expect(parent.getByText('Đáp án:')).toHaveCount(0);
  await expect(parent.getByText('Hai nghiệm trái dấu ⇔ ac < 0 ⇔ m < 0')).toHaveCount(0);
  await expect(parent.getByRole('button', { name: 'Kèm đáp án & lời giải' })).toHaveCount(0);
  await parentCtx.close();
});

test('AI: gia sư viết tiêu đề và giới thiệu hồ sơ bằng AI', async ({ page }) => {
  await login(page, TUTOR_PHONE, /\/gia-su-panel/);
  await page.goto('/gia-su-panel/ho-so');
  await page.getByRole('button', { name: /Viết giúp bằng AI/ }).click();
  await page.getByPlaceholder(/^VD: SV năm 3/).fill('SV năm 3 Sư phạm Toán, kèm 4 bạn lớp 9 ôn thi vào 10, dạy chậm và chắc');
  await page.getByRole('button', { name: 'Viết tiêu đề & giới thiệu' }).click();
  await expect(page.getByLabel('Tiêu đề hồ sơ')).toHaveValue(/^Gia sư Toán THCS – ôn thi vào 10 chắc chắn/);
  await expect(page.getByLabel('Giới thiệu bản thân')).toHaveValue(/Sư phạm Toán/);
  await expect(page.getByText('Thêm kết quả thi của học sinh cũ')).toBeVisible();
});

let inviteUrl = '';
let ownClassUrl = '';
const OWN_PARENT_PHONE = `097${suffix}`;

test('gia sư mời học sinh đang dạy: tạo link mời', async ({ page }) => {
  await login(page, TUTOR_PHONE, /\/gia-su-panel/);
  await page.getByRole('link', { name: 'Mời học sinh' }).first().click();
  await page.waitForURL(/moi-hoc-sinh/);
  await page.getByLabel('Tên học sinh').fill('Hoàng Gia Bảo');
  await page.getByLabel('Môn').selectOption('toan');
  await page.getByLabel('Lớp', { exact: true }).selectOption('lop_9');
  await page.getByLabel('Học phí (đ/giờ)').fill('200000');
  await expect(page.getByText('300.000đ/buổi 90 phút')).toBeVisible();
  for (const d of ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật']) await page.getByRole('checkbox', { name: d }).check();
  await page.getByLabel('Địa điểm / cách học (không bắt buộc)').fill('Nhà riêng, ngõ 12 Trần Phú');
  await page.getByRole('button', { name: 'Tạo link mời' }).click();
  const link = page.locator('p.break-all');
  await expect(link).toContainText('/moi/');
  inviteUrl = new URL((await link.textContent())!.trim()).pathname;
  await expect(page.getByText('Chờ phụ huynh nhận')).toBeVisible();
});

test('phụ huynh mới mở link mời, đăng ký và vào lớp; nộp bài tập', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto(inviteUrl);
  await expect(page.getByRole('heading', { name: 'Nguyễn Thị Lan' })).toBeVisible();
  await expect(page.getByText('cho Bảo')).toBeVisible();
  await page.getByRole('link', { name: 'Đăng ký' }).last().click();
  await page.waitForURL(/\/dang-ky/);
  await expect(page.getByRole('button', { name: /^Phụ huynh/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Họ và tên').fill('Hoàng Văn Nam');
  await page.getByLabel('Số điện thoại').fill(OWN_PARENT_PHONE);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Tạo tài khoản' }).click();
  await page.waitForURL(/\/xac-minh/);
  await page.getByPlaceholder('••••••').fill(await otpFor(OWN_PARENT_PHONE));
  await page.getByRole('button', { name: 'Xác minh' }).click();
  await page.waitForURL(new RegExp(inviteUrl));
  await page.getByLabel('Họ tên học sinh').fill('Hoàng Gia Bảo');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Vào lớp học' }).click();
  await page.waitForURL(/\/lop-hoc\/[0-9a-f-]{36}$/);
  ownClassUrl = new URL(page.url()).pathname;
  await expect(page.getByText('Lớp do gia sư mời tham gia Learnly.')).toBeVisible();
  await expect(page.getByText('Nhà riêng, ngõ 12 Trần Phú')).toBeVisible();

  // Nộp ảnh bài làm
  await page.getByRole('button', { name: 'Nộp bài' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles({ name: 'bai-lam.png', mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByText('✓ bai-lam.png')).toBeVisible();
  await dialog.getByLabel('Ghi chú cho gia sư (không bắt buộc)').fill('Câu 5 con chưa làm được');
  await dialog.getByRole('button', { name: 'Nộp bài' }).click();
  await expect(page.getByText('Chờ chấm')).toBeVisible();
});

test('gia sư chấm bài, xem lịch dạy, khai báo tài khoản nhận học phí', async ({ page, request }) => {
  await login(page, TUTOR_PHONE, /\/gia-su-panel/);
  await page.goto(ownClassUrl);
  await page.getByRole('button', { name: 'Chấm bài' }).click();
  await page.getByLabel('Nhận xét').fill('Câu 5 sai dấu ở bước 2, các câu khác đúng.');
  await page.getByLabel('Điểm (0–10, không bắt buộc)').fill('8');
  await page.getByRole('button', { name: 'Gửi nhận xét' }).click();
  await expect(page.getByText('8/10')).toBeVisible();
  await expect(page.getByText('Đã chấm')).toBeVisible();

  // Chưa có buổi đã dạy nào → hóa đơn trống, nhắc khai báo tài khoản
  await page.getByRole('button', { name: 'Lập hóa đơn' }).click();
  await expect(page.getByText(/Không có buổi nào cần tính tiền/)).toBeVisible();
  await expect(page.getByText('Bạn chưa khai báo tài khoản nhận học phí.')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/lich');
  await page.getByRole('button', { name: 'Tuần sau' }).click();
  await expect(page.getByText('Hoàng Gia Bảo').first()).toBeVisible();
  await page.getByRole('button', { name: 'Lấy link lịch' }).click();
  const feed = (await page.locator('.truncate').filter({ hasText: 'learnly.ics' }).textContent())!;
  const ics = await request.get(new URL(feed).pathname);
  expect(ics.ok()).toBeTruthy();
  expect(await ics.text()).toContain('SUMMARY:Dạy Toán');

  await page.goto('/gia-su-panel/hoc-phi');
  await page.getByLabel('Ngân hàng').selectOption('970436');
  await page.getByLabel('Số tài khoản').fill('0011001234567');
  await page.getByLabel('Tên chủ tài khoản').fill('Nguyễn Thị Lan');
  await page.getByRole('button', { name: 'Lưu tài khoản' }).click();
  await expect(page.getByText('NGUYEN THI LAN')).toBeVisible();
  // CCCD đã được admin xác minh ở bước trước và tên tài khoản trùng tên → có dấu xác nhận
  await expect(page.getByText(/Trùng tên trên CCCD đã xác minh/)).toBeVisible();
});

test('PWA: manifest và biểu tượng app', async ({ request }) => {
  const m = await request.get('/manifest.webmanifest');
  expect(m.ok()).toBeTruthy();
  expect(await m.json()).toMatchObject({ short_name: 'Learnly', display: 'standalone' });
  const icon = await request.get('/icons/192');
  expect(icon.headers()['content-type']).toBe('image/png');
  expect((await request.get('/sw.js')).ok()).toBeTruthy();
});

test('trang chủ hiển thị tốt trên điện thoại (không tràn ngang)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true });
  const page = await ctx.newPage();
  for (const path of ['/', '/gia-su', '/tim-gia-su/toan/ha-noi', `/gia-su/${tutorSlug}`]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${path} tràn ngang ${overflow}px`).toBeLessThanOrEqual(1);
  }
  await ctx.close();
});

test('chat: gửi ảnh trong lớp, người kia thấy ảnh và người gửi thấy "Đã xem"', async ({ browser }) => {
  const parentCtx = await browser.newContext();
  const parent = await parentCtx.newPage();
  await login(parent, PARENT_PHONE, /\/phu-huynh/);
  await parent.goto(classUrl);
  await parent.getByRole('link', { name: 'Nhắn tin' }).click();
  await parent.waitForURL(/\/tin-nhan\?c=/);
  await parent.locator('input[type=file]').setInputFiles({ name: 'de-bai.png', mimeType: 'image/png', buffer: PNG });
  await expect(parent.getByRole('button', { name: 'Bỏ tệp' })).toBeVisible();
  await parent.getByLabel('Nội dung tin nhắn').fill('Cô xem giúp em đề này với ạ');
  await expect(parent.getByRole('button', { name: 'Gửi', exact: true })).toBeEnabled();
  await parent.getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(parent.getByText('Cô xem giúp em đề này với ạ').last()).toBeVisible();
  await expect(parent.getByAltText('Ảnh đính kèm')).toBeVisible();
  await expect(parent.getByText('Đã gửi')).toBeVisible();

  const tutorCtx = await browser.newContext();
  const tutor = await tutorCtx.newPage();
  await login(tutor, TUTOR_PHONE, /\/gia-su-panel/);
  await tutor.goto(parent.url().replace(/^https?:\/\/[^/]+/, ''));
  await expect(tutor.getByText('Cô xem giúp em đề này với ạ').last()).toBeVisible();
  await expect(tutor.getByAltText('Ảnh đính kèm')).toBeVisible();
  // Ảnh tải được bằng phiên đăng nhập của gia sư (tệp riêng tư của cuộc trò chuyện)
  const src = await tutor.getByAltText('Ảnh đính kèm').getAttribute('src');
  expect((await tutor.request.get(src!)).status()).toBe(200);

  // Gia sư đã mở → phía phụ huynh chuyển sang "Đã xem" (realtime hoặc lần tải lại kế tiếp)
  await expect(parent.getByText('Đã xem')).toBeVisible({ timeout: 20_000 });
  await parentCtx.close();
  await tutorCtx.close();
});

test('chat với Learnly: phụ huynh hỏi, admin trả lời trong trang Hỗ trợ', async ({ browser }) => {
  const parentCtx = await browser.newContext();
  const parent = await parentCtx.newPage();
  await login(parent, PARENT_PHONE, /\/phu-huynh/);
  await parent.getByRole('button', { name: 'Tài khoản' }).click();
  await parent.getByRole('link', { name: 'Chat với Learnly' }).click();
  await parent.waitForURL(/\/tin-nhan\?c=/);
  await expect(parent.getByText(/Đây là kênh chat với đội ngũ Learnly/)).toBeVisible();
  await parent.getByLabel('Nội dung tin nhắn').fill('Mình muốn đổi số điện thoại đăng nhập thì làm thế nào?');
  await parent.getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(parent.getByText('Mình muốn đổi số điện thoại đăng nhập thì làm thế nào?').last()).toBeVisible();

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await admin.goto('/dang-nhap');
  await admin.getByLabel('Số điện thoại').fill('0900000001');
  await admin.getByLabel('Mật khẩu').fill('Admin@12345');
  await admin.getByRole('button', { name: 'Đăng nhập' }).click();
  await admin.waitForURL(/\/admin$/);
  await admin.goto('/admin/ho-tro');
  await expect(admin.getByText('1 cuộc trò chuyện đang chờ trả lời')).toBeVisible();
  await admin.getByRole('button', { name: /Trần Văn Minh/ }).click();
  await expect(admin.getByText('Mình muốn đổi số điện thoại đăng nhập thì làm thế nào?').last()).toBeVisible();
  await admin.getByLabel('Nội dung tin nhắn').fill('Chào anh, anh vào Tài khoản → Đổi số điện thoại, Learnly sẽ gửi OTP tới số mới ạ.');
  await admin.getByRole('button', { name: 'Gửi', exact: true }).click();
  await expect(admin.getByText('Không có cuộc nào đang chờ trả lời')).toBeVisible();

  await expect(parent.getByText(/Learnly sẽ gửi OTP tới số mới/).last()).toBeVisible({ timeout: 20_000 });
  await expect(parent.getByText('Hỗ trợ Learnly').first()).toBeVisible();
  await parentCtx.close();
  await adminCtx.close();
});

test('gia sư tải CV lên: hệ thống điền sẵn hồ sơ, gia sư xem lại rồi lưu', async ({ page }) => {
  await login(page, TUTOR_PHONE, /\/gia-su-panel/);
  await page.goto('/gia-su-panel/ho-so');
  await page.getByLabel('Tải CV lên').setInputFiles(`${process.cwd()}/../api/test/fixtures/cv-mau.pdf`);
  await expect(page.getByText('Đã điền sẵn thông tin giới thiệu')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Thẻ sinh viên ĐH Sư phạm Hà Nội')).toBeVisible();
  await expect(page.getByLabel('Tiêu đề hồ sơ')).toHaveValue('Gia sư Toán THCS từ CV – ôn thi vào 10, kèm học sinh mất gốc');
  await page.getByRole('button', { name: 'Lưu tất cả' }).click();
  await expect(page.getByText('Đã lưu thông tin từ CV')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Tiêu đề hồ sơ')).toHaveValue('Gia sư Toán THCS từ CV – ôn thi vào 10, kèm học sinh mất gốc');
});
