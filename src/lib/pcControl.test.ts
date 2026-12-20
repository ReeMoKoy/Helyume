import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOwnerInput,
  checkOwnerRelease,
  clampNormCoord,
  generateDesktopAgentPythonScript,
  generateWindowsOneClickBat,
  isSafeLocalAgentUrl,
  normalizedToPixelCoords,
  sanitizeDesktopAction,
  sanitizeDesktopActions,
  shouldConfirmDone,
  type PcOwnerArbitrator,
} from './pcControl.ts';
import {
  PC_CONTROL_MODEL,
  isModelUnlockedForUser,
  isPcControlModel,
  resolveAccessibleHelyumeModel,
} from './models.ts';
import { POST as pcControlStepPost } from '../../api/pc-control/step.ts';

test('isSafeLocalAgentUrl allows loopback ws/wss endpoints only', () => {
  assert.equal(isSafeLocalAgentUrl('ws://127.0.0.1:8765'), true);
  assert.equal(isSafeLocalAgentUrl('wss://localhost:8765'), true);
  assert.equal(isSafeLocalAgentUrl('ws://[::1]:8765'), true);
  assert.equal(isSafeLocalAgentUrl('ws://evil.example.com:8765'), false);
  assert.equal(isSafeLocalAgentUrl('http://127.0.0.1:8765'), false);
  assert.equal(isSafeLocalAgentUrl('not-a-url'), false);
});

test('clampNormCoord and normalizedToPixelCoords scale 0..1000 cleanly', () => {
  assert.equal(clampNormCoord(-50), 0);
  assert.equal(clampNormCoord(1500), 1000);
  assert.equal(clampNormCoord('abc', 400), 400);

  assert.deepEqual(normalizedToPixelCoords(0, 0, 1920, 1080), { x: 0, y: 0 });
  assert.deepEqual(normalizedToPixelCoords(1000, 1000, 1920, 1080), { x: 1919, y: 1079 });
  assert.deepEqual(normalizedToPixelCoords(500, 500, 1920, 1080), { x: 960, y: 540 });
});

test('sanitizeDesktopAction validates Turkish Q UTF-16 chars, single keys, drag and filters invalid keys', () => {
  assert.deepEqual(
    sanitizeDesktopAction({ type: 'click', x: 1200, y: -10, reason: 'Butona tıkla' }),
    { type: 'click', x: 1000, y: 0, reason: 'Butona tıkla' }
  );

  assert.deepEqual(
    sanitizeDesktopAction({
      type: 'type',
      text: 'Merhaba Dünya! ğüşiöçİĞÜŞÖÇ q Q w x @:/',
      replace: true,
      reason: 'Türkçe Q yaz',
    }),
    {
      type: 'type',
      text: 'Merhaba Dünya! ğüşiöçİĞÜŞÖÇ q Q w x @:/',
      replace: true,
      reason: 'Türkçe Q yaz',
    }
  );

  assert.deepEqual(
    sanitizeDesktopAction({
      type: 'scroll',
      x: 520,
      y: 480,
      dy: -400,
      reason: 'Listeyi kaydır',
    }),
    {
      type: 'scroll',
      x: 520,
      y: 480,
      dy: -400,
      reason: 'Listeyi kaydır',
    }
  );

  assert.deepEqual(
    sanitizeDesktopAction({ type: 'key', key: 'q', reason: 'Q tuşuna bas' }),
    { type: 'key', key: 'q', reason: 'Q tuşuna bas' }
  );

  assert.deepEqual(
    sanitizeDesktopAction({ type: 'key', key: 'ğ', reason: 'Ğ tuşuna bas' }),
    { type: 'key', key: 'ğ', reason: 'Ğ tuşuna bas' }
  );

  assert.deepEqual(
    sanitizeDesktopAction({ type: 'hold_key', key: 'w', ms: 9000, reason: 'İleri yürü' }),
    { type: 'hold_key', key: 'w', ms: 5000, reason: 'İleri yürü' }
  );

  assert.deepEqual(
    sanitizeDesktopAction({ type: 'drag', x: 100, y: 200, x2: 800, y2: 900, reason: 'Sürükle' }),
    { type: 'drag', x: 100, y: 200, x2: 800, y2: 900, reason: 'Sürükle' }
  );

  assert.deepEqual(
    sanitizeDesktopAction({ type: 'key', key: 'forbidden_key', reason: 'Tuş bas' }),
    { type: 'key', key: 'enter', reason: 'Tuş bas' }
  );

  assert.deepEqual(
    sanitizeDesktopAction({ type: 'hotkey', keys: ['ctrl', 'badkey', 'l'], reason: 'Adres' }),
    { type: 'hotkey', keys: ['ctrl', 'l'], reason: 'Adres' }
  );

  assert.equal(sanitizeDesktopAction({ type: 'unknown_op' }).type, 'wait');
});

test('sanitizeDesktopActions and shouldConfirmDone prevent premature stopping without fresh-screen double verification', () => {
  const blockedDone = sanitizeDesktopActions(
    [{ type: 'done', reason: 'Erken bitirme' }],
    { allowDone: false, maxSteps: 3 }
  );
  assert.notEqual(blockedDone[0].type, 'done');

  const strippedBatch = sanitizeDesktopActions(
    [
      { type: 'hotkey', keys: ['win'], reason: 'Başlat' },
      { type: 'type', text: 'Not Defteri', reason: 'Yaz' },
      { type: 'done', reason: 'Erken bitiş' },
    ],
    { allowDone: true, maxSteps: 3 }
  );
  assert.equal(strippedBatch.length, 2);
  assert.equal(strippedBatch.some((a) => a.type === 'done'), false);

  // Turn 0 cannot finish
  assert.deepEqual(
    shouldConfirmDone({
      executedSteps: 0,
      checklistCount: 2,
      completedChecklistCount: 2,
      verifyCompletion: false,
      actions: [{ type: 'done', reason: 'Tamamlandı' }],
    }),
    { canFinishNow: false, needsVerificationPass: false }
  );

  // First completion trigger requires fresh-screen verify pass
  assert.deepEqual(
    shouldConfirmDone({
      executedSteps: 4,
      verifyCompletion: false,
      actions: [{ type: 'done', reason: 'Tamamlandı' }],
    }),
    { canFinishNow: false, needsVerificationPass: true }
  );

  // Confirmed only when verifyCompletion=true
  assert.deepEqual(
    shouldConfirmDone({
      executedSteps: 4,
      verifyCompletion: true,
      actions: [{ type: 'done', reason: 'Tamamlandı', evidence: 'Sayfa yüklendi' }],
    }),
    { canFinishNow: true, needsVerificationPass: false }
  );
});

test('owner arbitrator yields immediately on input and releases after delay', () => {
  let state: PcOwnerArbitrator = {
    ownerOverride: false,
    resumeAtMs: null,
    resumeDelayMs: 2500,
  };

  state = applyOwnerInput(state, 1000);
  assert.equal(state.ownerOverride, true);
  assert.equal(state.resumeAtMs, 3500);

  assert.equal(checkOwnerRelease(state, 3499).ownerOverride, true);
  const released = checkOwnerRelease(state, 3500);
  assert.equal(released.ownerOverride, false);
  assert.equal(released.resumeAtMs, null);
});

test('generated Python v5.1 agent enforces 1600p AI grid, screenDiffPct, replace-text, bottom-right HUD, and voice notification', () => {
  const script = generateDesktopAgentPythonScript(0);
  assert.ok(script.includes('AGENT_VERSION = "5.1"'));
  assert.ok(script.includes('HOST = "127.0.0.1"'));
  assert.ok(script.includes('PAIRING_TOKEN = secrets.token_hex(6)'));
  assert.ok(script.includes('SetProcessDpiAwareness(2)'));
  assert.ok(script.includes('utf-16-le'));
  assert.ok(script.includes('KEYBOARD_LAYOUT = "tr-q"'));
  assert.ok(script.includes('KEYEVENTF_UNICODE'));
  assert.ok(script.includes('1600, 900'));
  assert.ok(script.includes('annotate_ai_frame'));
  assert.ok(script.includes('screenDiffPct'));
  assert.ok(script.includes('aiImageBase64'));
  assert.ok(script.includes('replace_existing'));
  assert.ok(script.includes('pyautogui.press("backspace")'));
  assert.ok(script.includes('pyautogui.press("enter")'));
  assert.ok(script.includes('sw - win_w - 18'));
  assert.ok(script.includes('ai_acting_until'));
  assert.ok(script.includes('HelyumeOverlay'));
  assert.ok(script.includes('speak_turkish_async'));
  assert.ok(script.includes('Bitti Efendim!'));
  assert.ok(script.includes('easeOutQuad'));
  assert.ok(script.includes('async def handler(ws, _path=None):'));
  assert.ok(
    script.indexOf('global RESUME_DELAY_SEC') <
      script.indexOf('"resumeDelaySec": RESUME_DELAY_SEC')
  );

  const bat = generateWindowsOneClickBat(0);
  assert.ok(bat.includes('@echo off'));
  assert.ok(bat.includes('websockets pyautogui pynput mss pillow'));
  assert.ok(bat.includes('FromBase64String'));
  assert.ok(bat.includes('LOCALAPPDATA'));
  assert.ok(bat.includes("GetFolderPath('Desktop')"));
  assert.ok(bat.includes('RJ-Helyume PC.lnk'));
  assert.ok(bat.includes('helyume_pc_agent.py'));
});

test('POST /api/pc-control/step validates JSON, instruction length and screenshot', async () => {
  const badJson = await pcControlStepPost(
    new Request('http://localhost/api/pc-control/step', { method: 'POST', body: '{bad' })
  );
  assert.equal(badJson.status, 400);

  const shortInstruction = await pcControlStepPost(
    new Request('http://localhost/api/pc-control/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruction: 'a', screenshotBase64: 'x'.repeat(64) }),
    })
  );
  assert.equal(shortInstruction.status, 400);

  const missingShot = await pcControlStepPost(
    new Request('http://localhost/api/pc-control/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruction: 'Chrome tarayıcısını aç' }),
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
