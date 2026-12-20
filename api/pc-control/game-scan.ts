import {
  inspectPassiveGameFrame,
  isDailyQuotaExhaustedError,
  isQuotaExhaustedError,
} from '../../server/gemini.ts';
import { resolveThinkingPreset } from '../../src/lib/models.ts';
import { formatFriendlyApiError } from '../../src/lib/research.ts';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: {
    screenshotBase64?: unknown;
    gameName?: unknown;
    knownAssetNames?: unknown;
    thinkingPreset?: unknown;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Geçersiz JSON isteği gönderildi.' }, 400);
  }

  const screenshotBase64 =
    typeof body?.screenshotBase64 === 'string' ? body.screenshotBase64.trim() : '';
  if (!screenshotBase64 || screenshotBase64.length < 32) {
    return jsonResponse(
      { error: 'Oyun taraması için ekran görüntüsü (screenshotBase64) gerekli.' },
      400
    );
  }

  try {
    const knownAssetNames = Array.isArray(body.knownAssetNames)
      ? body.knownAssetNames.filter((s): s is string => typeof s === 'string').slice(0, 60)
      : [];
    const gameName = typeof body.gameName === 'string' ? body.gameName.trim().slice(0, 60) : '';
    const thinkingPreset = resolveThinkingPreset(body.thinkingPreset);

    const result = await inspectPassiveGameFrame({
      screenshotBase64,
      gameName,
      knownAssetNames,
      thinkingPreset,
    });

    return jsonResponse(result);
  } catch (err) {
    const isQuota = isQuotaExhaustedError(err);
    return jsonResponse(
      {
        error: formatFriendlyApiError(err),
        retryable: isQuota,
        isDailyQuota: isDailyQuotaExhaustedError(err),
      },
      isQuota ? 429 : 500
    );
  }
}
