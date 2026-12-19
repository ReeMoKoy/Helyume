import { planNextDesktopActions } from '../../server/gemini.ts';
import { formatFriendlyApiError } from '../../src/lib/research.ts';

export async function POST(request: Request): Promise<Response> {
  let body: {
    instruction?: unknown;
    screenshotBase64?: unknown;
    screenWidth?: unknown;
    screenHeight?: unknown;
    cursorX?: unknown;
    cursorY?: unknown;
    executedSteps?: unknown;
    verifyCompletion?: unknown;
    history?: unknown;
    engineMode?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return new Response(
      JSON.stringify({ error: 'Geçersiz JSON isteği gönderildi.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : '';
  const screenshotBase64 =
    typeof body?.screenshotBase64 === 'string' ? body.screenshotBase64.trim() : '';
  const engineMode = body?.engineMode === 'fast' ? 'fast' : 'smart';

  if (instruction.length < 2) {
    return new Response(
      JSON.stringify({ error: 'Lütfen bilgisayarda yapılmasını istediğiniz komutu yazın.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }
  if (!screenshotBase64 || screenshotBase64.length < 32) {
    return new Response(
      JSON.stringify({ error: 'Canlı ekran görüntüsü (screenshotBase64) gerekli.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const history = Array.isArray(body.history)
      ? body.history.filter((item): item is string => typeof item === 'string').slice(-14)
      : [];
    const result = await planNextDesktopActions({
      instruction,
      screenshotBase64,
      screenWidth: Number(body.screenWidth) || 1920,
      screenHeight: Number(body.screenHeight) || 1080,
      cursorX: typeof body.cursorX === 'number' ? body.cursorX : undefined,
      cursorY: typeof body.cursorY === 'number' ? body.cursorY : undefined,
      executedSteps: Number(body.executedSteps) || 0,
      verifyCompletion: Boolean(body.verifyCompletion),
      history,
      engineMode,
    });
    return new Response(
      JSON.stringify({
        action: result.actions[0],
        actions: result.actions,
        observation: result.observation,
        engine: result.engine,
        latencyMs: result.latencyMs,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: formatFriendlyApiError(err) }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
