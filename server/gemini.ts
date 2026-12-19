import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type LiveServerMessage,
} from '@google/genai';
import { resolveHelyumeModel, type HelyumeModelId } from '../src/lib/models.ts';
import {
  formatFriendlyApiError,
  isFastCasualPrompt,
  isTransientGeminiError,
  type ChatTurn,
  type SseEvent,
} from '../src/lib/research.ts';
import { deriveConversationTitle, sanitizeConversationTitle } from '../src/lib/storage.ts';
import {
  clampNormCoord,
  sanitizeOperatorActions,
  type OperatorAction,
  type OperatorChecklistItem,
  type OperatorEngineMode,
  type ScreenCopilotGuidance,
  type SearchCitation,
  type WorkspaceSnapshot,
} from '../src/lib/pcControl.ts';

const FALLBACK_LITE_MODEL = 'gemini-3.5-flash-lite';

const FIRST_TOKEN_TIMEOUT_MS = 1800;
const FALLBACK_TIMEOUT_MS = 6000;

let cachedClient: { apiKey: string; ai: GoogleGenAI } | null = null;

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
      timeout: 25000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedClient = { apiKey, ai };
  return ai;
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

function buildDirectApiSystemInstruction(modelId: HelyumeModelId): string {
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
  ].join('\n');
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

  const attempts: Array<{
    model: string;
    level: ThinkingLevel;
    delayMs: number;
    firstTokenMs: number;
  }> = [
    {
      model: primaryModel,
      level: thinkingLevel,
      delayMs: 0,
      firstTokenMs: FIRST_TOKEN_TIMEOUT_MS,
    },
    {
      model: FALLBACK_LITE_MODEL,
      level: ThinkingLevel.MINIMAL,
      delayMs: 0,
      firstTokenMs: FALLBACK_TIMEOUT_MS,
    },
    {
      model: primaryModel,
      level: ThinkingLevel.LOW,
      delayMs: 150,
      firstTokenMs: FALLBACK_TIMEOUT_MS,
    },
  ];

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
  emit: (event: SseEvent) => void;
  signal: AbortSignal;
}): Promise<void> {
  const { messages, modelId, emit, signal } = params;
  const startedAt = Date.now();
  const modelConfig = resolveHelyumeModel(modelId);
  const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';

  const ai = getAiClient();

  emit({
    type: 'status',
    phase: 'thinking',
    label: 'Düşünüyor...',
  });

  const hasAttachments = messages.some((m) => (m.attachments?.length ?? 0) > 0);
  const isFastCasual = !hasAttachments && isFastCasualPrompt(lastUserMessage);
  const useLiteDirect = !hasAttachments && (isFastCasual || modelConfig.id === 'helyume-crush');
  const primaryThinking = useLiteDirect
    ? ThinkingLevel.MINIMAL
    : ThinkingLevel.LOW;

  await streamTextWithRetryAndFallback({
    ai,
    primaryModel: useLiteDirect ? FALLBACK_LITE_MODEL : modelConfig.backendModel,
    thinkingLevel: primaryThinking,
    contents: formatConversationContents(messages),
    systemInstruction: buildDirectApiSystemInstruction(modelConfig.id),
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
          prebuiltVoiceConfig: { voiceName: 'Zephyr' },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction:
        'Sen RJ-Helyume adlı canlı sesli ve görüntülü yapay zeka asistanısın. Kullanıcının sesi ve kamerasından gelen görüntüler üzerinden doğal, akıcı, kısa ve samimi Türkçe yanıtlar ver. Ekranda veya kamerada gördüğün detayları doğrudan yorumla.',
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

  let audioBase64: string | null = null;
  try {
    const ttsRes = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: replyText,
              speechMetadata: {
                style: 'Warm, natural conversational Turkish assistant',
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Zephyr' },
          },
        },
      },
    });
    audioBase64 = ttsRes.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
  } catch (ttsErr) {
    console.warn('TTS oluşturulamadı, yalnızca metin döndürülüyor:', ttsErr);
  }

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

  const models = [FALLBACK_LITE_MODEL, 'gemini-helium'];
  let lastError: unknown;

  for (let i = 0; i < models.length; i += 1) {
    try {
      const interaction = await ai.interactions.create({
        model: models[i],
        input: cleanedPrompt,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'minimal',
        },
        store: false,
      });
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

function normalizeChecklist(
  rawChecklist: unknown,
  fallbackChecklist: OperatorChecklistItem[],
  completedCountRaw: unknown,
  hasDoneAction: boolean
): { checklist: OperatorChecklistItem[]; completedChecklistCount: number } {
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
        .slice(0, 5)
    : [];

  const labels =
    rawLabels.length > 0
      ? rawLabels
      : fallbackChecklist.length > 0
        ? fallbackChecklist.map((c) => c.label)
        : ['Kullanıcının isteğini netleştir', 'Gerekli araçta uygula ve sonucu doğrula'];

  const maxCount = labels.length;
  const parsedCount =
    typeof completedCountRaw === 'number' && Number.isFinite(completedCountRaw)
      ? Math.max(0, Math.min(maxCount, Math.round(completedCountRaw)))
      : 0;
  const completedCount = hasDoneAction ? maxCount : Math.min(parsedCount, maxCount);

  const checklist: OperatorChecklistItem[] = labels.map((label, idx) => ({
    id: `chk-${idx + 1}`,
    label: label.slice(0, 90),
    status:
      idx < completedCount
        ? 'done'
        : idx === completedCount && !hasDoneAction
          ? 'in_progress'
          : 'pending',
  }));

  return { checklist, completedChecklistCount: completedCount };
}

export async function runOperatorTurn(params: {
  instruction: string;
  engineMode?: OperatorEngineMode;
  executedCount?: number;
  currentChecklist?: OperatorChecklistItem[];
  workspace?: WorkspaceSnapshot;
  history?: string[];
}): Promise<{
  understoodGoal: string;
  thought: string;
  checklist: OperatorChecklistItem[];
  completedChecklistCount: number;
  actions: OperatorAction[];
  engine: string;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const ai = getAiClient();
  const instruction = params.instruction.trim().slice(0, 800);
  const engineMode: OperatorEngineMode =
    params.engineMode === 'balanced' ? 'balanced' : 'claude_like';
  const executedCount = Math.max(0, Math.round(Number(params.executedCount) || 0));
  const currentChecklist = Array.isArray(params.currentChecklist)
    ? params.currentChecklist.slice(0, 6)
    : [];
  const history = Array.isArray(params.history) ? params.history.slice(-12) : [];

  const ws = params.workspace;
  const workspaceSummary = ws
    ? [
        `Aktif Uygulama: ${ws.activeApp}`,
        `Tarayıcı Sorgusu: ${ws.browserQuery || '(boş)'}`,
        `Tarayıcı Özeti: ${ws.browserAnswerPreview ? ws.browserAnswerPreview.slice(0, 1200) : '(henüz arama yok)'}`,
        `Not Başlığı: ${ws.noteTitle || '(boş)'}`,
        `Not İçeriği: ${ws.notePreview ? ws.notePreview.slice(0, 1000) : '(boş)'}`,
        `Kod Dili: ${ws.codeLanguage} · Kod: ${ws.codePreview ? ws.codePreview.slice(0, 1000) : '(boş)'}`,
        `Kod Çıktısı: ${ws.codeOutputPreview ? ws.codeOutputPreview.slice(0, 600) : '(yok)'}`,
        `Hesaplayıcı: ${ws.calcExpression || '(boş)'} = ${ws.calcResult || '(yok)'}`,
      ].join('\n')
    : 'Çalışma alanı henüz boş.';

  const checklistText =
    currentChecklist.length > 0
      ? `Mevcut Kontrol Listesi:\n${currentChecklist.map((c, i) => `${i + 1}. [${c.status}] ${c.label}`).join('\n')}`
      : 'Kontrol listesi henüz oluşturulmadı — ilk turda kısa, somut 2-4 maddelik kontrol listesi oluştur.';

  const historyText =
    history.length > 0
      ? `Önceki Adımlar:\n${history.map((h, i) => `${i + 1}. ${h}`).join('\n')}`
      : 'Henüz adım çalıştırılmadı.';

  const systemInstruction = [
    'Sen Claude Computer Use seviyesinde muhakeme yapan, kurulumsuz RJ-Helyume Operator ajanısın.',
    'Kullanıcı yalnızca 2-3 kelime bile yazsa (örn. "dolar kuru", "alışveriş notu", "js hesap makinesi", "yapay zeka haberleri not al") önce niyeti derinlemesine çözüp "understoodGoal" alanına net Türkçe hedefi yaz, ardından 2-4 somut adımdan oluşan "checklist" oluştur.',
    '',
    'ÇALIŞMA ALANI ARAÇLARI (sıfır kurulum, anında çalışır):',
    '1. open_app(app: "browser" | "notes" | "code" | "calc", reason)',
    '2. web_search(query, reason) — Gerçek Google Araması çalıştırır ve Tarayıcı sekmesini canlı veriler + kaynak linklerle doldurur.',
    '3. write_note(title?, content, append?, reason) — Notlar uygulamasına eksiksiz Türkçe Q metin (ç,ğ,ı,İ,ö,ş,ü,q,Q,w,x tam destekli) yazar.',
    '4. write_code(language: "javascript" | "html" | "python", code, run: true, reason) — Kod Stüdyosu sekmesine tam, çalışır kod yazar ve JS/HTML ise anında çalıştırır/önizler.',
    '5. run_calc(expression, reason) — Hesaplayıcı sekmesinde gerçek matematik hesaplar (örn. "(1500 * 1.2) + 450").',
    '6. wait(ms, reason)',
    '7. done(summary, reason) — YALNIZCA tüm checklist maddeleri gerçekten tamamlandığında verilir!',
    '',
    'KRİTİK KURALLAR (ERKEN BİTİRME YASAĞI):',
    '- Kullanıcının istediği tüm parçalar (örneğin hem araştırma hem not alma veya hem kod yazma hem çalıştırma) bitmeden ASLA "done" döndürme!',
    '- "web_search" çağırdığın turda hemen "write_note" veya "done" çağırma; önce aramanın sonucunu sonraki turda `Tarayıcı Özeti` içinden oku, sonra not/kod/hesap adımını uygula!',
    '- İlk turda (Yapılan işlem sayısı: 0) ASLA "done" döndürme; en az bir gerçek eylem uygula.',
    '- Aynı turda birden fazla eylem dönersen (en fazla 2-3 mantıklı ardışık eylem), sonuna "done" EKLEME; doğrulama ve "done" bir sonraki turda verilmelidir.',
    '- Notlar ve kodlar asla yarım, yer tutucu ("TODO") veya yüzeysel olmamalı; kullanıcının işini gerçekten bitiren zengin içerik üret.',
    '- Türkçe Q karakterlerini (ç, ğ, ı, İ, ö, ş, ü, q, Q) doğal ve hatasız kullan.',
  ].join('\n');

  const responseSchema = {
    type: 'object',
    properties: {
      understoodGoal: { type: 'string' },
      thought: { type: 'string' },
      checklist: {
        type: 'array',
        items: { type: 'string' },
      },
      completedChecklistCount: { type: 'number' },
      actions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string' },
            app: { type: 'string' },
            query: { type: 'string' },
            title: { type: 'string' },
            content: { type: 'string' },
            append: { type: 'boolean' },
            language: { type: 'string' },
            code: { type: 'string' },
            run: { type: 'boolean' },
            expression: { type: 'string' },
            ms: { type: 'number' },
            summary: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['type', 'reason'],
        },
      },
    },
    required: [
      'understoodGoal',
      'thought',
      'checklist',
      'completedChecklistCount',
      'actions',
    ],
  };

  const candidates: Array<{ model: string; thinkingLevel: 'minimal' | 'low' | 'medium' }> =
    engineMode === 'balanced'
      ? [
          { model: 'gemini-helium', thinkingLevel: 'low' },
          { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
          { model: FALLBACK_LITE_MODEL, thinkingLevel: 'minimal' },
        ]
      : [
          { model: 'gemini-4-hydrogen', thinkingLevel: 'medium' },
          { model: 'gemini-helium', thinkingLevel: 'low' },
          { model: FALLBACK_LITE_MODEL, thinkingLevel: 'minimal' },
        ];

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    try {
      const interaction = await ai.interactions.create({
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
          `Kullanıcı İsteği: ${instruction}`,
          `Yapılan İşlem Sayısı: ${executedCount}`,
          checklistText,
          '',
          'Mevcut Çalışma Alanı Durumu:',
          workspaceSummary,
          '',
          historyText,
          '',
          'Yukarıdaki duruma göre niyeti açıkla, kontrol listesini güncelle ve sonraki somut eylemi/eylemleri JSON olarak döndür.',
        ].join('\n'),
      });

      const rawText = (interaction.output_text ?? '').trim();
      const parsed = JSON.parse(rawText || '{}') as {
        understoodGoal?: unknown;
        thought?: unknown;
        checklist?: unknown;
        completedChecklistCount?: unknown;
        actions?: unknown;
      };

      const understoodGoal =
        typeof parsed.understoodGoal === 'string' && parsed.understoodGoal.trim()
          ? parsed.understoodGoal.trim().slice(0, 220)
          : instruction;

      const thought =
        typeof parsed.thought === 'string' && parsed.thought.trim()
          ? parsed.thought.trim().slice(0, 420)
          : 'İsteğin sonraki adımı planlanıyor.';

      const rawActionsList = Array.isArray(parsed.actions) ? parsed.actions : [];
      const modelRequestedDoneOnly =
        rawActionsList.length === 1 &&
        rawActionsList[0] &&
        typeof rawActionsList[0] === 'object' &&
        (rawActionsList[0] as { type?: unknown }).type === 'done';

      const tentativeChecklist = normalizeChecklist(
        parsed.checklist,
        currentChecklist,
        parsed.completedChecklistCount,
        false
      );

      const checklistComplete =
        tentativeChecklist.checklist.length > 0 &&
        tentativeChecklist.completedChecklistCount >= tentativeChecklist.checklist.length;

      const allowDone = executedCount > 0 && (checklistComplete || modelRequestedDoneOnly);
      const actions = sanitizeOperatorActions(parsed.actions ?? parsed, {
        allowDone,
        maxSteps: 3,
      });

      const finalHasDone = actions.length === 1 && actions[0].type === 'done';
      const normalized = normalizeChecklist(
        parsed.checklist,
        currentChecklist,
        parsed.completedChecklistCount,
        finalHasDone
      );

      return {
        understoodGoal,
        thought,
        checklist: normalized.checklist,
        completedChecklistCount: normalized.completedChecklistCount,
        actions,
        engine: candidate.model,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      lastError = err;
      if (i === candidates.length - 1) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error('Gemini operatör adımı oluşturulamadı.');
}

export async function runOperatorWebSearch(params: {
  query: string;
}): Promise<{
  answer: string;
  citations: SearchCitation[];
  engine: string;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const ai = getAiClient();
  const query = params.query.trim().slice(0, 320);

  const models = ['gemini-helium', 'gemini-4-hydrogen'];
  let lastError: unknown;

  for (let i = 0; i < models.length; i += 1) {
    try {
      const interaction = await ai.interactions.create({
        model: models[i],
        system_instruction:
          'Sen RJ-Helyume Operator yerleşik tarayıcı arama motorusun. Google Arama sonuçlarına dayanarak güncel, net, doğrulanmış ve kolay okunur Türkçe özet hazırla. Kısa başlıklar veya maddeler kullan.',
        input: query,
        tools: [{ type: 'google_search' }],
        store: false,
      });

      const citationsByUrl = new Map<string, SearchCitation>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && !citationsByUrl.has(ann.url)) {
                  citationsByUrl.set(ann.url, {
                    url: ann.url,
                    title: (ann.title || ann.url).slice(0, 120),
                  });
                }
              }
            }
          }
        }
      }

      const answer = (interaction.output_text ?? '').trim() || 'Arama sonucu alınamadı.';
      return {
        answer,
        citations: Array.from(citationsByUrl.values()).slice(0, 8),
        engine: models[i],
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      lastError = err;
      if (i === models.length - 1) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error('Web araması tamamlanamadı.');
}

export async function analyzeLiveScreenCopilot(params: {
  instruction: string;
  screenshotBase64: string;
  screenWidth: number;
  screenHeight: number;
  engineMode?: OperatorEngineMode;
  history?: string[];
}): Promise<{
  guidance: ScreenCopilotGuidance;
  engine: string;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const ai = getAiClient();
  const instruction = params.instruction.trim().slice(0, 700);
  const base64 = params.screenshotBase64.replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
  const engineMode: OperatorEngineMode =
    params.engineMode === 'balanced' ? 'balanced' : 'claude_like';
  const history = Array.isArray(params.history) ? params.history.slice(-10) : [];

  const systemInstruction = [
    'Sen RJ-Helyume Canlı Ekran Rehberisin (kurulumsuz tarayıcı ekran paylaşımı analisti).',
    'Kullanıcının paylaştığı ekran görüntüsünü dikkatle incele, ne yapmak istediğini kısa bir cümlede bile anla ve tam olarak nereye tıklaması/ne yazması gerektiğini göster.',
    'ÖNEMLİ DÜRÜSTLÜK: Harici masaüstü pencerelerine doğrudan tıklama yetkin yok; kullanıcıya net yönlendirme ve (targetX, targetY) [0..1000 normalize koordinat] hedef işareti verirsin.',
    'Kullanıcının istediği hedef şu anki ekranda tamamen tamamlanmış görünüyorsa completed=true ver; aksi halde completed=false ver ve tam sonraki somut adımı söyle.',
  ].join('\n');

  const responseSchema = {
    type: 'object',
    properties: {
      understoodGoal: { type: 'string' },
      observation: { type: 'string' },
      stepInstruction: { type: 'string' },
      targetX: { type: 'number' },
      targetY: { type: 'number' },
      targetLabel: { type: 'string' },
      completed: { type: 'boolean' },
    },
    required: ['understoodGoal', 'observation', 'stepInstruction', 'completed'],
  };

  const candidates: Array<{ model: string; thinkingLevel: 'minimal' | 'low' | 'medium' }> =
    engineMode === 'balanced'
      ? [
          { model: 'gemini-helium', thinkingLevel: 'low' },
          { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
        ]
      : [
          { model: 'gemini-4-hydrogen', thinkingLevel: 'medium' },
          { model: 'gemini-helium', thinkingLevel: 'low' },
        ];

  const historyText =
    history.length > 0 ? `Önceki rehber adımları:\n${history.join('\n')}` : '';

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    try {
      const interaction = await ai.interactions.create({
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
              `Hedef: ${instruction}`,
              `Ekran Boyutu: ${params.screenWidth}x${params.screenHeight}`,
              historyText,
              'Mevcut ekrana bak, hedefi açıkla, tam konum için 0..1000 arası targetX/targetY koordinatı ve net Türkçe adım yönergesi üret.',
            ]
              .filter(Boolean)
              .join('\n'),
          },
        ],
      });

      const parsed = JSON.parse((interaction.output_text ?? '').trim() || '{}') as {
        understoodGoal?: unknown;
        observation?: unknown;
        stepInstruction?: unknown;
        targetX?: unknown;
        targetY?: unknown;
        targetLabel?: unknown;
        completed?: unknown;
      };

      const guidance: ScreenCopilotGuidance = {
        understoodGoal:
          typeof parsed.understoodGoal === 'string' && parsed.understoodGoal.trim()
            ? parsed.understoodGoal.trim().slice(0, 200)
            : instruction,
        observation:
          typeof parsed.observation === 'string' && parsed.observation.trim()
            ? parsed.observation.trim().slice(0, 260)
            : 'Paylaşılan ekran analiz edildi.',
        stepInstruction:
          typeof parsed.stepInstruction === 'string' && parsed.stepInstruction.trim()
            ? parsed.stepInstruction.trim().slice(0, 280)
            : 'İşaretli hedef alanı kontrol edin.',
        targetX:
          parsed.targetX !== undefined ? clampNormCoord(parsed.targetX, 500) : undefined,
        targetY:
          parsed.targetY !== undefined ? clampNormCoord(parsed.targetY, 500) : undefined,
        targetLabel:
          typeof parsed.targetLabel === 'string' && parsed.targetLabel.trim()
            ? parsed.targetLabel.trim().slice(0, 60)
            : undefined,
        completed: Boolean(parsed.completed),
      };

      return {
        guidance,
        engine: candidate.model,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      lastError = err;
      if (i === candidates.length - 1) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error('Ekran görüntüsü analiz edilemedi.');
}
