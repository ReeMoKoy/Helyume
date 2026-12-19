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

export type PcEngineMode = 'fast' | 'smart';

export interface DesktopAction {
  type: DesktopActionType;
  /** Normalized horizontal coordinate in [0, 1000] */
  x?: number;
  /** Normalized vertical coordinate in [0, 1000] */
  y?: number;
  /** Normalized end horizontal coordinate in [0, 1000] for drag */
  x2?: number;
  /** Normalized end vertical coordinate in [0, 1000] for drag */
  y2?: number;
  /** Text to type on keyboard (native Windows SendInput Unicode for full Turkish Q) */
  text?: string;
  /** Single key name (a-z incl. q, Turkish Q chars, 0-9, enter, tab, escape, etc.) */
  key?: string;
  /** Key combination (e.g. ['ctrl', 'l']) */
  keys?: string[];
  /** Scroll delta (positive = up, negative = down) */
  dy?: number;
  /** Wait or key-hold duration in milliseconds */
  ms?: number;
  /** Visual proof observed on screenshot when returning done */
  evidence?: string;
  /** Short Turkish description of what RJ-Helyume is doing */
  reason: string;
}

export interface DesktopAgentLogEntry {
  id: string;
  time: string;
  kind: 'info' | 'action' | 'owner' | 'error' | 'done';
  text: string;
  meta?: string;
}

export type PcControlMode =
  | 'disconnected'
  | 'connecting'
  | 'ready'
  | 'running'
  | 'owner_override'
  | 'paused'
  | 'completed';

export const DEFAULT_AGENT_WS_URL = 'ws://127.0.0.1:8765';
export const DEFAULT_OWNER_RESUME_DELAY_SEC = 2.5;
export const STEP_LIMIT_OPTIONS = [40, 80, 150] as const;
export const DEFAULT_STEP_LIMIT = 80;
export const DESKTOP_AGENT_VERSION = '3.0';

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

const ALLOWED_KEYS = new Set([
  // Navigation & editing
  'enter',
  'return',
  'tab',
  'escape',
  'esc',
  'backspace',
  'delete',
  'space',
  'capslock',
  'up',
  'down',
  'left',
  'right',
  'home',
  'end',
  'pageup',
  'pagedown',
  // Modifiers
  'ctrl',
  'control',
  'alt',
  'shift',
  'win',
  'command',
  'cmd',
  'super',
  // Function keys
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
  // Full alphabet including Q, W, X and Turkish Q characters
  'a', 'b', 'c', 'ç', 'd', 'e', 'f', 'g', 'ğ', 'h', 'i', 'ı', 'j', 'k', 'l', 'm',
  'n', 'o', 'ö', 'p', 'q', 'r', 's', 'ş', 't', 'u', 'ü', 'v', 'w', 'x', 'y', 'z',
  // Common punctuation & digits
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  '.', ',', '/', '-',
]);

export function isSafeLocalAgentUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  } catch {
    return false;
  }
}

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
  const safeW = Math.max(1, Math.round(screenWidth));
  const safeH = Math.max(1, Math.round(screenHeight));
  const x = Math.round((clampNormCoord(normX) / 1000) * (safeW - 1));
  const y = Math.round((clampNormCoord(normY) / 1000) * (safeH - 1));
  return { x, y };
}

export function sanitizeDesktopAction(raw: unknown): DesktopAction {
  if (!raw || typeof raw !== 'object') {
    return { type: 'wait', ms: 450, reason: 'Ekran analiz ediliyor' };
  }
  const rec = raw as Record<string, unknown>;
  const rawType = typeof rec.type === 'string' ? rec.type.trim().toLowerCase() : 'wait';
  const type: DesktopActionType = ALLOWED_ACTION_TYPES.has(rawType as DesktopActionType)
    ? (rawType as DesktopActionType)
    : 'wait';
  const reason =
    typeof rec.reason === 'string' && rec.reason.trim()
      ? rec.reason.trim().slice(0, 140)
      : 'İşlem yürütülüyor';

  if (type === 'click' || type === 'double_click' || type === 'right_click' || type === 'move') {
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
      x: clampNormCoord(rec.x, 500),
      y: clampNormCoord(rec.y, 500),
      x2: clampNormCoord(rec.x2, 500),
      y2: clampNormCoord(rec.y2, 500),
      reason,
    };
  }

  if (type === 'type') {
    const text = typeof rec.text === 'string' ? rec.text.slice(0, 800) : '';
    if (!text) {
      return { type: 'wait', ms: 300, reason: 'Yazılacak metin bekleniyor' };
    }
    return { type, text, reason };
  }

  if (type === 'key') {
    const key =
      typeof rec.key === 'string' ? rec.key.trim().toLocaleLowerCase('tr-TR') : 'enter';
    return {
      type,
      key: ALLOWED_KEYS.has(key) ? key : 'enter',
      reason,
    };
  }

  if (type === 'hold_key') {
    const key = typeof rec.key === 'string' ? rec.key.trim().toLowerCase() : 'w';
    const rawMs = typeof rec.ms === 'number' ? rec.ms : Number(rec.ms);
    const ms = Number.isFinite(rawMs) ? Math.max(100, Math.min(5000, Math.round(rawMs))) : 600;
    return {
      type,
      key: ALLOWED_KEYS.has(key) ? key : 'w',
      ms,
      reason,
    };
  }

  if (type === 'hotkey') {
    const keys = Array.isArray(rec.keys)
      ? rec.keys
          .map((k) => (typeof k === 'string' ? k.trim().toLowerCase() : ''))
          .filter((k) => k && ALLOWED_KEYS.has(k))
          .slice(0, 4)
      : [];
    if (keys.length === 0) {
      return { type: 'wait', ms: 300, reason: 'Kısayol bekleniyor' };
    }
    return { type, keys, reason };
  }

  if (type === 'scroll') {
    const rawDy = typeof rec.dy === 'number' ? rec.dy : Number(rec.dy);
    const dy = Number.isFinite(rawDy) ? Math.max(-1200, Math.min(1200, Math.round(rawDy))) : -420;
    return { type, dy, reason };
  }

  if (type === 'done') {
    const evidence =
      typeof rec.evidence === 'string' && rec.evidence.trim()
        ? rec.evidence.trim().slice(0, 180)
        : undefined;
    return {
      type: 'done',
      reason,
      ...(evidence ? { evidence } : {}),
    };
  }

  const rawMs = typeof rec.ms === 'number' ? rec.ms : Number(rec.ms);
  const ms = Number.isFinite(rawMs) ? Math.max(150, Math.min(4000, Math.round(rawMs))) : 600;
  return { type: 'wait', ms, reason };
}

export function sanitizeDesktopActions(raw: unknown, maxSteps = 3): DesktopAction[] {
  const cap = Math.max(1, Math.min(4, maxSteps));
  if (Array.isArray(raw)) {
    const sanitized = raw.slice(0, cap).map((item) => sanitizeDesktopAction(item));
    // Never execute mutating actions and claim "done" in the same turn without checking the resulting screen!
    if (sanitized.length > 1) {
      const withoutPrematureDone = sanitized.filter((a) => a.type !== 'done');
      if (withoutPrematureDone.length > 0) {
        return withoutPrematureDone;
      }
      return [sanitized[0]];
    }
    if (sanitized.length > 0) return sanitized;
  }
  if (raw && typeof raw === 'object') {
    return [sanitizeDesktopAction(raw)];
  }
  return [{ type: 'wait', ms: 400, reason: 'Ekran analiz ediliyor' }];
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

export function generateDesktopAgentPythonScript(resumeDelaySec = 2.5): string {
  const safeDelay = Math.max(1, Math.min(10, Number(resumeDelaySec) || 2.5));
  return `"""
RJ-Helyume Ana PC Kontrol Ajani v${DESKTOP_AGENT_VERSION} (Gercek Turkce Q Unicode + Hizli Goruntu)

Kurulum (bir kez):
  py -m pip install websockets pyautogui pynput mss pillow

Calistirma:
  py Downloads\\rj_helyume_desktop_agent.py

Yenilikler (v${DESKTOP_AGENT_VERSION}):
  - Ek paket gerekmeden Windows Win32 SendInput (KEYEVENTF_UNICODE) ile
    %100 gercek Turkce Q klavye destegi: c, g, i, I, o, s, u, Q, W, X, @, /, :, ?, !
    tarayici, oyun, Windows arama ve tum uygulamalarda birebir yazilir.
  - Yuksek netlikte 1280x720 hizli ekran goruntusu + canli imlec konumu bildirimi.
  - Tek adimda 1-3 eylem zinciri, hold_key ve drag destegi.

Guvenlik:
  - Yalnizca 127.0.0.1 (bu bilgisayar) uzerinden dinler.
  - Her calistirmada rastgele bir eslestirme kodu uretir.
  - Ana kullanici fareyi oynattiginda kontrol ANINDA durur.
  - Acil durdurma: Fareyi ekranin sol-ust kosesine goturun (FailSafe) veya Ctrl+C.
"""

import asyncio
import base64
import ctypes
import io
import json
import secrets
import sys
import threading
import time

import mss
import pyautogui
from PIL import Image
from pynput import mouse
import websockets

try:
    import pyperclip
except Exception:
    pyperclip = None

HOST = "127.0.0.1"
PORT = 8765
AGENT_VERSION = "${DESKTOP_AGENT_VERSION}"
KEYBOARD_LAYOUT = "tr-q"
DEADZONE_PX = 6
RESUME_DELAY_SEC = ${safeDelay}
PAIRING_TOKEN = secrets.token_hex(6)

pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.02

state_lock = threading.Lock()
owner_last_move = 0.0
ai_busy = False
ai_last_pos = None
resume_delay = RESUME_DELAY_SEC

ALLOWED_KEYS = {
    "enter", "return", "tab", "escape", "esc", "backspace", "delete", "space", "capslock",
    "up", "down", "left", "right", "home", "end", "pageup", "pagedown",
    "ctrl", "control", "alt", "shift", "win", "command", "cmd", "super",
    "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
    "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m",
    "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z",
    "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
    ".", ",", "/", "-",
}
TURKISH_SINGLE_CHARS = set("çğıİöşüÇĞÖŞÜ.,/-@:")


# --- Native Windows SendInput Unicode Keyboard (100% Turkish Q safe) ---
if sys.platform == "win32":
    INPUT_KEYBOARD = 1
    KEYEVENTF_KEYUP = 0x0002
    KEYEVENTF_UNICODE = 0x0004
    ULONG_PTR = ctypes.c_size_t

    class _MOUSEINPUT(ctypes.Structure):
        _fields_ = [
            ("dx", ctypes.c_long),
            ("dy", ctypes.c_long),
            ("mouseData", ctypes.c_uint32),
            ("dwFlags", ctypes.c_uint32),
            ("time", ctypes.c_uint32),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class _KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", ctypes.c_uint16),
            ("wScan", ctypes.c_uint16),
            ("dwFlags", ctypes.c_uint32),
            ("time", ctypes.c_uint32),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class _HARDWAREINPUT(ctypes.Structure):
        _fields_ = [
            ("uMsg", ctypes.c_uint32),
            ("wParamL", ctypes.c_uint16),
            ("wParamH", ctypes.c_uint16),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [
            ("mi", _MOUSEINPUT),
            ("ki", _KEYBDINPUT),
            ("hi", _HARDWAREINPUT),
        ]

    class _INPUT(ctypes.Structure):
        _fields_ = [
            ("type", ctypes.c_uint32),
            ("union", _INPUT_UNION),
        ]

    _user32 = ctypes.WinDLL("user32", use_last_error=True)
    _user32.SendInput.argtypes = (ctypes.c_uint, ctypes.POINTER(_INPUT), ctypes.c_int)
    _user32.SendInput.restype = ctypes.c_uint

    def _send_unicode_utf16_unit(unit):
        down = _INPUT(
            type=INPUT_KEYBOARD,
            union=_INPUT_UNION(
                ki=_KEYBDINPUT(wVk=0, wScan=unit, dwFlags=KEYEVENTF_UNICODE, time=0, dwExtraInfo=0)
            ),
        )
        up = _INPUT(
            type=INPUT_KEYBOARD,
            union=_INPUT_UNION(
                ki=_KEYBDINPUT(
                    wVk=0,
                    wScan=unit,
                    dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                    time=0,
                    dwExtraInfo=0,
                )
            ),
        )
        arr = (_INPUT * 2)(down, up)
        sent = _user32.SendInput(2, arr, ctypes.sizeof(_INPUT))
        return sent == 2

    def send_unicode_text_win32(text):
        cleaned = text.replace("\\r\\n", "\\n").replace("\\r", "\\n")
        for ch in cleaned:
            if ch == "\\n":
                pyautogui.press("enter")
            elif ch == "\\t":
                pyautogui.press("tab")
            else:
                raw_utf16 = ch.encode("utf-16-le")
                for offset in range(0, len(raw_utf16), 2):
                    unit = int.from_bytes(raw_utf16[offset : offset + 2], "little")
                    _send_unicode_utf16_unit(unit)
            time.sleep(0.004)
else:
    def send_unicode_text_win32(text):
        raise RuntimeError("Non-Windows platform")


def on_mouse_move(x, y):
    global owner_last_move
    if ai_busy:
        return
    with state_lock:
        if ai_last_pos is not None:
            if abs(x - ai_last_pos[0]) < DEADZONE_PX and abs(y - ai_last_pos[1]) < DEADZONE_PX:
                return
        owner_last_move = time.monotonic()


def get_owner_remaining():
    with state_lock:
        if owner_last_move == 0.0:
            return 0.0
        elapsed = time.monotonic() - owner_last_move
        return max(0.0, resume_delay - elapsed)


def type_turkish_q_text(text):
    """Turkce Q karakterlerini Windows SendInput Unicode ile birebir yazar."""
    if not text:
        return
    if sys.platform == "win32":
        try:
            send_unicode_text_win32(text)
            time.sleep(0.04)
            return
        except Exception:
            pass
    if pyperclip is not None:
        prev = None
        try:
            prev = pyperclip.paste()
        except Exception:
            prev = None
        try:
            pyperclip.copy(text)
            time.sleep(0.03)
            paste_mod = "command" if sys.platform == "darwin" else "ctrl"
            pyautogui.hotkey(paste_mod, "v")
            time.sleep(0.05)
            return
        except Exception:
            pass
        finally:
            if prev is not None and isinstance(prev, str):
                def _restore():
                    time.sleep(0.35)
                    try:
                        pyperclip.copy(prev)
                    except Exception:
                        pass
                threading.Thread(target=_restore, daemon=True).start()
    pyautogui.write(text, interval=0.01)


def capture_screen_payload():
    with mss.mss() as sct:
        monitor = sct.monitors[1]
        raw = sct.grab(monitor)
        img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
        orig_w, orig_h = img.size
        img.thumbnail((1280, 720))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=64)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        cx, cy = pyautogui.position()
        norm_cx = max(0, min(1000, int((cx / max(1, orig_w - 1)) * 1000)))
        norm_cy = max(0, min(1000, int((cy / max(1, orig_h - 1)) * 1000)))
        return {
            "type": "screenshot",
            "imageBase64": b64,
            "width": orig_w,
            "height": orig_h,
            "cursorX": norm_cx,
            "cursorY": norm_cy,
        }


def execute_os_action(action):
    global ai_busy, ai_last_pos
    atype = str(action.get("type", "")).lower()
    screen_w, screen_h = pyautogui.size()

    def to_px(nx, ny):
        cx = max(0, min(1000, int(nx)))
        cy = max(0, min(1000, int(ny)))
        return int((cx / 1000.0) * (screen_w - 1)), int((cy / 1000.0) * (screen_h - 1))

    ai_busy = True
    try:
        if atype == "move":
            px, py = to_px(action.get("x", 500), action.get("y", 500))
            pyautogui.moveTo(px, py, duration=0.08)
            ai_last_pos = (px, py)
        elif atype == "click":
            px, py = to_px(action.get("x", 500), action.get("y", 500))
            pyautogui.moveTo(px, py, duration=0.08)
            pyautogui.click()
            ai_last_pos = (px, py)
        elif atype == "double_click":
            px, py = to_px(action.get("x", 500), action.get("y", 500))
            pyautogui.moveTo(px, py, duration=0.08)
            pyautogui.doubleClick()
            ai_last_pos = (px, py)
        elif atype == "right_click":
            px, py = to_px(action.get("x", 500), action.get("y", 500))
            pyautogui.moveTo(px, py, duration=0.08)
            pyautogui.rightClick()
            ai_last_pos = (px, py)
        elif atype == "drag":
            sx, sy = to_px(action.get("x", 500), action.get("y", 500))
            ex, ey = to_px(action.get("x2", 500), action.get("y2", 500))
            pyautogui.moveTo(sx, sy, duration=0.08)
            pyautogui.dragTo(ex, ey, duration=0.25, button="left")
            ai_last_pos = (ex, ey)
        elif atype == "type":
            text = str(action.get("text", ""))[:800]
            if text:
                type_turkish_q_text(text)
        elif atype == "key":
            raw_k = str(action.get("key", "enter")).strip()
            low_k = raw_k.lower()
            if len(raw_k) == 1 and (raw_k in TURKISH_SINGLE_CHARS or low_k in ALLOWED_KEYS) and sys.platform == "win32":
                type_turkish_q_text(raw_k)
            elif low_k in ALLOWED_KEYS:
                pyautogui.press(low_k)
        elif atype == "hold_key":
            k = str(action.get("key", "w")).lower()
            ms = max(100, min(5000, int(action.get("ms", 600))))
            if k in ALLOWED_KEYS:
                pyautogui.keyDown(k)
                try:
                    time.sleep(ms / 1000.0)
                finally:
                    pyautogui.keyUp(k)
        elif atype == "hotkey":
            keys = [str(k).lower() for k in action.get("keys", []) if str(k).lower() in ALLOWED_KEYS][:4]
            if keys:
                pyautogui.hotkey(*keys)
        elif atype == "scroll":
            dy = max(-1200, min(1200, int(action.get("dy", -420))))
            pyautogui.scroll(dy)
        elif atype == "wait":
            ms = max(150, min(4000, int(action.get("ms", 500))))
            time.sleep(ms / 1000.0)
    finally:
        time.sleep(0.03)
        ai_busy = False


async def handle_client(ws):
    global resume_delay
    authenticated = False
    print("[+] Tarayici baglantisi alindi, eslestirme bekleniyor...")
    try:
        raw_auth = await asyncio.wait_for(ws.recv(), timeout=10)
        auth_msg = json.loads(raw_auth)
        received_token = str(auth_msg.get("token", "")).strip()
        if auth_msg.get("type") != "auth" or not secrets.compare_digest(
            received_token, PAIRING_TOKEN
        ):
            print(f"[!] Eslestirme kodu hatali (girilen: {received_token!r})")
            await ws.send(json.dumps({"type": "error", "message": "Eslestirme kodu hatali."}))
            await ws.close()
            return
        authenticated = True
        screen_w, screen_h = pyautogui.size()
        print(f"[+] Eslestirme BASARILI! v{AGENT_VERSION} Win32 Turkce Q hazir ({screen_w}x{screen_h}).")
        await ws.send(json.dumps({
            "type": "ready",
            "version": AGENT_VERSION,
            "keyboard": KEYBOARD_LAYOUT,
            "width": screen_w,
            "height": screen_h,
            "resumeDelaySec": resume_delay,
        }))

        last_override_state = False

        async def status_pump():
            nonlocal last_override_state
            while True:
                await asyncio.sleep(0.15)
                rem = get_owner_remaining()
                if rem > 0.0:
                    last_override_state = True
                    await ws.send(json.dumps({
                        "type": "owner_override",
                        "active": True,
                        "remainingSec": round(rem, 2),
                    }))
                elif last_override_state:
                    last_override_state = False
                    await ws.send(json.dumps({
                        "type": "owner_override",
                        "active": False,
                        "remainingSec": 0,
                    }))

        pump_task = asyncio.create_task(status_pump())
        try:
            async for raw in ws:
                msg = json.loads(raw)
                mtype = msg.get("type")
                if mtype == "set_delay":
                    val = float(msg.get("seconds", resume_delay))
                    resume_delay = max(1.0, min(10.0, val))
                elif mtype == "capture":
                    payload = await asyncio.to_thread(capture_screen_payload)
                    await ws.send(json.dumps(payload))
                elif mtype == "action":
                    rem = get_owner_remaining()
                    if rem > 0.0:
                        await ws.send(json.dumps({
                            "type": "owner_override",
                            "active": True,
                            "remainingSec": round(rem, 2),
                        }))
                        await ws.send(json.dumps({"type": "action_deferred", "reason": "Fare sahibi aktif"}))
                        continue
                    action = msg.get("action") or {}
                    await asyncio.to_thread(execute_os_action, action)
                    await ws.send(json.dumps({"type": "action_done", "actionType": action.get("type")}))
                elif mtype == "actions":
                    batch = msg.get("actions") or []
                    deferred = False
                    for action in batch[:4]:
                        rem = get_owner_remaining()
                        if rem > 0.0:
                            await ws.send(json.dumps({
                                "type": "owner_override",
                                "active": True,
                                "remainingSec": round(rem, 2),
                            }))
                            deferred = True
                            break
                        await asyncio.to_thread(execute_os_action, action)
                    await ws.send(json.dumps({
                        "type": "action_deferred" if deferred else "action_done",
                        "actionType": "batch",
                    }))
        finally:
            pump_task.cancel()
    except Exception as exc:
        print(f"[!] Baglanti hatasi: {exc}")
        if authenticated:
            try:
                await ws.send(json.dumps({"type": "error", "message": str(exc)}))
            except Exception:
                pass


async def main():
    listener = mouse.Listener(on_move=on_mouse_move)
    listener.start()
    print("=" * 60)
    print(f"  RJ-Helyume Ana PC Kontrol Ajani v{AGENT_VERSION}")
    print("  Klavye          : Turkce Q (Win32 SendInput Unicode)")
    print(f"  Adres           : ws://{HOST}:{PORT}")
    print(f"  Eslestirme Kodu : {PAIRING_TOKEN}")
    print(f"  Birakma Suresi  : {RESUME_DELAY_SEC} sn")
    print("  Fareyi oynattigin anda RJ-Helyume durur.")
    print("  Acil durdurma: Fareyi sol-ust koseye gotur veya Ctrl+C.")
    print("=" * 60)
    try:
        async with websockets.serve(handle_client, HOST, PORT, max_size=8 * 1024 * 1024):
            await asyncio.Future()
    finally:
        listener.stop()


if __name__ == "__main__":
    asyncio.run(main())
`;
}
