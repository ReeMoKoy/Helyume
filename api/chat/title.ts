import { generateConversationTitle } from '../../server/gemini.ts';
import { formatFriendlyApiError } from '../../src/lib/research.ts';

export async function POST(req: Request): Promise<Response> {
  let body: { prompt?: unknown };
  try {
    body = (await req.json()) as { prompt?: unknown };
  } catch {
    return Response.json({ error: 'Geçersiz JSON isteği.' }, { status: 400 });
  }

  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (prompt.length === 0) {
    return Response.json({ error: 'Başlık üretmek için bir mesaj göndermelisiniz.' }, { status: 400 });
  }

  try {
    const title = await generateConversationTitle({ prompt });
    return Response.json({ title });
  } catch (error) {
    return Response.json({ error: formatFriendlyApiError(error) }, { status: 500 });
  }
}
