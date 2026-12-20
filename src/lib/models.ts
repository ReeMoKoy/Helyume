export type HelyumeModelId =
  | 'helyume-crush'
  | 'helyume-aura'
  | 'helyume-void'
  | 'helyume-control';

export interface HelyumeModelConfig {
  id: HelyumeModelId;
  name: string;
  shortLabel: string;
  description: string;
  speedNote: string;
  backendModel: string;
  isPcControl?: boolean;
}

export const HELYUME_MODELS: readonly HelyumeModelConfig[] = [
  {
    id: 'helyume-crush',
    name: 'RJ-Helyume Flash',
    shortLabel: 'Flash',
    description: 'Kısa sorular, hızlı özetler ve anlık yanıtlar',
    speedNote: 'Anlık',
    backendModel: 'gemini-3.5-flash-lite',
  },
  {
    id: 'helyume-aura',
    name: 'RJ-Helyume Pro',
    shortLabel: 'Pro',
    description: 'Günlük sohbet, yazı, kodlama ve fikir geliştirme',
    speedNote: 'Dengeli',
    backendModel: 'gemini-helium',
  },
  {
    id: 'helyume-void',
    name: 'RJ-Helyume Ultra',
    shortLabel: 'Ultra',
    description: 'Karmaşık teknik sorunlar, mimari kararlar ve derin analiz',
    speedNote: 'Derin',
    backendModel: 'gemini-4-hydrogen',
  },
  {
    id: 'helyume-control',
    name: 'RJ-Helyume Control',
    shortLabel: 'Control',
    description: 'Ana PC’ni Türkçe Q ve canlı ekran doğrulaması ile doğrudan kontrol eder',
    speedNote: 'Otomasyon',
    backendModel: 'gemini-4-hydrogen',
    isPcControl: true,
  },
] as const;

export const DEFAULT_HELYUME_MODEL: HelyumeModelId = 'helyume-aura';
export const GUEST_HELYUME_MODEL: HelyumeModelId = 'helyume-crush';
export const PC_CONTROL_MODEL: HelyumeModelId = 'helyume-control';

export function isPcControlModel(id?: string | null): boolean {
  return id === PC_CONTROL_MODEL;
}

export function resolveHelyumeModel(id?: string | null): HelyumeModelConfig {
  if (id === 'helyume-1-pro') return HELYUME_MODELS[1];
  if (id === 'helyume-1-ultra') return HELYUME_MODELS[2];
  const found = HELYUME_MODELS.find((m) => m.id === id);
  return found ?? HELYUME_MODELS[1];
}

export function isModelUnlockedForUser(
  modelId: HelyumeModelId,
  isAuthenticated: boolean
): boolean {
  if (isAuthenticated) return true;
  return modelId === GUEST_HELYUME_MODEL || modelId === PC_CONTROL_MODEL;
}

export function resolveAccessibleHelyumeModel(
  id: string | null | undefined,
  isAuthenticated: boolean
): HelyumeModelConfig {
  if (!isAuthenticated) {
    if (id === PC_CONTROL_MODEL) return HELYUME_MODELS[3];
    return HELYUME_MODELS[0];
  }
  return resolveHelyumeModel(id);
}

export type ThinkingPreset = 'default' | 'plan' | 'max';

export interface ThinkingPresetConfig {
  id: ThinkingPreset;
  label: string;
  shortDesc: string;
}

export const THINKING_PRESETS: readonly ThinkingPresetConfig[] = [
  {
    id: 'default',
    label: 'Default',
    shortDesc: 'Günlük hız ve doğallık dengesi',
  },
  {
    id: 'plan',
    label: 'Plan',
    shortDesc: 'Önce adım adım planlar, sonra uygular',
  },
  {
    id: 'max',
    label: 'Max',
    shortDesc: 'En yüksek akıl yürütme ve doğrulama derinliği',
  },
] as const;

export const DEFAULT_THINKING_PRESET: ThinkingPreset = 'default';

export function resolveThinkingPreset(raw?: unknown): ThinkingPreset {
  if (raw === 'plan' || raw === 'max' || raw === 'default') {
    return raw;
  }
  return DEFAULT_THINKING_PRESET;
}

export function resolvePcPresetSettings(preset: ThinkingPreset): {
  primaryModel: string;
  primaryThinking: 'minimal' | 'low' | 'medium' | 'high';
  fallbackModel: string;
  fallbackThinking: 'minimal' | 'low' | 'medium' | 'high';
  timeoutMs: number;
  label: string;
} {
  switch (preset) {
    case 'max':
      return {
        primaryModel: 'gemini-4-hydrogen',
        primaryThinking: 'high',
        fallbackModel: 'gemini-3-flash-preview',
        fallbackThinking: 'high',
        timeoutMs: 16500,
        label: 'Max · Derin Akıl',
      };
    case 'plan':
      return {
        primaryModel: 'gemini-3-flash-preview',
        primaryThinking: 'medium',
        fallbackModel: 'gemini-3.1-flash-lite-preview',
        fallbackThinking: 'low',
        timeoutMs: 14000,
        label: 'Plan · Stratejik',
      };
    case 'default':
    default:
      return {
        primaryModel: 'gemini-3.1-flash-lite-preview',
        primaryThinking: 'low',
        fallbackModel: 'gemini-3-flash-preview',
        fallbackThinking: 'low',
        timeoutMs: 11000,
        label: 'Default · Dengeli',
      };
  }
}

