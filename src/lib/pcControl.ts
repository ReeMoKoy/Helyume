export type OperatorMode = 'workspace' | 'screen_copilot';
export type OperatorEngineMode = 'claude_like' | 'balanced';
export type WorkspaceAppId = 'browser' | 'notes' | 'code' | 'calc';

export type OperatorActionType =
  | 'open_app'
  | 'web_search'
  | 'write_note'
  | 'write_code'
  | 'run_calc'
  | 'wait'
  | 'done';

export interface OperatorAction {
  type: OperatorActionType;
  app?: WorkspaceAppId;
  query?: string;
  title?: string;
  content?: string;
  append?: boolean;
  language?: 'javascript' | 'html' | 'python';
  code?: string;
  run?: boolean;
  expression?: string;
  ms?: number;
  summary?: string;
  reason: string;
}

export interface OperatorChecklistItem {
  id: string;
  label: string;
  status: 'pending' | 'in_progress' | 'done';
}

export interface OperatorTimelineEntry {
  id: string;
  time: string;
  kind: 'intent' | 'thought' | 'action' | 'owner' | 'done' | 'error';
  title: string;
  detail?: string;
  meta?: string;
}

export interface SearchCitation {
  title: string;
  url: string;
}

export interface WorkspaceSnapshot {
  activeApp: WorkspaceAppId;
  browserQuery: string;
  browserAnswerPreview: string;
  noteTitle: string;
  notePreview: string;
  codeLanguage: 'javascript' | 'html' | 'python';
  codePreview: string;
  codeOutputPreview: string;
  calcExpression: string;
  calcResult: string;
}

export interface ScreenCopilotGuidance {
  understoodGoal: string;
  observation: string;
  stepInstruction: string;
  targetX?: number;
  targetY?: number;
  targetLabel?: string;
  completed: boolean;
}

export const DEFAULT_OWNER_RESUME_DELAY_SEC = 2.5;
export const DELAY_OPTIONS = [1.5, 2.5, 4] as const;

const ALLOWED_APPS = new Set<WorkspaceAppId>(['browser', 'notes', 'code', 'calc']);
const ALLOWED_ACTION_TYPES = new Set<OperatorActionType>([
  'open_app',
  'web_search',
  'write_note',
  'write_code',
  'run_calc',
  'wait',
  'done',
]);

export const WORKSPACE_APP_COORDS: Record<WorkspaceAppId, { x: number; y: number }> = {
  browser: { x: 16, y: 12 },
  notes: { x: 38, y: 12 },
  code: { x: 60, y: 12 },
  calc: { x: 82, y: 12 },
};

export function clampNormCoord(value: unknown, fallback = 500): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

export function sanitizeOperatorAction(raw: unknown): OperatorAction {
  if (!raw || typeof raw !== 'object') {
    return { type: 'wait', ms: 400, reason: 'Durum kontrol ediliyor' };
  }
  const rec = raw as Record<string, unknown>;
  const rawType = typeof rec.type === 'string' ? rec.type.trim().toLowerCase() : 'wait';
  const type: OperatorActionType = ALLOWED_ACTION_TYPES.has(rawType as OperatorActionType)
    ? (rawType as OperatorActionType)
    : 'wait';
  const reason =
    typeof rec.reason === 'string' && rec.reason.trim()
      ? rec.reason.trim().slice(0, 160)
      : 'Adım uygulanıyor';

  if (type === 'open_app') {
    const rawApp = typeof rec.app === 'string' ? rec.app.trim().toLowerCase() : 'browser';
    const app: WorkspaceAppId = ALLOWED_APPS.has(rawApp as WorkspaceAppId)
      ? (rawApp as WorkspaceAppId)
      : 'browser';
    return { type, app, reason };
  }

  if (type === 'web_search') {
    const query =
      typeof rec.query === 'string' && rec.query.trim()
        ? rec.query.trim().slice(0, 300)
        : '';
    if (!query) {
      return { type: 'open_app', app: 'browser', reason: 'Tarayıcı açılıyor' };
    }
    return { type, query, reason };
  }

  if (type === 'write_note') {
    const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 120) : undefined;
    const content = typeof rec.content === 'string' ? rec.content.slice(0, 8000) : '';
    const append = Boolean(rec.append);
    if (!content.trim()) {
      return { type: 'open_app', app: 'notes', reason: 'Not editörü açılıyor' };
    }
    return { type, ...(title ? { title } : {}), content, append, reason };
  }

  if (type === 'write_code') {
    const rawLang = typeof rec.language === 'string' ? rec.language.trim().toLowerCase() : 'javascript';
    const language: 'javascript' | 'html' | 'python' =
      rawLang === 'html' || rawLang === 'python' ? rawLang : 'javascript';
    const code = typeof rec.code === 'string' ? rec.code.slice(0, 12000) : '';
    if (!code.trim()) {
      return { type: 'open_app', app: 'code', reason: 'Kod stüdyosu açılıyor' };
    }
    return {
      type,
      language,
      code,
      run: rec.run !== false,
      reason,
    };
  }

  if (type === 'run_calc') {
    const expression =
      typeof rec.expression === 'string' ? rec.expression.trim().slice(0, 120) : '';
    if (!expression) {
      return { type: 'open_app', app: 'calc', reason: 'Hesaplayıcı açılıyor' };
    }
    return { type, expression, reason };
  }

  if (type === 'done') {
    const summary =
      typeof rec.summary === 'string' && rec.summary.trim()
        ? rec.summary.trim().slice(0, 400)
        : reason;
    return { type: 'done', summary, reason };
  }

  const rawMs = typeof rec.ms === 'number' ? rec.ms : Number(rec.ms);
  const ms = Number.isFinite(rawMs) ? Math.max(150, Math.min(3000, Math.round(rawMs))) : 500;
  return { type: 'wait', ms, reason };
}

export function sanitizeOperatorActions(
  raw: unknown,
  options?: { allowDone?: boolean; maxSteps?: number }
): OperatorAction[] {
  const cap = Math.max(1, Math.min(5, options?.maxSteps ?? 4));
  const allowDone = options?.allowDone ?? true;

  if (Array.isArray(raw)) {
    const list = raw.slice(0, cap).map((item) => sanitizeOperatorAction(item));
    // Never allow done alongside mutating actions or when caller forbids premature done
    const filtered =
      list.length > 1 || !allowDone
        ? list.filter((action) => action.type !== 'done')
        : list;
    if (filtered.length > 0) return filtered;
    if (list.length > 0 && allowDone) return [list[0]];
  } else if (raw && typeof raw === 'object') {
    const single = sanitizeOperatorAction(raw);
    if (single.type === 'done' && !allowDone) {
      return [{ type: 'wait', ms: 350, reason: 'Kalan adımlar doğrulanıyor' }];
    }
    return [single];
  }

  return [{ type: 'wait', ms: 400, reason: 'Sonraki adım hazırlanıyor' }];
}

export function evaluateSafeMath(rawExpression: string): { ok: boolean; result: string; error?: string } {
  const normalized = rawExpression
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '.')
    .replace(/\s+/g, '');

  if (!normalized || !/^[0-9+\-*/().%]+$/.test(normalized)) {
    return { ok: false, result: 'Hata', error: 'Yalnızca sayı ve temel işlem operatörleri (+ - * / % ( )) kullanılabilir.' };
  }
  if (normalized.length > 100) {
    return { ok: false, result: 'Hata', error: 'İfade çok uzun.' };
  }

  try {
    const val = Function(`"use strict"; return (${normalized});`)() as unknown;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return { ok: false, result: 'Tanımsız', error: 'Geçersiz sayısal sonuç.' };
    }
    const formatted = Number.isInteger(val)
      ? String(val)
      : Number(val.toFixed(6)).toString();
    return { ok: true, result: formatted };
  } catch {
    return { ok: false, result: 'Hata', error: 'Matematik ifadesi çözümlenemedi.' };
  }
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
