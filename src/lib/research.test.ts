import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HELYUME_MODEL,
  GUEST_HELYUME_MODEL,
  HELYUME_MODELS,
  isModelUnlockedForUser,
  resolveAccessibleHelyumeModel,
  resolveHelyumeModel,
} from './models';
import {
  formatFriendlyApiError,
  isFastCasualPrompt,
  isTransientGeminiError,
  isValidMediaAttachment,
  parseSseChunk,
  sanitizeChatTurns,
} from './research';
import { parseInlineMarkdown, parseMarkdownBlocks } from './markdown';
import {
  buildAttachmentSummary,
  deriveConversationTitle,
  sanitizeConversationTitle,
} from './storage';
import { GET as healthGet } from '../../api/health';
import { POST as chatPost } from '../../api/chat';
import { POST as titlePost } from '../../api/chat/title';
import { POST as liveTurnPost } from '../../api/live-turn';
import { POST as communityAiPost } from '../../api/community/ai-answer';

test('model registry contains RJ-Helyume Flash, Pro, Ultra, and Control with legacy mapping', () => {
  assert.equal(HELYUME_MODELS.length, 4);
  assert.deepEqual(
    HELYUME_MODELS.map((m) => m.name),
    ['RJ-Helyume Flash', 'RJ-Helyume Pro', 'RJ-Helyume Ultra', 'RJ-Helyume Control']
  );
  assert.equal(DEFAULT_HELYUME_MODEL, 'helyume-aura');
  assert.equal(resolveHelyumeModel('helyume-crush').name, 'RJ-Helyume Flash');
  assert.equal(resolveHelyumeModel('helyume-aura').name, 'RJ-Helyume Pro');
  assert.equal(resolveHelyumeModel('helyume-void').name, 'RJ-Helyume Ultra');
  assert.equal(resolveHelyumeModel('helyume-1-pro').id, 'helyume-aura');
  assert.equal(resolveHelyumeModel('helyume-1-ultra').id, 'helyume-void');
  assert.equal(resolveHelyumeModel('unknown').id, DEFAULT_HELYUME_MODEL);

  assert.equal(GUEST_HELYUME_MODEL, 'helyume-crush');
  assert.equal(isModelUnlockedForUser('helyume-crush', false), true);
  assert.equal(isModelUnlockedForUser('helyume-aura', false), false);
  assert.equal(isModelUnlockedForUser('helyume-void', false), false);
  assert.equal(isModelUnlockedForUser('helyume-crush', true), true);
  assert.equal(isModelUnlockedForUser('helyume-aura', true), true);
  assert.equal(isModelUnlockedForUser('helyume-void', true), true);
  assert.equal(resolveAccessibleHelyumeModel('helyume-void', false).id, 'helyume-crush');
  assert.equal(resolveAccessibleHelyumeModel('helyume-void', true).id, 'helyume-void');
});

test('isFastCasualPrompt identifies short greetings vs structured planning or factual prompts', () => {
  assert.equal(isFastCasualPrompt('selam'), true);
  assert.equal(isFastCasualPrompt('selam naparsın'), true);
  assert.equal(isFastCasualPrompt('Merhaba nasılsın?'), true);
  assert.equal(isFastCasualPrompt('Bugün için çalışma planı hazırla'), false);
  assert.equal(isFastCasualPrompt('Kuantum bilgisayar nedir?'), false);
  assert.equal(isFastCasualPrompt('TypeScript ile debounce fonksiyonu yaz'), false);
});

test('parseSseChunk handles split frames across chunks for thinking status and deltas', () => {
  const part1 =
    'data: {"type":"status","phase":"thinking","label":"Düşünüyor..."}\n\ndata: {"type":"de';
  const part2 =
    'lta","text":"Merhaba"}\n\ndata: {"type":"done","engine":"api","durationMs":420}\n\n';

  const res1 = parseSseChunk(part1, '');
  assert.equal(res1.events.length, 1);
  assert.deepEqual(res1.events[0], {
    type: 'status',
    phase: 'thinking',
    label: 'Düşünüyor...',
  });

  const res2 = parseSseChunk(part2, res1.carry);
  assert.equal(res2.events.length, 2);
  assert.deepEqual(res2.events[0], { type: 'delta', text: 'Merhaba' });
  assert.deepEqual(res2.events[1], {
    type: 'done',
    engine: 'api',
    durationMs: 420,
  });
  assert.equal(res2.carry, '');
});

test('parseMarkdownBlocks and parseInlineMarkdown render headings, lists, tables, and links', () => {
  const md = [
    '### Özet',
    '',
    'Bu **önemli** bir [kaynak](https://example.com) ve `kod`.',
    '',
    '| Özellik | Değer |',
    '| :--- | :--- |',
    '| Hız | Yüksek |',
    '',
    '- Madde bir',
    '- Madde iki',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 4);
  assert.deepEqual(blocks[0], { type: 'heading', level: 3, text: 'Özet' });
  assert.deepEqual(blocks[2], {
    type: 'table',
    headers: ['Özellik', 'Değer'],
    rows: [['Hız', 'Yüksek']],
  });
  assert.deepEqual(blocks[3], { type: 'ul', items: ['Madde bir', 'Madde iki'] });

  const inline = parseInlineMarkdown('Bu **önemli** bir [kaynak](https://example.com) ve `kod`.');
  assert.equal(inline.some((s) => s.type === 'bold' && s.text === 'önemli'), true);
  assert.equal(inline.some((s) => s.type === 'link' && s.url === 'https://example.com'), true);
  assert.equal(inline.some((s) => s.type === 'code' && s.text === 'kod'), true);

  const olBlocks = parseMarkdownBlocks('4. Dördüncü adım\n5. Beşinci adım');
  assert.deepEqual(olBlocks, [
    { type: 'ol', items: ['Dördüncü adım', 'Beşinci adım'], start: 4 },
  ]);
});

test('isTransientGeminiError and formatFriendlyApiError translate raw 503 JSON cleanly', () => {
  const raw503 = new Error(
    '{"error":{"message":"{\\n  \\"error\\": {\\n    \\"code\\": 503,\\n    \\"message\\": \\"This model is currently experiencing high demand.\\",\\n    \\"status\\": \\"UNAVAILABLE\\"\\n  }\\n}","code":503,"status":"Service Unavailable"}}'
  );
  assert.equal(isTransientGeminiError(raw503), true);
  const friendly = formatFriendlyApiError(raw503);
  assert.doesNotMatch(friendly, /UNAVAILABLE/);
  assert.match(friendly, /503/);
  assert.match(friendly, /yoğunluk/);
});

test('deriveConversationTitle and sanitizeConversationTitle clean AI headings cleanly', () => {
  assert.equal(deriveConversationTitle('   selam   naparsın  '), 'selam naparsın');
  assert.equal(deriveConversationTitle(''), 'Yeni Sohbet');
  assert.equal(deriveConversationTitle('a'.repeat(60)).length, 44);

  assert.equal(
    sanitizeConversationTitle('Başlık: "**Evde İtalyan Pizza Hamuru.**"\n'),
    'Evde İtalyan Pizza Hamuru'
  );
  assert.equal(sanitizeConversationTitle('   ', 'Yedek Başlık'), 'Yedek Başlık');
  const clamped = sanitizeConversationTitle(
    'TypeScript ile REST API geliştirme güvenliği üzerine kapsamlı ve uzun bir rehber'
  );
  assert.ok(clamped.length > 0 && clamped.length <= 48);
});

test('Vercel serverless /api/health, /api/chat, and /api/chat/title handlers validate inputs cleanly', async () => {
  const healthRes = healthGet();
  assert.equal(healthRes.status, 200);
  const healthData = (await healthRes.json()) as { ok: boolean; service: string };
  assert.deepEqual(healthData, { ok: true, service: 'rj-helyume' });

  const badTitleJson = new Request('http://localhost/api/chat/title', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad-json',
  });
  assert.equal((await titlePost(badTitleJson)).status, 400);

  const emptyTitleReq = new Request('http://localhost/api/chat/title', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: '   ' }),
  });
  assert.equal((await titlePost(emptyTitleReq)).status, 400);

  const invalidJsonReq = new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{invalid-json',
  });
  const invalidJsonRes = await chatPost(invalidJsonReq);
  assert.equal(invalidJsonRes.status, 400);
  const invalidJsonData = (await invalidJsonRes.json()) as { error: string };
  assert.match(invalidJsonData.error, /JSON/);

  const emptyMsgsReq = new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [], model: 'helyume-void' }),
  });
  const emptyMsgsRes = await chatPost(emptyMsgsReq);
  assert.equal(emptyMsgsRes.status, 400);
  const emptyMsgsData = (await emptyMsgsRes.json()) as { error: string };
  assert.match(emptyMsgsData.error, /mesaj/);

  const emptyLiveReq = new Request('http://localhost/api/live-turn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const emptyLiveRes = await liveTurnPost(emptyLiveReq);
  assert.equal(emptyLiveRes.status, 400);
  const emptyLiveData = (await emptyLiveRes.json()) as { error: string };
  assert.match(emptyLiveData.error, /Ses/);

  const badCommunityReq = new Request('http://localhost/api/community/ai-answer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'a', body: 'b' }),
  });
  const badCommunityRes = await communityAiPost(badCommunityReq);
  assert.equal(badCommunityRes.status, 400);
});

test('sanitizeChatTurns and buildAttachmentSummary validate image/video attachments cleanly', () => {
  assert.equal(
    isValidMediaAttachment({ kind: 'image', mimeType: 'image/png', dataBase64: 'AAAA' }),
    true
  );
  assert.equal(
    isValidMediaAttachment({ kind: 'video', mimeType: 'video/mp4', dataBase64: 'BBBB' }),
    true
  );
  assert.equal(
    isValidMediaAttachment({ kind: 'image', mimeType: 'application/pdf', dataBase64: 'CCCC' }),
    false
  );

  const turns = sanitizeChatTurns([
    {
      role: 'user',
      content: '',
      attachments: [
        { kind: 'image', mimeType: 'image/jpeg', dataBase64: 'AAAA', name: 'foto.jpg' },
        { kind: 'video', mimeType: 'text/plain', dataBase64: 'BAD' },
      ],
    },
    { role: 'user', content: '   ' },
  ]);

  assert.equal(turns.length, 1);
  assert.equal(turns[0].attachments?.length, 1);
  assert.equal(turns[0].attachments?.[0].mimeType, 'image/jpeg');

  assert.equal(
    buildAttachmentSummary([
      { id: '1', kind: 'image', name: 'ekran.png', mimeType: 'image/png' },
      { id: '2', kind: 'video', name: 'klip.mp4', mimeType: 'video/mp4' },
    ]),
    'Görsel: ekran.png, Video: klip.mp4'
  );
});
