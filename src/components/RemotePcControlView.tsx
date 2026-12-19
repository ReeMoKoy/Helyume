import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Calculator,
  Check,
  CheckCircle2,
  Circle,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Hand,
  Loader2,
  MonitorUp,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Target,
} from 'lucide-react';
import {
  DEFAULT_OWNER_RESUME_DELAY_SEC,
  DELAY_OPTIONS,
  WORKSPACE_APP_COORDS,
  applyOwnerInput,
  checkOwnerRelease,
  evaluateSafeMath,
  type OperatorAction,
  type OperatorChecklistItem,
  type OperatorEngineMode,
  type OperatorMode,
  type OperatorTimelineEntry,
  type PcOwnerArbitrator,
  type ScreenCopilotGuidance,
  type SearchCitation,
  type WorkspaceAppId,
  type WorkspaceSnapshot,
} from '../lib/pcControl';

interface RemotePcControlViewProps {
  onBackToChat: () => void;
}

const STARTER_PROMPTS = [
  'Dolar kuru nedir, araştır ve özetini Notlar’a yaz',
  'Haftalık çalışma planı notu hazırla',
  'JS ile 1’den 10’a kadar kareleri hesaplayan kod yaz ve çalıştır',
  '(2450 * 1.2) + 380 sonucunu hesapla',
] as const;

const WORKSPACE_APPS: Array<{
  id: WorkspaceAppId;
  label: string;
  icon: typeof Globe;
}> = [
  { id: 'browser', label: 'Tarayıcı', icon: Globe },
  { id: 'notes', label: 'Notlar', icon: FileText },
  { id: 'code', label: 'Kod Stüdyosu', icon: Code2 },
  { id: 'calc', label: 'Hesaplayıcı', icon: Calculator },
];

const CALC_KEYS = [
  '7', '8', '9', '/',
  '4', '5', '6', '*',
  '1', '2', '3', '-',
  '0', '.', '(', ')',
] as const;

function nowTimeLabel(): string {
  try {
    return new Date().toLocaleTimeString('tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function runSandboxedJavascript(code: string): { output: string; isError: boolean } {
  const logs: string[] = [];
  const captureConsole = {
    log: (...args: unknown[]) => {
      logs.push(
        args
          .map((a) => {
            if (typeof a === 'string') return a;
            try {
              return JSON.stringify(a);
            } catch {
              return String(a);
            }
          })
          .join(' ')
      );
    },
    warn: (...args: unknown[]) => captureConsole.log(...args),
    error: (...args: unknown[]) => captureConsole.log('HATA:', ...args),
  };

  try {
    const fn = new Function('console', `"use strict";\n${code}`);
    const returned = fn(captureConsole) as unknown;
    const lines = [...logs];
    if (returned !== undefined) {
      lines.push(
        typeof returned === 'string'
          ? returned
          : (() => {
              try {
                return JSON.stringify(returned, null, 2);
              } catch {
                return String(returned);
              }
            })()
      );
    }
    return {
      output: lines.length > 0 ? lines.join('\n') : 'Kod başarıyla çalıştı (konsol çıktısı yok).',
      isError: false,
    };
  } catch (err) {
    return {
      output: err instanceof Error ? `Çalıştırma Hatası: ${err.message}` : 'Kod çalıştırılamadı.',
      isError: true,
    };
  }
}

export function RemotePcControlView({ onBackToChat }: RemotePcControlViewProps) {
  const [operatorMode, setOperatorMode] = useState<OperatorMode>('workspace');
  const [engineMode, setEngineMode] = useState<OperatorEngineMode>('claude_like');
  const [resumeDelaySec, setResumeDelaySec] = useState<number>(DEFAULT_OWNER_RESUME_DELAY_SEC);
  const [mobilePanel, setMobilePanel] = useState<'agent' | 'stage'>('agent');

  // Operator session & reasoning state
  const [promptInput, setPromptInput] = useState('');
  const [status, setStatus] = useState<'idle' | 'running' | 'paused' | 'done' | 'error'>('idle');
  const [understoodGoal, setUnderstoodGoal] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<OperatorChecklistItem[]>([]);
  const [timeline, setTimeline] = useState<OperatorTimelineEntry[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Interactive workspace state
  const [activeApp, setActiveApp] = useState<WorkspaceAppId>('browser');
  const [browserQuery, setBrowserQuery] = useState('');
  const [browserAnswer, setBrowserAnswer] = useState('');
  const [browserCitations, setBrowserCitations] = useState<SearchCitation[]>([]);
  const [browserSearching, setBrowserSearching] = useState(false);

  const [noteTitle, setNoteTitle] = useState('Çalışma Notu');
  const [noteContent, setNoteContent] = useState('');
  const [copiedNote, setCopiedNote] = useState(false);

  const [codeLanguage, setCodeLanguage] = useState<'javascript' | 'html' | 'python'>('javascript');
  const [codeContent, setCodeContent] = useState(
    'const kareler = [1, 2, 3, 4, 5].map((n) => `${n}² = ${n * n}`);\nconsole.log(kareler.join(" | "));'
  );
  const [codeOutput, setCodeOutput] = useState('');
  const [codeOutputError, setCodeOutputError] = useState(false);

  const [calcExpression, setCalcExpression] = useState('');
  const [calcResult, setCalcResult] = useState('0');
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcTape, setCalcTape] = useState<Array<{ expr: string; res: string }>>([]);

  // Animated AI cursor & owner mouse-override state
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number; label: string; active: boolean }>({
    x: 50,
    y: 50,
    label: '',
    active: false,
  });
  const [ownerOverrideRemaining, setOwnerOverrideRemaining] = useState(0);

  // Live Screen-Share Copilot state
  const [screenActive, setScreenActive] = useState(false);
  const [screenAutoFollow, setScreenAutoFollow] = useState(false);
  const [screenAnalyzing, setScreenAnalyzing] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [screenGuidance, setScreenGuidance] = useState<ScreenCopilotGuidance | null>(null);

  // Mutable refs for async autonomous loops
  const runTokenRef = useRef(0);
  const pausedRef = useRef(false);
  const engineModeRef = useRef(engineMode);
  const arbitratorRef = useRef<PcOwnerArbitrator>({
    ownerOverride: false,
    resumeAtMs: null,
    resumeDelayMs: DEFAULT_OWNER_RESUME_DELAY_SEC * 1000,
  });
  const workspaceRef = useRef<WorkspaceSnapshot>({
    activeApp: 'browser',
    browserQuery: '',
    browserAnswerPreview: '',
    noteTitle: 'Çalışma Notu',
    notePreview: '',
    codeLanguage: 'javascript',
    codePreview: codeContent,
    codeOutputPreview: '',
    calcExpression: '',
    calcResult: '0',
  });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const screenLoopTokenRef = useRef(0);

  useEffect(() => {
    engineModeRef.current = engineMode;
  }, [engineMode]);

  useEffect(() => {
    arbitratorRef.current = {
      ...arbitratorRef.current,
      resumeDelayMs: resumeDelaySec * 1000,
    };
  }, [resumeDelaySec]);

  useEffect(() => {
    workspaceRef.current = {
      activeApp,
      browserQuery,
      browserAnswerPreview: browserAnswer.slice(0, 1400),
      noteTitle,
      notePreview: noteContent.slice(0, 1200),
      codeLanguage,
      codePreview: codeContent.slice(0, 1200),
      codeOutputPreview: codeOutput.slice(0, 600),
      calcExpression,
      calcResult,
    };
  }, [
    activeApp,
    browserQuery,
    browserAnswer,
    noteTitle,
    noteContent,
    codeLanguage,
    codeContent,
    codeOutput,
    calcExpression,
    calcResult,
  ]);

  // Countdown tick for owner mouse override
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!arbitratorRef.current.ownerOverride) {
        setOwnerOverrideRemaining((prev) => (prev === 0 ? 0 : 0));
        return;
      }
      const next = checkOwnerRelease(arbitratorRef.current, Date.now());
      arbitratorRef.current = next;
      if (!next.ownerOverride || next.resumeAtMs === null) {
        setOwnerOverrideRemaining(0);
      } else {
        setOwnerOverrideRemaining(Math.max(0, (next.resumeAtMs - Date.now()) / 1000));
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, []);

  const appendTimeline = useCallback(
    (entry: Omit<OperatorTimelineEntry, 'id' | 'time'>) => {
      setTimeline((prev) => [
        ...prev.slice(-60),
        {
          ...entry,
          id: makeId('tl'),
          time: nowTimeLabel(),
        },
      ]);
    },
    []
  );

  const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

  const waitWhilePausedOrOwner = useCallback(async (token: number): Promise<boolean> => {
    while (runTokenRef.current === token) {
      const released = checkOwnerRelease(arbitratorRef.current, Date.now());
      arbitratorRef.current = released;
      if (!pausedRef.current && !released.ownerOverride) {
        return true;
      }
      await sleep(140);
    }
    return false;
  }, []);

  const moveAiCursorTo = useCallback(
    async (x: number, y: number, label: string, token?: number) => {
      setCursorPos({ x, y, label, active: true });
      await sleep(420);
      if (token !== undefined && runTokenRef.current !== token) return;
    },
    []
  );

  const executeWebSearch = useCallback(
    async (query: string) => {
      const cleaned = query.trim();
      if (!cleaned) return;
      setActiveApp('browser');
      setBrowserQuery(cleaned);
      setBrowserSearching(true);
      try {
        const resp = await fetch('/api/pc-control/step', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'web_search', query: cleaned }),
        });
        const data = (await resp.json()) as {
          answer?: string;
          citations?: SearchCitation[];
          error?: string;
        };
        if (!resp.ok) {
          throw new Error(data.error || 'Arama başarısız oldu.');
        }
        const answer = data.answer || 'Sonuç bulunamadı.';
        const citations = Array.isArray(data.citations) ? data.citations : [];
        setBrowserAnswer(answer);
        setBrowserCitations(citations);
        workspaceRef.current = {
          ...workspaceRef.current,
          activeApp: 'browser',
          browserQuery: cleaned,
          browserAnswerPreview: answer.slice(0, 1400),
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Web araması başarısız oldu.';
        setBrowserAnswer(`Arama hatası: ${msg}`);
        setBrowserCitations([]);
      } finally {
        setBrowserSearching(false);
      }
    },
    []
  );

  const handleRunCodeManual = useCallback(
    (langOverride?: 'javascript' | 'html' | 'python', codeOverride?: string) => {
      const lang = langOverride ?? codeLanguage;
      const source = codeOverride ?? codeContent;
      if (lang === 'javascript') {
        const res = runSandboxedJavascript(source);
        setCodeOutput(res.output);
        setCodeOutputError(res.isError);
        workspaceRef.current = {
          ...workspaceRef.current,
          activeApp: 'code',
          codeLanguage: lang,
          codePreview: source.slice(0, 1200),
          codeOutputPreview: res.output.slice(0, 600),
        };
      } else if (lang === 'html') {
        const out = 'HTML canlı önizleme güncellendi.';
        setCodeOutput(out);
        setCodeOutputError(false);
        workspaceRef.current = {
          ...workspaceRef.current,
          activeApp: 'code',
          codeLanguage: lang,
          codePreview: source.slice(0, 1200),
          codeOutputPreview: out,
        };
      } else {
        const out = 'Python kodu düzenleyiciye yazıldı (tarayıcı içinde doğrudan JS/HTML çalıştırılabilir).';
        setCodeOutput(out);
        setCodeOutputError(false);
        workspaceRef.current = {
          ...workspaceRef.current,
          activeApp: 'code',
          codeLanguage: lang,
          codePreview: source.slice(0, 1200),
          codeOutputPreview: out,
        };
      }
    },
    [codeContent, codeLanguage]
  );

  const handleEvaluateCalc = useCallback(
    (exprOverride?: string) => {
      const expr = (exprOverride ?? calcExpression).trim();
      if (!expr) return;
      const evalRes = evaluateSafeMath(expr);
      if (evalRes.ok) {
        setCalcResult(evalRes.result);
        setCalcError(null);
        setCalcTape((prev) => [{ expr, res: evalRes.result }, ...prev.slice(0, 7)]);
        workspaceRef.current = {
          ...workspaceRef.current,
          activeApp: 'calc',
          calcExpression: expr,
          calcResult: evalRes.result,
        };
      } else {
        setCalcResult(evalRes.result);
        setCalcError(evalRes.error || 'Geçersiz ifade.');
      }
    },
    [calcExpression]
  );

  const executeOperatorAction = useCallback(
    async (action: OperatorAction, token: number): Promise<string> => {
      if (action.type === 'open_app') {
        const app = action.app ?? 'browser';
        const coords = WORKSPACE_APP_COORDS[app];
        await moveAiCursorTo(coords.x, coords.y, `${app.toUpperCase()} açılıyor`, token);
        if (runTokenRef.current !== token) return 'İptal edildi';
        setActiveApp(app);
        workspaceRef.current = { ...workspaceRef.current, activeApp: app };
        return `Uygulama açıldı: ${app}`;
      }

      if (action.type === 'web_search') {
        await moveAiCursorTo(16, 12, 'Tarayıcıya geçiliyor', token);
        if (runTokenRef.current !== token) return 'İptal edildi';
        setActiveApp('browser');
        await moveAiCursorTo(48, 25, `Aranıyor: ${action.query}`, token);
        if (runTokenRef.current !== token) return 'İptal edildi';
        await executeWebSearch(action.query ?? '');
        return `Web araması tamamlandı: "${action.query}"`;
      }

      if (action.type === 'write_note') {
        await moveAiCursorTo(38, 12, 'Notlar açılıyor', token);
        if (runTokenRef.current !== token) return 'İptal edildi';
        setActiveApp('notes');
        await moveAiCursorTo(52, 48, 'Not yazılıyor', token);
        if (runTokenRef.current !== token) return 'İptal edildi';

        const nextTitle = action.title?.trim() || noteTitle || 'Çalışma Notu';
        const nextText = action.content ?? '';
        setNoteTitle(nextTitle);
        setNoteContent((prev) => {
          const combined =
            action.append && prev.trim() ? `${prev.trimEnd()}\n\n${nextText}` : nextText;
          workspaceRef.current = {
            ...workspaceRef.current,
            activeApp: 'notes',
            noteTitle: nextTitle,
            notePreview: combined.slice(0, 1200),
          };
          return combined;
        });
        return `Not yazıldı: "${nextTitle}"`;
      }

      if (action.type === 'write_code') {
        const lang = action.language ?? 'javascript';
        const code = action.code ?? '';
        await moveAiCursorTo(60, 12, 'Kod Stüdyosu açılıyor', token);
        if (runTokenRef.current !== token) return 'İptal edildi';
        setActiveApp('code');
        await moveAiCursorTo(52, 44, `${lang.toUpperCase()} kodu yazılıyor`, token);
        if (runTokenRef.current !== token) return 'İptal edildi';

        setCodeLanguage(lang);
        setCodeContent(code);
        if (action.run !== false) {
          await moveAiCursorTo(86, 25, 'Kod çalıştırılıyor', token);
          if (runTokenRef.current !== token) return 'İptal edildi';
          handleRunCodeManual(lang, code);
        }
        return `Kod yazıldı (${lang})${action.run !== false ? ' ve çalıştırıldı' : ''}`;
      }

      if (action.type === 'run_calc') {
        const expr = action.expression ?? '';
        await moveAiCursorTo(82, 12, 'Hesaplayıcı açılıyor', token);
        if (runTokenRef.current !== token) return 'İptal edildi';
        setActiveApp('calc');
        await moveAiCursorTo(48, 30, `Hesaplanıyor: ${expr}`, token);
        if (runTokenRef.current !== token) return 'İptal edildi';
        setCalcExpression(expr);
        handleEvaluateCalc(expr);
        return `Hesaplandı: ${expr}`;
      }

      if (action.type === 'wait') {
        await sleep(action.ms ?? 450);
        return `Beklendi (${action.ms ?? 450} ms)`;
      }

      return action.summary || action.reason;
    },
    [executeWebSearch, handleEvaluateCalc, handleRunCodeManual, moveAiCursorTo, noteTitle]
  );

  const stopOperator = useCallback(() => {
    runTokenRef.current += 1;
    pausedRef.current = false;
    setCursorPos((prev) => ({ ...prev, active: false }));
    setStatus((prev) => (prev === 'done' ? 'done' : 'idle'));
  }, []);

  const startWorkspaceOperator = useCallback(
    async (overridePrompt?: string) => {
      const instruction = (overridePrompt ?? promptInput).trim();
      if (instruction.length < 2) {
        setErrorMessage('Ne yapılmasını istediğinizi kısaca yazın (ör. "dolar kuru").');
        return;
      }

      if (overridePrompt) setPromptInput(overridePrompt);
      setOperatorMode('workspace');
      setErrorMessage(null);
      setStatus('running');
      pausedRef.current = false;
      arbitratorRef.current = {
        ...arbitratorRef.current,
        ownerOverride: false,
        resumeAtMs: null,
      };
      setOwnerOverrideRemaining(0);
      setUnderstoodGoal(null);
      setChecklist([]);
      setTimeline([]);
      setMobilePanel('stage');

      const token = ++runTokenRef.current;
      let executedCount = 0;
      let localChecklist: OperatorChecklistItem[] = [];
      const history: string[] = [];

      appendTimeline({
        kind: 'intent',
        title: 'Görev başlatıldı',
        detail: instruction,
      });

      try {
        for (let turn = 0; turn < 10; turn += 1) {
          const ok = await waitWhilePausedOrOwner(token);
          if (!ok || runTokenRef.current !== token) return;

          const resp = await fetch('/api/pc-control/step', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: 'operator_turn',
              instruction,
              engineMode: engineModeRef.current,
              executedCount,
              currentChecklist: localChecklist,
              workspace: workspaceRef.current,
              history: history.slice(-12),
            }),
          });

          const data = (await resp.json()) as {
            understoodGoal?: string;
            thought?: string;
            checklist?: OperatorChecklistItem[];
            actions?: OperatorAction[];
            engine?: string;
            latencyMs?: number;
            error?: string;
          };

          if (runTokenRef.current !== token) return;
          if (!resp.ok) {
            throw new Error(data.error || 'Gemini operatör yanıtı alınamadı.');
          }

          if (data.understoodGoal) {
            setUnderstoodGoal(data.understoodGoal);
          }
          if (Array.isArray(data.checklist) && data.checklist.length > 0) {
            localChecklist = data.checklist;
            setChecklist(data.checklist);
          }

          if (data.thought) {
            appendTimeline({
              kind: 'thought',
              title: 'Düşünce',
              detail: data.thought,
              meta: `${data.engine ?? 'gemini'} · ${data.latencyMs ?? 0} ms`,
            });
          }

          const actions = Array.isArray(data.actions) ? data.actions : [];
          if (actions.length === 0) {
            break;
          }

          if (actions.length === 1 && actions[0].type === 'done') {
            appendTimeline({
              kind: 'done',
              title: 'Görev Tamamlandı',
              detail: actions[0].summary || actions[0].reason,
            });
            setChecklist((prev) => prev.map((c) => ({ ...c, status: 'done' })));
            setCursorPos((prev) => ({ ...prev, active: false }));
            setStatus('done');
            return;
          }

          for (const action of actions) {
            const canProceed = await waitWhilePausedOrOwner(token);
            if (!canProceed || runTokenRef.current !== token) return;

            const outcome = await executeOperatorAction(action, token);
            if (runTokenRef.current !== token) return;

            executedCount += 1;
            const summaryLine = `${action.type}: ${action.reason} -> ${outcome}`;
            history.push(summaryLine);
            appendTimeline({
              kind: 'action',
              title: action.reason,
              detail: outcome,
            });
          }
        }

        if (runTokenRef.current === token) {
          setCursorPos((prev) => ({ ...prev, active: false }));
          setStatus('done');
          appendTimeline({
            kind: 'done',
            title: 'Oturum Tamamlandı',
            detail: 'Tüm adımlar uygulandı.',
          });
        }
      } catch (err) {
        if (runTokenRef.current !== token) return;
        const msg = err instanceof Error ? err.message : 'Operatör beklenmeyen bir hata aldı.';
        setErrorMessage(msg);
        setStatus('error');
        setCursorPos((prev) => ({ ...prev, active: false }));
        appendTimeline({
          kind: 'error',
          title: 'Hata',
          detail: msg,
        });
      }
    },
    [appendTimeline, executeOperatorAction, promptInput, waitWhilePausedOrOwner]
  );

  // Real physical mouse movement inside workspace pauses AI immediately
  const handleWorkspaceMouseMove = useCallback(() => {
    if (status !== 'running' || operatorMode !== 'workspace') return;
    const wasOverridden = arbitratorRef.current.ownerOverride;
    arbitratorRef.current = applyOwnerInput(arbitratorRef.current, Date.now());
    setOwnerOverrideRemaining(arbitratorRef.current.resumeDelayMs / 1000);
    if (!wasOverridden) {
      appendTimeline({
        kind: 'owner',
        title: 'Fare hareketin algılandı',
        detail: `Kontrol ${resumeDelaySec} sn boyunca sana bırakıldı.`,
      });
    }
  }, [appendTimeline, operatorMode, resumeDelaySec, status]);

  const handleReleaseToAiNow = useCallback(() => {
    arbitratorRef.current = {
      ...arbitratorRef.current,
      ownerOverride: false,
      resumeAtMs: null,
    };
    setOwnerOverrideRemaining(0);
  }, []);

  // --- Live Screen-Share Copilot ---
  const stopScreenShare = useCallback(() => {
    screenLoopTokenRef.current += 1;
    setScreenAutoFollow(false);
    setScreenActive(false);
    setScreenAnalyzing(false);
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      screenLoopTokenRef.current += 1;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startScreenShare = useCallback(async () => {
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('Bu tarayıcı sekmesinde ekran paylaşımı desteklenmiyor.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 10 },
        audio: false,
      });
      mediaStreamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          stopScreenShare();
        };
      }
      setScreenActive(true);
      setOperatorMode('screen_copilot');
      setMobilePanel('stage');
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Ekran paylaşımı izni verilmedi.'
          : 'Ekran paylaşımı başlatılamadı.';
      setScreenError(msg);
    }
  }, [stopScreenShare]);

  const analyzeCurrentScreenFrame = useCallback(async (): Promise<boolean> => {
    const instruction = promptInput.trim();
    if (instruction.length < 2) {
      setScreenError('Önce sol kutuya ekranda ne yapmak istediğinizi kısaca yazın.');
      return false;
    }
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth) {
      setScreenError('Ekran akışı henüz hazır değil, 1 saniye sonra tekrar deneyin.');
      return false;
    }

    setScreenError(null);
    setScreenAnalyzing(true);
    try {
      const maxWidth = 1280;
      const scale = Math.min(1, maxWidth / video.videoWidth);
      const width = Math.max(320, Math.round(video.videoWidth * scale));
      const height = Math.max(180, Math.round(video.videoHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Ekran karesi işlenemedi.');
      ctx.drawImage(video, 0, 0, width, height);
      const base64 = canvas.toDataURL('image/jpeg', 0.72);

      const resp = await fetch('/api/pc-control/step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'screen_copilot',
          instruction,
          screenshotBase64: base64,
          screenWidth: video.videoWidth,
          screenHeight: video.videoHeight,
          engineMode: engineModeRef.current,
          history: timeline
            .filter((t) => t.kind === 'action' || t.kind === 'thought')
            .slice(-6)
            .map((t) => t.detail || t.title),
        }),
      });

      const data = (await resp.json()) as {
        guidance?: ScreenCopilotGuidance;
        engine?: string;
        latencyMs?: number;
        error?: string;
      };
      if (!resp.ok || !data.guidance) {
        throw new Error(data.error || 'Ekran analizi başarısız oldu.');
      }

      setScreenGuidance(data.guidance);
      setUnderstoodGoal(data.guidance.understoodGoal);
      appendTimeline({
        kind: data.guidance.completed ? 'done' : 'action',
        title: data.guidance.targetLabel || 'Ekran Rehberi',
        detail: data.guidance.stepInstruction,
        meta: `${data.engine ?? 'gemini'} · ${data.latencyMs ?? 0} ms`,
      });
      return !data.guidance.completed;
    } catch (err) {
      setScreenError(err instanceof Error ? err.message : 'Ekran analizi hatası.');
      return false;
    } finally {
      setScreenAnalyzing(false);
    }
  }, [appendTimeline, promptInput, timeline]);

  const toggleScreenAutoFollow = useCallback(async () => {
    if (screenAutoFollow) {
      screenLoopTokenRef.current += 1;
      setScreenAutoFollow(false);
      return;
    }
    const token = ++screenLoopTokenRef.current;
    setScreenAutoFollow(true);
    while (screenLoopTokenRef.current === token) {
      const keepGoing = await analyzeCurrentScreenFrame();
      if (!keepGoing || screenLoopTokenRef.current !== token) {
        setScreenAutoFollow(false);
        break;
      }
      await sleep(3200);
    }
  }, [analyzeCurrentScreenFrame, screenAutoFollow]);

  const handleCopyNote = async () => {
    if (!noteContent) return;
    try {
      await navigator.clipboard.writeText(noteContent);
      setCopiedNote(true);
      window.setTimeout(() => setCopiedNote(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadNote = () => {
    const safeTitle = (noteTitle || 'not').toLowerCase().replace(/[^a-z0-9ğüşiöç_-]+/gi, '-');
    const blob = new Blob([noteContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeTitle || 'helyume-not'}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const isRunning = status === 'running';

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#131314] text-[#E3E3E3]">
      {/* Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#17181A] px-3 py-2.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              stopOperator();
              stopScreenShare();
              onBackToChat();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-[#E3E3E3] transition-colors hover:bg-white/[0.08]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Sohbete Dön</span>
          </button>

          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#A8C7FA]/15 text-[#A8C7FA]">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight text-white">
                  RJ-Helyume Operator
                </h1>
                <span className="hidden rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 sm:inline-block">
                  Kurulumsuz · Gemini 4
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Mode + Engine + Yield Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Workspace vs Screen Copilot */}
          <div className="inline-flex rounded-lg border border-white/[0.1] bg-[#1E1F20] p-0.5">
            <button
              type="button"
              onClick={() => setOperatorMode('workspace')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                operatorMode === 'workspace'
                  ? 'bg-[#A8C7FA] text-[#131314]'
                  : 'text-[#C4C7C5] hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Çalışma Alanı</span>
            </button>
            <button
              type="button"
              onClick={() => setOperatorMode('screen_copilot')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                operatorMode === 'screen_copilot'
                  ? 'bg-[#A8C7FA] text-[#131314]'
                  : 'text-[#C4C7C5] hover:text-white'
              }`}
            >
              <MonitorUp className="h-3.5 w-3.5" />
              <span>Canlı Ekranım</span>
            </button>
          </div>

          {/* Engine Selector */}
          <div className="hidden items-center rounded-lg border border-white/[0.1] bg-[#1E1F20] p-0.5 sm:inline-flex">
            <button
              type="button"
              onClick={() => setEngineMode('claude_like')}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                engineMode === 'claude_like'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-[#9AA0A6] hover:text-white'
              }`}
            >
              Derin (Hydrogen)
            </button>
            <button
              type="button"
              onClick={() => setEngineMode('balanced')}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                engineMode === 'balanced'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-[#9AA0A6] hover:text-white'
              }`}
            >
              Dengeli (Helium)
            </button>
          </div>

          {/* Mouse Yield Delay */}
          <div className="hidden items-center gap-1 rounded-lg border border-white/[0.1] bg-[#1E1F20] px-2 py-1 text-[11px] text-[#C4C7C5] md:inline-flex">
            <Hand className="h-3 w-3 text-[#A8C7FA]" />
            <span>Bırakma:</span>
            {DELAY_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setResumeDelaySec(sec)}
                className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                  resumeDelaySec === sec
                    ? 'bg-[#A8C7FA]/20 text-[#A8C7FA]'
                    : 'text-[#9AA0A6] hover:text-white'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Mobile Switcher (Agent vs Stage) */}
      <div className="flex border-b border-white/[0.08] bg-[#17181A] px-3 py-1.5 lg:hidden">
        <div className="grid w-full grid-cols-2 gap-1 rounded-lg bg-[#1E1F20] p-0.5">
          <button
            type="button"
            onClick={() => setMobilePanel('agent')}
            className={`rounded-md py-1.5 text-xs font-medium ${
              mobilePanel === 'agent' ? 'bg-[#A8C7FA] text-[#131314]' : 'text-[#C4C7C5]'
            }`}
          >
            Komut & Muhakeme
          </button>
          <button
            type="button"
            onClick={() => setMobilePanel('stage')}
            className={`rounded-md py-1.5 text-xs font-medium ${
              mobilePanel === 'stage' ? 'bg-[#A8C7FA] text-[#131314]' : 'text-[#C4C7C5]'
            }`}
          >
            {operatorMode === 'workspace' ? 'Çalışma Alanı' : 'Canlı Ekran'}
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)]">
        {/* LEFT PANE: Intent, Checklist, Reasoning Log, Prompt Box */}
        <aside
          className={`${
            mobilePanel === 'agent' ? 'flex' : 'hidden lg:flex'
          } min-h-0 flex-col border-r border-white/[0.08] bg-[#17181A]`}
        >
          {/* Scrollable Plan & Thought Stream */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
            {/* Understood Goal + Checklist Card */}
            {understoodGoal || checklist.length > 0 ? (
              <div className="rounded-xl border border-[#A8C7FA]/25 bg-[#1E1F20] p-3">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A8C7FA]">
                    Anlaşılan Hedef
                  </span>
                  <span className="text-[11px] text-[#9AA0A6]">
                    {checklist.filter((c) => c.status === 'done').length}/{checklist.length}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-white">{understoodGoal}</p>

                {checklist.length > 0 && (
                  <ul className="mt-2.5 space-y-1.5 border-t border-white/[0.06] pt-2.5">
                    {checklist.map((item) => (
                      <li key={item.id} className="flex items-start gap-2 text-xs">
                        {item.status === 'done' ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : item.status === 'in_progress' ? (
                          <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#A8C7FA]" />
                        ) : (
                          <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#686C70]" />
                        )}
                        <span
                          className={
                            item.status === 'done'
                              ? 'text-[#9AA0A6] line-through'
                              : item.status === 'in_progress'
                                ? 'font-medium text-white'
                                : 'text-[#C4C7C5]'
                          }
                        >
                          {item.label}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-white/[0.08] bg-[#1E1F20] p-3.5">
                <p className="text-xs font-medium text-white">
                  Tek satır yaz, adımları kendi planlayıp bitirsin
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#9AA0A6]">
                  Herhangi bir dosya veya komut kurmadan Tarayıcı, Türkçe Q Notlar, Kod Stüdyosu ve
                  Hesaplayıcı üzerinde uçtan uca işlem yapar; iş bitmeden yarım bırakmaz.
                </p>
                <div className="mt-3 space-y-1.5">
                  {STARTER_PROMPTS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void startWorkspaceOperator(sample)}
                      className="block w-full rounded-lg border border-white/[0.08] bg-[#131314] px-2.5 py-2 text-left text-xs text-[#C4C7C5] transition-colors hover:border-[#A8C7FA]/40 hover:text-white"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Timeline of Thoughts & Actions */}
            {timeline.length > 0 && (
              <div className="space-y-2">
                <div className="px-0.5 text-[11px] font-medium uppercase tracking-wider text-[#9AA0A6]">
                  İşlem Akışı
                </div>
                {timeline.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      entry.kind === 'error'
                        ? 'border-red-500/30 bg-red-500/10 text-red-200'
                        : entry.kind === 'done'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
                          : entry.kind === 'owner'
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-100'
                            : entry.kind === 'thought'
                              ? 'border-white/[0.06] bg-[#1B1C1E] text-[#C4C7C5]'
                              : 'border-white/[0.1] bg-[#1E1F20] text-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{entry.title}</span>
                      <span className="shrink-0 text-[10px] text-[#9AA0A6]">{entry.time}</span>
                    </div>
                    {entry.detail && (
                      <p className="mt-1 leading-relaxed opacity-90">{entry.detail}</p>
                    )}
                    {entry.meta && (
                      <div className="mt-1 text-[10px] text-[#9AA0A6]">{entry.meta}</div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {errorMessage && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>

          {/* Prompt Composer & Action Controls */}
          <div className="border-t border-white/[0.08] bg-[#17181A] p-3">
            <textarea
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (operatorMode === 'workspace') {
                    void startWorkspaceOperator();
                  } else if (screenActive) {
                    void analyzeCurrentScreenFrame();
                  }
                }
              }}
              rows={3}
              placeholder={
                operatorMode === 'workspace'
                  ? 'Kısa bir komut yaz (örn. "dolar kuru araştır ve not al")...'
                  : 'Paylaştığın ekranda ne yapmak istediğini yaz...'
              }
              className="w-full resize-none rounded-xl border border-white/[0.12] bg-[#1E1F20] px-3 py-2.5 text-sm text-white placeholder-[#8E918F] focus:border-[#A8C7FA] focus:outline-none"
            />

            <div className="mt-2 flex items-center justify-between gap-2">
              {operatorMode === 'workspace' ? (
                <>
                  <div className="flex items-center gap-1.5">
                    {isRunning && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            pausedRef.current = !pausedRef.current;
                            setStatus(pausedRef.current ? 'paused' : 'running');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-[#1E1F20] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/[0.08]"
                        >
                          <Pause className="h-3.5 w-3.5" />
                          <span>Duraklat</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopOperator}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/20"
                        >
                          <Square className="h-3.5 w-3.5" />
                          <span>Durdur</span>
                        </button>
                      </>
                    )}
                    {status === 'paused' && (
                      <button
                        type="button"
                        onClick={() => {
                          pausedRef.current = false;
                          setStatus('running');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-200"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Devam Et</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isRunning || promptInput.trim().length < 2}
                    onClick={() => void startWorkspaceOperator()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#A8C7FA] px-3.5 py-2 text-xs font-semibold text-[#131314] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isRunning ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Çalışıyor</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>Başlat</span>
                      </>
                    )}
                  </button>
                </>
              ) : (
                <div className="flex w-full items-center justify-end gap-2">
                  {!screenActive ? (
                    <button
                      type="button"
                      onClick={() => void startScreenShare()}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#A8C7FA] px-3.5 py-2 text-xs font-semibold text-[#131314] hover:opacity-90"
                    >
                      <MonitorUp className="h-3.5 w-3.5" />
                      <span>Ekranımı Paylaş</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void toggleScreenAutoFollow()}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          screenAutoFollow
                            ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                            : 'border-white/[0.12] bg-[#1E1F20] text-white hover:bg-white/[0.08]'
                        }`}
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${screenAutoFollow ? 'animate-spin' : ''}`} />
                        <span>{screenAutoFollow ? 'Oto-Takibi Durdur' : 'Oto-Takip'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={screenAnalyzing}
                        onClick={() => void analyzeCurrentScreenFrame()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#A8C7FA] px-3.5 py-1.5 text-xs font-semibold text-[#131314] disabled:opacity-50"
                      >
                        {screenAnalyzing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Target className="h-3.5 w-3.5" />
                        )}
                        <span>Ekranı Analiz Et</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* RIGHT PANE: Interactive Workspace OR Live Screen-Share Copilot */}
        <section
          className={`${
            mobilePanel === 'stage' ? 'flex' : 'hidden lg:flex'
          } relative min-h-0 flex-col bg-[#131314] p-3 sm:p-4`}
        >
          {operatorMode === 'workspace' ? (
            <div
              onMouseMove={handleWorkspaceMouseMove}
              className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#1B1C1E] shadow-2xl"
            >
              {/* Owner Mouse Override Floating Banner */}
              {ownerOverrideRemaining > 0 && (
                <div className="absolute inset-x-3 top-14 z-30 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-[#231E12]/95 px-3.5 py-2 text-xs text-amber-100 shadow-lg backdrop-blur">
                  <div className="flex items-center gap-2">
                    <Hand className="h-4 w-4 text-amber-300" />
                    <span>
                      Fare hareketin algılandı — kontrol sende ({ownerOverrideRemaining.toFixed(1)}{' '}
                      sn)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleReleaseToAiNow}
                    className="rounded-md bg-amber-400 px-2.5 py-1 text-[11px] font-semibold text-[#131314] hover:bg-amber-300"
                  >
                    Kontrolü AI&apos;a Bırak
                  </button>
                </div>
              )}

              {/* Animated SVG AI Pointer */}
              {cursorPos.active && ownerOverrideRemaining === 0 && (
                <div
                  className="pointer-events-none absolute z-40 -translate-x-1 -translate-y-1 transition-all duration-500 ease-out"
                  style={{ left: `${cursorPos.x}%`, top: `${cursorPos.y}%` }}
                >
                  <div className="relative flex items-start gap-1.5">
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      className="drop-shadow-[0_2px_8px_rgba(168,199,250,0.65)]"
                    >
                      <path
                        d="M4 3L20 11L13 13.5L10.5 20.5L4 3Z"
                        fill="#A8C7FA"
                        stroke="#131314"
                        strokeWidth="1.7"
                        strokeLinejoin="round"
                      />
                    </svg>
                    {cursorPos.label && (
                      <span className="mt-2 whitespace-nowrap rounded-md border border-[#A8C7FA]/40 bg-[#131314]/95 px-2 py-0.5 text-[11px] font-medium text-[#A8C7FA] shadow">
                        {cursorPos.label}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Workspace App Dock */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#1E1F20] px-3 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  {WORKSPACE_APPS.map((app) => {
                    const Icon = app.icon;
                    const active = activeApp === app.id;
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => setActiveApp(app.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-[#2B2D30] text-[#A8C7FA] ring-1 ring-[#A8C7FA]/30'
                            : 'text-[#C4C7C5] hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{app.label}</span>
                      </button>
                    );
                  })}
                </div>

                <span className="text-[11px] text-[#8E918F]">
                  {isRunning ? 'Otonom Mod Aktif' : 'Hazır'}
                </span>
              </div>

              {/* App Viewport */}
              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                {activeApp === 'browser' && (
                  <div className="mx-auto flex max-w-3xl flex-col gap-4">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void executeWebSearch(browserQuery);
                      }}
                      className="flex gap-2"
                    >
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E918F]" />
                        <input
                          type="text"
                          value={browserQuery}
                          onChange={(e) => setBrowserQuery(e.target.value)}
                          placeholder="Google ile canlı web araması yap..."
                          className="w-full rounded-xl border border-white/[0.12] bg-[#131314] py-2.5 pl-9 pr-3 text-sm text-white placeholder-[#8E918F] focus:border-[#A8C7FA] focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={browserSearching || browserQuery.trim().length < 2}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#A8C7FA] px-4 py-2 text-xs font-semibold text-[#131314] disabled:opacity-50"
                      >
                        {browserSearching ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <span>Ara</span>
                        )}
                      </button>
                    </form>

                    {browserAnswer ? (
                      <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#131314] p-4">
                        <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#E3E3E3]">
                          {browserAnswer}
                        </div>
                        {browserCitations.length > 0 && (
                          <div className="border-t border-white/[0.08] pt-3">
                            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#9AA0A6]">
                              Doğrulanmış Kaynaklar
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {browserCitations.map((c) => (
                                <a
                                  key={c.url}
                                  href={c.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#1E1F20] px-3 py-2 text-xs text-[#A8C7FA] transition-colors hover:border-[#A8C7FA]/40"
                                >
                                  <span className="truncate">{c.title}</span>
                                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#131314]/60 p-8 text-center text-xs text-[#9AA0A6]">
                        Gemini Google Arama entegrasyonu hazır. AI veya siz bir arama
                        başlattığınızda canlı sonuçlar ve kaynak bağlantıları burada görünür.
                      </div>
                    )}
                  </div>
                )}

                {activeApp === 'notes' && (
                  <div className="mx-auto flex h-full max-w-3xl flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="text"
                        value={noteTitle}
                        onChange={(e) => setNoteTitle(e.target.value)}
                        aria-label="Not başlığı"
                        className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#131314] px-3 py-2 text-sm font-semibold text-white focus:border-[#A8C7FA] focus:outline-none"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleCopyNote}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#282A2C] px-2.5 py-2 text-xs text-white hover:bg-white/[0.12]"
                        >
                          {copiedNote ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedNote ? 'Kopyalandı' : 'Kopyala'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadNote}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#282A2C] px-2.5 py-2 text-xs text-white hover:bg-white/[0.12]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>.txt İndir</span>
                        </button>
                      </div>
                    </div>

                    <textarea
                      value={noteContent}
                      onChange={(e) => setNoteContent(e.target.value)}
                      placeholder="Türkçe Q tam destekli not alanı (ç, ğ, ı, İ, ö, ş, ü, q, Q)..."
                      className="min-h-[280px] flex-1 resize-none rounded-xl border border-white/[0.1] bg-[#131314] p-4 text-sm leading-relaxed text-[#E3E3E3] placeholder-[#8E918F] focus:border-[#A8C7FA] focus:outline-none"
                    />
                    <div className="flex justify-between text-[11px] text-[#8E918F]">
                      <span>Türkçe Q UTF-8 Metin Editörü</span>
                      <span>{noteContent.length} karakter</span>
                    </div>
                  </div>
                )}

                {activeApp === 'code' && (
                  <div className="mx-auto flex max-w-4xl flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#131314] p-0.5">
                        {(['javascript', 'html', 'python'] as const).map((lang) => (
                          <button
                            key={lang}
                            type="button"
                            onClick={() => setCodeLanguage(lang)}
                            className={`rounded-md px-2.5 py-1 text-xs font-medium uppercase ${
                              codeLanguage === lang
                                ? 'bg-[#A8C7FA] text-[#131314]'
                                : 'text-[#9AA0A6] hover:text-white'
                            }`}
                          >
                            {lang}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRunCodeManual()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#A8C7FA] px-3.5 py-1.5 text-xs font-semibold text-[#131314] hover:opacity-90"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>{codeLanguage === 'html' ? 'Önizle' : 'Çalıştır'}</span>
                      </button>
                    </div>

                    <textarea
                      value={codeContent}
                      onChange={(e) => setCodeContent(e.target.value)}
                      spellCheck={false}
                      rows={11}
                      className="w-full rounded-xl border border-white/[0.1] bg-[#131314] p-3.5 font-mono text-xs leading-relaxed text-[#E3E3E3] focus:border-[#A8C7FA] focus:outline-none"
                    />

                    {codeLanguage === 'html' ? (
                      <div className="overflow-hidden rounded-xl border border-white/[0.1] bg-white">
                        <div className="border-b border-black/10 bg-[#1E1F20] px-3 py-1.5 text-[11px] font-medium text-[#9AA0A6]">
                          Canlı HTML Önizleme (Korumalı Alan)
                        </div>
                        <iframe
                          title="HTML Canlı Önizleme"
                          sandbox="allow-scripts"
                          srcDoc={codeContent}
                          className="h-56 w-full bg-white"
                        />
                      </div>
                    ) : (
                      <div
                        className={`rounded-xl border p-3.5 font-mono text-xs whitespace-pre-wrap ${
                          codeOutputError
                            ? 'border-red-500/30 bg-red-500/10 text-red-200'
                            : 'border-white/[0.08] bg-[#131314] text-emerald-300'
                        }`}
                      >
                        {codeOutput || 'Çıktıyı görmek için "Çalıştır" butonuna basın.'}
                      </div>
                    )}
                  </div>
                )}

                {activeApp === 'calc' && (
                  <div className="mx-auto grid max-w-2xl gap-4 md:grid-cols-[1fr_240px]">
                    <div className="rounded-xl border border-white/[0.1] bg-[#131314] p-4">
                      <div className="mb-3 rounded-lg border border-white/[0.08] bg-[#1E1F20] p-3 text-right">
                        <div className="min-h-4 text-xs text-[#9AA0A6]">
                          {calcExpression || '0'}
                        </div>
                        <div className="mt-1 truncate text-2xl font-semibold text-white">
                          {calcResult}
                        </div>
                      </div>
                      {calcError && (
                        <p className="mb-2 text-xs text-red-300">{calcError}</p>
                      )}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={calcExpression}
                          onChange={(e) => setCalcExpression(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleEvaluateCalc();
                            }
                          }}
                          placeholder="İfade yaz (ör. (1200 * 1.18) / 4)"
                          className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#1E1F20] px-3 py-2 text-xs text-white focus:border-[#A8C7FA] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleEvaluateCalc()}
                          className="rounded-lg bg-[#A8C7FA] px-3 py-2 text-xs font-semibold text-[#131314]"
                        >
                          =
                        </button>
                      </div>
                      <div className="mt-3 grid grid-cols-4 gap-1.5">
                        {CALC_KEYS.map((key) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setCalcExpression((prev) => prev + key)}
                            className="rounded-lg border border-white/[0.08] bg-[#1E1F20] py-2 text-xs font-medium text-white hover:bg-white/[0.08]"
                          >
                            {key}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            setCalcExpression('');
                            setCalcResult('0');
                            setCalcError(null);
                          }}
                          className="col-span-2 rounded-lg border border-white/[0.08] bg-[#282A2C] py-2 text-xs font-medium text-amber-200 hover:bg-white/[0.1]"
                        >
                          Temizle
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEvaluateCalc()}
                          className="col-span-2 rounded-lg bg-[#A8C7FA] py-2 text-xs font-semibold text-[#131314] hover:opacity-90"
                        >
                          Hesapla
                        </button>
                      </div>
                    </div>

                    <div className="rounded-xl border border-white/[0.08] bg-[#131314] p-3">
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#9AA0A6]">
                        Hesap Geçmişi
                      </div>
                      {calcTape.length === 0 ? (
                        <p className="text-xs text-[#8E918F]">Henüz hesaplama yok.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {calcTape.map((item, idx) => (
                            <li
                              key={`${item.expr}-${idx}`}
                              className="rounded-lg border border-white/[0.06] bg-[#1E1F20] px-2.5 py-1.5 text-xs"
                            >
                              <div className="truncate text-[#9AA0A6]">{item.expr}</div>
                              <div className="font-semibold text-white">= {item.res}</div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* MODE 2: LIVE SCREEN-SHARE COPILOT */
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#1B1C1E]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#1E1F20] px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs text-[#C4C7C5]">
                  <MonitorUp className="h-4 w-4 text-[#A8C7FA]" />
                  <span>
                    Tarayıcı güvenliği harici pencerelere otomatik tıklamayı engellediği için Gemini
                    canlı ekranınızı analiz eder ve hedef noktayı işaretler.
                  </span>
                </div>
                {screenActive && (
                  <button
                    type="button"
                    onClick={stopScreenShare}
                    className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-200 hover:bg-red-500/20"
                  >
                    Paylaşımı Durdur
                  </button>
                )}
              </div>

              {screenError && (
                <div className="m-3 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{screenError}</span>
                </div>
              )}

              <div className="relative flex min-h-0 flex-1 items-center justify-center bg-[#0F1012] p-3">
                {!screenActive ? (
                  <div className="max-w-md rounded-2xl border border-white/[0.1] bg-[#1E1F20] p-6 text-center">
                    <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#A8C7FA]/15 text-[#A8C7FA]">
                      <MonitorUp className="h-6 w-6" />
                    </div>
                    <h2 className="text-sm font-semibold text-white">
                      Kurulumsuz Canlı Ekran Rehberi
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#9AA0A6]">
                      Tek tıkla pencerenizi veya ekranınızı paylaşın; Gemini 4 ne yapmak
                      istediğinizi görüp nereye tıklamanız gerektiğini canlı işaretlesin.
                    </p>
                    <button
                      type="button"
                      onClick={() => void startScreenShare()}
                      className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#A8C7FA] px-4 py-2.5 text-xs font-semibold text-[#131314] hover:opacity-90"
                    >
                      <MonitorUp className="h-4 w-4" />
                      <span>Ekranımı Paylaş</span>
                    </button>
                  </div>
                ) : (
                  <div className="relative max-h-full max-w-full overflow-hidden rounded-xl border border-white/[0.1]">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="max-h-[65vh] w-auto object-contain"
                    />

                    {/* Target Crosshair Overlay */}
                    {screenGuidance &&
                      typeof screenGuidance.targetX === 'number' &&
                      typeof screenGuidance.targetY === 'number' &&
                      !screenGuidance.completed && (
                        <div
                          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-300"
                          style={{
                            left: `${screenGuidance.targetX / 10}%`,
                            top: `${screenGuidance.targetY / 10}%`,
                          }}
                        >
                          <div className="relative flex items-center justify-center">
                            <span className="absolute h-10 w-10 animate-ping rounded-full bg-[#A8C7FA]/35" />
                            <span className="relative flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#A8C7FA] bg-[#131314]/80 text-[#A8C7FA] shadow-lg">
                              <Target className="h-3.5 w-3.5" />
                            </span>
                            {screenGuidance.targetLabel && (
                              <span className="absolute left-8 whitespace-nowrap rounded-md border border-[#A8C7FA]/40 bg-[#131314]/95 px-2 py-0.5 text-[11px] font-medium text-[#A8C7FA]">
                                {screenGuidance.targetLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                    {/* Floating Guidance Banner */}
                    {screenGuidance && (
                      <div className="absolute inset-x-3 bottom-3 rounded-xl border border-white/[0.14] bg-[#131314]/90 p-3 text-xs backdrop-blur">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#A8C7FA]">
                            {screenGuidance.completed ? 'Hedef Tamamlandı' : 'Sonraki Adım'}
                          </span>
                          <span className="text-[11px] text-[#9AA0A6]">
                            {screenGuidance.observation}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-medium text-white">
                          {screenGuidance.stepInstruction}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
