import {
  createOtpChallenge,
  EmailProviderNotConfiguredError,
  isEmailDeliveryConfigured,
  sendVerificationCodeEmail,
} from '../../server/otp.ts';

export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  let body: { email?: unknown } | null = null;
  try {
    body = (await request.json()) as { email?: unknown };
  } catch {
    return Response.json({ error: 'Geçersiz JSON istek gövdesi.' }, { status: 400 });
  }

  if (!isEmailDeliveryConfigured()) {
    const err = new EmailProviderNotConfiguredError();
    return Response.json({ error: err.message, code: err.code }, { status: 503 });
  }

  try {
    const challenge = createOtpChallenge(body?.email);
    await sendVerificationCodeEmail({ email: challenge.email, code: challenge.code });
    return Response.json({
      ok: true,
      email: challenge.email,
      challengeToken: challenge.challengeToken,
      expiresInSeconds: challenge.expiresInSeconds,
    });
  } catch (err) {
    const status = err instanceof EmailProviderNotConfiguredError ? 503 : 400;
    return Response.json(
      {
        error: err instanceof Error ? err.message : 'Doğrulama kodu gönderilemedi.',
        ...(err instanceof EmailProviderNotConfiguredError ? { code: err.code } : {}),
      },
      { status }
    );
  }
}
