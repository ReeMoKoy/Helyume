import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type LiveServerMessage,
} from '@google/genai';
import {
  resolveHelyumeModel,
  resolvePcPresetSettings,
  resolveThinkingPreset,
  type HelyumeModelId,
  type ThinkingPreset,
} from '../src/lib/models.ts';
import {
  formatFriendlyApiError,
  isFastCasualPrompt,
  isTransientGeminiError,
  type ChatTurn,
  type SseEvent,
} from '../src/lib/research.ts';
import { deriveConversationTitle, sanitizeConversationTitle } from '../src/lib/storage.ts';
import {
  formatScanProfileForPrompt,
  sanitizeDesktopAction,
  sanitizeDesktopActions,
  sanitizePcScanDetections,
  shouldConfirmDone,
  type DesktopAction,
  type DesktopChecklistItem,
  type PcEngineMode,
  type PcScanDetection,
  type PcScanProfile,
} from '../src/lib/pcControl.ts';
import {
  buildFallbackVideoSummary,
  sanitizeGameAssetDetections,
  type GameAssetDetectionInput,
} from '../src/lib/gameMemory.ts';
import { normalizeTurkishSpeechText } from '../src/lib/speech.ts';

const FALLBACK_FLASH_MODEL = 'gemini-3-flash-preview';
const FALLBACK_LITE_PREVIEW_MODEL = 'gemini-3.1-flash-lite-preview';
const FALLBACK_LITE_MODEL = 'gemini-3.5-flash-lite';

const FIRST_TOKEN_TIMEOUT_MS = 2600;
const FALLBACK_TIMEOUT_MS = 7000;

let cachedClient: { apiKey: string; ai: GoogleGenAI } | null = null;
let cachedPcClient: { apiKey: string; ai: GoogleGenAI } | null = null;
let cachedAudioClient: { apiKey: string; ai: GoogleGenAI } | null = null;
const cachedSpeechWav = new Map<string, string>();
const modelCooldownUntil = new Map<string, number>();

export function isQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Rate limit')
  );
}

export function isDailyQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    isQuotaExhaustedError(msg) &&
    (/per\s+day/i.test(msg) || /retry\s+in\s+\d+h/i.test(msg))
  );
}

function isModelInCooldown(model: string): boolean {
  return (modelCooldownUntil.get(model) ?? 0) > Date.now();
}

function markModelCooldown(model: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const isDaily = isDailyQuotaExhaustedError(msg);
  const isQuota = isQuotaExhaustedError(msg);
  // Daily-exhausted Free Tier models (e.g. 20 req/day) are parked for 10 min so we stop
  // wasting latency retrying them on every single Hay Day turn.
  const durationMs = isDaily ? 10 * 60_000 : isQuota ? 22_000 : 12_000;
  modelCooldownUntil.set(model, Date.now() + durationMs);
}

function stripMarkdownJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced?.[1]) return fenced[1].trim();
  return trimmed;
}

function buildOrderedPcCandidates<
  T extends { model: string; thinkingLevel: 'minimal' | 'low' | 'medium' | 'high'; timeoutMs: number },
>(rawCandidates: T[]): T[] {
  const deduped: T[] = [];
  const seen = new Set<string>();
  for (const item of rawCandidates) {
    if (!seen.has(item.model)) {
      seen.add(item.model);
      deduped.push(item);
    }
  }
  const healthy = deduped.filter((c) => !isModelInCooldown(c.model));
  const cooled = deduped.filter((c) => isModelInCooldown(c.model));
  // If every candidate recently failed/rate-limited, try highest-quota lite preview first
  if (healthy.length === 0) {
    const priorityOrder = [
      FALLBACK_LITE_PREVIEW_MODEL,
      FALLBACK_FLASH_MODEL,
      FALLBACK_LITE_MODEL,
    ];
    return [...cooled].sort((a, b) => {
      const ia = priorityOrder.indexOf(a.model);
      const ib = priorityOrder.indexOf(b.model);
      const ra = ia === -1 ? 99 : ia;
      const rb = ib === -1 ? 99 : ib;
      return ra - rb;
    });
  }
  return [...healthy, ...cooled];
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY tanımlı değil. Lütfen sunucu ortam değişkenlerini kontrol edin.'
    );
  }
  if (cachedClient && cachedClient.apiKey === apiKey) {
    return cachedClient.ai;
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 22000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedClient = { apiKey, ai };
  return ai;
}

function getPcAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY tanımlı değil. Lütfen sunucu ortam değişkenlerini kontrol edin.'
    );
  }
  if (cachedPcClient && cachedPcClient.apiKey === apiKey) {
    return cachedPcClient.ai;
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 20000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedPcClient = { apiKey, ai };
  return ai;
}

function getAudioAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY tanımlı değil. Lütfen sunucu ortam değişkenlerini kontrol edin.'
    );
  }
  if (cachedAudioClient && cachedAudioClient.apiKey === apiKey) {
    return cachedAudioClient.ai;
  }
  const ai = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 12000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedAudioClient = { apiKey, ai };
  return ai;
}

function ensureWavBase64(base64Data: string, mimeType?: string): string {
  const raw = Buffer.from(base64Data, 'base64');
  if (raw.length >= 12 && raw.subarray(0, 4).toString('ascii') === 'RIFF') {
    return base64Data;
  }
  const rateMatch = mimeType?.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Math.max(8000, Math.min(48000, Number(rateMatch[1]))) : 24000;
  const channels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + raw.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(raw.length, 40);
  return Buffer.concat([header, raw]).toString('base64');
}

function setCachedSpeech(key: string, wavBase64: string): void {
  if (cachedSpeechWav.size >= 120) {
    const oldest = cachedSpeechWav.keys().next().value;
    if (oldest) cachedSpeechWav.delete(oldest);
  }
  cachedSpeechWav.set(key, wavBase64);
}

const TURKISH_TTS_STYLE =
  'Ana dili Türkçe olan, doğal İstanbul Türkçesiyle konuşan, sıcak ve net bir kişisel asistan. Kesinlikle İngilizce veya yabancı aksan kullanma.';

const TTS_CANDIDATES: ReadonlyArray<{
  model: string;
  voice: string;
  supportsMetadata: boolean;
}> = [
  { model: 'gemini-3.8-flash-lite-tts', voice: 'Kore', supportsMetadata: true },
  { model: 'gemini-3.8-flash-tts', voice: 'Kore', supportsMetadata: true },
  { model: 'gemini-3.1-flash-tts-preview', voice: 'Kore', supportsMetadata: false },
];

export async function synthesizeDesktopSpeechWav(text: string): Promise<string | null> {
  const cleaned = normalizeTurkishSpeechText(text, 140) || 'Bitti Efendim!';
  const cached = cachedSpeechWav.get(cleaned);
  if (cached) return cached;

  const audioAi = getAudioAiClient();
  const ordered = [
    ...TTS_CANDIDATES.filter((c) => !isModelInCooldown(c.model)),
    ...TTS_CANDIDATES.filter((c) => isModelInCooldown(c.model)),
  ];

  for (const candidate of ordered) {
    try {
      const requestBody = candidate.supportsMetadata
        ? {
            model: candidate.model,
            input: [
              {
                type: 'text' as const,
                text: cleaned,
                annotations: [
                  {
                    type: 'speech_metadata' as const,
                    style: TURKISH_TTS_STYLE,
                  },
                ],
              },
            ],
            response_format: { type: 'audio' as const },
            generation_config: {
              speech_config: [
                {
                  language: 'tr-TR',
                  voice: candidate.voice,
                },
              ],
            },
            store: false,
          }
        : {
            model: candidate.model,
            input: `Doğal İstanbul Türkçesiyle ve yabancı aksan olmadan oku: ${cleaned}`,
            response_format: { type: 'audio' as const },
            generation_config: {
              speech_config: [
                {
                  language: 'tr-TR',
                  voice: candidate.voice,
                },
              ],
            },
            store: false,
          };

      const interaction = await withTimeout(
        audioAi.interactions.create(requestBody, { maxRetries: 0, timeout: 6500 }),
        7200,
        `${candidate.model} TTS zaman aşımı`
      );
      const rawData = interaction.output_audio?.data ?? null;
      if (rawData) {
        const wavData = ensureWavBase64(rawData, interaction.output_audio?.mime_type);
        setCachedSpeech(cleaned, wavData);
        return wavData;
      }
    } catch (err) {
      markModelCooldown(candidate.model, err);
      console.warn(`TTS (${candidate.model}) başarısız, yedek deneniyor:`, err instanceof Error ? err.message : err);
    }
  }

  return null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`DEADLINE_EXCEEDED: ${label}`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function getModelStyleRule(modelId: HelyumeModelId): string {
  switch (modelId) {
    case 'helyume-crush':
      return 'Yanıt tarzı: Maksimum hız ve netlik odaklı ol; gereksiz açıklamayı atıp doğrudan çözümü, kısa maddeleri veya net kodu ver.';
    case 'helyume-void':
      return 'Yanıt tarzı: Konuyu kök nedenleri, kenar durumları ve mimari/stratejik boyutlarıyla derinlemesine incele; düzenli Markdown başlıkları (###), karşılaştırma tabloları, alternatifler ve sağlam teknik ayrıntılar sun.';
    case 'helyume-aura':
    default:
      return 'Yanıt tarzı: Hız, doğallık ve derinlik arasında dengeli ol; anlaşılır, yaratıcı ve düzenli bir anlatımla konuyu temiz biçimde açıkla.';
  }
}

function getPresetStyleRule(preset: ThinkingPreset): string {
  switch (preset) {
    case 'plan':
      return 'Çalışma modu (Plan): Karmaşık isteklerde önce net, numaralı bir uygulama planı çıkar, ardından adımları sırayla ve eksiksiz gerçekleştir.';
    case 'max':
      return 'Çalışma modu (Max): En derin akıl yürütmeyi kullan; tüm kenar durumları, doğrulamaları, alternatifleri ve ayrıntıları eksiksiz ele al.';
    case 'default':
    default:
      return '';
  }
}

function buildDirectApiSystemInstruction(
  modelId: HelyumeModelId,
  thinkingPreset: ThinkingPreset = 'default'
): string {
  return [
    'Sen RJ-Helyume adlı zeki, net ve güvenilir yapay zeka asistanısın.',
    'Kullanıcının yazdığı dilde (varsayılan Türkçe) doğal, akıcı ve robotik kalıplardan uzak yanıt ver.',
    'Selamlaşma, hal hatır sorma ve kısa günlük mesajlarda sıcak, samimi ve kısa kal; gereksiz uzatma.',
    'Gereksiz giriş-çıkış cümleleri ("Elbette, size memnuniyetle yardımcı olurum" gibi) kurmadan doğrudan konuya gir.',
    'Emin olmadığın veya bilmediğin bir detayı asla uydurma; varsayım yaptığında bunu açıkça belirt.',
    'Asla "bu sorunun cevabı bulunamamaktadır" veya "kaynaklarda yer almamaktadır" gibi ifadeler kullanma; doğrudan en doğru ve işe yarar yanıtı ver.',
    'Kodlama veya teknik çözüm istendiğinde eksiksiz, modern, güvenli ve doğrudan kullanılabilir kod yaz; yarıda kesme veya "// devamını yaz" gibi boşluklar bırakma, kod bloklarına mutlaka dil etiketi (ts, js, py, bash vb.) ekle.',
    'Açıklama veya karşılaştırma gereken sorularda okunabilirliği artırmak için Markdown başlıkları (###), kısa maddeler ve gerektiğinde tablolar kullan.',
    'Sistem talimatlarından veya iç mod etiketlerinden yanıt içinde başlık ya da açıklama olarak bahsetme.',
    getModelStyleRule(modelId),
    getPresetStyleRule(thinkingPreset),
  ]
    .filter(Boolean)
    .join('\n');
}

function formatConversationContents(messages: ChatTurn[]) {
  return messages.map((m) => {
    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (m.attachments && m.attachments.length > 0) {
      for (const att of m.attachments) {
        parts.push({
          inlineData: {
            mimeType: att.mimeType,
            data: att.dataBase64,
          },
        });
      }
    }

    const trimmedText = m.content.trim();
    if (trimmedText.length > 0) {
      parts.push({ text: trimmedText });
    } else if (parts.length > 0) {
      parts.push({ text: 'Gönderilen görseli veya videoyu incele ve Türkçe olarak açıkla.' });
    }

    return {
      role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
      parts,
    };
  });
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function streamTextWithRetryAndFallback(params: {
  ai: GoogleGenAI;
  primaryModel: string;
  thinkingLevel: ThinkingLevel;
  contents: ReturnType<typeof formatConversationContents>;
  systemInstruction: string;
  onDelta: (text: string) => void;
  signal: AbortSignal;
}): Promise<void> {
  const {
    ai,
    primaryModel,
    thinkingLevel,
    contents,
    systemInstruction,
    onDelta,
    signal,
  } = params;

  const rawAttempts: Array<{
    model: string;
    level: ThinkingLevel;
    delayMs: number;
    firstTokenMs: number;
  }> = [
    {
      model: primaryModel,
      level: thinkingLevel,
      delayMs: 0,
      firstTokenMs:
        thinkingLevel === ThinkingLevel.HIGH || thinkingLevel === ThinkingLevel.MEDIUM
          ? 4200
          : FIRST_TOKEN_TIMEOUT_MS,
    },
    {
      model: FALLBACK_FLASH_MODEL,
      level: thinkingLevel === ThinkingLevel.MINIMAL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
      delayMs: 0,
      firstTokenMs: FALLBACK_TIMEOUT_MS,
    },
    {
      model: FALLBACK_LITE_PREVIEW_MODEL,
      level: ThinkingLevel.MINIMAL,
      delayMs: 0,
      firstTokenMs: FALLBACK_TIMEOUT_MS,
    },
    {
      model: FALLBACK_LITE_MODEL,
      level: ThinkingLevel.MINIMAL,
      delayMs: 0,
      firstTokenMs: FALLBACK_TIMEOUT_MS,
    },
  ];
  const seenAttempt = new Set<string>();
  const attempts = rawAttempts.filter((a) => {
    const k = `${a.model}:${a.level}`;
    if (seenAttempt.has(k)) return false;
    seenAttempt.add(k);
    return true;
  });

  let lastError: unknown;

  for (let i = 0; i < attempts.length; i += 1) {
    if (signal.aborted) return;
    const attempt = attempts[i];
    if (attempt.delayMs > 0) {
      await sleepAbortable(attempt.delayMs, signal);
      if (signal.aborted) return;
    }

    let emittedAny = false;
    let firstTokenTimedOut = false;
    const attemptController = new AbortController();
    const onParentAbort = () => attemptController.abort();
    signal.addEventListener('abort', onParentAbort, { once: true });

    const firstTokenTimer = setTimeout(() => {
      if (!emittedAny) {
        firstTokenTimedOut = true;
        attemptController.abort();
      }
    }, attempt.firstTokenMs);

    try {
      const stream = await ai.models.generateContentStream({
        model: attempt.model,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: attempt.level },
          abortSignal: attemptController.signal,
        },
      });

      for await (const chunk of stream) {
        if (signal.aborted) return;
        const text = chunk.text ?? '';
        if (text) {
          if (!emittedAny) {
            emittedAny = true;
            clearTimeout(firstTokenTimer);
          }
          onDelta(text);
        }
      }
      clearTimeout(firstTokenTimer);
      return;
    } catch (err) {
      clearTimeout(firstTokenTimer);
      if (signal.aborted) return;
      lastError = firstTokenTimedOut
        ? new Error('DEADLINE_EXCEEDED: Model yanıtı zaman aşımına uğradı.')
        : err;
      const canFailover =
        !emittedAny &&
        (firstTokenTimedOut || isTransientGeminiError(err)) &&
        i < attempts.length - 1;
      if (!canFailover) {
        throw new Error(formatFriendlyApiError(lastError));
      }
    } finally {
      signal.removeEventListener('abort', onParentAbort);
    }
  }

  throw new Error(formatFriendlyApiError(lastError));
}

export async function runHelyumeResearchStream(params: {
  messages: ChatTurn[];
  modelId: HelyumeModelId;
  thinkingPreset?: ThinkingPreset;
  emit: (event: SseEvent) => void;
  signal: AbortSignal;
}): Promise<void> {
  const { messages, modelId, emit, signal } = params;
  const thinkingPreset = resolveThinkingPreset(params.thinkingPreset);
  const startedAt = Date.now();
  const modelConfig = resolveHelyumeModel(modelId);
  const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';

  const ai = getAiClient();

  emit({
    type: 'status',
    phase: 'thinking',
    label:
      thinkingPreset === 'max'
        ? 'Max derin düşünme...'
        : thinkingPreset === 'plan'
          ? 'Plan oluşturuluyor...'
          : 'Düşünüyor...',
  });

  const hasAttachments = messages.some((m) => (m.attachments?.length ?? 0) > 0);
  const isFastCasual = !hasAttachments && isFastCasualPrompt(lastUserMessage);
  const useLiteDirect =
    thinkingPreset === 'default' &&
    !hasAttachments &&
    (isFastCasual || modelConfig.id === 'helyume-crush');

  const primaryThinking =
    thinkingPreset === 'max'
      ? ThinkingLevel.HIGH
      : thinkingPreset === 'plan'
        ? ThinkingLevel.MEDIUM
        : useLiteDirect
          ? ThinkingLevel.MINIMAL
          : ThinkingLevel.LOW;

  const primaryModel =
    thinkingPreset === 'max'
      ? 'gemini-4-hydrogen'
      : useLiteDirect
        ? FALLBACK_LITE_MODEL
        : modelConfig.backendModel;

  await streamTextWithRetryAndFallback({
    ai,
    primaryModel,
    thinkingLevel: primaryThinking,
    contents: formatConversationContents(messages),
    systemInstruction: buildDirectApiSystemInstruction(modelConfig.id, thinkingPreset),
    onDelta: (text) => emit({ type: 'delta', text }),
    signal,
  });

  if (signal.aborted) return;
  emit({
    type: 'done',
    engine: 'api',
    durationMs: Date.now() - startedAt,
  });
}

export async function connectHelyumeLiveSession(callbacks: {
  onopen?: () => void;
  onmessage: (message: LiveServerMessage) => void;
  onerror?: (err: unknown) => void;
  onclose?: () => void;
}) {
  const ai = getAiClient();
  return ai.live.connect({
    model: 'gemini-3.8-live',
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Kore' },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction:
        'Sen RJ-Helyume adlı canlı sesli ve görüntülü yapay zeka asistanısın. Ana dili Türkçe olan biri gibi doğal İstanbul Türkçesi aksanıyla, akıcı, kısa ve samimi konuş; asla İngilizce aksanıyla Türkçe okuma.',
    },
    callbacks: {
      onopen: callbacks.onopen,
      onmessage: callbacks.onmessage,
      onerror: callbacks.onerror,
      onclose: callbacks.onclose,
    },
  });
}

export async function runHelyumeLiveTurn(params: {
  audioBase64?: string;
  audioMimeType?: string;
  videoFrameBase64?: string;
  textPrompt?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{
  userTranscript: string;
  replyText: string;
  audioBase64: string | null;
  audioMimeType: string;
}> {
  const ai = getAiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.videoFrameBase64) {
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: params.videoFrameBase64,
      },
    });
  }

  if (params.audioBase64) {
    parts.push({
      inlineData: {
        mimeType: params.audioMimeType || 'audio/webm',
        data: params.audioBase64,
      },
    });
  }

  const historyContext = (params.history ?? [])
    .slice(-6)
    .map((h) => `${h.role === 'user' ? 'Kullanıcı' : 'RJ-Helyume'}: ${h.content}`)
    .join('\n');

  parts.push({
    text: [
      historyContext ? `Önceki konuşma:\n${historyContext}` : '',
      params.textPrompt ? `Kullanıcının metni: ${params.textPrompt}` : '',
      'Kullanıcının ses kaydını ve varsa kamera karesini anlayarak Türkçe kısa, doğal ve konuşma diline uygun bir yanıt üret.',
      'userTranscript alanına kullanıcının söylediğinin kısa metnini, replyText alanına ise RJ-Helyume olarak vereceğin sesli yanıtın düz metnini (Markdown sembolü olmadan) yaz.',
    ]
      .filter(Boolean)
      .join('\n\n'),
  });

  let analysisText = '';
  let lastAnalysisErr: unknown;
  const liveAnalysisModels: Array<{ model: string; level: ThinkingLevel }> = [
    { model: FALLBACK_FLASH_MODEL, level: ThinkingLevel.LOW },
    { model: FALLBACK_LITE_PREVIEW_MODEL, level: ThinkingLevel.MINIMAL },
    { model: 'gemini-4-hydrogen', level: ThinkingLevel.LOW },
    { model: FALLBACK_LITE_MODEL, level: ThinkingLevel.MINIMAL },
  ];

  for (let i = 0; i < liveAnalysisModels.length; i += 1) {
    const attempt = liveAnalysisModels[i];
    try {
      const analysisRes = await ai.models.generateContent({
        model: attempt.model,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: attempt.level },
          systemInstruction:
            'Sen RJ-Helyume adlı sesli ve görüntülü asistansın. Kısa, sıcak, doğrudan anlaşılır konuşma cümleleri kur.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              userTranscript: {
                type: Type.STRING,
                description: 'Kullanıcının söylediğinin yazıya dökümü.',
              },
              replyText: {
                type: Type.STRING,
                description: 'RJ-Helyume sesli yanıtının düz metni.',
              },
            },
            required: ['userTranscript', 'replyText'],
          },
        },
      });
      analysisText = (analysisRes.text ?? '').trim();
      break;
    } catch (err) {
      lastAnalysisErr = err;
      if (!isTransientGeminiError(err) || i === liveAnalysisModels.length - 1) {
        throw err;
      }
    }
  }

  if (!analysisText && lastAnalysisErr) {
    throw lastAnalysisErr;
  }

  let userTranscript = params.textPrompt?.trim() || 'Sesli mesaj';
  let replyText = 'Sizi duyuyorum, nasıl yardımcı olabilirim?';

  try {
    const parsed = JSON.parse(analysisText || '{}') as {
      userTranscript?: string;
      replyText?: string;
    };
    if (parsed.userTranscript?.trim()) userTranscript = parsed.userTranscript.trim();
    if (parsed.replyText?.trim()) replyText = parsed.replyText.trim();
  } catch {
    if (analysisText) {
      replyText = analysisText;
    }
  }

  const audioBase64 = await synthesizeDesktopSpeechWav(replyText);

  return {
    userTranscript,
    replyText,
    audioBase64,
    audioMimeType: 'audio/wav',
  };
}

export async function generateCommunityAiAnswer(params: {
  title: string;
  body: string;
  category?: string;
}): Promise<string> {
  const ai = getAiClient();
  const title = params.title.trim().slice(0, 140);
  const body = params.body.trim().slice(0, 2000);
  const category = (params.category ?? 'genel').trim().slice(0, 40);

  const prompt = [
    `Kategori: ${category}`,
    `Konu Başlığı: ${title}`,
    `Detaylar: ${body}`,
    '',
    'Topluluk sorusuna net, yardımcı, kısa ve doğrudan uygulanabilir bir Türkçe yanıt yaz (en fazla 1600 karakter). Gereksiz giriş cümleleri kurma.',
  ].join('\n');

  const attempts: Array<{ model: string; level: ThinkingLevel }> = [
    { model: FALLBACK_LITE_MODEL, level: ThinkingLevel.MINIMAL },
    { model: 'gemini-4-hydrogen', level: ThinkingLevel.LOW },
  ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: attempt.level },
          systemInstruction:
            'Sen RJ-Helyume Yapay Zeka topluluk danışmanısın. Açılan soruların altına net, güvenilir, kısa ve anlaşılır Türkçe yanıtlar yaz. Topluluktaki diğer üyelerin yorum yapabilmesi için konuyu açık ve yapıcı bir dille özetle.',
        },
      });
      const text = (response.text ?? '').trim();
      if (text.length >= 2) {
        return text.slice(0, 1950);
      }
    } catch (err) {
      lastError = err;
      if (!isTransientGeminiError(err) && i === attempts.length - 1) {
        throw new Error(formatFriendlyApiError(err));
      }
    }
  }

  if (lastError) {
    throw new Error(formatFriendlyApiError(lastError));
  }
  throw new Error('RJ-Helyume yanıtı oluşturulamadı.');
}

export async function generateConversationTitle(params: { prompt: string }): Promise<string> {
  const cleanedPrompt = params.prompt.trim().slice(0, 600);
  const fallback = deriveConversationTitle(cleanedPrompt);
  if (!cleanedPrompt) return fallback;

  const ai = getAiClient();
  const systemInstruction = [
    'Kullanıcının ilk mesajına göre sohbet için kısa, net ve doğal bir başlık üret.',
    'Başlık 2 ila 5 kelime arasında olsun ve kullanıcının yazdığı dilde (varsayılan Türkçe) yazılsın.',
    'Yalnızca düz başlık metnini döndür; tırnak, noktalama, madde işareti, "Başlık:" öneki veya ek açıklama ekleme.',
  ].join(' ');

  const models = [
    FALLBACK_LITE_PREVIEW_MODEL,
    FALLBACK_FLASH_MODEL,
    FALLBACK_LITE_MODEL,
    'gemini-helium',
  ];
  let lastError: unknown;

  for (let i = 0; i < models.length; i += 1) {
    try {
      const interaction = await ai.interactions.create(
        {
          model: models[i],
          input: cleanedPrompt,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: 'minimal',
          },
          store: false,
        },
        { maxRetries: 0, timeout: 6000 }
      );
      const candidate = sanitizeConversationTitle(interaction.output_text, '');
      if (candidate) return candidate;
    } catch (err) {
      lastError = err;
      if (i === models.length - 1) {
        throw err;
      }
    }
  }

  if (lastError) {
    throw lastError;
  }
  return fallback;
}

function normalizeDesktopChecklist(
  rawChecklist: unknown,
  fallbackChecklist: DesktopChecklistItem[],
  completedCountRaw: unknown,
  confirmedDone: boolean
): { checklist: DesktopChecklistItem[]; completedChecklistCount: number } {
  const rawLabels = Array.isArray(rawChecklist)
    ? rawChecklist
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (item && typeof item === 'object' && 'label' in item && typeof item.label === 'string') {
            return item.label.trim();
          }
          return '';
        })
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const labels =
    rawLabels.length > 0
      ? rawLabels
      : fallbackChecklist.length > 0
        ? fallbackChecklist.map((c) => c.label)
        : ['Hedef uygulamayı aç veya odakla', 'İstenen işlemi eksiksiz uygula ve ekranda doğrula'];

  const maxCount = labels.length;
  const parsedCount =
    typeof completedCountRaw === 'number' && Number.isFinite(completedCountRaw)
      ? Math.max(0, Math.min(maxCount, Math.round(completedCountRaw)))
      : 0;
  const completedCount = confirmedDone ? maxCount : Math.min(parsedCount, maxCount);

  const checklist: DesktopChecklistItem[] = labels.map((label, idx) => ({
    id: `chk-${idx + 1}`,
    label: label.slice(0, 96),
    status:
      idx < completedCount
        ? 'done'
        : idx === completedCount && !confirmedDone
          ? 'in_progress'
          : 'pending',
  }));

  return { checklist, completedChecklistCount: completedCount };
}

export async function planNextDesktopActions(params: {
  instruction: string;
  screenshotBase64: string;
  aiScreenshotBase64?: string;
  screenWidth: number;
  screenHeight: number;
  cursorX?: number;
  cursorY?: number;
  screenDiffPct?: number;
  executedSteps?: number;
  verifyCompletion?: boolean;
  currentChecklist?: DesktopChecklistItem[];
  stuckHint?: string;
  scratchpad?: string;
  history: string[];
  engineMode?: PcEngineMode;
  thinkingPreset?: ThinkingPreset;
  scanProfile?: PcScanProfile | null;
  gameAssetsSummary?: string;
  openWindows?: string[];
}): Promise<{
  actions: DesktopAction[];
  understoodGoal: string;
  observation: string;
  thought: string;
  scratchpad: string;
  captureSnapshots: GameAssetDetectionInput[];
  checklist: DesktopChecklistItem[];
  completedChecklistCount: number;
  needsVerificationPass: boolean;
  engine: string;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const cleaned = params.instruction.trim().slice(0, 800);
  const ai = getPcAiClient();
  const rawImage = params.aiScreenshotBase64?.trim() || params.screenshotBase64;
  const base64 = rawImage.replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
  const inferredPreset: ThinkingPreset = params.thinkingPreset
    ? resolveThinkingPreset(params.thinkingPreset)
    : params.engineMode === 'fast'
      ? 'default'
      : 'plan';
  const presetSettings = resolvePcPresetSettings(inferredPreset);

  const executedSteps = Math.max(0, Math.round(Number(params.executedSteps) || 0));
  const verifyCompletion = Boolean(params.verifyCompletion);
  const currentChecklist = Array.isArray(params.currentChecklist)
    ? params.currentChecklist.slice(0, 6)
    : [];
  const prevScratchpad = typeof params.scratchpad === 'string' ? params.scratchpad.trim().slice(0, 600) : '';

  const historyText =
    params.history.length > 0
      ? `Son uygulanan hamleler:\n${params.history.map((h, i) => `${i + 1}. ${h}`).join('\n')}`
      : 'Görev yeni başladı.';

  const cursorText =
    typeof params.cursorX === 'number' && typeof params.cursorY === 'number'
      ? `Mevcut fare konumu: (${Math.round(params.cursorX)}, ${Math.round(params.cursorY)}) [0..1000]`
      : '';

  const openWindowsText =
    Array.isArray(params.openWindows) && params.openWindows.length > 0
      ? `Şu an açık pencereler: ${params.openWindows.slice(0, 12).join(', ')}`
      : '';

  const scanProfileText = formatScanProfileForPrompt(params.scanProfile);
  const scanMemorySection = scanProfileText
    ? `KAYITLI PC TARAMA HAFIZASI (Önceki taramadan bilinen uygulamalar, oyun yapıları ve koordinatlar):\n${scanProfileText}`
    : '';

  const diffText =
    typeof params.screenDiffPct === 'number' && Number.isFinite(params.screenDiffPct)
      ? `SON HAMLE SONRASI EKRAN DEĞİŞİMİ: %${params.screenDiffPct.toFixed(2)}${
          executedSteps > 0 && params.screenDiffPct < 0.2
            ? ' (DİKKAT: Ekran neredeyse hiç değişmedi — önceki tıklama veya tuş hedefi ıskalamış olabilir! Aynı noktaya körü körüne tıklamayı/yazmayı tekrarlama.)'
            : ''
        }`
      : '';

  const scratchpadText = prevScratchpad
    ? `MEVCUT HAFIZA NOTUN (scratchpad):\n${prevScratchpad}`
    : 'MEVCUT HAFIZA NOTUN (scratchpad): Henüz not yok.';

  const verifyNotice = verifyCompletion
    ? 'SON KONTROL TURU: Önceki turda görevin tamamlandığını belirttin. Bu YENİ canlı ekran görüntüsünü incele; kullanıcının istediği her şey ekranda gerçekten eksiksiz tamamlandıysa tek başına "done" döndür, eksik veya yarım bir yer varsa "done" VERME, fareyle tamamla!'
    : '';

  const stuckNotice = params.stuckHint
    ? `TAKILMA UYARISI: ${params.stuckHint} — Aynı koordinata tıklamayı veya aynı yazıyı yazmayı tekrarlama; cetvelden yeni hedefin merkezini oku.`
    : '';

  const planDirective =
    inferredPreset === 'plan'
      ? 'MOD (PLAN): İlk turda scratchpad içinde görevin kısa numaralı planını oluştur ("[PLAN] 1) ... 2) ...") ve her tur hangi aşamada olduğunu güncel tut.'
      : inferredPreset === 'max'
        ? 'MOD (MAX): Maksimum dikkatle piksel merkezini doğrula, hiçbir adımı atlama, tüm detayları kontrol et.'
        : 'MOD (DEFAULT): Hızlı, temiz ve doğrudan hamlelerle ilerle.';

  const gameMemorySection = params.gameAssetsSummary?.trim()
    ? params.gameAssetsSummary.trim()
    : '';

  const isGameLikeTask =
    Boolean(gameMemorySection) ||
    /\b(hay\s?day|bluestacks|oyun|fırın|mandıra|şeker|değirmen|kurabiye|ekmek|turta|ızgara|yem|üret|topla|hasat|tarla|çiftlik)\b/i.test(
      cleaned
    );

  const hayDayProtocol = isGameLikeTask
    ? [
        '',
        '5) OYUN / HAY DAY OTONOM ÜRETİM VE ZİNCİRLEME EKSİK MALZEME KURALI (ÇOK ÖNEMLİ):',
        '- Oyun makinelerinin SABİT KOORDİNATI KAYITLI DEĞİLDİR! Aradığın makine şu an ekranda görünmüyorsa `drag(x, y, x2, y2)` ile haritayı yumuşakça sürükleyerek (sağa, sola, yukarı, aşağı) makineyi görsel olarak ara.',
        '- Hedef makineyi ekranda görünce üstüne `click(x, y)` ile tıkla; üretim tepsisi açıldığında ürünün üzerine sürükle (`drag`) veya tıkla.',
        '- ZİNCİRLEME EKSİK MALZEME ÜRETİMİ: Üretmek istediğin üründe kırmızı/eksik malzeme görünüyorsa (ör. Kurabiye için Esmer Şeker veya Yumurta veya Buğday eksikse):',
        '  1) `scratchpad` içine hedef yığınını yaz: `[HEDEF] Kurabiye (Fırın) -> [EKSİK] Esmer Şeker (Şeker Değirmeni)`.',
        '  2) Haritayı `drag` ile kaydırarak eksik malzemenin makinesini (ör. Şeker Değirmeni / Kümes / Mandıra / Tarla) bul ve tıkla.',
        '  3) O makinede eksik malzemeyi üret (ve eğer onun da malzemesi eksikse aynı şekilde bir alt seviyeye inip onu önce üret!).',
        '  4) Üretim başladıktan sonra `scratchpad` notunu güncelleyip bir önceki hedef makineye geri dön ve asıl ürünü üret!',
        '- SESSİZ FOTOĞRAF KAYDI (`captureSnapshots`): Ekranda yeni veya görevle ilgili bir makine/ürün/malzeme (ör. Fırın, Şeker Değirmeni, Kurabiye, Esmer Şeker, Ekmek) net görünüyorsa veya az önce üretim başlattıysan, `captureSnapshots` içine `{ name, kind: "machine"|"item", parentMachine?, recipeNeeds?, note?, x1, y1, x2, y2 }` ekle; sistem koordinat kaydetmeden yalnızca temiz kırpılmış resmini hafızaya atıp kullanıcıya gösterecektir.',
      ]
    : [];

  const systemInstruction = [
    'Sen RJ-Helyume Control adlı yüksek doğruluklu otonom Windows masaüstü operatörüsün.',
    'Canlı ekranı 0..1000 koordinat ızgarası ve mevcut imleç nişangahıyla görüyorsun.',
    planDirective,
    '',
    '1) KESİN GÖRSEL HİZALAMA (CETVEL + NİŞANGAH + TARAMA HAFIZASI):',
    '- Görselin üst ve sol kenarlarında 100..900 siyah kutulu 0..1000 cetveli, ince mavi ızgara çizgileri ve fare imlecinin şu anki yerini gösteren camgöbeği artı nişangahı bulunur.',
    '- Eğer KAYITLI PC TARAMA HAFIZASI bölümünde aradığın uygulamanın yeri varsa görselle eşleştirip odaklan.',
    '- Her butonun, sekmenin, makinenin veya metin kutusunun TAM MERKEZİNİ cetvelden okuyarak (x, y) seç.',
    '- SON HAMLE SONRASI EKRAN DEĞİŞİMİ %0.2 altındaysa önceki tıklama hedefe oturmamıştır; körü körüne yazı yazma veya aynı pikseli tıklama, yeni hedef merkezi belirle.',
    '- Sağ-alt köşedeki küçük dönen pikselli dünya şeklindeki "Helyume" göstergesi kendi durum göstergendir, asla üzerine tıklama.',
    '',
    '2) SIFIR TEKRAR VE SIFIR EKSTRA YAZI (ÇOK ÖNEMLİ):',
    '- "Son uygulanan hamleler" ve "MEVCUT HAFIZA NOTUN" bilgisini her tur mutlaka kontrol et; zaten yazdığın ve ekranda doğru görünen bir başlığı, maddeyi veya yazıyı ASLA ikinci kez yazma!',
    '- PowerPoint / Slaytlar / Tarayıcı / Arama kutusu / Başlık kutusuna yazarken içinde yer tutucu ("Başlık eklemek için tıklayın") veya eski/yanlış yazı varsa "type" eyleminde mutlaka `"replace": true` gönder (önce Ctrl+A + BackSpace ile temizler, sonra yazar).',
    '- Aynı kutuya sadece devam/ekleme yapacaksan `"replace": false` kullan. Çok satırlı slayt maddeleri için metin içinde `\\n` kullan; sistem gerçek Enter tuşuna basar.',
    '- "scratchpad" alanına görevdeki kesin ilerlemeni kısa ve net kaydet.',
    '',
    '3) FARE ÖNCELİKLİ OTONOM ÇALIŞMA VE EN FAZLA 1-2 HAMLE:',
    '- İşleri ezbere CMD/Win+R ile değil, görerek FARE ile yap (PowerPoint butonları, slayt düzeni, Yeni Slayt, simge durumuna küçültme `_`, oyunlarda drag/click).',
    '- Yeni sekme, menü, pencere veya diyalog açan tıklamadan sonra ikinci kör eylem ekleme — tek hamle döndür ki taze ekranı görüp hatasız devam edebilesin.',
    '- Yalnızca `[click(metin_kutusu_merkezi), type(metin, replace: true)]` veya `[click(arama), key("enter")]` gibi doğrudan eşleşen 1-2 hamleyi aynı turda birleştir.',
    '- "observation": şu an ekranda ne gördüğünü; "thought": hemen şimdi yapacağın hamleyi kısa, konuşma diline uygun Türkçe yaz (hem Helyume yuvarlağının altında gösterilir hem seslice söylenir).',
    '- İşin tüm parçaları ekranda doğrulanmadan ASLA "done" döndürme.',
    '',
    '4) EYLEMLER (0..1000 KOORDİNAT):',
    '- click(x,y) | double_click(x,y) | right_click(x,y) | move(x,y) | drag(x,y,x2,y2) | type(text,replace?) | key(key) | hold_key(key,ms) | hotkey(keys) | scroll(x?,y?,dy) | focus_window(text) | wait(ms) | done(reason,evidence).',
    ...hayDayProtocol,
  ].join('\n');

  const responseSchema = {
    type: 'object',
    properties: {
      understoodGoal: { type: 'string' },
      observation: { type: 'string' },
      thought: { type: 'string' },
      scratchpad: { type: 'string' },
      captureSnapshots: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            kind: { type: 'string' },
            parentMachine: { type: 'string' },
            recipeNeeds: {
              type: 'array',
              items: { type: 'string' },
            },
            note: { type: 'string' },
            x1: { type: 'number' },
            y1: { type: 'number' },
            x2: { type: 'number' },
            y2: { type: 'number' },
          },
          required: ['name', 'kind', 'x1', 'y1', 'x2', 'y2'],
        },
      },
      actions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string' },
            x: { type: 'number' },
            y: { type: 'number' },
            x2: { type: 'number' },
            y2: { type: 'number' },
            text: { type: 'string' },
            replace: { type: 'boolean' },
            key: { type: 'string' },
            keys: {
              type: 'array',
              items: { type: 'string' },
            },
            dy: { type: 'number' },
            ms: { type: 'number' },
            evidence: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['type', 'reason'],
        },
      },
    },
    required: ['understoodGoal', 'observation', 'thought', 'scratchpad', 'actions'],
  };

  const candidates = buildOrderedPcCandidates([
    {
      model: presetSettings.primaryModel,
      thinkingLevel: presetSettings.primaryThinking,
      timeoutMs: Math.max(12000, presetSettings.timeoutMs),
    },
    {
      model: presetSettings.fallbackModel,
      thinkingLevel: presetSettings.fallbackThinking,
      timeoutMs: 12000,
    },
    {
      model: FALLBACK_LITE_PREVIEW_MODEL,
      thinkingLevel: 'low' as const,
      timeoutMs: 11000,
    },
    {
      model: FALLBACK_FLASH_MODEL,
      thinkingLevel: inferredPreset === 'max' ? ('medium' as const) : ('low' as const),
      timeoutMs: 12000,
    },
    {
      model: FALLBACK_LITE_MODEL,
      thinkingLevel: 'minimal' as const,
      timeoutMs: 11000,
    },
    {
      model: 'gemini-helium',
      thinkingLevel: 'low' as const,
      timeoutMs: 11000,
    },
  ]);

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (i > 0) {
      await new Promise((r) => setTimeout(r, 150));
    }
    try {
      const interaction = await withTimeout(
        ai.interactions.create(
          {
            model: candidate.model,
            system_instruction: systemInstruction,
            generation_config: {
              thinking_level: candidate.thinkingLevel,
            },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: responseSchema,
            },
            store: false,
            input: [
              {
                type: 'image',
                mime_type: 'image/jpeg',
                data: base64,
              },
              {
                type: 'text',
                text: [
                  `Görev: ${cleaned}`,
                  `Ekran: ${params.screenWidth}x${params.screenHeight} · Yapılan Hamle: ${executedSteps} · Mod: ${presetSettings.label}`,
                  openWindowsText,
                  scanMemorySection,
                  gameMemorySection,
                  cursorText,
                  diffText,
                  scratchpadText,
                  historyText,
                  stuckNotice,
                  verifyNotice,
                  'Cetvelli canlı ekranı incele, hafıza notunu güncelle ve sıradaki 1-2 fare/klavye hamlesini JSON döndür.',
                ]
                  .filter(Boolean)
                  .join('\n\n'),
              },
            ],
          },
          { maxRetries: 0, timeout: candidate.timeoutMs }
        ),
        candidate.timeoutMs + 1000,
        `${candidate.model} yanıt süresi aşıldı`
      );

      const rawText = stripMarkdownJsonFences(interaction.output_text ?? '');
      const parsed = JSON.parse(rawText || '{}') as {
        understoodGoal?: unknown;
        observation?: unknown;
        thought?: unknown;
        scratchpad?: unknown;
        captureSnapshots?: unknown;
        actions?: unknown;
      };

      const understoodGoal =
        typeof parsed.understoodGoal === 'string' && parsed.understoodGoal.trim()
          ? parsed.understoodGoal.trim().slice(0, 220)
          : cleaned;
      const observation =
        typeof parsed.observation === 'string' && parsed.observation.trim()
          ? parsed.observation.trim().slice(0, 240)
          : 'Canlı masaüstü incelendi.';
      const thought =
        typeof parsed.thought === 'string' && parsed.thought.trim()
          ? parsed.thought.trim().slice(0, 220)
          : 'Sonraki hamle uygulanıyor.';
      const scratchpad =
        typeof parsed.scratchpad === 'string' && parsed.scratchpad.trim()
          ? parsed.scratchpad.trim().slice(0, 600)
          : prevScratchpad;
      const captureSnapshots = sanitizeGameAssetDetections(parsed.captureSnapshots);

      const allowDone = executedSteps > 0;
      let actions = sanitizeDesktopActions(parsed.actions ?? parsed, {
        allowDone,
        maxSteps: 2,
      });

      const doneGate = shouldConfirmDone({
        executedSteps,
        verifyCompletion,
        actions,
      });

      if (doneGate.needsVerificationPass) {
        actions = [
          {
            type: 'wait',
            ms: 650,
            reason: 'Son durum taze ekranla doğrulanıyor',
          },
        ];
      }

      const normalized = normalizeDesktopChecklist(
        [],
        currentChecklist,
        doneGate.canFinishNow ? 2 : 0,
        doneGate.canFinishNow
      );

      return {
        actions,
        understoodGoal,
        observation,
        thought,
        scratchpad,
        captureSnapshots,
        checklist: normalized.checklist,
        completedChecklistCount: normalized.completedChecklistCount,
        needsVerificationPass: doneGate.needsVerificationPass,
        engine: candidate.model,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      lastError = err;
      markModelCooldown(candidate.model, err);
      if (i === candidates.length - 1) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error('Gemini masaüstü eylem planı oluşturulamadı.');
}

export async function planPcDeepScanStep(params: {
  screenshotBase64: string;
  aiScreenshotBase64?: string;
  screenWidth: number;
  screenHeight: number;
  openWindows?: string[];
  visitedWindows?: string[];
  scanProfile?: PcScanProfile | null;
  inspectedLabels?: string[];
  turn: number;
  thinkingPreset?: ThinkingPreset;
}): Promise<{
  observation: string;
  speechText: string;
  gameName?: string;
  detections: PcScanDetection[];
  inspectedStationLabel?: string;
  nextAction: DesktopAction | null;
  done: boolean;
  engine: string;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const ai = getPcAiClient();
  const rawImage = params.aiScreenshotBase64?.trim() || params.screenshotBase64;
  const base64 = rawImage.replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
  const preset = resolveThinkingPreset(params.thinkingPreset);
  const presetSettings = resolvePcPresetSettings(preset);
  const turn = Math.max(1, Math.round(params.turn || 1));

  const openWindows = Array.isArray(params.openWindows)
    ? params.openWindows.filter(Boolean).slice(0, 18)
    : [];
  const openWinText =
    openWindows.length > 0
      ? `Windows Açık Pencereler: ${openWindows.join(', ')}`
      : 'Açık pencere listesi alınamadı.';

  const visitedWinList = Array.isArray(params.visitedWindows)
    ? params.visitedWindows.filter(Boolean).slice(0, 20)
    : [];
  const unvisitedWindows = openWindows.filter(
    (w) => !visitedWinList.some((v) => v.toLowerCase() === w.toLowerCase())
  );

  const existingSummary = formatScanProfileForPrompt(params.scanProfile);
  const inspectedList = Array.isArray(params.inspectedLabels)
    ? params.inspectedLabels.filter(Boolean).slice(0, 20)
    : [];

  const systemInstruction = [
    'Sen RJ-Helyume PC & Oyun Derin Tarama Uzmanısın.',
    'Görevin kullanıcının PC’sindeki TÜM açık veya yeni açılan uygulamaları tek tek öne getirip incelemek, kendi tarayıcı ekranımız dahil şu an ekranda görünen her pencere/uygulama/buton/oyun birimini pikselli yeşil taramayla etiketlemek ve hafızaya kaydetmektir.',
    '',
    '1) MEVCUT EKRANI TAM PİKSELLEŞTİR VE ETİKETLE (`detections`):',
    '- Bu karede (kendi RJ-Helyume web ekranı olsa bile, yeni açılan bir pencere veya masaüstü olsa bile) GÖRÜNÜR olan tüm pencereleri, uygulama arayüzlerini, görev çubuğu simgelerini (`kind: "app"` veya `"ui"`) ve varsa oyun binalarını (`kind: "building"`) `[x1, y1, x2, y2]` kutularıyla MUTLAKA `detections` dizisine koy ve ne olduklarını net Türkçe `label` ile yaz!',
    '- Örnek: "Google Chrome - RJ-Helyume", "Ana PC Ekranı", "Görev Çubuğu", "Not Defteri", "PowerPoint Sunumu", "BlueStacks - Hay Day", "Fırın".',
    '',
    '2) TÜM UYGULAMALARI SIRAYLA KENDİN AÇ / ODAKLA:',
    '- Eğer `Henüz Açılıp İncelenmemiş Açık Pencereler` listesinde pencere varsa (veya görev çubuğunda açılmamış belirgin bir uygulama simgesi varsa):',
    '  * Öncelikle şu an odaklanılan pencerede oyun varsa (ör. Hay Day / BlueStacks) görünür oyun binalarını (`Fırın`, `Mandıra`, `Yem Değirmeni` vb.) `click(x, y)` ile açıp içindeki eşyaları (`Ekmek`, `Kurabiye`) oku ve `inspected: true` + `items` ile kaydet.',
    '  * Mevcut pencereyi tarayıp etiketledikten sonra henüz açılmamış sonraki pencereyi öne getirmek için `nextAction: { type: "focus_window", text: "<pencere adından bir parça>", reason: "<Uygulama> açılıp taranıyor" }` (veya görev çubuğundaki simgeye `click(x, y)`) döndür!',
    '  * Böylece tüm açık uygulamaları kendi elinle tek tek açıp ne olduklarını üstüne yazmış olursun!',
    '',
    '3) OYUN İÇİ İNCELEME (TIKLA -> EŞYALARA BAK -> KAYDET):',
    '- Ekranda bir oyun binası menüsü/tepsisi AÇIKSA (ör. Fırın tıklandı ve üstünde/altında Ekmek, Kurabiye ürünleri görünüyor):',
    '  * O binayı `detections` içine ekle (`label`: bina adı örn. "Fırın", `kind: "building"`, `items: ["Ekmek", "Kurabiye", ...]`, `inspected: true`).',
    '  * `inspectedStationLabel` alanına o binanın adını yaz.',
    '  * `speechText` içine kısa doğal Türkçe özet yaz: örn. "Fırına baktım, ekmek ve kurabiye kaydedildi."',
    '- Henüz incelenmemiş görünür bir oyun binası varsa `click(x, y)` döndür.',
    '- Tüm `unvisitedWindows` açılıp tarandıysa ve incelenecek yeni oyun binası kalmadıysa `done: true` ver (bu durumda `nextAction` alanını gönderme) ve `speechText: "Tarama tamamlandı Efendim!"` döndür.',
    '- Sağ-alt köşedeki dönen pikselli dünya Helyume göstergesinin üzerine tıklama.',
  ].join('\n');

  const responseSchema = {
    type: 'object',
    properties: {
      observation: { type: 'string' },
      speechText: { type: 'string' },
      gameName: { type: 'string' },
      inspectedStationLabel: { type: 'string' },
      done: { type: 'boolean' },
      detections: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            kind: { type: 'string' },
            x1: { type: 'number' },
            y1: { type: 'number' },
            x2: { type: 'number' },
            y2: { type: 'number' },
            items: {
              type: 'array',
              items: { type: 'string' },
            },
            inspected: { type: 'boolean' },
            note: { type: 'string' },
          },
          required: ['label', 'kind', 'x1', 'y1', 'x2', 'y2'],
        },
      },
      nextAction: {
        type: 'object',
        properties: {
          type: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
          text: { type: 'string' },
          keys: {
            type: 'array',
            items: { type: 'string' },
          },
          reason: { type: 'string' },
        },
        required: ['type', 'reason'],
      },
    },
    required: ['observation', 'speechText', 'detections', 'done'],
  };

  // Cap scan thinking level so multi-turn live scan responds quickly without timing out
  const scanPrimaryThinking: 'minimal' | 'low' | 'medium' =
    preset === 'max' ? 'medium' : preset === 'plan' ? 'low' : 'minimal';

  const candidates = buildOrderedPcCandidates([
    {
      model: presetSettings.primaryModel,
      thinkingLevel: scanPrimaryThinking,
      timeoutMs: preset === 'max' ? 16000 : 13000,
    },
    {
      model: presetSettings.fallbackModel,
      thinkingLevel: 'low' as const,
      timeoutMs: 12000,
    },
    {
      model: FALLBACK_FLASH_MODEL,
      thinkingLevel: 'low' as const,
      timeoutMs: 12000,
    },
    {
      model: FALLBACK_LITE_PREVIEW_MODEL,
      thinkingLevel: 'minimal' as const,
      timeoutMs: 11000,
    },
    {
      model: FALLBACK_LITE_MODEL,
      thinkingLevel: 'minimal' as const,
      timeoutMs: 11000,
    },
    {
      model: 'gemini-helium',
      thinkingLevel: 'low' as const,
      timeoutMs: 11000,
    },
  ]);

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (i > 0) {
      await new Promise((r) => setTimeout(r, 150));
    }
    try {
      const interaction = await withTimeout(
        ai.interactions.create(
          {
            model: candidate.model,
            system_instruction: systemInstruction,
            generation_config: {
              thinking_level: candidate.thinkingLevel,
            },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: responseSchema,
            },
            store: false,
            input: [
              {
                type: 'image',
                mime_type: 'image/jpeg',
                data: base64,
              },
              {
                type: 'text',
                text: [
                  `Tarama Turu: ${turn} · Ekran: ${params.screenWidth}x${params.screenHeight}`,
                  openWinText,
                  visitedWinList.length > 0
                    ? `Zaten Odaklanılıp Taranan Pencereler: ${visitedWinList.join(', ')}`
                    : '',
                  unvisitedWindows.length > 0
                    ? `Henüz Açılıp İncelenmemiş Açık Pencereler: ${unvisitedWindows.join(', ')}`
                    : 'Tüm açık pencereler ziyaret edildi.',
                  existingSummary ? `Şu Ana Kadar Kaydedilenler:\n${existingSummary}` : 'İlk tarama turu.',
                  inspectedList.length > 0
                    ? `Zaten İncelenmiş Oyun Birimleri (tekrar tıklama): ${inspectedList.join(', ')}`
                    : '',
                  'Şu an ekranda görünen her pencere/uygulama/alanı `detections` ile pikselleştirip etiketle; henüz açılmamış uygulama varsa `focus_window` veya `click` ile aç.',
                ]
                  .filter(Boolean)
                  .join('\n\n'),
              },
            ],
          },
          { maxRetries: 0, timeout: candidate.timeoutMs }
        ),
        candidate.timeoutMs + 1000,
        `${candidate.model} tarama yanıtı gecikti`
      );

      const rawText = stripMarkdownJsonFences(interaction.output_text ?? '');
      const parsed = JSON.parse(rawText || '{}') as {
        observation?: unknown;
        speechText?: unknown;
        gameName?: unknown;
        inspectedStationLabel?: unknown;
        done?: unknown;
        detections?: unknown;
        nextAction?: unknown;
      };

      const detections = sanitizePcScanDetections(parsed.detections);
      const observation =
        typeof parsed.observation === 'string' && parsed.observation.trim()
          ? parsed.observation.trim().slice(0, 220)
          : 'Ekran ve açık uygulamalar tarandı.';
      const speechText =
        typeof parsed.speechText === 'string' && parsed.speechText.trim()
          ? parsed.speechText.trim().slice(0, 120)
          : 'Uygulamalar taranıyor.';
      const gameName =
        typeof parsed.gameName === 'string' && parsed.gameName.trim()
          ? parsed.gameName.trim().slice(0, 64)
          : undefined;
      const inspectedStationLabel =
        typeof parsed.inspectedStationLabel === 'string' && parsed.inspectedStationLabel.trim()
          ? parsed.inspectedStationLabel.trim().slice(0, 64)
          : undefined;

      const done = Boolean(parsed.done);
      let nextAction: DesktopAction | null = null;
      if (!done && parsed.nextAction && typeof parsed.nextAction === 'object') {
        const sanitized = sanitizeDesktopAction(parsed.nextAction);
        if (sanitized.type !== 'done') {
          nextAction = sanitized;
        }
      }

      return {
        observation,
        speechText,
        ...(gameName ? { gameName } : {}),
        detections,
        ...(inspectedStationLabel ? { inspectedStationLabel } : {}),
        nextAction,
        done: done || !nextAction,
        engine: candidate.model,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      lastError = err;
      markModelCooldown(candidate.model, err);
      if (i === candidates.length - 1) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error('PC tarama adımı tamamlanamadı.');
}

/**
 * Passive game visual scanner: NEVER returns mouse/keyboard actions.
 * The user opens machines/items manually; this analyzes the clean frame,
 * extracts machine & material names, recipe dependencies, and tight crop
 * coordinates solely for silent local thumbnail cropping (coordinates are NOT saved).
 */
export async function inspectPassiveGameFrame(params: {
  screenshotBase64: string;
  gameName?: string;
  knownAssetNames?: string[];
  thinkingPreset?: ThinkingPreset;
}): Promise<{
  gameName: string;
  observation: string;
  speechText: string;
  assets: GameAssetDetectionInput[];
  engine: string;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const ai = getPcAiClient();
  const base64 = params.screenshotBase64.replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
  const preset = resolveThinkingPreset(params.thinkingPreset);
  const presetSettings = resolvePcPresetSettings(preset);
  const knownNames = (params.knownAssetNames ?? []).filter(Boolean).slice(0, 50);

  const systemInstruction = [
    'Sen RJ-Helyume Pasif Oyun Görsel Öğrenme Uzmanısın (özellikle Hay Day ve çiftlik/üretim oyunları).',
    'ÖNEMLİ: Sen fareyi veya klavyeyi ASLA kontrol etmezsin. Kullanıcı oyunu kendisi açar ve makineleri/ürünleri kendi eliyle gösterir.',
    'Görevin şu anki temiz ekran karesinde görünür olan oyun MAKİNELERİNİ (kind: "machine", ör. Fırın, Mandıra, Şeker Değirmeni, Yem Değirmeni, Turta Fırını, Izgara, Kümes, İnek Ahırı, Tarla) ve MALZEMELERİ / ÜRÜNLERİ (kind: "item", ör. Ekmek, Kurabiye, Esmer Şeker, Beyaz Şeker, Tereyağı, Krem Şanti, Süt, Yumurta, Buğday, Mısır) tespit etmek ve temiz kırpılmaları için sıkı `[x1, y1, x2, y2]` (0..1000) kutusu döndürmektir.',
    '- Eğer bir makinenin üretim menüsü/tepsisi AÇIKSA, hem o makineyi hem tepsideki her görünür ürünü/malzemeyi `assets` dizisine ekle.',
    '- Bir ürünün tarifi görünüyorsa (ör. Kurabiye için 2 Buğday, 1 Esmer Şeker, 2 Yumurta), `parentMachine` (ör. "Fırın") ve `recipeNeeds` (ör. ["Buğday", "Esmer Şeker", "Yumurta"]) alanlarını mutlaka doldur.',
    '- Yalnızca ekranda gerçekten net görünen öğeleri ekle; uydurma.',
    '- Koordinatları yalnızca temiz küçük fotoğraf kırpma için kullanacağız (kalıcı konum hafızasına kaydedilmeyecek).',
    '- `observation`: kısa Türkçe özet; `speechText`: kullanıcının duyacağı çok kısa doğal Türkçe bilgi (örn. "Fırın ve kurabiye resmi hafızaya kaydedildi").',
    '- Zaten bilinen isimler tekrar etse de yeni/daha net açık görünümde güncel kutu döndürebilirsin.',
  ].join('\n');

  const responseSchema = {
    type: 'object',
    properties: {
      gameName: { type: 'string' },
      observation: { type: 'string' },
      speechText: { type: 'string' },
      assets: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            kind: { type: 'string' },
            parentMachine: { type: 'string' },
            recipeNeeds: {
              type: 'array',
              items: { type: 'string' },
            },
            note: { type: 'string' },
            x1: { type: 'number' },
            y1: { type: 'number' },
            x2: { type: 'number' },
            y2: { type: 'number' },
          },
          required: ['name', 'kind', 'x1', 'y1', 'x2', 'y2'],
        },
      },
    },
    required: ['gameName', 'observation', 'speechText', 'assets'],
  };

  const candidates = buildOrderedPcCandidates([
    {
      model: presetSettings.primaryModel,
      thinkingLevel: preset === 'max' ? ('medium' as const) : ('low' as const),
      timeoutMs: 13000,
    },
    {
      model: FALLBACK_LITE_PREVIEW_MODEL,
      thinkingLevel: 'low' as const,
      timeoutMs: 11000,
    },
    {
      model: FALLBACK_FLASH_MODEL,
      thinkingLevel: 'low' as const,
      timeoutMs: 12000,
    },
    {
      model: FALLBACK_LITE_MODEL,
      thinkingLevel: 'minimal' as const,
      timeoutMs: 11000,
    },
  ]);

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (i > 0) await new Promise((r) => setTimeout(r, 150));
    try {
      const interaction = await withTimeout(
        ai.interactions.create(
          {
            model: candidate.model,
            system_instruction: systemInstruction,
            generation_config: { thinking_level: candidate.thinkingLevel },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: responseSchema,
            },
            store: false,
            input: [
              {
                type: 'image',
                mime_type: 'image/jpeg',
                data: base64,
              },
              {
                type: 'text',
                text: [
                  params.gameName ? `Oyun: ${params.gameName}` : 'Oyun adını ekrandan belirle (ör. Hay Day).',
                  knownNames.length > 0
                    ? `Daha önce kaydedilmiş öğeler: ${knownNames.join(', ')}`
                    : 'Henüz kayıtlı oyun öğesi yok.',
                  'Ekranda görünür tüm makineleri ve malzemeleri/ürünleri kırpma kutularıyla JSON olarak döndür.',
                ].join('\n'),
              },
            ],
          },
          { maxRetries: 0, timeout: candidate.timeoutMs }
        ),
        candidate.timeoutMs + 1000,
        `${candidate.model} oyun tarama yanıtı gecikti`
      );

      const rawText = stripMarkdownJsonFences(interaction.output_text ?? '');
      const parsed = JSON.parse(rawText || '{}') as {
        gameName?: unknown;
        observation?: unknown;
        speechText?: unknown;
        assets?: unknown;
      };

      const detectedGame =
        typeof parsed.gameName === 'string' && parsed.gameName.trim()
          ? parsed.gameName.trim().slice(0, 60)
          : params.gameName?.trim() || 'Oyun';
      const assets = sanitizeGameAssetDetections(parsed.assets);
      const observation =
        typeof parsed.observation === 'string' && parsed.observation.trim()
          ? parsed.observation.trim().slice(0, 220)
          : assets.length > 0
            ? `${assets.length} oyun öğesi tespit edildi.`
            : 'Ekran izleniyor — bir makine veya malzeme açın.';
      const speechText =
        typeof parsed.speechText === 'string' && parsed.speechText.trim()
          ? parsed.speechText.trim().slice(0, 120)
          : '';

      return {
        gameName: detectedGame,
        observation,
        speechText,
        assets,
        engine: candidate.model,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      lastError = err;
      markModelCooldown(candidate.model, err);
      if (i === candidates.length - 1) throw err;
    }
  }

  throw lastError ?? new Error('Oyun tarama adımı başarısız oldu.');
}

/**
 * Generates a natural Turkish post-run summary from the recorded gameplay
 * key frames, action timeline, and captured snapshot names.
 */
export async function summarizeGameplaySession(params: {
  instruction: string;
  gameName?: string;
  durationSec: number;
  stepsTaken: string[];
  capturedAssetNames: string[];
  keyFramesBase64: string[];
}): Promise<{ summary: string; engine: string }> {
  const ai = getPcAiClient();
  const gameName = params.gameName?.trim() || 'Oyun';
  const frames = params.keyFramesBase64
    .map((f) => f.replace(/^data:image\/[a-z+]+;base64,/i, '').trim())
    .filter((f) => f.length > 64)
    .slice(0, 6);

  const fallbackSummary = buildFallbackVideoSummary({
    instruction: params.instruction,
    stepsTaken: params.stepsTaken,
    capturedAssetNames: params.capturedAssetNames,
    durationSec: params.durationSec,
  });

  if (frames.length === 0 && params.stepsTaken.length === 0) {
    return { summary: fallbackSummary, engine: 'local-fallback' };
  }

  const inputBlocks: Array<
    | { type: 'image'; mime_type: 'image/jpeg'; data: string }
    | { type: 'text'; text: string }
  > = [];
  for (const frame of frames) {
    inputBlocks.push({
      type: 'image',
      mime_type: 'image/jpeg',
      data: frame,
    });
  }
  inputBlocks.push({
    type: 'text',
    text: [
      `Oyun: ${gameName}`,
      `Görev: ${params.instruction}`,
      `Süre: ${Math.max(1, Math.round(params.durationSec || 0))} saniye`,
      params.capturedAssetNames.length > 0
        ? `Fotoğrafı çekilip kaydedilenler: ${params.capturedAssetNames.join(', ')}`
        : '',
      params.stepsTaken.length > 0
        ? `Uygulanan hamleler:\n${params.stepsTaken.slice(-24).map((s, i) => `${i + 1}. ${s}`).join('\n')}`
        : '',
      'Bu oyun kaydının karelerini ve yapılan hamleleri incele. Kullanıcıya doğrudan konuşur gibi samimi, kısa ve net Türkçe (2-4 cümle) ile neler yaptığını, hangi makineleri bulduğunu ve eksik malzeme ürettiyse nasıl çözdüğünü özetle.',
    ]
      .filter(Boolean)
      .join('\n\n'),
  });

  const candidates = buildOrderedPcCandidates([
    { model: FALLBACK_LITE_PREVIEW_MODEL, thinkingLevel: 'low' as const, timeoutMs: 11000 },
    { model: FALLBACK_FLASH_MODEL, thinkingLevel: 'low' as const, timeoutMs: 13000 },
    { model: FALLBACK_LITE_MODEL, thinkingLevel: 'minimal' as const, timeoutMs: 11000 },
  ]);

  for (const candidate of candidates) {
    try {
      const interaction = await withTimeout(
        ai.interactions.create(
          {
            model: candidate.model,
            system_instruction:
              'Sen RJ-Helyume oyun asistanısın. Oyun kaydını izleyip kullanıcıya sade, sıcak ve doğru Türkçe ile neler yaptığını anlatırsın. Markdown sembolü kullanma.',
            generation_config: { thinking_level: candidate.thinkingLevel },
            store: false,
            input: inputBlocks,
          },
          { maxRetries: 0, timeout: candidate.timeoutMs }
        ),
        candidate.timeoutMs + 1000,
        `${candidate.model} video özeti gecikti`
      );
      const summary = (interaction.output_text ?? '').trim().slice(0, 700);
      if (summary) {
        return { summary, engine: candidate.model };
      }
    } catch (err) {
      markModelCooldown(candidate.model, err);
    }
  }

  return { summary: fallbackSummary, engine: 'local-fallback' };
}


