export interface SpeechVoiceLike {
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

const TURKISH_VOICE_NAME_HINT = /(türkçe|turkish|tolga|emel|yelda|ahmet|filiz)/i;
const ENGLISH_VOICE_HINT = /(english|david|zira|mark|samantha|alex|daniel|george|hazel)/i;

/**
 * Cleans and expands short technical tokens/symbols so TTS engines read text
 * in natural Turkish instead of switching into English pronunciation.
 */
export function normalizeTurkishSpeechText(raw: string, maxLen = 140): string {
  const cleaned = (raw || '')
    .replace(/```[\s\S]*?```/g, ' kod bloğu ')
    .replace(/[`*_#<>[\]{}|]/g, ' ')
    .replace(/→|->|=>/g, ', ')
    .replace(/\bPC['’]?ye\b/gi, 'bilgisayara')
    .replace(/\bPC['’]?yi\b/gi, 'bilgisayarı')
    .replace(/\bPC['’]?de\b/gi, 'bilgisayarda')
    .replace(/\bPC['’]?si\b/gi, 'bilgisayarı')
    .replace(/\bPC\b/g, 'bilgisayar')
    .replace(/\bAI\b/g, 'yapay zeka')
    .replace(/\bHUD\b/g, 'gösterge')
    .replace(/\bUI\b/g, 'arayüz')
    .replace(/\bFX\b/g, 'efekt')
    .replace(/\bOK\b/g, 'tamam')
    .replace(/(\d+)\s*ms\b/gi, '$1 milisaniye')
    .replace(/%\s*(\d+(?:[.,]\d+)?)/g, 'yüzde $1')
    .replace(/(\d+(?:[.,]\d+)?)\s*%/g, 'yüzde $1')
    .replace(/\bv(\d+)\.(\d+)\b/gi, 'sürüm $1 nokta $2')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trim() : cleaned;
}

/**
 * Strictly selects a native Turkish voice. Returns null if no Turkish voice is
 * available so callers never fall back to an English voice reading Turkish text.
 */
export function pickTurkishSpeechVoice<T extends SpeechVoiceLike>(
  voices: readonly T[]
): T | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const turkishCandidates = voices.filter((v) => {
    const lang = (v.lang || '').trim().toLowerCase().replace('_', '-');
    const name = (v.name || '').trim();
    if (lang === 'tr' || lang.startsWith('tr-')) return true;
    return TURKISH_VOICE_NAME_HINT.test(name) && !ENGLISH_VOICE_HINT.test(name);
  });

  if (turkishCandidates.length === 0) return null;

  const scoreVoice = (v: T): number => {
    const name = (v.name || '').toLowerCase();
    const lang = (v.lang || '').toLowerCase().replace('_', '-');
    let score = 0;
    if (lang === 'tr-tr') score += 40;
    else if (lang.startsWith('tr')) score += 25;
    if (name.includes('google') && (name.includes('türk') || name.includes('turk') || lang.startsWith('tr'))) score += 35;
    if (name.includes('natural') || name.includes('online')) score += 30;
    if (name.includes('emel')) score += 22;
    if (name.includes('yelda')) score += 20;
    if (name.includes('tolga')) score += 18;
    if (name.includes('filiz') || name.includes('ahmet')) score += 16;
    return score;
  };

  return [...turkishCandidates].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] ?? null;
}

/**
 * Speaks Turkish text via Web Speech API ONLY when a genuine Turkish voice is
 * installed in the browser/OS. Never falls back to an English voice.
 */
export function speakTurkishInBrowser(
  text: string,
  options?: {
    rate?: number;
    onStart?: () => void;
    onEnd?: () => void;
    onUnavailable?: () => void;
  }
): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    options?.onUnavailable?.();
    return () => {};
  }

  const normalized = normalizeTurkishSpeechText(text, 1200);
  if (!normalized) {
    options?.onEnd?.();
    return () => {};
  }

  let cancelled = false;
  let started = false;
  let voicesListener: (() => void) | null = null;
  let fallbackTimer: number | null = null;

  const cleanup = () => {
    if (voicesListener) {
      window.speechSynthesis.removeEventListener('voiceschanged', voicesListener);
      voicesListener = null;
    }
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  };

  const attemptSpeak = (voices: SpeechSynthesisVoice[]): boolean => {
    if (cancelled || started) return true;
    const turkishVoice = pickTurkishSpeechVoice(voices);
    if (!turkishVoice) return false;

    started = true;
    cleanup();
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(normalized);
      utter.voice = turkishVoice;
      utter.lang = turkishVoice.lang || 'tr-TR';
      utter.rate = options?.rate ?? 1;
      utter.onend = () => {
        if (!cancelled) options?.onEnd?.();
      };
      utter.onerror = () => {
        if (!cancelled) options?.onEnd?.();
      };
      options?.onStart?.();
      window.speechSynthesis.speak(utter);
    } catch {
      options?.onEnd?.();
    }
    return true;
  };

  const initialVoices = window.speechSynthesis.getVoices();
  if (!attemptSpeak(initialVoices)) {
    voicesListener = () => {
      attemptSpeak(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener('voiceschanged', voicesListener);
    fallbackTimer = window.setTimeout(() => {
      if (cancelled || started) return;
      cleanup();
      if (!attemptSpeak(window.speechSynthesis.getVoices())) {
        options?.onUnavailable?.();
        options?.onEnd?.();
      }
    }, 550);
  }

  return () => {
    cancelled = true;
    cleanup();
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel error
    }
  };
}
