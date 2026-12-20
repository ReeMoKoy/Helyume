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
  | 'focus_window'
  | 'wait'
  | 'done';

export interface DesktopAction {
  type: DesktopActionType;
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  text?: string;
  replace?: boolean;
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
  kind: 'info' | 'thought' | 'action' | 'owner' | 'verify' | 'done' | 'error' | 'scan';
  title: string;
  detail?: string;
  meta?: string;
  photos?: Array<{
    name: string;
    kind: 'machine' | 'item';
    imageDataUrl: string;
  }>;
}

export type PcScanDetectionKind = 'app' | 'game' | 'building' | 'item' | 'ui';

export interface PcScanDetection {
  id: string;
  label: string;
  kind: PcScanDetectionKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  items?: string[];
  inspected?: boolean;
  note?: string;
}

export interface PcScanProfile {
  scannedAt: number;
  screenWidth: number;
  screenHeight: number;
  openWindows: string[];
  gameName?: string;
  apps: PcScanDetection[];
  gameStations: PcScanDetection[];
}

export const PC_SCAN_STORAGE_KEY = 'rj_helyume_pc_scan_v1';
export const DESKTOP_AGENT_VERSION = '5.4';
export const DEFAULT_AGENT_WS_URL = 'ws://127.0.0.1:8765';
export const DEFAULT_OWNER_RESUME_DELAY_SEC = 0;
export const DELAY_OPTIONS = [0, 2, 4] as const;
export const DEFAULT_STEP_LIMIT = 240;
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
  'focus_window',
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
    const replace = Boolean(rec.replace);
    return replace ? { type, text, replace: true, reason } : { type, text, reason };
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
    const hasX = rec.x !== undefined && rec.x !== null && Number.isFinite(Number(rec.x));
    const hasY = rec.y !== undefined && rec.y !== null && Number.isFinite(Number(rec.y));
    if (hasX && hasY) {
      return {
        type,
        x: clampNormCoord(rec.x, 500),
        y: clampNormCoord(rec.y, 500),
        dy,
        reason,
      };
    }
    return { type, dy, reason };
  }

  if (type === 'focus_window') {
    const title = typeof rec.text === 'string' ? rec.text.trim().slice(0, 140) : '';
    if (!title) {
      return { type: 'wait', ms: 400, reason };
    }
    return { type, text: title, reason };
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
  checklistCount?: number;
  completedChecklistCount?: number;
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

const ALLOWED_SCAN_KINDS = new Set<PcScanDetectionKind>([
  'app',
  'game',
  'building',
  'item',
  'ui',
]);

export function sanitizePcScanDetection(raw: unknown, index = 0): PcScanDetection | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const label = typeof rec.label === 'string' ? rec.label.trim().slice(0, 64) : '';
  if (!label) return null;

  const rawKind = typeof rec.kind === 'string' ? rec.kind.trim().toLowerCase() : 'app';
  const kind: PcScanDetectionKind = ALLOWED_SCAN_KINDS.has(rawKind as PcScanDetectionKind)
    ? (rawKind as PcScanDetectionKind)
    : 'app';

  const rawX1 = clampNormCoord(rec.x1 ?? rec.x ?? 450, 450);
  const rawY1 = clampNormCoord(rec.y1 ?? rec.y ?? 450, 450);
  const rawX2 = clampNormCoord(rec.x2 ?? rawX1 + 80, Math.min(1000, rawX1 + 80));
  const rawY2 = clampNormCoord(rec.y2 ?? rawY1 + 80, Math.min(1000, rawY1 + 80));

  const x1 = Math.min(rawX1, rawX2);
  const y1 = Math.min(rawY1, rawY2);
  const x2 = Math.max(Math.min(1000, x1 + 24), Math.max(rawX1, rawX2));
  const y2 = Math.max(Math.min(1000, y1 + 24), Math.max(rawY1, rawY2));

  const items = Array.isArray(rec.items)
    ? Array.from(
        new Set(
          rec.items
            .map((item) => (typeof item === 'string' ? item.trim().slice(0, 48) : ''))
            .filter(Boolean)
        )
      ).slice(0, 18)
    : undefined;

  const note =
    typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim().slice(0, 140) : undefined;
  const inspected = Boolean(rec.inspected) || (items !== undefined && items.length > 0);
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9ğüşöçı]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);

  return {
    id:
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim().slice(0, 48)
        : `scan-${kind}-${slug || index}-${Math.round((x1 + x2) / 2)}-${Math.round((y1 + y2) / 2)}`,
    label,
    kind,
    x1,
    y1,
    x2,
    y2,
    ...(items && items.length > 0 ? { items } : {}),
    ...(inspected ? { inspected: true } : {}),
    ...(note ? { note } : {}),
  };
}

export function sanitizePcScanDetections(rawList: unknown): PcScanDetection[] {
  if (!Array.isArray(rawList)) return [];
  const results: PcScanDetection[] = [];
  for (let i = 0; i < rawList.length && results.length < 24; i += 1) {
    const clean = sanitizePcScanDetection(rawList[i], i);
    if (clean) results.push(clean);
  }
  return results;
}

export function createEmptyScanProfile(screenWidth = 1920, screenHeight = 1080): PcScanProfile {
  return {
    scannedAt: Date.now(),
    screenWidth: Math.max(1, Math.round(screenWidth)),
    screenHeight: Math.max(1, Math.round(screenHeight)),
    openWindows: [],
    apps: [],
    gameStations: [],
  };
}

function upsertScanList(
  existing: PcScanDetection[],
  incoming: PcScanDetection[],
  maxItems = 24
): PcScanDetection[] {
  const next: PcScanDetection[] = existing.map((item) => ({
    ...item,
    ...(item.items ? { items: [...item.items] } : {}),
  }));
  for (const cand of incoming) {
    const normLabel = cand.label.toLowerCase();
    const matchIdx = next.findIndex((cur) => {
      if (cur.label.toLowerCase() === normLabel) return true;
      const curCx = (cur.x1 + cur.x2) / 2;
      const curCy = (cur.y1 + cur.y2) / 2;
      const candCx = (cand.x1 + cand.x2) / 2;
      const candCy = (cand.y1 + cand.y2) / 2;
      return Math.hypot(curCx - candCx, curCy - candCy) <= 45 && cur.kind === cand.kind;
    });

    if (matchIdx === -1) {
      next.push(cand);
    } else {
      const prev = next[matchIdx];
      const mergedItems = Array.from(
        new Set([...(prev.items ?? []), ...(cand.items ?? [])])
      ).slice(0, 18);
      next[matchIdx] = {
        ...prev,
        ...cand,
        ...(mergedItems.length > 0 ? { items: mergedItems } : {}),
        inspected: Boolean(prev.inspected || cand.inspected || mergedItems.length > 0),
        note: cand.note || prev.note,
      };
    }
  }
  return next.slice(0, maxItems);
}

export function mergeScanDetectionsIntoProfile(
  profile: PcScanProfile | null | undefined,
  update: {
    screenWidth?: number;
    screenHeight?: number;
    openWindows?: string[];
    gameName?: string;
    detections: PcScanDetection[];
  }
): PcScanProfile {
  const base = profile
    ? {
        ...profile,
        openWindows: [...profile.openWindows],
        apps: [...profile.apps],
        gameStations: [...profile.gameStations],
      }
    : createEmptyScanProfile(update.screenWidth ?? 1920, update.screenHeight ?? 1080);

  if (update.screenWidth && update.screenHeight) {
    base.screenWidth = Math.max(1, Math.round(update.screenWidth));
    base.screenHeight = Math.max(1, Math.round(update.screenHeight));
  }

  if (Array.isArray(update.openWindows) && update.openWindows.length > 0) {
    base.openWindows = Array.from(
      new Set([...base.openWindows, ...update.openWindows.map((w) => w.trim()).filter(Boolean)])
    ).slice(0, 24);
  }

  if (typeof update.gameName === 'string' && update.gameName.trim()) {
    base.gameName = update.gameName.trim().slice(0, 64);
  }

  const appItems = update.detections.filter((d) => d.kind === 'app' || d.kind === 'ui');
  const gameItems = update.detections.filter(
    (d) => d.kind === 'game' || d.kind === 'building' || d.kind === 'item'
  );

  base.apps = upsertScanList(base.apps, appItems, 20);
  base.gameStations = upsertScanList(base.gameStations, gameItems, 24);
  base.scannedAt = Date.now();
  return base;
}

export function formatScanProfileForPrompt(profile: PcScanProfile | null | undefined): string {
  if (!profile) return '';
  const lines: string[] = [];
  if (profile.openWindows.length > 0) {
    lines.push(`Açık Windows Pencereleri: ${profile.openWindows.slice(0, 12).join(', ')}`);
  }
  if (profile.apps.length > 0) {
    const appSummary = profile.apps
      .slice(0, 12)
      .map((app) => {
        const cx = Math.round((app.x1 + app.x2) / 2);
        const cy = Math.round((app.y1 + app.y2) / 2);
        return `${app.label} @(${cx},${cy})`;
      })
      .join(' | ');
    lines.push(`Taranan Uygulamalar: ${appSummary}`);
  }
  if (profile.gameName || profile.gameStations.length > 0) {
    const prefix = profile.gameName ? `Oyun (${profile.gameName}) ` : 'Oyun ';
    const stationSummary = profile.gameStations
      .slice(0, 14)
      .map((st) => {
        const cx = Math.round((st.x1 + st.x2) / 2);
        const cy = Math.round((st.y1 + st.y2) / 2);
        const itemsTag = st.items && st.items.length > 0 ? ` [Eşyalar: ${st.items.join(', ')}]` : '';
        return `${st.label} @(${cx},${cy})${itemsTag}`;
      })
      .join(' | ');
    lines.push(`${prefix}Birimleri: ${stationSummary}`);
  }
  return lines.join('\n');
}

export function generateDesktopAgentPythonScript(defaultResumeDelaySec = 0): string {
  const safeDelay = Number.isFinite(defaultResumeDelaySec)
    ? Math.max(0, Math.min(10, defaultResumeDelaySec))
    : 0;

  return `#!/usr/bin/env python3
"""
RJ-Helyume Ana PC Köprüsü v${DESKTOP_AGENT_VERSION}
- 1600x900 AI Görüş Karesi: 0..1000 koordinat ızgarası + cetvel + imleç nişangahı
- Değişim Ölçümü (screenDiffPct): Tıklamaların işe yarayıp yaramadığını anında algılar
- Windows Yüksek DPI tam piksel hizalaması ve pure Win32 UTF-16 Türkçe Q (Enter/Tab/Replace destekli)
- Yumuşak gerçek fare hareketi (moveTo easeOutQuad) ve sağ-alt köşede engellemeyen Helyume HUD
- Görev bitince PC hoparlöründen sesli "Bitti Efendim!" bildirimi
"""

import asyncio
from concurrent.futures import ThreadPoolExecutor
import base64
import ctypes
import io
import json
import math
import os
import platform
import queue
import re
import secrets
import subprocess
import sys
import threading
import time

try:
    import mss
    from PIL import Image, ImageChops, ImageDraw, ImageFont
    import pyautogui
    from pynput import keyboard as pynput_keyboard
    from pynput import mouse as pynput_mouse
    import websockets
except ImportError as exc:
    print("Eksik paket:", exc)
    print("Kurmak için şu komutu çalıştırın:")
    print("  pip install websockets pyautogui pynput mss pillow")
    sys.exit(1)

try:
    import tkinter as tk
    HAS_TK = True
except Exception:
    tk = None
    HAS_TK = False

try:
    import winsound
    HAS_WINSOUND = True
except Exception:
    winsound = None
    HAS_WINSOUND = False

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
prev_diff_thumb = None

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


class HelyumeOverlay:
    def __init__(self):
        self._queue = queue.Queue()
        self._thread = None
        if HAS_TK:
            self._thread = threading.Thread(target=self._run_tk, daemon=True)
            self._thread.start()

    def set_status(self, text: str, state: str = "working"):
        if not HAS_TK:
            return
        self._queue.put(("status", str(text or "")[:115], str(state or "working")))

    def set_scan_fx(self, active: bool, boxes=None, title: str = ""):
        if not HAS_TK:
            return
        safe_boxes = list(boxes or [])[:24]
        self._queue.put(("scan_fx", bool(active), safe_boxes, str(title or "")[:80]))

    def _run_tk(self):
        try:
            root = tk.Tk()
            root.overrideredirect(True)
            root.attributes("-topmost", True)
            bg_key = "#010203"
            root.configure(bg=bg_key)
            if IS_WINDOWS:
                try:
                    root.attributes("-transparentcolor", bg_key)
                    root.attributes("-toolwindow", True)
                except Exception:
                    pass

            win_w = 232
            win_h = 148
            sw = root.winfo_screenwidth()
            sh = root.winfo_screenheight()
            x0 = max(12, sw - win_w - 18)
            y0 = max(12, sh - win_h - 62)
            root.geometry(f"{win_w}x{win_h}+{x0}+{y0}")

            canvas = tk.Canvas(root, width=win_w, height=win_h, bg=bg_key, highlightthickness=0)
            canvas.pack(fill="both", expand=True)

            cx = win_w // 2
            cy = 40
            r = 32

            # Outer subtle ring around rotating pixel-dotted globe
            glow = canvas.create_oval(
                cx - r - 4, cy - r - 4, cx + r + 4, cy + r + 4,
                fill="#0D1018", outline="#A8C7FA", width=2
            )
            inner_bg = canvas.create_oval(
                cx - r + 1, cy - r + 1, cx + r - 1, cy + r - 1,
                fill="#111622", outline=""
            )

            # Build 3D spherical coordinates for rotating pixel-dotted globe
            globe_lat_lon = []
            for lat_deg in (-62, -38, -14, 14, 38, 62):
                lat_rad = math.radians(lat_deg)
                steps = 12 if abs(lat_deg) < 50 else 8
                for k in range(steps):
                    lon_rad = (2.0 * math.pi * k) / steps
                    globe_lat_lon.append((lat_rad, lon_rad, abs(lat_deg) == 14))
            for k in range(16):
                globe_lat_lon.append((0.0, (2.0 * math.pi * k) / 16.0, True))

            globe_dots = []
            for _ in globe_lat_lon:
                dot_id = canvas.create_rectangle(cx, cy, cx + 2, cy + 2, fill="#A8C7FA", outline="")
                globe_dots.append(dot_id)

            # Crisp readable Helyume badge centered over the rotating pixel globe
            canvas.create_rectangle(
                cx - 29, cy - 9, cx + 29, cy + 9,
                fill="#0B0F19", outline="#2E3A54", width=1
            )
            title_txt = canvas.create_text(
                cx, cy, text="Helyume", fill="#FFFFFF",
                font=("Segoe UI", 8, "bold")
            )

            # Compact status card under the rotating globe
            pill_bg = canvas.create_rectangle(
                10, 82, win_w - 10, 140,
                fill="#13161E", outline="#2E3648", width=1
            )
            status_txt = canvas.create_text(
                win_w // 2, 111,
                text="Bağlantı bekleniyor...",
                fill="#E3E3E3",
                width=win_w - 30,
                justify="center",
                font=("Segoe UI", 8)
            )

            # Click-through Fullscreen Scan Overlay for green flash & pixelated labels
            scan_win = tk.Toplevel(root)
            scan_win.overrideredirect(True)
            scan_win.attributes("-topmost", True)
            scan_win.configure(bg=bg_key)
            if IS_WINDOWS:
                try:
                    scan_win.attributes("-transparentcolor", bg_key)
                    scan_win.attributes("-toolwindow", True)
                except Exception:
                    pass
            scan_win.geometry(f"{sw}x{sh}+0+0")
            scan_canvas = tk.Canvas(scan_win, width=sw, height=sh, bg=bg_key, highlightthickness=0)
            scan_canvas.pack(fill="both", expand=True)
            if IS_WINDOWS:
                try:
                    scan_win.update_idletasks()
                    hwnd = ctypes.windll.user32.GetParent(scan_win.winfo_id())
                    if not hwnd:
                        hwnd = scan_win.winfo_id()
                    ex_style = ctypes.windll.user32.GetWindowLongW(hwnd, -20)
                    ctypes.windll.user32.SetWindowLongW(hwnd, -20, ex_style | 0x80000 | 0x20)
                except Exception:
                    pass
            scan_win.withdraw()

            drag_state = {"x": 0, "y": 0}

            def start_drag(ev):
                drag_state["x"] = ev.x
                drag_state["y"] = ev.y

            def do_drag(ev):
                nx = root.winfo_x() + (ev.x - drag_state["x"])
                ny = root.winfo_y() + (ev.y - drag_state["y"])
                root.geometry(f"+{nx}+{ny}")

            canvas.bind("<ButtonPress-1>", start_drag)
            canvas.bind("<B1-Motion>", do_drag)

            colors = {
                "idle": ("#64748B", "#E3E3E3", "#2E3648", "#94A3B8", "#475569"),
                "working": ("#A8C7FA", "#FFFFFF", "#3B4A66", "#93C5FD", "#3B82F6"),
                "scanning": ("#34D399", "#A7F3D0", "#10B981", "#6EE7B7", "#059669"),
                "paused": ("#FBBF24", "#FEF3C7", "#785C1E", "#FDE68A", "#B45309"),
                "done": ("#34D399", "#A7F3D0", "#1E6B52", "#6EE7B7", "#10B981"),
                "error": ("#F87171", "#FECACA", "#6E2A2A", "#FCA5A5", "#DC2626"),
            }

            anim = {
                "angle": 0.0,
                "state": "idle",
                "scan_active": False,
                "scan_boxes": [],
                "scan_title": "",
                "tick": 0,
            }

            def redraw_scan_overlay():
                scan_canvas.delete("all")
                if not anim["scan_active"]:
                    return
                tick = anim["tick"]
                flash_on = (tick % 4) < 2
                border_col = "#34D399" if flash_on else "#059669"
                beam_y = int(((tick * 28) % max(120, sh)))

                # Flashing green perimeter + corner HUD marks
                scan_canvas.create_rectangle(3, 3, sw - 4, sh - 4, outline=border_col, width=6 if flash_on else 3)
                scan_canvas.create_rectangle(11, 11, sw - 12, sh - 12, outline="#10B981", width=1)
                scan_canvas.create_line(0, beam_y, sw, beam_y, fill="#34D399", width=3)
                scan_canvas.create_line(0, max(0, beam_y - 4), sw, max(0, beam_y - 4), fill="#065F46", width=1)

                # Top-center scan banner
                banner_txt = anim["scan_title"] or "HELYUME DERİN TARAMA AKTİF"
                scan_canvas.create_rectangle(sw // 2 - 220, 14, sw // 2 + 220, 46, fill="#06281E", outline=border_col, width=2)
                scan_canvas.create_text(sw // 2, 30, text=banner_txt, fill="#A7F3D0", font=("Segoe UI", 10, "bold"))

                # Pixelated detection boxes + crisp label tags above each element
                for box in anim["scan_boxes"]:
                    try:
                        bx1 = max(0, min(sw - 20, int((float(box.get("x1", 400)) / 1000.0) * sw)))
                        by1 = max(0, min(sh - 20, int((float(box.get("y1", 400)) / 1000.0) * sh)))
                        bx2 = max(bx1 + 24, min(sw - 2, int((float(box.get("x2", 520)) / 1000.0) * sw)))
                        by2 = max(by1 + 24, min(sh - 2, int((float(box.get("y2", 520)) / 1000.0) * sh)))
                    except Exception:
                        continue

                    label = str(box.get("label", "Nesne"))[:38]
                    items = box.get("items") or []
                    if isinstance(items, list) and len(items) > 0:
                        items_str = ", ".join(str(it) for it in items[:4])
                        tag_text = f"{label} · {items_str}"[:56]
                    else:
                        tag_text = label

                    # Translucent green pixel-mosaic grid inside detected window/app/object
                    bw = max(24, bx2 - bx1)
                    bh = max(24, by2 - by1)
                    cols = max(3, min(10, bw // 22))
                    rows = max(3, min(8, bh // 22))
                    tile_w = max(8, bw // cols)
                    tile_h = max(8, bh // rows)
                    for rr in range(rows):
                        for cc in range(cols):
                            is_edge = rr == 0 or cc == 0 or rr == rows - 1 or cc == cols - 1
                            phase_on = ((rr + cc + tick) % 2) == 0
                            if is_edge or ((rr * 3 + cc + tick) % 3 == 0):
                                px = bx1 + cc * tile_w
                                py = by1 + rr * tile_h
                                fill_c = "#10B981" if phase_on else "#059669"
                                out_c = "#34D399" if is_edge else "#047857"
                                stip = "gray25" if not is_edge else "gray50"
                                scan_canvas.create_rectangle(
                                    px, py, min(bx2, px + tile_w - 2), min(by2, py + tile_h - 2),
                                    fill=fill_c, stipple=stip, outline=out_c, width=1
                                )

                    scan_canvas.create_rectangle(bx1, by1, bx2, by2, outline="#34D399", width=2)
                    tag_w = max(100, min(360, len(tag_text) * 7 + 20))
                    tag_y2 = max(26, by1)
                    tag_y1 = max(2, tag_y2 - 24)
                    scan_canvas.create_rectangle(bx1, tag_y1, min(sw - 4, bx1 + tag_w), tag_y2, fill="#052E22", outline="#34D399", width=2)
                    scan_canvas.create_text(bx1 + 8, (tag_y1 + tag_y2) // 2, text=tag_text, anchor="w", fill="#ECFDF5", font=("Segoe UI", 9, "bold"))

            def poll():
                try:
                    while True:
                        item = self._queue.get_nowait()
                        if item[0] == "status":
                            _, msg, st = item
                            anim["state"] = st
                            ring_col, txt_col, border_col, _, _ = colors.get(st, colors["working"])
                            canvas.itemconfig(glow, outline=ring_col)
                            canvas.itemconfig(inner_bg, fill="#091E18" if st == "scanning" else "#111622")
                            canvas.itemconfig(pill_bg, outline=border_col)
                            canvas.itemconfig(status_txt, text=msg or "Hazır", fill=txt_col)
                        elif item[0] == "scan_fx":
                            _, active, boxes, s_title = item
                            anim["scan_active"] = bool(active)
                            anim["scan_boxes"] = boxes
                            anim["scan_title"] = s_title
                            if anim["scan_active"]:
                                scan_win.deiconify()
                                scan_win.lift()
                                root.lift()
                                redraw_scan_overlay()
                            else:
                                scan_canvas.delete("all")
                                scan_win.withdraw()
                except queue.Empty:
                    pass

                # Rotate pixel-dotted globe every frame
                anim["tick"] += 1
                anim["angle"] = (anim["angle"] + (0.20 if anim["state"] == "scanning" else 0.11)) % (2.0 * math.pi)
                _, _, _, front_col, mid_col = colors.get(anim["state"], colors["working"])
                ang = anim["angle"]
                tilt = 0.28
                cos_t = math.cos(tilt)
                sin_t = math.sin(tilt)
                rad = r - 3

                for idx, (lat, lon, is_eq) in enumerate(globe_lat_lon):
                    x3 = math.cos(lat) * math.sin(lon + ang)
                    y3_raw = math.sin(lat)
                    z3_raw = math.cos(lat) * math.cos(lon + ang)
                    y3 = y3_raw * cos_t - z3_raw * sin_t
                    z3 = y3_raw * sin_t + z3_raw * cos_t
                    dot_id = globe_dots[idx]
                    if z3 < -0.15:
                        canvas.itemconfig(dot_id, state="hidden")
                        continue
                    px = cx + int(round(x3 * rad))
                    py = cy - int(round(y3 * rad))
                    sz = 2 if z3 > 0.35 or is_eq else 1
                    col = front_col if z3 > 0.32 else mid_col
                    canvas.itemconfig(dot_id, state="normal", fill=col)
                    canvas.coords(dot_id, px - sz, py - sz, px + sz, py + sz)

                if anim["scan_active"]:
                    redraw_scan_overlay()

                root.after(65, poll)

            root.after(65, poll)
            root.mainloop()
        except Exception as exc:
            print("Masaüstü göstergesi başlatılamadı:", exc)


OVERLAY = HelyumeOverlay()
SPEECH_QUEUE = queue.Queue()


def _speech_worker():
    while True:
        text, audio_b64 = SPEECH_QUEUE.get()
        try:
            if IS_WINDOWS and HAS_WINSOUND and audio_b64:
                try:
                    wav_bytes = base64.b64decode(audio_b64)
                    winsound.PlaySound(wav_bytes, winsound.SND_MEMORY)
                    continue
                except Exception as exc:
                    print("WAV ses çalma hatası:", exc)

            if IS_WINDOWS:
                txt_b64 = base64.b64encode((text or "Bitti Efendim!").encode("utf-8")).decode("ascii")
                ps_cmd = (
                    f"$txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('{txt_b64}')); "
                    "$spoken = $false; "
                    "try { "
                    "  Add-Type -AssemblyName System.Speech; "
                    "  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                    "  $trVoice = $s.GetInstalledVoices() | Where-Object { $_.Enabled -and ($_.VoiceInfo.Culture.Name -like 'tr*') } | Select-Object -First 1; "
                    "  if ($trVoice) { $s.SelectVoice($trVoice.VoiceInfo.Name); $s.Rate = 0; $s.Speak($txt); $spoken = $true; } "
                    "} catch {} "
                    "if (-not $spoken) { "
                    "  try { "
                    "    Add-Type -AssemblyName System.Runtime.WindowsRuntime; "
                    "    $null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]; "
                    "    $ws = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer; "
                    "    $trOneCore = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.Language -like 'tr*' } | Select-Object -First 1; "
                    "    if ($trOneCore) { "
                    "      $ws.Voice = $trOneCore; "
                    "      $op = $ws.SynthesizeTextToStreamAsync($txt); "
                    "      $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.IsGenericMethod })[0]; "
                    "      $stream = $asTask.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null, @($op)).GetAwaiter().GetResult(); "
                    "      $netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream); "
                    "      $player = New-Object System.Media.SoundPlayer($netStream); "
                    "      $player.PlaySync(); "
                    "      $spoken = $true; "
                    "    } "
                    "  } catch {} "
                    "} "
                    "if ($spoken) { exit 0 } else { exit 2 }"
                )
                try:
                    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                    res = subprocess.run(
                        ["powershell", "-NoProfile", "-Command", ps_cmd],
                        timeout=10,
                        creationflags=creation_flags,
                        check=False,
                    )
                    if res.returncode == 0:
                        continue
                except Exception:
                    pass
            if IS_WINDOWS and HAS_WINSOUND:
                try:
                    winsound.MessageBeep(winsound.MB_OK)
                except Exception:
                    pass
        finally:
            SPEECH_QUEUE.task_done()


threading.Thread(target=_speech_worker, daemon=True).start()


def speak_turkish_async(text: str, audio_b64: str = "", interrupt: bool = False):
    clean = (text or "Bitti Efendim!").strip()[:140]
    if interrupt:
        while not SPEECH_QUEUE.empty():
            try:
                SPEECH_QUEUE.get_nowait()
                SPEECH_QUEUE.task_done()
            except Exception:
                break
    elif SPEECH_QUEUE.qsize() >= 2:
        try:
            SPEECH_QUEUE.get_nowait()
            SPEECH_QUEUE.task_done()
        except Exception:
            pass
    SPEECH_QUEUE.put((clean, audio_b64 or ""))


def _send_unicode_segment_win32(segment: str):
    if not segment:
        return
    utf16_bytes = segment.encode("utf-16-le")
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
        time.sleep(0.002)


def send_unicode_text_win32(text: str):
    if not text:
        return
    normalized = text.replace("\\r\\n", "\\n").replace("\\r", "\\n")
    lines = normalized.split("\\n")
    for line_idx, line in enumerate(lines):
        if line_idx > 0:
            pyautogui.press("enter")
            time.sleep(0.03)
        parts = line.split("\\t")
        for part_idx, part in enumerate(parts):
            if part_idx > 0:
                pyautogui.press("tab")
                time.sleep(0.02)
            _send_unicode_segment_win32(part)


def mark_human_input():
    global last_human_input_ts
    if RESUME_DELAY_SEC <= 0:
        return
    if time.monotonic() < ai_acting_until:
        return
    last_human_input_ts = time.monotonic()


def on_move(x, y):
    global last_mouse_pos
    if RESUME_DELAY_SEC <= 0 or time.monotonic() < ai_acting_until:
        last_mouse_pos = (x, y)
        return
    if last_mouse_pos is None:
        last_mouse_pos = (x, y)
        return
    dist = math.hypot(x - last_mouse_pos[0], y - last_mouse_pos[1])
    last_mouse_pos = (x, y)
    if dist >= 45:
        mark_human_input()


def on_click(x, y, button, pressed):
    if pressed:
        mark_human_input()


def on_scroll(x, y, dx, dy):
    mark_human_input()


def on_press(key):
    mark_human_input()


def owner_remaining_sec() -> float:
    if RESUME_DELAY_SEC <= 0:
        return 0.0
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


def _load_overlay_font():
    try:
        return ImageFont.load_default(size=15)
    except Exception:
        return ImageFont.load_default()


def annotate_ai_frame(base_img: Image.Image, cursor_nx: int, cursor_ny: int) -> Image.Image:
    rgba = base_img.convert("RGBA")
    overlay = Image.new("RGBA", rgba.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    iw, ih = rgba.size
    font = _load_overlay_font()

    # Crisp 0..1000 grid + dark edge ruler labels for high-precision UI aiming
    for step in range(100, 1000, 100):
        px = int((step / 1000.0) * iw)
        py = int((step / 1000.0) * ih)
        is_major = step % 200 == 0
        line_col = (56, 189, 248, 70) if is_major else (56, 189, 248, 30)
        draw.line([(px, 0), (px, ih)], fill=line_col, width=1)
        draw.line([(0, py), (iw, py)], fill=line_col, width=1)

        label = str(step)
        # Top edge X ruler pill
        draw.rectangle([max(0, px - 18), 2, min(iw - 1, px + 18), 20], fill=(10, 14, 22, 195))
        draw.text((max(2, px - 13), 3), label, fill=(186, 230, 253, 245), font=font)
        # Left edge Y ruler pill
        draw.rectangle([2, max(0, py - 10), 40, min(ih - 1, py + 10)], fill=(10, 14, 22, 195))
        draw.text((5, max(1, py - 9)), label, fill=(186, 230, 253, 245), font=font)

    # Bright cyan cursor crosshair at exact current mouse position
    cx = clamp(round((cursor_nx / 1000.0) * iw), 0, iw - 1)
    cy = clamp(round((cursor_ny / 1000.0) * ih), 0, ih - 1)
    draw.ellipse([cx - 12, cy - 12, cx + 12, cy + 12], outline=(34, 211, 238, 240), width=2)
    draw.line([(cx - 18, cy), (cx + 18, cy)], fill=(34, 211, 238, 240), width=2)
    draw.line([(cx, cy - 18), (cx, cy + 18)], fill=(34, 211, 238, 240), width=2)

    return Image.alpha_composite(rgba, overlay).convert("RGB")


def compute_screen_diff_pct(img: Image.Image) -> float:
    global prev_diff_thumb
    thumb = img.convert("L").resize((160, 90), Image.Resampling.BILINEAR)
    if prev_diff_thumb is None:
        prev_diff_thumb = thumb
        return 100.0
    diff = ImageChops.difference(thumb, prev_diff_thumb)
    prev_diff_thumb = thumb
    hist = diff.histogram()
    total_px = 160 * 90
    changed_px = sum(hist[14:])
    return round((changed_px / max(1, total_px)) * 100.0, 2)


def get_open_windows_win32() -> list:
    if not IS_WINDOWS:
        return []
    titles = []
    seen = set()
    own_pid = os.getpid()
    skip_titles = {
        "Program Manager",
        "Settings",
        "Windows Input Experience",
        "Default IME",
        "MSCTFIME UI",
        "tk",
    }
    try:
        user32 = ctypes.windll.user32
        enum_proc_type = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

        def _cb(hwnd, _lparam):
            try:
                if not user32.IsWindowVisible(hwnd):
                    return True
                pid = ctypes.c_ulong(0)
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
                if pid.value == own_pid:
                    return True
                length = user32.GetWindowTextLengthW(hwnd)
                if length <= 0 or length > 160:
                    return True
                buf = ctypes.create_unicode_buffer(length + 1)
                user32.GetWindowTextW(hwnd, buf, length + 1)
                title = buf.value.strip()
                if title and title not in skip_titles and title not in seen:
                    seen.add(title)
                    titles.append(title[:80])
            except Exception:
                pass
            return True

        user32.EnumWindows(enum_proc_type(_cb), 0)
    except Exception:
        pass
    return titles[:24]


def focus_window_win32(target_title: str) -> bool:
    if not IS_WINDOWS or not target_title:
        return False
    query = target_title.strip().lower()
    if not query:
        return False
    own_pid = os.getpid()
    exact_hwnd = None
    partial_hwnd = None
    try:
        user32 = ctypes.windll.user32
        enum_proc_type = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

        def _cb(hwnd, _lparam):
            nonlocal exact_hwnd, partial_hwnd
            try:
                if not user32.IsWindowVisible(hwnd):
                    return True
                pid = ctypes.c_ulong(0)
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
                if pid.value == own_pid:
                    return True
                length = user32.GetWindowTextLengthW(hwnd)
                if length <= 0 or length > 180:
                    return True
                buf = ctypes.create_unicode_buffer(length + 1)
                user32.GetWindowTextW(hwnd, buf, length + 1)
                title = buf.value.strip()
                low = title.lower()
                if low == query and exact_hwnd is None:
                    exact_hwnd = hwnd
                elif (query in low or low in query) and partial_hwnd is None:
                    partial_hwnd = hwnd
            except Exception:
                pass
            return True

        user32.EnumWindows(enum_proc_type(_cb), 0)
        hwnd = exact_hwnd or partial_hwnd
        if not hwnd:
            return False
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, 9)
        else:
            user32.ShowWindow(hwnd, 5)
        try:
            pyautogui.press("alt")
        except Exception:
            pass
        user32.BringWindowToTop(hwnd)
        user32.SetForegroundWindow(hwnd)
        time.sleep(0.25)

        class RECT(ctypes.Structure):
            _fields_ = [
                ("left", ctypes.c_long),
                ("top", ctypes.c_long),
                ("right", ctypes.c_long),
                ("bottom", ctypes.c_long),
            ]

        rc = RECT()
        if user32.GetWindowRect(hwnd, ctypes.byref(rc)):
            sw, sh = pyautogui.size()
            cx = clamp((rc.left + rc.right) // 2, 40, max(40, sw - 40))
            cy = clamp((rc.top + rc.bottom) // 2, 40, max(40, sh - 40))
            pyautogui.moveTo(cx, cy, duration=0.25, tween=pyautogui.easeOutQuad)
        return True
    except Exception:
        return False


def capture_screen_sync():
    with mss.mss() as sct:
        monitor = sct.monitors[1]
        raw = sct.grab(monitor)
        full_img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
        w, h = full_img.size
        try:
            cx, cy = pyautogui.position()
            cursor_nx = round(max(0, min(1000, (cx / max(1, w)) * 1000)))
            cursor_ny = round(max(0, min(1000, (cy / max(1, h)) * 1000)))
        except Exception:
            cursor_nx, cursor_ny = 500, 500

        diff_pct = compute_screen_diff_pct(full_img)
        open_windows = get_open_windows_win32()

        # Clean preview frame for web UI
        preview_img = full_img.copy()
        preview_img.thumbnail((1280, 720), Image.Resampling.LANCZOS)
        preview_buf = io.BytesIO()
        preview_img.save(preview_buf, format="JPEG", quality=72, optimize=True)
        b64_preview = base64.b64encode(preview_buf.getvalue()).decode("ascii")

        # Sharp 1600x900 grid + crosshair frame for Gemini Vision
        ai_base = full_img.copy()
        ai_base.thumbnail((1600, 900), Image.Resampling.LANCZOS)
        ai_annotated = annotate_ai_frame(ai_base, cursor_nx, cursor_ny)
        ai_buf = io.BytesIO()
        ai_annotated.save(ai_buf, format="JPEG", quality=80, optimize=True)
        b64_ai = base64.b64encode(ai_buf.getvalue()).decode("ascii")

        return {
            "type": "screenshot",
            "width": w,
            "height": h,
            "cursorX": cursor_nx,
            "cursorY": cursor_ny,
            "screenDiffPct": diff_pct,
            "openWindows": open_windows,
            "imageBase64": b64_preview,
            "aiImageBase64": b64_ai,
        }


def type_unicode_text(text: str):
    if IS_WINDOWS:
        send_unicode_text_win32(text)
    else:
        normalized = text.replace("\\r\\n", "\\n").replace("\\r", "\\n")
        for line_idx, line in enumerate(normalized.split("\\n")):
            if line_idx > 0:
                pyautogui.press("enter")
            pyautogui.write(line, interval=0.012)


def press_single_key(key_name: str):
    if not key_name:
        return
    if IS_WINDOWS and len(key_name) == 1 and key_name.isprintable():
        send_unicode_text_win32(key_name)
    else:
        pyautogui.press(key_name.lower())


def execute_action_sync(action: dict) -> dict:
    global ai_acting_until, last_mouse_pos
    if owner_remaining_sec() > 0:
        return {"type": "action_deferred", "remainingSec": owner_remaining_sec()}

    w, h = pyautogui.size()
    atype = str(action.get("type", "wait")).lower()
    reason = str(action.get("reason", "")).strip()
    if reason:
        OVERLAY.set_status(reason, "working")

    ai_acting_until = time.monotonic() + 1.4

    try:
        if atype == "click":
            x, y = to_screen_xy(action.get("x", 500), action.get("y", 500), w, h)
            pyautogui.moveTo(x, y, duration=0.32, tween=pyautogui.easeOutQuad)
            pyautogui.click(x, y)
        elif atype == "double_click":
            x, y = to_screen_xy(action.get("x", 500), action.get("y", 500), w, h)
            pyautogui.moveTo(x, y, duration=0.32, tween=pyautogui.easeOutQuad)
            pyautogui.doubleClick(x, y)
        elif atype == "right_click":
            x, y = to_screen_xy(action.get("x", 500), action.get("y", 500), w, h)
            pyautogui.moveTo(x, y, duration=0.32, tween=pyautogui.easeOutQuad)
            pyautogui.rightClick(x, y)
        elif atype == "move":
            x, y = to_screen_xy(action.get("x", 500), action.get("y", 500), w, h)
            pyautogui.moveTo(x, y, duration=0.35, tween=pyautogui.easeOutQuad)
        elif atype == "drag":
            x1, y1 = to_screen_xy(action.get("x", 400), action.get("y", 400), w, h)
            x2, y2 = to_screen_xy(action.get("x2", 600), action.get("y2", 600), w, h)
            ai_acting_until = time.monotonic() + 1.8
            pyautogui.moveTo(x1, y1, duration=0.25, tween=pyautogui.easeOutQuad)
            pyautogui.mouseDown(button="left")
            time.sleep(0.08)
            pyautogui.moveTo(x2, y2, duration=0.55, tween=pyautogui.easeInOutQuad)
            time.sleep(0.06)
            pyautogui.mouseUp(button="left")
        elif atype == "type":
            text = str(action.get("text", ""))
            replace_existing = bool(action.get("replace", False))
            ai_acting_until = time.monotonic() + max(1.0, len(text) * 0.015 + 0.8)
            if replace_existing:
                pyautogui.hotkey("ctrl", "a")
                time.sleep(0.05)
                pyautogui.press("backspace")
                time.sleep(0.05)
            type_unicode_text(text)
        elif atype == "key":
            press_single_key(str(action.get("key", "enter")))
        elif atype == "hold_key":
            key_name = str(action.get("key", "w")).lower()
            ms = max(100, min(5000, int(action.get("ms", 600))))
            ai_acting_until = time.monotonic() + (ms / 1000.0) + 0.8
            pyautogui.keyDown(key_name)
            time.sleep(ms / 1000.0)
            pyautogui.keyUp(key_name)
        elif atype == "hotkey":
            keys = [str(k).lower() for k in action.get("keys", []) if k]
            if keys:
                pyautogui.hotkey(*keys)
        elif atype == "scroll":
            dy = int(action.get("dy", -300))
            if action.get("x") is not None and action.get("y") is not None:
                sx, sy = to_screen_xy(action.get("x", 500), action.get("y", 500), w, h)
                pyautogui.moveTo(sx, sy, duration=0.22, tween=pyautogui.easeOutQuad)
            pyautogui.scroll(dy)
        elif atype == "focus_window":
            target_win = str(action.get("text", "")).strip()
            if IS_WINDOWS and target_win:
                focus_window_win32(target_win)
            else:
                pyautogui.hotkey("alt", "tab")
                time.sleep(0.25)
        elif atype == "wait":
            ms = max(150, min(4000, int(action.get("ms", 550))))
            time.sleep(ms / 1000.0)
        return {"type": "action_done", "actionType": atype}
    finally:
        try:
            last_mouse_pos = pyautogui.position()
        except Exception:
            pass
        ai_acting_until = time.monotonic() + 0.65


async def handler(ws, _path=None):
    global RESUME_DELAY_SEC
    authed = False
    loop = asyncio.get_running_loop()

    async def monitor_owner():
        last_sent = 0.0
        while True:
            rem = owner_remaining_sec()
            if rem > 0 and time.monotonic() - last_sent >= 0.2:
                try:
                    OVERLAY.set_status("Kontrol sende — bekleniyor", "paused")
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
                    OVERLAY.set_status("Bağlandı — görev bekleniyor", "idle")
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
                val = float(msg.get("seconds", 0))
                RESUME_DELAY_SEC = max(0.0, min(10.0, val))
                await ws.send(json.dumps({"type": "delay_updated", "seconds": RESUME_DELAY_SEC}))
            elif mtype == "status":
                OVERLAY.set_status(str(msg.get("text", "")), str(msg.get("state", "working")))
            elif mtype == "scan_fx":
                active = bool(msg.get("active", False))
                boxes = msg.get("boxes") if isinstance(msg.get("boxes"), list) else []
                s_title = str(msg.get("title", ""))
                OVERLAY.set_scan_fx(active, boxes, s_title)
            elif mtype == "speak":
                txt = str(msg.get("text", "Bitti Efendim!"))
                audio_b64 = str(msg.get("audioBase64", ""))
                st = str(msg.get("state", "done"))
                interrupt = bool(msg.get("interrupt", False))
                OVERLAY.set_status(txt, st)
                speak_turkish_async(txt, audio_b64, interrupt=interrupt)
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
        OVERLAY.set_scan_fx(False, [], "")
        OVERLAY.set_status("Bağlantı kapatıldı", "idle")


async def main():
    pynput_mouse.Listener(
        on_move=on_move, on_click=on_click, on_scroll=on_scroll
    ).start()
    pynput_keyboard.Listener(on_press=on_press).start()
    OVERLAY.set_status("Bağlantı bekleniyor...", "idle")
    print("=" * 60)
    print(f"RJ-Helyume Ana PC Köprüsü v{AGENT_VERSION} Hazır!")
    print(f"Adres : ws://{HOST}:{PORT}")
    print(f"Kod   : {PAIRING_TOKEN}")
    print(f"Klavye: Türkçe Q (Win32 UTF-16) · Dönen Pikselli Dünya HUD + Tarama FX")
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
