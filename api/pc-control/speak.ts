import { synthesizeDesktopSpeechWav } from '../../server/gemini.ts';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: { text?: unknown };
  try {
    body = (await request.json()) as { text?: unknown };
  } catch {
    body = {};
  }

  const text =
    typeof body?.text === 'string' && body.text.trim().length > 0
      ? body.text.trim().slice(0, 140)
      : 'Bitti Efendim!';

  const audioBase64 = await synthesizeDesktopSpeechWav(text);
  return jsonResponse({
    text,
    audioBase64,
    mimeType: 'audio/wav',
  });
}
