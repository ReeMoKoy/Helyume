export type PcControlMode = 'disconnected' | 'connected';
export type PcEngineMode = 'smart' | 'fast';

export type DesktopActionType =
  | 'click'
  | 'double_click'
  | 'right_click'
  | 'move'
  | 'drag'
  | 'type'
  | 'key'
  | 'hold_key'
  | 'hotkey'
  | 'scroll'
  | 'wait'
  | 'done';

export interface DesktopAction {
  type: DesktopActionType;
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  text?: string;
  key?: string;
  keys?: string[];
  dy?: number;
  ms?: number;
  evidence?: string;
  reason: string;
}

export interface DesktopChecklistItem {
  id: string;
  label: string;
  status: 'pending' | 'in_progress' | 'done';
}

export interface DesktopAgentLogEntry {
  id: string;
  time: string;
  kind: 'info' | 'thought' | 'action' | 'owner' | 'verify' | 'done' | 'error';
  title: string;
  detail?: string;
  meta?: string;
}

export const DESKTOP_AGENT_VERSION = '4.0';
export const DEFAULT_AGENT_WS_URL = 'ws://127.0.0.1:8765';
export const DEFAULT_OWNER_RESUME_DELAY_SEC = 2.5;
export const DELAY_OPTIONS = [1.5, 2.5, 4] as const;
export const DEFAULT_STEP_LIMIT = 40;
export const STEP_LIMIT_OPTIONS = [25, 40, 80] as const;

const ALLOWED_ACTION_TYPES = new Set<DesktopActionType>([
  'click',
  'double_click',
  'right_click',
  'move',
  'drag',
  'type',
  'key',
  'hold_key',
  'hotkey',
  'scroll',
  'wait',
  'done',
]);

const ALLOWED_NAMED_KEYS = new Set([
  'enter',
  'return',
  'tab',
  'escape',
  'esc',
  'space',
  'backspace',
  'delete',
  'up',
  'down',
  'left',
  'right',
  'home',
  'end',
  'pageup',
  'pagedown',
  'win',
  'winleft',
  'ctrl',
  'alt',
  'shift',
  'capslock',
  'f1',
  'f2',
  'f3',
  'f4',
  'f5',
  'f6',
  'f7',
  'f8',
  'f9',
  'f10',
  'f11',
  'f12',
]);

export function clampNormCoord(value: unknown, fallback = 500): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

export function normalizedToPixelCoords(
  normX: number,
  normY: number,
  screenWidth: number,
  screenHeight: number
): { x: number; y: number } {
  const w = Math.max(1, Math.round(screenWidth));
  const h = Math.max(1, Math.round(screenHeight));
  const x = Math.min(w - 1, Math.max(0, Math.round((clampNormCoord(normX) / 1000) * w)));
  const y = Math.min(h - 1, Math.max(0, Math.round((clampNormCoord(normY) / 1000) * h)));
  return { x, y };
}

export function isSafeLocalAgentUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function sanitizeKeyName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (ALLOWED_NAMED_KEYS.has(lower)) return lower;
  // Single Unicode/Turkish Q character (q, w, x, ç, ğ, ı, İ, ö, ş, ü, 0-9, etc.)
  if ([...trimmed].length === 1 && !/[\r\n\t]/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function sanitizeDesktopAction(raw: unknown): DesktopAction {
  if (!raw || typeof raw !== 'object') {
    return { type: 'wait', ms: 500, reason: 'Ekran durumu kontrol ediliyor' };
  }
  const rec = raw as Record<string, unknown>;
  const rawType = typeof rec.type === 'string' ? rec.type.trim().toLowerCase() : 'wait';
  const type: DesktopActionType = ALLOWED_ACTION_TYPES.has(rawType as DesktopActionType)
    ? (rawType as DesktopActionType)
    : 'wait';
  const reason =
    typeof rec.reason === 'string' && rec.reason.trim()
      ? rec.reason.trim().slice(0, 180)
      : 'Adım uygulanıyor';

  if (
    type === 'click' ||
    type === 'double_click' ||
    type === 'right_click' ||
    type === 'move'
  ) {
    return {
      type,
      x: clampNormCoord(rec.x, 500),
      y: clampNormCoord(rec.y, 500),
      reason,
    };
  }

  if (type === 'drag') {
    return {
      type,
      x: clampNormCoord(rec.x, 400),
      y: clampNormCoord(rec.y, 400),
      x2: clampNormCoord(rec.x2, 600),
      y2: clampNormCoord(rec.y2, 600),
      reason,
    };
  }

  if (type === 'type') {
    const text = typeof rec.text === 'string' ? rec.text.slice(0, 2000) : '';
    if (!text) {
      return { type: 'wait', ms: 350, reason: 'Yazılacak metin bekleniyor' };
    }
    return { type, text, reason };
  }

  if (type === 'key') {
    const key = sanitizeKeyName(rec.key) ?? 'enter';
    return { type, key, reason };
  }

  if (type === 'hold_key') {
    const key = sanitizeKeyName(rec.key) ?? 'w';
    const rawMs = typeof rec.ms === 'number' ? rec.ms : Number(rec.ms);
    const ms = Number.isFinite(rawMs) ? Math.max(100, Math.min(5000, Math.round(rawMs))) : 600;
    return { type, key, ms, reason };
  }

  if (type === 'hotkey') {
    const keys = Array.isArray(rec.keys)
      ? rec.keys
          .map((k) => sanitizeKeyName(k))
          .filter((k): k is string => Boolean(k))
          .slice(0, 4)
      : [];
    if (keys.length === 0) {
      return { type: 'key', key: 'enter', reason };
    }
    return { type, keys, reason };
  }

  if (type === 'scroll') {
    const rawDy = typeof rec.dy === 'number' ? rec.dy : Number(rec.dy);
    const dy = Number.isFinite(rawDy) ? Math.max(-1200, Math.min(1200, Math.round(rawDy))) : -300;
    return { type, dy, reason };
  }

  if (type === 'done') {
    const evidence =
      typeof rec.evidence === 'string' && rec.evidence.trim()
        ? rec.evidence.trim().slice(0, 220)
        : undefined;
    return { type: 'done', ...(evidence ? { evidence } : {}), reason };
  }

  const rawMs = typeof rec.ms === 'number' ? rec.ms : Number(rec.ms);
  const ms = Number.isFinite(rawMs) ? Math.max(150, Math.min(4000, Math.round(rawMs))) : 550;
  return { type: 'wait', ms, reason };
}

export function sanitizeDesktopActions(
  raw: unknown,
  options?: { allowDone?: boolean; maxSteps?: number }
): DesktopAction[] {
  const cap = Math.max(1, Math.min(4, options?.maxSteps ?? 3));
  const allowDone = options?.allowDone ?? true;

  if (Array.isArray(raw)) {
    const list = raw.slice(0, cap).map((item) => sanitizeDesktopAction(item));
    // Never allow done alongside real actions, or when caller forbids premature done
    const filtered =
      list.length > 1 || !allowDone
        ? list.filter((action) => action.type !== 'done')
        : list;
    if (filtered.length > 0) return filtered;
    if (list.length > 0 && allowDone) return [list[0]];
    return [{ type: 'wait', ms: 600, reason: 'Kalan adımlar doğrulanıyor' }];
  }

  if (raw && typeof raw === 'object') {
    const single = sanitizeDesktopAction(raw);
    if (single.type === 'done' && !allowDone) {
      return [{ type: 'wait', ms: 600, reason: 'Kalan adımlar doğrulanıyor' }];
    }
    return [single];
  }

  return [{ type: 'wait', ms: 500, reason: 'Ekran durumu kontrol ediliyor' }];
}

export function shouldConfirmDone(params: {
  executedSteps: number;
  checklistCount: number;
  completedChecklistCount: number;
  verifyCompletion: boolean;
  actions: DesktopAction[];
}): {
  canFinishNow: boolean;
  needsVerificationPass: boolean;
} {
  const isDoneOnly = params.actions.length === 1 && params.actions[0].type === 'done';
  if (!isDoneOnly) {
    return { canFinishNow: false, needsVerificationPass: false };
  }
  if (params.executedSteps <= 0) {
    return { canFinishNow: false, needsVerificationPass: false };
  }
  if (params.checklistCount > 0 && params.completedChecklistCount < params.checklistCount) {
    return { canFinishNow: false, needsVerificationPass: false };
  }
  if (!params.verifyCompletion) {
    return { canFinishNow: false, needsVerificationPass: true };
  }
  return { canFinishNow: true, needsVerificationPass: false };
}

export interface PcOwnerArbitrator {
  ownerOverride: boolean;
  resumeAtMs: number | null;
  resumeDelayMs: number;
}

export function applyOwnerInput(
  state: PcOwnerArbitrator,
  nowMs: number
): PcOwnerArbitrator {
  return {
    ...state,
    ownerOverride: true,
    resumeAtMs: nowMs + state.resumeDelayMs,
  };
}

export function checkOwnerRelease(
  state: PcOwnerArbitrator,
  nowMs: number
): PcOwnerArbitrator {
  if (!state.ownerOverride || state.resumeAtMs === null) return state;
  if (nowMs >= state.resumeAtMs) {
    return {
      ...state,
      ownerOverride: false,
      resumeAtMs: null,
    };
  }
  return state;
}

export function generateDesktopAgentPythonScript(defaultResumeDelaySec = 2.5): string {
  const safeDelay = Number.isFinite(defaultResumeDelaySec)
    ? Math.max(0.5, Math.min(10, defaultResumeDelaySec))
    : 2.5;

  return `#!/usr/bin/env python3
"""
RJ-Helyume Ana PC Köprüsü v${DESKTOP_AGENT_VERSION}
- Windows Yüksek DPI (125%/150%/200%) tam piksel hizalaması
- Pure Win32 SendInput UTF-16 Unicode Türkçe Q klavye (ç,ğ,ı,İ,ö,ş,ü,q,Q,w,x,clipboard bağımsız)
- Fiziksel fare/klavye hareketinde anlık AI duraklatma (Owner Arbitration)
- 1440x810 net JPEG ekran yakalama & asenkron yürütme
"""

import asyncio
from concurrent.futures import ThreadPoolExecutor
import base64
import ctypes
import io
import json
import math
import platform
import secrets
import sys
import time

try:
    import mss
    from PIL import Image
    import pyautogui
    from pynput import keyboard as pynput_keyboard
    from pynput import mouse as pynput_mouse
    import websockets
except ImportError as exc:
    print("Eksik paket:", exc)
    print("Kurmak için şu komutu çalıştırın:")
    print("  pip install websockets pyautogui pynput mss pillow")
    sys.exit(1)

AGENT_VERSION = "${DESKTOP_AGENT_VERSION}"
KEYBOARD_LAYOUT = "tr-q"
HOST = "127.0.0.1"
PORT = 8765
PAIRING_TOKEN = secrets.token_hex(6)
RESUME_DELAY_SEC = ${safeDelay}
IS_WINDOWS = platform.system() == "Windows"

if IS_WINDOWS:
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass

pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.02

EXECUTOR = ThreadPoolExecutor(max_workers=2)
last_human_input_ts = 0.0
ai_acting_until = 0.0
last_mouse_pos = None

KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
INPUT_KEYBOARD = 1


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", ctypes.c_ushort),
        ("wScan", ctypes.c_ushort),
        ("dwFlags", ctypes.c_ulong),
        ("time", ctypes.c_ulong),
        ("dwExtraInfo", ctypes.c_size_t),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [("ki", KEYBDINPUT), ("pad", ctypes.c_ubyte * 32)]


class INPUT(ctypes.Structure):
    _fields_ = [("type", ctypes.c_ulong), ("union", _INPUT_UNION)]


def send_unicode_text_win32(text: str):
    if not text:
        return
    utf16_bytes = text.encode("utf-16-le")
    code_units = [
        int.from_bytes(utf16_bytes[i : i + 2], "little")
        for i in range(0, len(utf16_bytes), 2)
    ]
    for code in code_units:
        down = INPUT(
            type=INPUT_KEYBOARD,
            union=_INPUT_UNION(
                ki=KEYBDINPUT(wVk=0, wScan=code, dwFlags=KEYEVENTF_UNICODE, time=0, dwExtraInfo=0)
            ),
        )
        up = INPUT(
            type=INPUT_KEYBOARD,
            union=_INPUT_UNION(
                ki=KEYBDINPUT(
                    wVk=0,
                    wScan=code,
                    dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                    time=0,
                    dwExtraInfo=0,
                )
            ),
        )
        ctypes.windll.user32.SendInput(1, ctypes.byref(down), ctypes.sizeof(INPUT))
        ctypes.windll.user32.SendInput(1, ctypes.byref(up), ctypes.sizeof(INPUT))
        time.sleep(0.008)


def mark_human_input():
    global last_human_input_ts
    if time.monotonic() < ai_acting_until:
        return
    last_human_input_ts = time.monotonic()


def on_move(x, y):
    global last_mouse_pos
    if time.monotonic() < ai_acting_until:
        last_mouse_pos = (x, y)
        return
    if last_mouse_pos is None:
        last_mouse_pos = (x, y)
        return
    dist = math.hypot(x - last_mouse_pos[0], y - last_mouse_pos[1])
    last_mouse_pos = (x, y)
    if dist >= 10:
        mark_human_input()


def on_click(x, y, button, pressed):
    if pressed:
        mark_human_input()


def on_scroll(x, y, dx, dy):
    mark_human_input()


def on_press(key):
    mark_human_input()


def owner_remaining_sec() -> float:
    elapsed = time.monotonic() - last_human_input_ts
    if last_human_input_ts > 0 and elapsed < RESUME_DELAY_SEC:
        return round(RESUME_DELAY_SEC - elapsed, 2)
    return 0.0


def clamp(val, lo, hi):
    return max(lo, min(hi, int(val)))


def to_screen_xy(norm_x, norm_y, w, h):
    x = clamp(round((max(0, min(1000, norm_x)) / 1000.0) * w), 0, w - 1)
    y = clamp(round((max(0, min(1000, norm_y)) / 1000.0) * h), 0, h - 1)
    return x, y


def capture_screen_sync():
    with mss.mss() as sct:
        monitor = sct.monitors[1]
        raw = sct.grab(monitor)
        img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
        w, h = img.size
        try:
            cx, cy = pyautogui.position()
            cursor_nx = round(max(0, min(1000, (cx / max(1, w)) * 1000)))
            cursor_ny = round(max(0, min(1000, (cy / max(1, h)) * 1000)))
        except Exception:
            cursor_nx, cursor_ny = 500, 500

        img.thumbnail((1440, 810), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=74, optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return {
            "type": "screenshot",
            "width": w,
            "height": h,
            "cursorX": cursor_nx,
            "cursorY": cursor_ny,
            "imageBase64": b64,
        }


def type_unicode_text(text: str):
    if IS_WINDOWS:
        send_unicode_text_win32(text)
    else:
        pyautogui.write(text, interval=0.015)


def press_single_key(key_name: str):
    if not key_name:
        return
    if IS_WINDOWS and len(key_name) == 1 and key_name.isprintable():
        send_unicode_text_win32(key_name)
    else:
        pyautogui.press(key_name.lower())


def execute_action_sync(action: dict) -> dict:
    global ai_acting_until
    if owner_remaining_sec() > 0:
        return {"type": "action_deferred", "remainingSec": owner_remaining_sec()}

    w, h = pyautogui.size()
    atype = str(action.get("type", "wait")).lower()
    ai_acting_until = time.monotonic() + 0.55

    try:
        if atype == "click":
            x, y = to_screen_xy(action.get("x", 500), action.get("y", 500), w, h)
            pyautogui.moveTo(x, y, duration=0.12)
            pyautogui.click(x, y)
        elif atype == "double_click":
            x, y = to_screen_xy(action.get("x", 500), action.get("y", 500), w, h)
            pyautogui.moveTo(x, y, duration=0.12)
            pyautogui.doubleClick(x, y)
        elif atype == "right_click":
            x, y = to_screen_xy(action.get("x", 500), action.get("y", 500), w, h)
            pyautogui.moveTo(x, y, duration=0.12)
            pyautogui.rightClick(x, y)
        elif atype == "move":
            x, y = to_screen_xy(action.get("x", 500), action.get("y", 500), w, h)
            pyautogui.moveTo(x, y, duration=0.15)
        elif atype == "drag":
            x1, y1 = to_screen_xy(action.get("x", 400), action.get("y", 400), w, h)
            x2, y2 = to_screen_xy(action.get("x2", 600), action.get("y2", 600), w, h)
            ai_acting_until = time.monotonic() + 0.85
            pyautogui.moveTo(x1, y1, duration=0.12)
            pyautogui.dragTo(x2, y2, duration=0.35, button="left")
        elif atype == "type":
            text = str(action.get("text", ""))
            ai_acting_until = time.monotonic() + max(0.55, len(text) * 0.02 + 0.35)
            type_unicode_text(text)
        elif atype == "key":
            press_single_key(str(action.get("key", "enter")))
        elif atype == "hold_key":
            key_name = str(action.get("key", "w")).lower()
            ms = max(100, min(5000, int(action.get("ms", 600))))
            ai_acting_until = time.monotonic() + (ms / 1000.0) + 0.35
            pyautogui.keyDown(key_name)
            time.sleep(ms / 1000.0)
            pyautogui.keyUp(key_name)
        elif atype == "hotkey":
            keys = [str(k).lower() for k in action.get("keys", []) if k]
            if keys:
                pyautogui.hotkey(*keys)
        elif atype == "scroll":
            dy = int(action.get("dy", -300))
            pyautogui.scroll(dy)
        elif atype == "wait":
            ms = max(150, min(4000, int(action.get("ms", 550))))
            time.sleep(ms / 1000.0)
        return {"type": "action_done", "actionType": atype}
    finally:
        ai_acting_until = time.monotonic() + 0.15


async def handler(ws, _path=None):
    authed = False
    loop = asyncio.get_running_loop()

    async def monitor_owner():
        last_sent = 0.0
        while True:
            rem = owner_remaining_sec()
            if rem > 0 and time.monotonic() - last_sent >= 0.2:
                try:
                    await ws.send(json.dumps({"type": "owner_override", "remainingSec": rem}))
                    last_sent = time.monotonic()
                except Exception:
                    return
            await asyncio.sleep(0.12)

    monitor_task = None
    try:
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except Exception:
                continue

            mtype = msg.get("type")
            if not authed:
                if mtype == "auth" and secrets.compare_digest(
                    str(msg.get("token", "")), PAIRING_TOKEN
                ):
                    authed = True
                    await ws.send(
                        json.dumps(
                            {
                                "type": "auth_ok",
                                "version": AGENT_VERSION,
                                "keyboardLayout": KEYBOARD_LAYOUT,
                                "resumeDelaySec": RESUME_DELAY_SEC,
                            }
                        )
                    )
                    monitor_task = asyncio.create_task(monitor_owner())
                else:
                    await ws.send(
                        json.dumps({"type": "auth_error", "error": "Eşleştirme kodu geçersiz."})
                    )
                    await ws.close()
                    return
                continue

            if mtype == "ping":
                await ws.send(json.dumps({"type": "pong"}))
            elif mtype == "set_delay":
                global RESUME_DELAY_SEC
                val = float(msg.get("seconds", 2.5))
                RESUME_DELAY_SEC = max(0.5, min(10.0, val))
                await ws.send(json.dumps({"type": "delay_updated", "seconds": RESUME_DELAY_SEC}))
            elif mtype == "capture":
                shot = await loop.run_in_executor(EXECUTOR, capture_screen_sync)
                await ws.send(json.dumps(shot))
            elif mtype == "execute":
                action = msg.get("action") or {}
                res = await loop.run_in_executor(EXECUTOR, execute_action_sync, action)
                await ws.send(json.dumps(res))
    finally:
        if monitor_task:
            monitor_task.cancel()


async def main():
    pynput_mouse.Listener(
        on_move=on_move, on_click=on_click, on_scroll=on_scroll
    ).start()
    pynput_keyboard.Listener(on_press=on_press).start()
    print("=" * 60)
    print(f"RJ-Helyume Ana PC Köprüsü v{AGENT_VERSION} Hazır!")
    print(f"Adres : ws://{HOST}:{PORT}")
    print(f"Kod   : {PAIRING_TOKEN}")
    print(f"Klavye: Türkçe Q (Win32 UTF-16 Unicode)")
    print(f"Bırakma Süresi: {RESUME_DELAY_SEC} sn (fareyi oynatınca durur)")
    print("=" * 60)
    async with websockets.serve(handler, HOST, PORT, max_size=12 * 1024 * 1024):
        await asyncio.Future()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\\nRJ-Helyume PC Köprüsü kapatıldı.")
`;
}

function toUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function generateWindowsOneClickBat(defaultResumeDelaySec = 2.5): string {
  const pythonSource = generateDesktopAgentPythonScript(defaultResumeDelaySec);
  const encodedB64 = toUtf8Base64(pythonSource);
  const chunkSize = 2000;
  const chunks: string[] = [];
  for (let i = 0; i < encodedB64.length; i += chunkSize) {
    chunks.push(encodedB64.slice(i, i + chunkSize));
  }

  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    'title RJ-Helyume PC Kurulum ve Baslatici',
    'echo.',
    'echo ===================================================',
    'echo   RJ-Helyume PC Kuruluyor ve Baslatiliyor...',
    'echo ===================================================',
    'set "PY_CMD="',
    'py -3 --version >nul 2>&1 && set "PY_CMD=py -3"',
    'if not defined PY_CMD (python --version >nul 2>&1 && set "PY_CMD=python")',
    'if not defined PY_CMD (',
    '  echo [!] Python bulunamadi. Winget ile Python 3.12 kuruluyor...',
    '  winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements',
    '  py -3 --version >nul 2>&1 && set "PY_CMD=py -3"',
    ')',
    'if not defined PY_CMD (',
    '  echo [HATA] Python 3 otomatik kurulamadi. Lutfen python.org adresinden Python 3 yukleyin.',
    '  pause',
    '  exit /b 1',
    ')',
    '%PY_CMD% -c "import websockets, pyautogui, pynput, mss, PIL" >nul 2>&1',
    'if errorlevel 1 (',
    '  echo [*] Gerekli masaustu modulleri tek seferlik kuruluyor...',
    '  %PY_CMD% -m pip install --quiet --upgrade websockets pyautogui pynput mss pillow',
    ')',
    'set "APP_DIR=%LOCALAPPDATA%\\RJ-Helyume"',
    'if not exist "%APP_DIR%" mkdir "%APP_DIR%"',
    'set "B64=%APP_DIR%\\agent.b64"',
    'set "PY=%APP_DIR%\\helyume_pc_agent.py"',
    'set "RUNNER=%APP_DIR%\\Baslat.bat"',
    'del /f /q "%B64%" >nul 2>&1',
    ...chunks.map((chunk) => `>>"%B64%" echo ${chunk}`),
    'powershell -NoProfile -Command "$b = (Get-Content -Raw -Path \'%B64%\') -replace \'\\s\',\'\'; [System.IO.File]::WriteAllBytes(\'%PY%\', [System.Convert]::FromBase64String($b))"',
    'del /f /q "%B64%" >nul 2>&1',
    '>"%RUNNER%" echo @echo off',
    '>>"%RUNNER%" echo chcp 65001 ^>nul',
    '>>"%RUNNER%" echo title RJ-Helyume PC',
    '>>"%RUNNER%" echo %PY_CMD% "%PY%"',
    '>>"%RUNNER%" echo pause',
    'powershell -NoProfile -Command "$d = [Environment]::GetFolderPath(\'Desktop\'); $s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d \'RJ-Helyume PC.lnk\')); $s.TargetPath = \'%RUNNER%\'; $s.WorkingDirectory = \'%APP_DIR%\'; $s.Save()" >nul 2>&1',
    'echo [OK] Masaustune "RJ-Helyume PC" kisayolu eklendi.',
    '%PY_CMD% "%PY%"',
    'pause',
  ];

  return lines.join('\r\n');
}
