import { summarizeGameplaySession } from '../../server/gemini.ts';
import { formatFriendlyApiError } from '../../src/lib/research.ts';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: {
    instruction?: unknown;
    gameName?: unknown;
    durationSec?: unknown;
    stepsTaken?: unknown;
    capturedAssetNames?: unknown;
    keyFramesBase64?: unknown;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Geçersiz JSON isteği gönderildi.' }, 400);
  }

  const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : '';
  if (!instruction) {
    return jsonResponse({ error: 'Özet için görev bilgisi gerekli.' }, 400);
  }

  try {
    const stepsTaken = Array.isArray(body.stepsTaken)
      ? body.stepsTaken.filter((s): s is string => typeof s === 'string').slice(-30)
      : [];
    const capturedAssetNames = Array.isArray(body.capturedAssetNames)
      ? body.capturedAssetNames.filter((s): s is string => typeof s === 'string').slice(0, 20)
      : [];
    const keyFramesBase64 = Array.isArray(body.keyFramesBase64)
      ? body.keyFramesBase64.filter((s): s is string => typeof s === 'string').slice(0, 6)
      : [];
    const gameName = typeof body.gameName === 'string' ? body.gameName.trim().slice(0, 60) : 'Oyun';
    const durationSec = Number(body.durationSec) || 0;

    const result = await summarizeGameplaySession({
      instruction,
      gameName,
      durationSec,
      stepsTaken,
      capturedAssetNames,
      keyFramesBase64,
    });

    return jsonResponse(result);
  } catch (err) {
    return jsonResponse({ error: formatFriendlyApiError(err) }, 500);
  }
}
