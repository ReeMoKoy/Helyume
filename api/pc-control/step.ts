import {
  isDailyQuotaExhaustedError,
  isQuotaExhaustedError,
  planNextDesktopActions,
} from '../../server/gemini.ts';
import { resolveThinkingPreset } from '../../src/lib/models.ts';
import type {
  DesktopChecklistItem,
  PcEngineMode,
  PcScanProfile,
} from '../../src/lib/pcControl.ts';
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
    screenshotBase64?: unknown;
    aiScreenshotBase64?: unknown;
    screenWidth?: unknown;
    screenHeight?: unknown;
    cursorX?: unknown;
    cursorY?: unknown;
    screenDiffPct?: unknown;
    executedSteps?: unknown;
    verifyCompletion?: unknown;
    currentChecklist?: unknown;
    stuckHint?: unknown;
    scratchpad?: unknown;
    history?: unknown;
    engineMode?: unknown;
    thinkingPreset?: unknown;
    scanProfile?: unknown;
    gameAssetsSummary?: unknown;
    openWindows?: unknown;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Geçersiz JSON isteği gönderildi.' }, 400);
  }

  const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : '';
  const screenshotBase64 =
    typeof body?.screenshotBase64 === 'string' ? body.screenshotBase64.trim() : '';
  const aiScreenshotBase64 =
    typeof body?.aiScreenshotBase64 === 'string' ? body.aiScreenshotBase64.trim() : '';
  const engineMode: PcEngineMode = body?.engineMode === 'fast' ? 'fast' : 'smart';
  const thinkingPreset =
    body?.thinkingPreset !== undefined ? resolveThinkingPreset(body.thinkingPreset) : undefined;

  if (instruction.length < 2) {
    return jsonResponse(
      { error: 'Lütfen ana bilgisayarınızda yapılmasını istediğiniz görevi yazın.' },
      400
    );
  }

  if ((!screenshotBase64 || screenshotBase64.length < 32) && (!aiScreenshotBase64 || aiScreenshotBase64.length < 32)) {
    return jsonResponse(
      { error: 'Ana bilgisayarın canlı ekran görüntüsü (screenshotBase64) gerekli.' },
      400
    );
  }

  try {
    const history = Array.isArray(body.history)
      ? body.history.filter((item): item is string => typeof item === 'string').slice(-18)
      : [];
    const currentChecklist = Array.isArray(body.currentChecklist)
      ? (body.currentChecklist as DesktopChecklistItem[])
      : [];
    const openWindows = Array.isArray(body.openWindows)
      ? body.openWindows.filter((w): w is string => typeof w === 'string').slice(0, 20)
      : [];
    const scanProfile =
      body.scanProfile && typeof body.scanProfile === 'object'
        ? (body.scanProfile as PcScanProfile)
        : null;

    const gameAssetsSummary =
      typeof body.gameAssetsSummary === 'string'
        ? body.gameAssetsSummary.trim().slice(0, 4500)
        : undefined;

    const result = await planNextDesktopActions({
      instruction,
      screenshotBase64: screenshotBase64 || aiScreenshotBase64,
      aiScreenshotBase64: aiScreenshotBase64 || undefined,
      screenWidth: Number(body.screenWidth) || 1920,
      screenHeight: Number(body.screenHeight) || 1080,
      cursorX: typeof body.cursorX === 'number' ? body.cursorX : undefined,
      cursorY: typeof body.cursorY === 'number' ? body.cursorY : undefined,
      screenDiffPct:
        typeof body.screenDiffPct === 'number' ? body.screenDiffPct : undefined,
      executedSteps: Number(body.executedSteps) || 0,
      verifyCompletion: Boolean(body.verifyCompletion),
      currentChecklist,
      stuckHint: typeof body.stuckHint === 'string' ? body.stuckHint : undefined,
      scratchpad: typeof body.scratchpad === 'string' ? body.scratchpad : undefined,
      history,
      engineMode,
      thinkingPreset,
      scanProfile,
      gameAssetsSummary,
      openWindows,
    });

    return jsonResponse({
      action: result.actions[0],
      actions: result.actions,
      understoodGoal: result.understoodGoal,
      observation: result.observation,
      thought: result.thought,
      scratchpad: result.scratchpad,
      captureSnapshots: result.captureSnapshots,
      checklist: result.checklist,
      completedChecklistCount: result.completedChecklistCount,
      needsVerificationPass: result.needsVerificationPass,
      engine: result.engine,
      latencyMs: result.latencyMs,
    });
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
