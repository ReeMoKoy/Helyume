import {
  analyzeLiveScreenCopilot,
  runOperatorTurn,
  runOperatorWebSearch,
} from '../../server/gemini.ts';
import type {
  OperatorChecklistItem,
  OperatorEngineMode,
  WorkspaceSnapshot,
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
    kind?: unknown;
    instruction?: unknown;
    query?: unknown;
    screenshotBase64?: unknown;
    screenWidth?: unknown;
    screenHeight?: unknown;
    executedCount?: unknown;
    currentChecklist?: unknown;
    workspace?: unknown;
    history?: unknown;
    engineMode?: unknown;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Geçersiz JSON isteği gönderildi.' }, 400);
  }

  const kind = typeof body?.kind === 'string' ? body.kind.trim() : 'operator_turn';
  const engineMode: OperatorEngineMode =
    body?.engineMode === 'balanced' ? 'balanced' : 'claude_like';

  try {
    if (kind === 'web_search') {
      const query = typeof body?.query === 'string' ? body.query.trim() : '';
      if (query.length < 2) {
        return jsonResponse({ error: 'Lütfen aranacak konuyu yazın.' }, 400);
      }
      const result = await runOperatorWebSearch({ query });
      return jsonResponse(result);
    }

    const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : '';
    if (instruction.length < 2) {
      return jsonResponse(
        { error: 'Lütfen yapılmasını istediğiniz görevi kısaca yazın.' },
        400
      );
    }

    const history = Array.isArray(body.history)
      ? body.history.filter((item): item is string => typeof item === 'string').slice(-14)
      : [];

    if (kind === 'screen_copilot') {
      const screenshotBase64 =
        typeof body?.screenshotBase64 === 'string' ? body.screenshotBase64.trim() : '';
      if (!screenshotBase64 || screenshotBase64.length < 32) {
        return jsonResponse(
          { error: 'Ekran analizi için paylaşılan ekran görüntüsü gerekli.' },
          400
        );
      }
      const result = await analyzeLiveScreenCopilot({
        instruction,
        screenshotBase64,
        screenWidth: Number(body.screenWidth) || 1920,
        screenHeight: Number(body.screenHeight) || 1080,
        engineMode,
        history,
      });
      return jsonResponse(result);
    }

    const currentChecklist = Array.isArray(body.currentChecklist)
      ? (body.currentChecklist as OperatorChecklistItem[])
      : [];
    const workspace =
      body.workspace && typeof body.workspace === 'object'
        ? (body.workspace as WorkspaceSnapshot)
        : undefined;

    const result = await runOperatorTurn({
      instruction,
      engineMode,
      executedCount: Number(body.executedCount) || 0,
      currentChecklist,
      workspace,
      history,
    });
    return jsonResponse(result);
  } catch (err) {
    return jsonResponse({ error: formatFriendlyApiError(err) }, 500);
  }
}
