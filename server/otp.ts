import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

const OTP_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;

const ephemeralFallbackSecret = crypto.randomBytes(32).toString('hex');
const lastSentByEmail = new Map<string, number>();
const failedAttemptsByJti = new Map<string, number>();
const consumedJtis = new Set<string>();

export class EmailProviderNotConfiguredError extends Error {
  readonly code = 'EMAIL_PROVIDER_NOT_CONFIGURED';
  constructor() {
    super(
      'Gmail kod gönderim servisi henüz yapılandırılmamış. Sunucu ortam değişkenlerine SMTP_USER + SMTP_PASS (Gmail Uygulama Şifresi) veya RESEND_API_KEY eklediğinizde gerçek doğrulama kodu gönderilir.'
    );
  }
}

export function normalizeOtpEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 5 || email.length > 200) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

export function isGmailAddress(email: string): boolean {
  return email.endsWith('@gmail.com') || email.endsWith('@googlemail.com');
}

function getOtpSigningKey(): string {
  const configured = process.env.OTP_SECRET?.trim();
  if (configured) return configured;
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return crypto.createHmac('sha256', geminiKey).update('rj-helyume-otp-v1').digest('hex');
  }
  return ephemeralFallbackSecret;
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getOtpSigningKey())
    .update(encodedPayload)
    .digest('base64url');
}

function hashCode(code: string, jti: string): string {
  return crypto.createHash('sha256').update(`${code}:${jti}`).digest('hex');
}

export function isEmailDeliveryConfigured(): boolean {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  return Boolean(resendKey || (smtpUser && smtpPass));
}

export function createOtpChallenge(
  rawEmail: unknown,
  now = Date.now(),
  bypassCooldown = false
): { email: string; code: string; challengeToken: string; expiresInSeconds: number } {
  const email = normalizeOtpEmail(rawEmail);
  if (!email) {
    throw new Error('Lütfen geçerli bir Gmail / e-posta adresi girin.');
  }

  if (!bypassCooldown) {
    const lastSent = lastSentByEmail.get(email) ?? 0;
    const elapsed = now - lastSent;
    if (elapsed < RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw new Error(`Yeni kod istemek için ${waitSec} saniye bekleyin.`);
    }
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const jti = crypto.randomUUID();
  const payload = {
    jti,
    email,
    codeHash: hashCode(code, jti),
    exp: now + OTP_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(encodedPayload);

  lastSentByEmail.set(email, now);
  return {
    email,
    code,
    challengeToken: `${encodedPayload}.${signature}`,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
  };
}

export function verifyOtpChallenge(
  params: {
    email: unknown;
    code: unknown;
    challengeToken: unknown;
  },
  now = Date.now()
): { verified: true; email: string } {
  const email = normalizeOtpEmail(params.email);
  if (!email) {
    throw new Error('Geçersiz e-posta adresi.');
  }

  const rawCode = typeof params.code === 'string' ? params.code.trim() : '';
  if (!/^\d{6}$/.test(rawCode)) {
    throw new Error('Doğrulama kodu 6 haneli rakamlardan oluşmalıdır.');
  }

  const token = typeof params.challengeToken === 'string' ? params.challengeToken.trim() : '';
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) {
    throw new Error('Doğrulama oturumu geçersiz. Lütfen yeni bir kod isteyin.');
  }

  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = signPayload(encodedPayload);

  const providedSigBuf = Buffer.from(providedSig, 'utf8');
  const expectedSigBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedSigBuf.length !== expectedSigBuf.length ||
    !crypto.timingSafeEqual(providedSigBuf, expectedSigBuf)
  ) {
    throw new Error('Doğrulama anahtarı doğrulanamadı. Lütfen yeni bir kod isteyin.');
  }

  let parsed: { jti?: string; email?: string; codeHash?: string; exp?: number };
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as {
      jti?: string;
      email?: string;
      codeHash?: string;
      exp?: number;
    };
  } catch {
    throw new Error('Doğrulama verisi okunamadı. Lütfen yeni bir kod isteyin.');
  }

  if (!parsed.jti || !parsed.email || !parsed.codeHash || typeof parsed.exp !== 'number') {
    throw new Error('Eksik doğrulama bilgisi. Lütfen yeni bir kod isteyin.');
  }

  if (consumedJtis.has(parsed.jti)) {
    throw new Error('Bu doğrulama kodu daha önce kullanıldı. Lütfen yeni kod isteyin.');
  }

  if (parsed.exp < now) {
    throw new Error('Doğrulama kodunun süresi doldu. Lütfen yeni kod isteyin.');
  }

  if (parsed.email !== email) {
    throw new Error('Kod bu e-posta adresi için oluşturulmamış.');
  }

  const attempts = failedAttemptsByJti.get(parsed.jti) ?? 0;
  if (attempts >= MAX_VERIFY_ATTEMPTS) {
    throw new Error('Çok fazla hatalı deneme yapıldı. Lütfen yeni doğrulama kodu isteyin.');
  }

  const incomingHash = hashCode(rawCode, parsed.jti);
  const incomingBuf = Buffer.from(incomingHash, 'utf8');
  const expectedBuf = Buffer.from(parsed.codeHash, 'utf8');

  if (incomingBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(incomingBuf, expectedBuf)) {
    failedAttemptsByJti.set(parsed.jti, attempts + 1);
    const remaining = MAX_VERIFY_ATTEMPTS - (attempts + 1);
    throw new Error(
      remaining > 0
        ? `Doğrulama kodu hatalı. Kalan deneme hakkı: ${remaining}`
        : 'Çok fazla hatalı deneme yapıldı. Lütfen yeni doğrulama kodu isteyin.'
    );
  }

  consumedJtis.add(parsed.jti);
  failedAttemptsByJti.delete(parsed.jti);
  return { verified: true, email };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export async function sendVerificationCodeEmail(params: {
  email: string;
  code: string;
}): Promise<{ provider: 'resend' | 'smtp' }> {
  const { email, code } = params;
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const smtpPort = Number(process.env.SMTP_PORT || 465);

  const safeCode = escapeHtml(code);
  const subject = `RJ-Helyume Doğrulama Kodunuz: ${code}`;
  const textBody = [
    'RJ-Helyume Hesap Doğrulama',
    '',
    `Doğrulama kodunuz: ${code}`,
    '',
    'Bu kod 10 dakika boyunca geçerlidir. Eğer bu işlemi siz başlatmadıysanız bu e-postayı dikkate almayın.',
  ].join('\n');

  const htmlBody = `
    <div style="font-family: 'DM Sans', Arial, sans-serif; background:#131314; color:#E3E3E3; padding:32px; border-radius:20px; max-width:480px; margin:0 auto; border:1px solid rgba(255,255,255,0.1);">
      <h2 style="margin:0 0 8px; font-size:20px; color:#FFFFFF;">RJ-Helyume Giriş Doğrulama</h2>
      <p style="margin:0 0 20px; font-size:14px; color:#C4C7C5; line-height:1.5;">
        Gmail hesabınızı doğrulamak için aşağıdaki 6 haneli tek kullanımlık kodu girin:
      </p>
      <div style="background:#1E1F20; border:1px solid rgba(168,199,250,0.4); border-radius:16px; padding:18px; text-align:center; letter-spacing:8px; font-size:30px; font-weight:700; color:#A8C7FA; font-family:monospace;">
        ${safeCode}
      </div>
      <p style="margin:18px 0 0; font-size:12px; color:#8E918F; line-height:1.5;">
        Bu kod 10 dakika boyunca geçerlidir. Kodu kimseyle paylaşmayın.
      </p>
    </div>
  `;

  if (resendKey) {
    const fromAddress = process.env.EMAIL_FROM?.trim() || 'RJ-Helyume <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [email],
        subject,
        text: textBody,
        html: htmlBody,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`E-posta gönderim servisi hatası (${res.status}): ${errText.slice(0, 160)}`);
    }
    return { provider: 'resend' };
  }

  if (smtpUser && smtpPass) {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    await transporter.sendMail({
      from: process.env.EMAIL_FROM?.trim() || `RJ-Helyume <${smtpUser}>`,
      to: email,
      subject,
      text: textBody,
      html: htmlBody,
    });

    return { provider: 'smtp' };
  }

  throw new EmailProviderNotConfiguredError();
}
