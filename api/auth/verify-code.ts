import { verifyOtpChallenge } from '../../server/otp.ts';

export const maxDuration = 15;

export async function POST(request: Request): Promise<Response> {
  let body: { email?: unknown; code?: unknown; challengeToken?: unknown } | null = null;
  try {
    body = (await request.json()) as {
      email?: unknown;
      code?: unknown;
      challengeToken?: unknown;
    };
  } catch {
    return Response.json({ error: 'Geçersiz JSON istek gövdesi.' }, { status: 400 });
  }

  try {
    const result = verifyOtpChallenge({
      email: body?.email,
      code: body?.code,
      challengeToken: body?.challengeToken,
    });
    return Response.json(result);
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Doğrulama kodu kontrol edilemedi.' },
      { status: 400 }
    );
  }
}
