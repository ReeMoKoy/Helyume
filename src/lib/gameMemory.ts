import { clampNormCoord } from './pcControl.ts';

export type GameAssetKind = 'machine' | 'item';

export interface CropBoxNorm {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface GameAssetDetectionInput {
  name: string;
  kind: GameAssetKind;
  parentMachine?: string;
  recipeNeeds?: string[];
  note?: string;
  cropBox: CropBoxNorm;
}

/**
 * Stored visual memory for a discovered game machine or material.
 * Intentionally stores NO screen coordinates (x/y) so the AI visually finds
 * machines by dragging/scanning instead of relying on stale coordinates.
 */
export interface GameMemoryAsset {
  id: string;
  gameName: string;
  name: string;
  kind: GameAssetKind;
  imageDataUrl: string;
  parentMachine?: string;
  recipeNeeds?: string[];
  note?: string;
  capturedAt: number;
}

export interface GameVideoRecording {
  id: string;
  gameName: string;
  instruction: string;
  createdAt: number;
  durationSec: number;
  mimeType: string;
  summary: string;
  stepsTaken: string[];
  capturedPhotos: Array<{
    name: string;
    kind: GameAssetKind;
    imageDataUrl: string;
  }>;
  videoBlob?: Blob;
}

export function slugifyAssetKey(gameName: string, kind: GameAssetKind, name: string): string {
  const clean = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9ğüşöçı]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
  return `${clean(gameName || 'oyun') || 'oyun'}-${kind}-${clean(name) || 'oge'}`;
}

export function sanitizeCropBoxNorm(raw: unknown): CropBoxNorm | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const rawX1 = clampNormCoord(r.x1 ?? r.x, 300);
  const rawY1 = clampNormCoord(r.y1 ?? r.y, 300);
  const rawX2 = clampNormCoord(r.x2, Math.min(1000, rawX1 + 140));
  const rawY2 = clampNormCoord(r.y2, Math.min(1000, rawY1 + 140));
  const x1 = Math.min(rawX1, rawX2);
  const y1 = Math.min(rawY1, rawY2);
  const x2 = Math.max(Math.min(1000, x1 + 40), Math.max(rawX1, rawX2));
  const y2 = Math.max(Math.min(1000, y1 + 40), Math.max(rawY1, rawY2));
  return { x1, y1, x2, y2 };
}

export function sanitizeGameAssetDetections(rawList: unknown): GameAssetDetectionInput[] {
  if (!Array.isArray(rawList)) return [];
  const out: GameAssetDetectionInput[] = [];
  for (let i = 0; i < rawList.length && out.length < 16; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string'
      ? rec.name.trim().slice(0, 60)
      : typeof rec.label === 'string'
        ? rec.label.trim().slice(0, 60)
        : '';
    if (!name) continue;

    const rawKind = typeof rec.kind === 'string' ? rec.kind.trim().toLowerCase() : 'item';
    const kind: GameAssetKind =
      rawKind === 'machine' || rawKind === 'building' || rawKind === 'makine'
        ? 'machine'
        : 'item';

    const cropBox = sanitizeCropBoxNorm(rec.cropBox ?? rec);
    if (!cropBox) continue;

    const parentMachine =
      typeof rec.parentMachine === 'string' && rec.parentMachine.trim()
        ? rec.parentMachine.trim().slice(0, 60)
        : undefined;

    const recipeNeeds = Array.isArray(rec.recipeNeeds)
      ? Array.from(
          new Set(
            rec.recipeNeeds
              .map((v) => (typeof v === 'string' ? v.trim().slice(0, 48) : ''))
              .filter(Boolean)
          )
        ).slice(0, 10)
      : undefined;

    const note =
      typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim().slice(0, 140) : undefined;

    out.push({
      name,
      kind,
      cropBox,
      ...(parentMachine ? { parentMachine } : {}),
      ...(recipeNeeds && recipeNeeds.length > 0 ? { recipeNeeds } : {}),
      ...(note ? { note } : {}),
    });
  }
  return out;
}

export function mergeGameAssets(
  existing: readonly GameMemoryAsset[],
  incoming: readonly GameMemoryAsset[],
  maxItems = 120
): GameMemoryAsset[] {
  const byKey = new Map<string, GameMemoryAsset>();
  for (const asset of existing) {
    byKey.set(slugifyAssetKey(asset.gameName, asset.kind, asset.name), {
      ...asset,
      ...(asset.recipeNeeds ? { recipeNeeds: [...asset.recipeNeeds] } : {}),
    });
  }

  for (const cand of incoming) {
    const key = slugifyAssetKey(cand.gameName, cand.kind, cand.name);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        ...cand,
        id: cand.id || key,
        ...(cand.recipeNeeds ? { recipeNeeds: [...cand.recipeNeeds] } : {}),
      });
    } else {
      const mergedNeeds = Array.from(
        new Set([...(prev.recipeNeeds ?? []), ...(cand.recipeNeeds ?? [])])
      ).slice(0, 12);
      byKey.set(key, {
        ...prev,
        imageDataUrl: cand.imageDataUrl || prev.imageDataUrl,
        parentMachine: cand.parentMachine || prev.parentMachine,
        ...(mergedNeeds.length > 0 ? { recipeNeeds: mergedNeeds } : {}),
        note: cand.note || prev.note,
        capturedAt: Math.max(prev.capturedAt, cand.capturedAt),
      });
    }
  }

  return Array.from(byKey.values())
    .sort((a, b) => b.capturedAt - a.capturedAt)
    .slice(0, maxItems);
}

/**
 * Formats saved visual game memory for the autonomous AI WITHOUT any coordinates.
 * Forces the AI to drag/pan and visually recognize machines and dependency chains.
 */
export function formatGameAssetsForPrompt(
  assets: readonly GameMemoryAsset[],
  gameFilter?: string
): string {
  if (!assets || assets.length === 0) return '';
  const target = (gameFilter ?? '').trim().toLowerCase();
  const relevant = target
    ? assets.filter((a) => a.gameName.toLowerCase().includes(target) || target.includes(a.gameName.toLowerCase()))
    : assets;
  const list = relevant.length > 0 ? relevant : assets;

  const machines = list.filter((a) => a.kind === 'machine').slice(0, 30);
  const items = list.filter((a) => a.kind === 'item').slice(0, 50);

  const lines: string[] = [
    'KAYITLI OYUN MALZEMELERİ VE MAKİNELERİ (KOORDİNAT YOK — SÜRÜKLEYEREK GÖRSEL OLARAK BUL):',
  ];

  if (machines.length > 0) {
    lines.push(
      `Makineler: ${machines
        .map((m) => (m.note ? `${m.name} (${m.note})` : m.name))
        .join(', ')}`
    );
  }

  if (items.length > 0) {
    lines.push(
      `Malzemeler / Ürünler:\n${items
        .map((it) => {
          const parts: string[] = [`- ${it.name}`];
          if (it.parentMachine) parts.push(`[Makine: ${it.parentMachine}]`);
          if (it.recipeNeeds && it.recipeNeeds.length > 0) {
            parts.push(`[Gereken: ${it.recipeNeeds.join(' + ')}]`);
          }
          if (it.note) parts.push(`(${it.note})`);
          return parts.join(' ');
        })
        .join('\n')}`
    );
  }

  return lines.join('\n');
}

export function buildFallbackVideoSummary(params: {
  instruction: string;
  stepsTaken: readonly string[];
  capturedAssetNames: readonly string[];
  durationSec: number;
}): string {
  const stepCount = params.stepsTaken.length;
  const dur = Math.max(1, Math.round(params.durationSec || 0));
  const assetsText =
    params.capturedAssetNames.length > 0
      ? ` Fotoğrafı kaydedilen öğeler: ${params.capturedAssetNames.slice(0, 8).join(', ')}.`
      : '';
  if (stepCount === 0) {
    return `${dur} saniyelik kayıt tamamlandı. Görev: ${params.instruction}.${assetsText}`;
  }
  const preview = params.stepsTaken.slice(-3).join('; ');
  return `${dur} saniye boyunca ${stepCount} hamle uygulandı (${preview}).${assetsText}`;
}

/**
 * Crops a clean region directly from the raw JPEG screenshot (no overlay/grid)
 * using an offscreen HTML canvas. Returns a compact JPEG data URL.
 */
export async function cropNormalizedImageDataUrl(
  rawBase64Jpeg: string,
  box: CropBoxNorm,
  maxSide = 300
): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return '';
  }
  const cleanB64 = rawBase64Jpeg.replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
  if (!cleanB64) return '';

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        const pad = 12;
        const x1 = Math.max(0, Math.floor(((box.x1 - pad) / 1000) * iw));
        const y1 = Math.max(0, Math.floor(((box.y1 - pad) / 1000) * ih));
        const x2 = Math.min(iw, Math.ceil(((box.x2 + pad) / 1000) * iw));
        const y2 = Math.min(ih, Math.ceil(((box.y2 + pad) / 1000) * ih));
        const cw = Math.max(24, x2 - x1);
        const ch = Math.max(24, y2 - y1);

        const scale = Math.min(1, maxSide / Math.max(cw, ch));
        const tw = Math.max(24, Math.round(cw * scale));
        const th = Math.max(24, Math.round(ch * scale));

        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.drawImage(img, x1, y1, cw, ch, 0, 0, tw, th);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = `data:image/jpeg;base64,${cleanB64}`;
  });
}

/**
 * Records live screenshot frames onto an offscreen canvas using MediaRecorder
 * so every autonomous gameplay run produces a playable WebM video + key frames.
 */
export class GameplayFrameRecorder {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private startedAt = 0;
  private mimeType = 'video/webm';
  private keyFrames: string[] = [];
  private lastKeyFrameAt = 0;
  private active = false;

  start(width = 960, height = 540): void {
    if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
      return;
    }
    this.chunks = [];
    this.keyFrames = [];
    this.startedAt = Date.now();
    this.lastKeyFrameAt = 0;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0B0C0E';
    ctx.fillRect(0, 0, width, height);

    this.canvas = canvas;
    this.ctx = ctx;

    const mimeCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    this.mimeType =
      mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

    try {
      const stream = canvas.captureStream(4);
      const recorder = new MediaRecorder(stream, {
        mimeType: this.mimeType,
        videoBitsPerSecond: 750_000,
      });
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
        }
      };
      recorder.start(500);
      this.recorder = recorder;
      this.active = true;
    } catch {
      this.active = false;
    }
  }

  async pushFrame(rawBase64Jpeg: string): Promise<void> {
    if (!this.canvas || !this.ctx) return;
    const cleanB64 = rawBase64Jpeg.replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
    if (!cleanB64) return;

    const now = Date.now();
    if (this.keyFrames.length < 6 && now - this.lastKeyFrameAt >= 4500) {
      this.keyFrames.push(cleanB64);
      this.lastKeyFrameAt = now;
    }

    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (this.canvas && this.ctx) {
          const cw = this.canvas.width;
          const ch = this.canvas.height;
          this.ctx.fillStyle = '#0B0C0E';
          this.ctx.fillRect(0, 0, cw, ch);
          const scale = Math.min(cw / Math.max(1, img.width), ch / Math.max(1, img.height));
          const dw = img.width * scale;
          const dh = img.height * scale;
          this.ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
        }
        resolve();
      };
      img.onerror = () => resolve();
      img.src = `data:image/jpeg;base64,${cleanB64}`;
    });
  }

  getKeyFrames(): string[] {
    return [...this.keyFrames];
  }

  getDurationSec(): number {
    if (!this.startedAt) return 0;
    return Math.max(1, Math.round((Date.now() - this.startedAt) / 1000));
  }

  async stop(): Promise<{ blob?: Blob; mimeType: string; durationSec: number; keyFrames: string[] }> {
    const durationSec = this.getDurationSec();
    const keyFrames = this.getKeyFrames();
    const mimeType = this.mimeType;

    if (!this.recorder || !this.active) {
      return { mimeType, durationSec, keyFrames };
    }

    const recorder = this.recorder;
    this.active = false;
    this.recorder = null;

    const blob = await new Promise<Blob | undefined>((resolve) => {
      recorder.onstop = () => {
        try {
          if (this.chunks.length === 0) {
            resolve(undefined);
            return;
          }
          resolve(new Blob(this.chunks, { type: mimeType }));
        } catch {
          resolve(undefined);
        }
      };
      try {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          resolve(this.chunks.length > 0 ? new Blob(this.chunks, { type: mimeType }) : undefined);
        }
      } catch {
        resolve(undefined);
      }
    });

    this.chunks = [];
    this.canvas = null;
    this.ctx = null;
    return { blob, mimeType, durationSec, keyFrames };
  }
}

// ---------- IndexedDB persistence for images & gameplay WebM videos ----------
const DB_NAME = 'rj_helyume_game_memory_db_v1';
const DB_VERSION = 1;
const STORE_ASSETS = 'assets';
const STORE_RECORDINGS = 'recordings';

function openGameDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_ASSETS)) {
          db.createObjectStore(STORE_ASSETS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_RECORDINGS)) {
          db.createObjectStore(STORE_RECORDINGS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadAllGameAssets(): Promise<GameMemoryAsset[]> {
  const db = await openGameDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_ASSETS, 'readonly');
      const req = tx.objectStore(STORE_ASSETS).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as GameMemoryAsset[]) : [];
        resolve(list.sort((a, b) => b.capturedAt - a.capturedAt));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function putGameAssets(assets: readonly GameMemoryAsset[]): Promise<void> {
  const db = await openGameDb();
  if (!db || assets.length === 0) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_ASSETS, 'readwrite');
      const store = tx.objectStore(STORE_ASSETS);
      for (const a of assets) {
        store.put(a);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteGameAsset(id: string): Promise<void> {
  const db = await openGameDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_ASSETS, 'readwrite');
      tx.objectStore(STORE_ASSETS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllGameAssets(): Promise<void> {
  const db = await openGameDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_ASSETS, 'readwrite');
      tx.objectStore(STORE_ASSETS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadAllGameRecordings(): Promise<GameVideoRecording[]> {
  const db = await openGameDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_RECORDINGS, 'readonly');
      const req = tx.objectStore(STORE_RECORDINGS).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as GameVideoRecording[]) : [];
        resolve(list.sort((a, b) => b.createdAt - a.createdAt));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function putGameRecording(rec: GameVideoRecording): Promise<void> {
  const db = await openGameDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
      tx.objectStore(STORE_RECORDINGS).put(rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteGameRecording(id: string): Promise<void> {
  const db = await openGameDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
      tx.objectStore(STORE_RECORDINGS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
