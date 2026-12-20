import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFallbackVideoSummary,
  formatGameAssetsForPrompt,
  mergeGameAssets,
  sanitizeCropBoxNorm,
  sanitizeGameAssetDetections,
  slugifyAssetKey,
  type GameMemoryAsset,
} from './gameMemory.ts';
import { POST as gameScanPost } from '../../api/pc-control/game-scan.ts';
import { POST as videoSummaryPost } from '../../api/pc-control/video-summary.ts';

test('slugifyAssetKey generates stable coordinate-free keys with Turkish characters', () => {
  const key = slugifyAssetKey('Hay Day', 'machine', 'Fırın / Ekmekçi');
  assert.equal(key, 'hay-day-machine-fırın-ekmekçi');
});

test('sanitizeCropBoxNorm orders and clamps coordinates inside [0, 1000]', () => {
  const box = sanitizeCropBoxNorm({ x1: 600, y1: 500, x2: 120, y2: 1200 });
  assert.ok(box);
  assert.equal(box.x1, 120);
  assert.equal(box.x2, 600);
  assert.equal(box.y1, 500);
  assert.equal(box.y2, 1000);
});

test('sanitizeGameAssetDetections normalizes kinds and preserves recipe metadata', () => {
  const list = sanitizeGameAssetDetections([
    {
      name: 'Fırın',
      kind: 'makine',
      x1: 100,
      y1: 200,
      x2: 320,
      y2: 410,
      note: 'Kurabiye ve ekmek üretir',
    },
    {
      name: 'Kurabiye',
      kind: 'item',
      parentMachine: 'Fırın',
      recipeNeeds: ['Buğday', 'Esmer Şeker', 'Buğday'],
      cropBox: { x1: 400, y1: 300, x2: 520, y2: 440 },
    },
    {
      name: '',
      kind: 'item',
      x1: 0,
      y1: 0,
      x2: 100,
      y2: 100,
    },
  ]);

  assert.equal(list.length, 2);
  assert.equal(list[0].kind, 'machine');
  assert.equal(list[1].kind, 'item');
  assert.equal(list[1].parentMachine, 'Fırın');
  assert.deepEqual(list[1].recipeNeeds, ['Buğday', 'Esmer Şeker']);
});

test('mergeGameAssets unions recipeNeeds and preserves existing thumbnail if incoming is empty', () => {
  const existing: GameMemoryAsset[] = [
    {
      id: 'hay-day-item-kurabiye',
      gameName: 'Hay Day',
      name: 'Kurabiye',
      kind: 'item',
      imageDataUrl: 'data:image/jpeg;base64,OLD',
      parentMachine: 'Fırın',
      recipeNeeds: ['Buğday'],
      capturedAt: 100,
    },
  ];
  const incoming: GameMemoryAsset[] = [
    {
      id: 'hay-day-item-kurabiye',
      gameName: 'Hay Day',
      name: 'Kurabiye',
      kind: 'item',
      imageDataUrl: '',
      recipeNeeds: ['Esmer Şeker', 'Yumurta'],
      capturedAt: 200,
    },
  ];

  const merged = mergeGameAssets(existing, incoming);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].imageDataUrl, 'data:image/jpeg;base64,OLD');
  assert.deepEqual(merged[0].recipeNeeds, ['Buğday', 'Esmer Şeker', 'Yumurta']);
  assert.equal('x' in merged[0], false);
  assert.equal('y' in merged[0], false);
  assert.equal('cropBox' in merged[0], false);
});

test('formatGameAssetsForPrompt omits all coordinates and includes recursive recipe links', () => {
  const assets: GameMemoryAsset[] = [
    {
      id: 'm1',
      gameName: 'Hay Day',
      name: 'Fırın',
      kind: 'machine',
      imageDataUrl: 'data:image/jpeg;base64,AAA',
      capturedAt: 10,
    },
    {
      id: 'i1',
      gameName: 'Hay Day',
      name: 'Kurabiye',
      kind: 'item',
      imageDataUrl: 'data:image/jpeg;base64,BBB',
      parentMachine: 'Fırın',
      recipeNeeds: ['Buğday', 'Esmer Şeker'],
      capturedAt: 20,
    },
  ];

  const prompt = formatGameAssetsForPrompt(assets, 'Hay Day');
  assert.match(prompt, /KOORDİNAT YOK/);
  assert.match(prompt, /Fırın/);
  assert.match(prompt, /Kurabiye \[Makine: Fırın\] \[Gereken: Buğday \+ Esmer Şeker\]/);
  assert.doesNotMatch(prompt, /@\(/);
  assert.doesNotMatch(prompt, /x1|y1|cropBox/);
});

test('buildFallbackVideoSummary summarizes duration, steps, and captured photos', () => {
  const text = buildFallbackVideoSummary({
    instruction: "Hay Day'de fırından kurabiye üret",
    stepsTaken: ['drag — fırını ara', 'click — fırına tıkla'],
    capturedAssetNames: ['Fırın', 'Kurabiye'],
    durationSec: 24.4,
  });
  assert.match(text, /24 saniye/);
  assert.match(text, /2 hamle/);
  assert.match(text, /Fırın, Kurabiye/);
});

test('game-scan and video-summary API handlers reject invalid payloads with 400', async () => {
  const scanRes = await gameScanPost(
    new Request('http://localhost/api/pc-control/game-scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
  );
  assert.equal(scanRes.status, 400);

  const summaryRes = await videoSummaryPost(
    new Request('http://localhost/api/pc-control/video-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruction: '' }),
    })
  );
  assert.equal(summaryRes.status, 400);
});

test('quota helpers distinguish daily Free Tier exhaustion from transient RPM bursts', async () => {
  const { isDailyQuotaExhaustedError, isQuotaExhaustedError } = await import(
    '../../server/gemini.ts'
  );
  const { resolvePcPresetSettings } = await import('./models.ts');

  const dailyErr = new Error(
    '429 Rate limit exceeded for model gemini-3-flash (limit: 20 requests per day on Free Tier). Please retry in 12h3m58s.'
  );
  const rpmErr = new Error('429 Rate limit exceeded. Please retry in 6s.');
  const otherErr = new Error('Network reset');

  assert.equal(isQuotaExhaustedError(dailyErr), true);
  assert.equal(isDailyQuotaExhaustedError(dailyErr), true);
  assert.equal(isQuotaExhaustedError(rpmErr), true);
  assert.equal(isDailyQuotaExhaustedError(rpmErr), false);
  assert.equal(isQuotaExhaustedError(otherErr), false);
  assert.equal(resolvePcPresetSettings('default').primaryModel, 'gemini-3.1-flash-lite-preview');
});
