import { Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { config } from '../../common/config';

const logger = new Logger('Mailer');
let transport: nodemailer.Transporter | null = null;

export async function sendMail(to: string, subject: string, text: string, link?: string) {
  if (!config.smtpUrl) return false;
  transport ??= nodemailer.createTransport(config.smtpUrl);
  const url = link ? `${config.appUrl}${link}` : config.appUrl;
  try {
    await transport.sendMail({
      from: config.mailFrom,
      to,
      subject,
      text: `${text}\n\nXem chi tiết: ${url}\n\n— Learnly`,
      html: `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;color:#1f2937">
        <h2 style="color:#0f766e;margin-bottom:8px">${escapeHtml(subject)}</h2>
        <p style="line-height:1.6">${escapeHtml(text).replace(/\n/g, '<br>')}</p>
        <p><a href="${url}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Mở Learnly</a></p>
        <p style="color:#6b7280;font-size:12px">Bạn nhận email này vì có hoạt động trên tài khoản Learnly của bạn.</p></div>`,
    });
    return true;
  } catch (e) {
    logger.error(`Gửi email thất bại: ${(e as Error).message}`);
    return false;
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
