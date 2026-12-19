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
