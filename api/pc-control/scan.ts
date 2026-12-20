import {
  isDailyQuotaExhaustedError,
  isQuotaExhaustedError,
  planPcDeepScanStep,
} from '../../server/gemini.ts';
import { resolveThinkingPreset } from '../../src/lib/models.ts';
import type { PcScanProfile } from '../../src/lib/pcControl.ts';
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
    aiScreenshotBase64?: unknown;
    screenWidth?: unknown;
    screenHeight?: unknown;
    openWindows?: unknown;
    visitedWindows?: unknown;
    scanProfile?: unknown;
    inspectedLabels?: unknown;
    turn?: unknown;
    thinkingPreset?: unknown;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Geçersiz JSON isteği gönderildi.' }, 400);
  }

  const screenshotBase64 =
    typeof body?.screenshotBase64 === 'string' ? body.screenshotBase64.trim() : '';
  const aiScreenshotBase64 =
    typeof body?.aiScreenshotBase64 === 'string' ? body.aiScreenshotBase64.trim() : '';

  if (
    (!screenshotBase64 || screenshotBase64.length < 32) &&
    (!aiScreenshotBase64 || aiScreenshotBase64.length < 32)
  ) {
    return jsonResponse(
      { error: 'Tarama için canlı ekran görüntüsü (screenshotBase64) gerekli.' },
      400
    );
  }

  try {
    const openWindows = Array.isArray(body.openWindows)
      ? body.openWindows.filter((w): w is string => typeof w === 'string').slice(0, 20)
      : [];
    const visitedWindows = Array.isArray(body.visitedWindows)
      ? body.visitedWindows.filter((w): w is string => typeof w === 'string').slice(0, 24)
      : [];
    const inspectedLabels = Array.isArray(body.inspectedLabels)
      ? body.inspectedLabels.filter((s): s is string => typeof s === 'string').slice(0, 20)
      : [];
    const scanProfile =
      body.scanProfile && typeof body.scanProfile === 'object'
        ? (body.scanProfile as PcScanProfile)
        : null;
    const thinkingPreset = resolveThinkingPreset(body.thinkingPreset);

    const result = await planPcDeepScanStep({
      screenshotBase64: screenshotBase64 || aiScreenshotBase64,
      aiScreenshotBase64: aiScreenshotBase64 || undefined,
      screenWidth: Number(body.screenWidth) || 1920,
      screenHeight: Number(body.screenHeight) || 1080,
      openWindows,
      visitedWindows,
      scanProfile,
      inspectedLabels,
      turn: Number(body.turn) || 1,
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
