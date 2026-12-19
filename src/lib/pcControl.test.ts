import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOwnerInput,
  checkOwnerRelease,
  clampNormCoord,
  generateDesktopAgentPythonScript,
  isSafeLocalAgentUrl,
  normalizedToPixelCoords,
  sanitizeDesktopAction,
  sanitizeDesktopActions,
  type PcOwnerArbitrator,
} from './pcControl.ts';
import {
  PC_CONTROL_MODEL,
  isModelUnlockedForUser,
  isPcControlModel,
  resolveAccessibleHelyumeModel,
} from './models.ts';
import { POST as pcControlStepPost } from '../../api/pc-control/step.ts';

test('isSafeLocalAgentUrl strictly allows loopback ws/wss endpoints only', () => {
  assert.equal(isSafeLocalAgentUrl('ws://127.0.0.1:8765'), true);
  assert.equal(isSafeLocalAgentUrl('wss://localhost:8765'), true);
  assert.equal(isSafeLocalAgentUrl('ws://[::1]:8765'), true);
  assert.equal(isSafeLocalAgentUrl('ws://evil.example.com:8765'), false);
  assert.equal(isSafeLocalAgentUrl('http://127.0.0.1:8765'), false);
  assert.equal(isSafeLocalAgentUrl('not-a-url'), false);
});

test('clampNormCoord and normalizedToPixelCoords scale 0..1000 safely', () => {
  assert.equal(clampNormCoord(-50), 0);
  assert.equal(clampNormCoord(1500), 1000);
  assert.equal(clampNormCoord('abc', 400), 400);

  assert.deepEqual(normalizedToPixelCoords(0, 0, 1920, 1080), { x: 0, y: 0 });
  assert.deepEqual(normalizedToPixelCoords(1000, 1000, 1920, 1080), { x: 1919, y: 1079 });
  assert.deepEqual(normalizedToPixelCoords(500, 500, 1920, 1080), { x: 960, y: 540 });
});

test('sanitizeDesktopAction validates Turkish Q chars, Q key, hold_key, drag and filters invalid keys', () => {
  assert.deepEqual(
    sanitizeDesktopAction({ type: 'click', x: 1200, y: -10, reason: 'Butona tıkla' }),
    { type: 'click', x: 1000, y: 0, reason: 'Butona tıkla' }
  );

  assert.deepEqual(
    sanitizeDesktopAction({ type: 'type', text: 'Merhaba Dünya! ğüşiöçİĞÜŞÖÇ @:/', reason: 'Türkçe Q yaz' }),
    { type: 'type', text: 'Merhaba Dünya! ğüşiöçİĞÜŞÖÇ @:/', reason: 'Türkçe Q yaz' }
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
    sanitizeDesktopAction({ type: 'hotkey', keys: ['ctrl', 'badkey', 'l'], reason: 'Adres çubuğu' }),
    { type: 'hotkey', keys: ['ctrl', 'l'], reason: 'Adres çubuğu' }
  );

  assert.deepEqual(
    sanitizeDesktopAction({ type: 'scroll', dy: -5000, reason: 'Aşağı kaydır' }),
    { type: 'scroll', dy: -1200, reason: 'Aşağı kaydır' }
  );

  assert.deepEqual(
    sanitizeDesktopAction({ type: 'done', reason: 'Görev bitti', evidence: 'Pencere açık' }),
    { type: 'done', reason: 'Görev bitti', evidence: 'Pencere açık' }
  );

  assert.equal(sanitizeDesktopAction({ type: 'unknown_op' }).type, 'wait');
});

test('sanitizeDesktopActions caps batches and strips premature done when combined with actions', () => {
  const batch = sanitizeDesktopActions(
    [
      { type: 'hotkey', keys: ['win'], reason: 'Başlat' },
      { type: 'type', text: 'Not Defteri', reason: 'Yaz' },
      { type: 'done', reason: 'Erken bitirme denemesi' },
    ],
    3
  );
  assert.equal(batch.length, 2);
  assert.equal(batch[0].type, 'hotkey');
  assert.equal(batch[1].text, 'Not Defteri');

  const doneOnly = sanitizeDesktopActions([{ type: 'done', reason: 'Tamamlandı' }], 3);
  assert.equal(doneOnly.length, 1);
  assert.equal(doneOnly[0].type, 'done');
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

test('generated Python v3.0 desktop agent enforces security, Win32 SendInput Unicode Turkish Q, and 1280x720 capture', () => {
  const script = generateDesktopAgentPythonScript(4);
  assert.ok(script.includes('HOST = "127.0.0.1"'));
  assert.ok(script.includes('PAIRING_TOKEN = secrets.token_hex(6)'));
  assert.ok(script.includes('pyautogui.FAILSAFE = True'));
  assert.ok(script.includes('RESUME_DELAY_SEC = 4'));
  assert.ok(script.includes('secrets.compare_digest'));
  assert.ok(script.includes('KEYBOARD_LAYOUT = "tr-q"'));
  assert.ok(script.includes('KEYEVENTF_UNICODE'));
  assert.ok(script.includes('send_unicode_text_win32'));
  assert.ok(script.includes('1280, 720'));
  assert.ok(script.includes('"cursorX"'));
  assert.ok(script.includes('"q"'));
  assert.ok(script.includes('hold_key'));
  assert.ok(script.includes('drag'));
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
      body: JSON.stringify({ instruction: 'Tarayıcıyı aç' }),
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
