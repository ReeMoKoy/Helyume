import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOwnerInput,
  checkOwnerRelease,
  clampNormCoord,
  evaluateSafeMath,
  sanitizeOperatorAction,
  sanitizeOperatorActions,
  type PcOwnerArbitrator,
} from './pcControl.ts';
import {
  PC_CONTROL_MODEL,
  isModelUnlockedForUser,
  isPcControlModel,
  resolveAccessibleHelyumeModel,
} from './models.ts';
import { POST as pcControlStepPost } from '../../api/pc-control/step.ts';

test('clampNormCoord clamps out-of-range coordinates safely', () => {
  assert.equal(clampNormCoord(-50), 0);
  assert.equal(clampNormCoord(1500), 1000);
  assert.equal(clampNormCoord('abc', 400), 400);
});

test('sanitizeOperatorAction preserves Turkish Q characters and validates workspace tools', () => {
  assert.deepEqual(
    sanitizeOperatorAction({
      type: 'write_note',
      title: 'Günlük Plan',
      content: 'Merhaba Dünya! çğıİöşü ÇĞÖŞÜ q Q w x @:/',
      reason: 'Türkçe Q not yaz',
    }),
    {
      type: 'write_note',
      title: 'Günlük Plan',
      content: 'Merhaba Dünya! çğıİöşü ÇĞÖŞÜ q Q w x @:/',
      append: false,
      reason: 'Türkçe Q not yaz',
    }
  );

  assert.deepEqual(
    sanitizeOperatorAction({
      type: 'web_search',
      query: 'güncel dolar kuru',
      reason: 'Web araştırması yap',
    }),
    {
      type: 'web_search',
      query: 'güncel dolar kuru',
      reason: 'Web araştırması yap',
    }
  );

  assert.deepEqual(
    sanitizeOperatorAction({
      type: 'write_code',
      language: 'javascript',
      code: 'console.log(2 + 2);',
      run: true,
      reason: 'JS kodunu yaz ve çalıştır',
    }),
    {
      type: 'write_code',
      language: 'javascript',
      code: 'console.log(2 + 2);',
      run: true,
      reason: 'JS kodunu yaz ve çalıştır',
    }
  );

  assert.deepEqual(
    sanitizeOperatorAction({
      type: 'run_calc',
      expression: '(1200 * 1.2) + 50',
      reason: 'Hesapla',
    }),
    {
      type: 'run_calc',
      expression: '(1200 * 1.2) + 50',
      reason: 'Hesapla',
    }
  );

  assert.equal(sanitizeOperatorAction({ type: 'unknown_tool' }).type, 'wait');
});

test('sanitizeOperatorActions blocks premature done when allowDone=false or paired with mutating actions', () => {
  const blockedSingle = sanitizeOperatorActions(
    [{ type: 'done', summary: 'Bitti', reason: 'Erken bitiş' }],
    { allowDone: false, maxSteps: 3 }
  );
  assert.equal(blockedSingle.length, 1);
  assert.notEqual(blockedSingle[0].type, 'done');

  const strippedBatch = sanitizeOperatorActions(
    [
      { type: 'web_search', query: 'dolar kuru', reason: 'Araştır' },
      { type: 'done', summary: 'Bitti', reason: 'Erken bitiş' },
    ],
    { allowDone: true, maxSteps: 3 }
  );
  assert.equal(strippedBatch.length, 1);
  assert.equal(strippedBatch[0].type, 'web_search');

  const allowedDone = sanitizeOperatorActions(
    [{ type: 'done', summary: 'Tüm adımlar tamamlandı', reason: 'Doğrulandı' }],
    { allowDone: true, maxSteps: 3 }
  );
  assert.equal(allowedDone[0].type, 'done');
});

test('evaluateSafeMath handles arithmetic cleanly and blocks unsafe strings', () => {
  assert.deepEqual(evaluateSafeMath('(2450 * 1.2) + 380'), { ok: true, result: '3320' });
  assert.deepEqual(evaluateSafeMath('10,5 × 2'), { ok: true, result: '21' });
  assert.equal(evaluateSafeMath('process.exit(1)').ok, false);
  assert.equal(evaluateSafeMath('alert(1)').ok, false);
});

test('owner arbitrator yields immediately on mouse move and releases after delay', () => {
  let state: PcOwnerArbitrator = {
    ownerOverride: false,
    resumeAtMs: null,
    resumeDelayMs: 2500,
  };

  state = applyOwnerInput(state, 1000);
  assert.equal(state.ownerOverride, true);
  assert.equal(state.resumeAtMs, 3500);

  state = applyOwnerInput(state, 2000);
  assert.equal(state.resumeAtMs, 4500);

  assert.equal(checkOwnerRelease(state, 4499).ownerOverride, true);
  const released = checkOwnerRelease(state, 4500);
  assert.equal(released.ownerOverride, false);
  assert.equal(released.resumeAtMs, null);
});

test('POST /api/pc-control/step validates JSON, operator instruction, web_search query, and screen_copilot image', async () => {
  const badJson = await pcControlStepPost(
    new Request('http://localhost/api/pc-control/step', { method: 'POST', body: '{bad' })
  );
  assert.equal(badJson.status, 400);

  const shortInstruction = await pcControlStepPost(
    new Request('http://localhost/api/pc-control/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'operator_turn', instruction: 'a' }),
    })
  );
  assert.equal(shortInstruction.status, 400);

  const shortQuery = await pcControlStepPost(
    new Request('http://localhost/api/pc-control/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'web_search', query: 'x' }),
    })
  );
  assert.equal(shortQuery.status, 400);

  const missingShot = await pcControlStepPost(
    new Request('http://localhost/api/pc-control/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'screen_copilot', instruction: 'Tarayıcıyı aç' }),
    })
  );
  assert.equal(missingShot.status, 400);
});

test('RJ-Helyume Control model is properly flagged and accessible to guests', () => {
  assert.equal(isPcControlModel(PC_CONTROL_MODEL), true);
  assert.equal(isPcControlModel('helyume-aura'), false);
  assert.equal(isModelUnlockedForUser(PC_CONTROL_MODEL, false), true);
  assert.equal(resolveAccessibleHelyumeModel(PC_CONTROL_MODEL, false).id, PC_CONTROL_MODEL);
});
