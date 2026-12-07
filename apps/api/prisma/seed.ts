/**
 * Seed dữ liệu danh mục thật (không seed gia sư/học sinh giả).
 * - Đơn vị hành chính 2 cấp (từ 1/7/2025): nguồn provinces.open-api.vn/api/v2, lưu tại prisma/data.
 * - Tài khoản admin đầu tiên: chỉ tạo khi có ADMIN_PHONE và ADMIN_PASSWORD trong môi trường.
 */
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { readFileSync } from 'fs';
import { join } from 'path';
import { normalizePhoneVN } from '@learnly/shared';

const prisma = new PrismaClient();

const SUBJECTS: [string, string, string][] = [
  ['toan', 'Toán', 'Tự nhiên'],
  ['tieng_anh', 'Tiếng Anh', 'Ngoại ngữ'],
  ['ngu_van', 'Ngữ văn', 'Xã hội'],
  ['tieng_viet', 'Tiếng Việt (Tiểu học)', 'Xã hội'],
  ['vat_ly', 'Vật lý', 'Tự nhiên'],
  ['hoa_hoc', 'Hóa học', 'Tự nhiên'],
  ['sinh_hoc', 'Sinh học', 'Tự nhiên'],
  ['khtn', 'Khoa học tự nhiên (THCS)', 'Tự nhiên'],
  ['lich_su', 'Lịch sử', 'Xã hội'],
  ['dia_ly', 'Địa lý', 'Xã hội'],
  ['tin_hoc', 'Tin học / Lập trình', 'Tự nhiên'],
  ['tieng_nhat', 'Tiếng Nhật', 'Ngoại ngữ'],
  ['tieng_trung', 'Tiếng Trung', 'Ngoại ngữ'],
  ['tieng_han', 'Tiếng Hàn', 'Ngoại ngữ'],
];

const GRADES: [string, string, string][] = [
  ...Array.from({ length: 5 }, (_, i) => [`lop_${i + 1}`, `Lớp ${i + 1}`, 'tieu_hoc'] as [string, string, string]),
  ...Array.from({ length: 4 }, (_, i) => [`lop_${i + 6}`, `Lớp ${i + 6}`, 'thcs'] as [string, string, string]),
  ...Array.from({ length: 3 }, (_, i) => [`lop_${i + 10}`, `Lớp ${i + 10}`, 'thpt'] as [string, string, string]),
  ['dai_hoc', 'Sinh viên', 'dai_hoc'],
  ['nguoi_di_lam', 'Người đi làm', 'nguoi_lon'],
];

const GOALS: [string, string][] = [
  ['mat_goc', 'Lấy lại kiến thức gốc'],
  ['theo_kip_lop', 'Theo kịp chương trình trên lớp'],
  ['nang_cao', 'Nâng cao'],
  ['hsg', 'Bồi dưỡng học sinh giỏi'],
  ['on_thi_vao_6', 'Ôn thi vào lớp 6 (trường chất lượng cao)'],
  ['on_thi_vao_10', 'Ôn thi vào lớp 10'],
  ['on_thi_tot_nghiep', 'Ôn thi tốt nghiệp THPT'],
  ['on_thi_dgnl', 'Ôn thi đánh giá năng lực'],
  ['ielts', 'IELTS'],
  ['toeic', 'TOEIC'],
  ['giao_tiep', 'Giao tiếp'],
];

async function main() {
  for (const [i, [id, name, category]] of SUBJECTS.entries()) {
    await prisma.subject.upsert({ where: { id }, update: { name, category, sortOrder: i }, create: { id, name, category, sortOrder: i } });
  }
  for (const [i, [id, name, stage]] of GRADES.entries()) {
    await prisma.gradeLevel.upsert({ where: { id }, update: { name, stage, sortOrder: i }, create: { id, name, stage, sortOrder: i } });
  }
  for (const [i, [id, name]] of GOALS.entries()) {
    await prisma.goalTag.upsert({ where: { id }, update: { name, sortOrder: i }, create: { id, name, sortOrder: i } });
  }

  const dataDir = join(__dirname, 'data');
  const provinces = JSON.parse(readFileSync(join(dataDir, 'provinces.json'), 'utf8')) as { code: number; name: string; codename: string }[];
  const wards = JSON.parse(readFileSync(join(dataDir, 'wards.json'), 'utf8')) as { code: number; name: string; codename: string; province_code: number }[];
  await prisma.province.createMany({ data: provinces.map((p) => ({ code: p.code, name: p.name, codename: p.codename })), skipDuplicates: true });
  await prisma.ward.createMany({
    data: wards.map((w) => ({ code: w.code, name: w.name, codename: w.codename, provinceCode: w.province_code })),
    skipDuplicates: true,
  });

  const adminPhone = process.env.ADMIN_PHONE && normalizePhoneVN(process.env.ADMIN_PHONE);
  if (adminPhone && process.env.ADMIN_PASSWORD) {
    const user = await prisma.user.upsert({
      where: { phone: adminPhone },
      update: {},
      create: {
        phone: adminPhone,
        fullName: process.env.ADMIN_NAME ?? 'Quản trị Learnly',
        passwordHash: await argon2.hash(process.env.ADMIN_PASSWORD),
        phoneVerifiedAt: new Date(),
        termsAcceptedAt: new Date(),
      },
    });
    await prisma.userRole.upsert({
      where: { userId_role: { userId: user.id, role: 'ADMIN' } },
      update: {},
      create: { userId: user.id, role: 'ADMIN' },
    });
    console.log(`Admin: ${adminPhone}`);
  }

  console.log(`Seeded: ${SUBJECTS.length} môn, ${GRADES.length} cấp lớp, ${GOALS.length} mục tiêu, ${provinces.length} tỉnh, ${wards.length} phường/xã`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
