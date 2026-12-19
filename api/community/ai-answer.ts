import { formatFriendlyApiError } from '../../src/lib/research.ts';
import { generateCommunityAiAnswer } from '../../server/gemini.ts';

export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  let body: { title?: unknown; body?: unknown; category?: unknown } | null = null;
  try {
    body = (await request.json()) as { title?: unknown; body?: unknown; category?: unknown };
  } catch {
    return Response.json({ error: 'Geçersiz JSON istek gövdesi.' }, { status: 400 });
  }

  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const details = typeof body?.body === 'string' ? body.body.trim() : '';
  const category = typeof body?.category === 'string' ? body.category.trim() : 'genel';

  if (title.length < 3 || details.length < 5) {
    return Response.json(
      { error: 'Geçerli bir soru başlığı ve açıklaması göndermelisiniz.' },
      { status: 400 }
    );
  }

  try {
    const answer = await generateCommunityAiAnswer({
      title,
      body: details,
      category,
    });
    return Response.json({ answer });
  } catch (error) {
    return Response.json({ error: formatFriendlyApiError(error) }, { status: 500 });
  }
}
