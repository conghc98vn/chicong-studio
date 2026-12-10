import { inquiryNotice, budgetLabel } from '../web/ui-copy.mjs';
import {connect as connectSocket} from 'node:net';
import {createHash} from 'node:crypto';
import {INQUIRY_FORM_SERVICES} from '../web/inquiry-validation.mjs';

// The client confirmation goes to whatever address the public form received.
// Repeat only what a real visitor typed as their name (no links/domains, short)
// and a service from the form's own list, so it cannot carry spam text.
const LINK_PATTERN=/(?:https?:\/\/|www\.)\S*|[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+/giu;
export function clientEmailName(value){
  const cleaned=String(value||'').replace(LINK_PATTERN,' ').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim().slice(0,60).trim();
  return cleaned||'bạn';
}
const clientEmailService=value=>INQUIRY_FORM_SERVICES.includes(value)?value:'Chưa chọn dịch vụ';

/**
 * ChiCong Studio Email Notification Service
 * Supports Resend API (HTTP REST, zero-dependency) and SMTP (Nodemailer).
 */

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

export function buildStudioEmail({ inquiry, reference, settings, siteUrl = 'https://chicongphoto.vn' }) {
  const brandName = String(settings?.brand || 'ChiCong');
  const brand = escapeHtml(brandName);
  const name = escapeHtml(inquiry.name);
  const phone = escapeHtml(inquiry.phone || 'Chưa cung cấp');
  const email = escapeHtml(inquiry.email || 'Chưa cung cấp');
  const service = escapeHtml(inquiry.service || 'Chưa chọn dịch vụ');
  const date = escapeHtml(inquiry.date || 'Chưa xác định');
  const budget = escapeHtml(budgetLabel(inquiry.budget));
  const message = escapeHtml(inquiry.message || 'Không có lời nhắn');
  const adminUrl = `${siteUrl.replace(/\/$/, '')}/admin`;

  const subject = `[${brandName.replace(/[\r\n]/g, ' ')}] Yêu cầu tư vấn mới từ ${inquiry.name.replace(/[\r\n]/g, ' ')} (#${reference})`;

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f4f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1917;line-height:1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f5f4f0;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:580px;background:#ffffff;border-radius:12px;border:1px solid #e7e5e4;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.04);">
          <!-- Header -->
          <tr>
            <td style="padding:28px 32px;background:#1c1917;color:#faf8f5;">
              <h1 style="margin:0;font-size:20px;font-weight:600;letter-spacing:0.02em;">${brand} · Yêu cầu tư vấn mới</h1>
              <p style="margin:6px 0 0;font-size:13px;color:#a8a29e;">Mã yêu cầu: #${escapeHtml(reference)}</p>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 20px;font-size:15px;color:#44403c;">Khách hàng vừa gửi yêu cầu tư vấn qua website. Ngày bên dưới là ngày dự kiến, chưa phải lịch chụp đã xác nhận.</p>
              
              <table role="presentation" width="100%" style="border-collapse:collapse;margin-bottom:24px;font-size:14px;">
                <tr style="border-bottom:1px solid #f5f5f4;">
                  <td style="padding:10px 0;color:#78716c;width:130px;vertical-align:top;">Họ và tên</td>
                  <td style="padding:10px 0;color:#1c1917;font-weight:600;">${name}</td>
                </tr>
                <tr style="border-bottom:1px solid #f5f5f4;">
                  <td style="padding:10px 0;color:#78716c;vertical-align:top;">Số điện thoại</td>
                  <td style="padding:10px 0;color:#1c1917;">
                    ${inquiry.phone ? `<a href="tel:${phone}" style="color:#2563eb;text-decoration:none;font-weight:600;">${phone}</a> (Nhấn để gọi)` : '<em>Chưa cung cấp</em>'}
                  </td>
                </tr>
                <tr style="border-bottom:1px solid #f5f5f4;">
                  <td style="padding:10px 0;color:#78716c;vertical-align:top;">Email</td>
                  <td style="padding:10px 0;color:#1c1917;">
                    ${inquiry.email ? `<a href="mailto:${email}" style="color:#2563eb;text-decoration:none;">${email}</a>` : '<em>Chưa cung cấp</em>'}
                  </td>
                </tr>
                <tr style="border-bottom:1px solid #f5f5f4;">
                  <td style="padding:10px 0;color:#78716c;vertical-align:top;">Dịch vụ quan tâm</td>
                  <td style="padding:10px 0;color:#1c1917;font-weight:500;">${service}</td>
                </tr>
                <tr style="border-bottom:1px solid #f5f5f4;">
                  <td style="padding:10px 0;color:#78716c;vertical-align:top;">Ngày dự kiến</td>
                  <td style="padding:10px 0;color:#1c1917;">${date}</td>
                </tr>
                <tr style="border-bottom:1px solid #f5f5f4;">
                  <td style="padding:10px 0;color:#78716c;vertical-align:top;">Ngân sách</td>
                  <td style="padding:10px 0;color:#1c1917;">${budget}</td>
                </tr>
                <tr>
                  <td style="padding:10px 0;color:#78716c;vertical-align:top;">Lời nhắn</td>
                  <td style="padding:10px 0;color:#1c1917;white-space:pre-wrap;">${message}</td>
                </tr>
              </table>

              <div style="margin:28px 0 12px;text-align:center;">
                <a href="${escapeHtml(adminUrl)}" style="display:inline-block;padding:12px 28px;background:#1c1917;color:#faf8f5;text-decoration:none;border-radius:6px;font-size:14px;font-weight:500;">Mở trang quản trị</a>
              </div>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="padding:16px 32px;background:#faf8f5;border-top:1px solid #e7e5e4;font-size:12px;color:#a8a29e;text-align:center;">
              Email này được tạo tự động khi khách gửi biểu mẫu tại <a href="${escapeHtml(siteUrl)}" style="color:#78716c;">${escapeHtml(siteUrl)}</a>.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `YÊU CẦU TƯ VẤN MỚI (#${reference})
----------------------------------------
Họ và tên: ${inquiry.name}
Số điện thoại: ${inquiry.phone || 'Chưa cung cấp'}
Email: ${inquiry.email || 'Chưa cung cấp'}
Dịch vụ quan tâm: ${inquiry.service || 'Chưa chọn dịch vụ'}
Ngày dự kiến: ${inquiry.date || 'Chưa xác định'}
Ngân sách: ${budgetLabel(inquiry.budget)}
Lời nhắn: ${inquiry.message || 'Không có lời nhắn'}

Ngày dự kiến chưa phải lịch chụp đã xác nhận.

Mở trang quản trị: ${adminUrl}
`;

  return { subject, html, text };
}

export function buildClientEmail({ inquiry, reference, settings, siteUrl = 'https://chicongphoto.vn' }) {
  const brandName = String(settings?.brand || 'ChiCong');
  const brand = escapeHtml(brandName);
  const clientName = clientEmailName(inquiry.name);
  const clientService = clientEmailService(inquiry.service);
  const name = escapeHtml(clientName);
  const service = escapeHtml(clientService);
  const date = escapeHtml(inquiry.date || 'Chưa xác định');
  const responseText = settings?.responseNote || 'Mình sẽ dựa trên thông tin hai bạn đã gửi để trao đổi thêm về buổi chụp.';
  const responseNote = escapeHtml(responseText);
  const phoneNumber = settings?.phone || '0969910198';
  const phone = escapeHtml(phoneNumber);
  const zalo = settings?.zalo || (settings?.phone ? `https://zalo.me/${settings.phone}` : 'https://zalo.me/0969910198');
  const facebook = settings?.facebook || 'https://facebook.com/chicongphoto';

  const subject = `${brandName.replace(/[\r\n]/g, ' ')} đã nhận lời nhắn của bạn (#${reference})`;

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#faf8f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1917;line-height:1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#faf8f5;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;border:1px solid #e7e5e4;overflow:hidden;">
          <!-- Top bar -->
          <tr>
            <td style="padding:32px 32px 20px;text-align:center;border-bottom:1px solid #f5f5f4;">
              <h1 style="margin:0;font-family:Georgia,serif;font-size:24px;font-weight:400;letter-spacing:0.04em;color:#1c1917;">${brand}</h1>
              <p style="margin:4px 0 0;font-size:12px;text-transform:uppercase;letter-spacing:0.1em;color:#a8a29e;">Chụp ảnh cưới</p>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:16px;color:#1c1917;">Chào <strong>${name}</strong>,</p>
              
              <p style="margin:0 0 18px;font-size:14px;color:#44403c;">
                Cảm ơn hai bạn đã gửi yêu cầu tư vấn cho ${brand}. Mình đã nhận được những thông tin sau:
              </p>

              <div style="background:#faf8f5;border-radius:8px;padding:16px 20px;margin-bottom:20px;border-left:3px solid #1c1917;">
                <p style="margin:0 0 8px;font-size:13px;color:#78716c;">Mã yêu cầu: <strong style="color:#1c1917;">#${escapeHtml(reference)}</strong></p>
                <p style="margin:0 0 8px;font-size:13px;color:#78716c;">Dịch vụ quan tâm: <strong style="color:#1c1917;">${service}</strong></p>
                <p style="margin:0;font-size:13px;color:#78716c;">Ngày dự kiến: <strong style="color:#1c1917;">${date}</strong></p>
              </div>

              <p style="margin:0 0 20px;font-size:14px;color:#44403c;line-height:1.6;">
                ${responseNote}
              </p>

              <p style="margin:0 0 20px;font-size:14px;color:#44403c;">
                ${escapeHtml(inquiryNotice)}
              </p>

              <p style="margin:0 0 24px;font-size:14px;color:#44403c;">
                Nếu muốn bổ sung lịch trình hoặc ảnh tham khảo, hai bạn có thể liên hệ theo thông tin bên dưới và gửi kèm mã yêu cầu.
              </p>

              <div style="text-align:center;margin-bottom:12px;">
                <a href="${escapeHtml(zalo)}" style="display:inline-block;padding:10px 24px;background:#1c1917;color:#faf8f5;text-decoration:none;border-radius:6px;font-size:13px;font-weight:500;margin-right:8px;">Nhắn tin qua Zalo</a>
                <a href="tel:${phone}" style="display:inline-block;padding:10px 20px;background:#f5f4f0;color:#1c1917;text-decoration:none;border-radius:6px;font-size:13px;font-weight:500;">Gọi ${phone}</a>
              </div>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="padding:24px 32px;background:#faf8f5;border-top:1px solid #e7e5e4;font-size:12px;color:#78716c;text-align:center;line-height:1.7;">
              <p style="margin:0;"><strong>${brand} · Chụp ảnh cưới</strong></p>
              <p style="margin:4px 0 0;">Điện thoại: ${phone} · <a href="${escapeHtml(siteUrl)}" style="color:#1c1917;text-decoration:none;">${escapeHtml(siteUrl)}</a></p>
              <p style="margin:4px 0 0;"><a href="${escapeHtml(facebook)}" style="color:#78716c;">Trang Facebook</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `Chào ${clientName},

Cảm ơn hai bạn đã gửi yêu cầu tư vấn cho ${brandName}. Mình đã nhận được những thông tin sau:
- Mã yêu cầu: #${reference}
- Dịch vụ quan tâm: ${clientService}
- Ngày dự kiến: ${inquiry.date || 'Chưa xác định'}

${responseText}

${inquiryNotice}

Nếu muốn bổ sung lịch trình hoặc ảnh tham khảo, hai bạn có thể liên hệ theo thông tin bên dưới và gửi kèm mã yêu cầu.

Liên hệ trực tiếp:
- Điện thoại: ${phoneNumber}
- Zalo: ${zalo}
- Website: ${siteUrl}

Thân mến,
${brandName}
`;

  return { subject, html, text };
}

export function createMailer(env = process.env, options = {}) {
  const resendApiKey = options.resendApiKey || env.RESEND_API_KEY || '';
  const smtpHost = options.smtpHost || env.SMTP_HOST || '';
  const emailFrom = options.emailFrom || env.EMAIL_FROM || 'ChiCong Studio <onboarding@resend.dev>';
  const notificationEmail = options.notificationEmail || env.NOTIFICATION_EMAIL || env.STUDIO_EMAIL || '';

  let provider = 'none';
  if (options.send) {
    provider = 'custom';
  } else if (resendApiKey) {
    provider = 'resend';
  } else if (smtpHost) {
    provider = 'smtp';
  }

  const isEnabled = provider !== 'none';
  const timeoutMs = options.timeoutMs ?? 15000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw Error('Mail timeout must be between 1 and 30000ms');

  async function sendEmail({ to, subject, html, text, from = emailFrom, replyTo, idempotencyKey }) {
    if (!isEnabled) {
      return { success: false, skipped: true, reason: 'no_provider' };
    }

    if (options.send) {
      return options.send({ to, subject, html, text, from, replyTo, idempotencyKey });
    }

    if (provider === 'resend') {
      const payload = {
        from,
        to: Array.isArray(to) ? to : [to],
        subject,
        html,
        text,
        ...(replyTo ? { reply_to: replyTo } : {})
      };

      // A retried outbox row reuses its key, so Resend sends it at most once even
      // when our acceptance write or the HTTP response was lost. The payload hash
      // gives a changed message (e.g. a corrected recipient) a fresh key.
      const dedupe = idempotencyKey
        ? `${idempotencyKey}:${createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32)}`.slice(0, 256)
        : null;
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
          ...(dedupe ? { 'Idempotency-Key': dedupe } : {})
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs)
      });

      if (!res.ok) {
        const errorText = await res.text();
        throw Object.assign(new Error(`Resend API error (${res.status}): ${errorText}`), {status:res.status});
      }

      const data = await res.json();
      // An HTTP success without the provider's receipt is an ambiguous ACK.
      // Keep durable notifications retryable rather than marking them accepted.
      if (typeof data?.id !== 'string' || !data.id.trim() || data.id.length > 300 || /[\u0000-\u001f\u007f]/.test(data.id)) {
        throw Object.assign(new Error('Resend acceptance identifier is missing or invalid'), {code:'PROVIDER_ACK_INVALID'});
      }
      return { success: true, provider: 'resend', id: data.id };
    }

    if (provider === 'smtp') {
      const nodemailer = (await import('nodemailer')).default;
      let smtpSocket,transportClosed=false;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: Number(env.SMTP_PORT || 587),
        secure: env.SMTP_SECURE === 'true' || Number(env.SMTP_PORT) === 465,
        connectionTimeout: timeoutMs,
        greetingTimeout: timeoutMs,
        socketTimeout: timeoutMs,
        // Own the underlying TCP socket so the total deadline can terminate an
        // active send too. SMTPTransport.close() alone only releases resources.
        // Nodemailer performs implicit TLS/STARTTLS over this socket as usual.
        getSocket(socketOptions, callback) {
          if(transportClosed)return callback(Object.assign(new Error('Mail transport timed out'),{code:'ETIMEDOUT'}));
          smtpSocket = connectSocket({host:smtpHost,port:Number(env.SMTP_PORT || 587)});
          const onError = error => callback(error);
          smtpSocket.once('error', onError);
          smtpSocket.once('connect', () => {
            smtpSocket.removeListener('error', onError);
            callback(null, {connection:smtpSocket});
          });
        },
        auth: env.SMTP_USER && env.SMTP_PASS ? {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS
        } : undefined
      });

      // A total deadline also closes the SMTP connection. Merely racing the
      // promise would leave the previous sender alive after its DB lease ends.
      let timer;
      try {
        const info = await Promise.race([
          transporter.sendMail({from,to,subject,html,text,...(replyTo ? {replyTo} : {})}),
          new Promise((resolve,reject) => { timer = setTimeout(() => {
            transportClosed=true;
            smtpSocket?.destroy();
            transporter.close();
            reject(Object.assign(new Error('Mail transport timed out'), {code:'ETIMEDOUT'}));
          }, timeoutMs); })
        ]);
        return { success: true, provider: 'smtp', messageId: info.messageId };
      } finally { transportClosed=true;clearTimeout(timer); smtpSocket?.destroy(); transporter.close(); }
    }

    return { success: false, skipped: true };
  }

  async function notifyNewInquiry({ inquiry, reference, settings, siteUrl = 'https://chicongphoto.vn' }) {
    if (!isEnabled) {
      return { studio: { skipped: true }, client: { skipped: true } };
    }

    const studioRecipient = [notificationEmail, settings?.email]
      .find(value => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))?.trim() || null;
    const studioMail = buildStudioEmail({ inquiry, reference, settings, siteUrl });

    const results = {};

    // 1. Send alert to studio only when a configured recipient exists.
    if (!studioRecipient) results.studio = { skipped: true, reason: 'missing_recipient' };
    else {
      try {
        results.studio = await sendEmail({
          to: studioRecipient,
          subject: studioMail.subject,
          html: studioMail.html,
          text: studioMail.text,
          replyTo: inquiry.email || undefined
        });
      } catch (err) {
        console.error('[mailer] Failed to send studio alert:', err?.message || err);
        results.studio = { success: false, error: err?.message || String(err) };
      }
    }

    // 2. Send confirmation to client if valid email provided
    const validClientEmail = inquiry.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inquiry.email);
    if (validClientEmail) {
      const clientMail = buildClientEmail({ inquiry, reference, settings, siteUrl });
      try {
        results.client = await sendEmail({
          to: inquiry.email,
          subject: clientMail.subject,
          html: clientMail.html,
          text: clientMail.text,
          replyTo: studioRecipient
        });
      } catch (err) {
        console.error('[mailer] Failed to send client confirmation:', err?.message || err);
        results.client = { success: false, error: err?.message || String(err) };
      }
    } else {
      results.client = { skipped: true, reason: 'no_valid_client_email' };
    }

    return results;
  }

  return {
    provider,
    enabled: isEnabled,
    sendEmail,
    notifyNewInquiry
  };
}
