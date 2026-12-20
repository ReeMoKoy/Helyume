import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileCode2,
  Hand,
  Loader2,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Unplug,
  Volume2,
} from 'lucide-react';
import {
  DEFAULT_AGENT_WS_URL,
  DEFAULT_OWNER_RESUME_DELAY_SEC,
  DEFAULT_STEP_LIMIT,
  DELAY_OPTIONS,
  DESKTOP_AGENT_VERSION,
  generateDesktopAgentPythonScript,
  isSafeLocalAgentUrl,
  sanitizeDesktopActions,
  type DesktopAction,
  type DesktopAgentLogEntry,
  type PcControlMode,
  type PcEngineMode,
} from '../lib/pcControl';

interface RemotePcControlViewProps {
  onBackToChat: () => void;
  initialCommand?: string;
}

const INSTALL_CMD = 'pip install websockets pyautogui pynput mss pillow';
const RUN_CMD = 'cd /d "%USERPROFILE%\\Downloads" && py helyume_pc_agent.py';

const QUICK_COMMANDS = [
  "PowerPoint'te 4 slaytlık 'Yapay Zeka Geleceği' sunumu hazırla",
  'Chrome’u aç ve youtube.com adresine git',
  'Not Defteri aç ve günlük yapılacaklar listesi yaz',
  "Aktif pencereyi küçültüp BlueStacks'e geç",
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

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function RemotePcControlView({
  onBackToChat,
  initialCommand,
}: RemotePcControlViewProps) {
  const [wsUrl, setWsUrl] = useState(DEFAULT_AGENT_WS_URL);
  const [pairingToken, setPairingToken] = useState('');
  const [resumeDelaySec, setResumeDelaySec] = useState<number>(DEFAULT_OWNER_RESUME_DELAY_SEC);
  const [engineMode, setEngineMode] = useState<PcEngineMode>('smart');
  const [mode, setMode] = useState<PcControlMode>('disconnected');
  const [connecting, setConnecting] = useState(false);
  const [agentVersion, setAgentVersion] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedRun, setCopiedRun] = useState(false);
  const [copiedPy, setCopiedPy] = useState(false);
  const [mobilePane, setMobilePane] = useState<'screen' | 'console'>('screen');

  const [screenshotBase64, setScreenshotBase64] = useState<string | null>(null);
  const [screenSize, setScreenSize] = useState<{ width: number; height: number }>({
    width: 1920,
    height: 1080,
  });
  const [lastPointer, setLastPointer] = useState<{ x: number; y: number; label: string } | null>(
    null
  );
  const [lastScreenDiffPct, setLastScreenDiffPct] = useState<number | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);
  const [ownerOverrideRemaining, setOwnerOverrideRemaining] = useState(0);

  const [commandInput, setCommandInput] = useState(initialCommand ?? '');
  const [runStatus, setRunStatus] = useState<'idle' | 'running' | 'paused' | 'done' | 'error'>(
    'idle'
  );
  const [stepCount, setStepCount] = useState(0);
  const [understoodGoal, setUnderstoodGoal] = useState<string | null>(null);
  const [scratchpadNote, setScratchpadNote] = useState<string | null>(null);
  const [logs, setLogs] = useState<DesktopAgentLogEntry[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const logsEndRef = useRef<HTMLDivElement | null>(null);
  const runTokenRef = useRef(0);
  const ownerOverrideRef = useRef(false);
  const pausedRef = useRef(false);
  const resumeDelayRef = useRef(resumeDelaySec);
  const engineModeRef = useRef(engineMode);
  const screenSizeRef = useRef(screenSize);
  const captureResolverRef = useRef<
    | ((frame: {
        imageBase64: string;
        aiImageBase64?: string;
        screenDiffPct?: number;
        width: number;
        height: number;
        cursorX?: number;
        cursorY?: number;
      }) => void)
    | null
  >(null);
  const captureRejecterRef = useRef<((err: Error) => void) | null>(null);
  const actionResolverRef = useRef<((status: 'done' | 'deferred') => void) | null>(null);
  const actionRejecterRef = useRef<((err: Error) => void) | null>(null);

  useEffect(() => {
    resumeDelayRef.current = resumeDelaySec;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'set_delay', seconds: resumeDelaySec }));
    }
  }, [resumeDelaySec]);

  useEffect(() => {
    engineModeRef.current = engineMode;
  }, [engineMode]);

  useEffect(() => {
    screenSizeRef.current = screenSize;
  }, [screenSize]);

  // Owner override decay countdown
  useEffect(() => {
    if (ownerOverrideRemaining <= 0) {
      ownerOverrideRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      setOwnerOverrideRemaining((prev) => (prev <= 0.2 ? 0 : Number((prev - 0.2).toFixed(1))));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [ownerOverrideRemaining]);

  useEffect(() => {
    if (initialCommand) {
      setCommandInput(initialCommand);
    }
  }, [initialCommand]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [logs.length]);

  const appendLog = useCallback((entry: Omit<DesktopAgentLogEntry, 'id' | 'time'>) => {
    setLogs((prev) => [
      ...prev.slice(-70),
      {
        ...entry,
        id: makeId('log'),
        time: nowTimeLabel(),
      },
    ]);
  }, []);

  const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

  const disconnectBridge = useCallback(() => {
    runTokenRef.current += 1;
    pausedRef.current = false;
    ownerOverrideRef.current = false;
    setOwnerOverrideRemaining(0);
    setRunStatus('idle');
    setConnecting(false);
    setMode('disconnected');
    setAgentVersion(null);
    setLastScreenDiffPct(null);
    if (captureRejecterRef.current) {
      captureRejecterRef.current(new Error('Bağlantı kapatıldı.'));
      captureResolverRef.current = null;
      captureRejecterRef.current = null;
    }
    if (actionRejecterRef.current) {
      actionRejecterRef.current(new Error('Bağlantı kapatıldı.'));
      actionResolverRef.current = null;
      actionRejecterRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close error
      }
      wsRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore unmount close
        }
      }
    };
  }, []);

  const captureMainPcScreen = useCallback(async () => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error('Ana PC köprüsü bağlı değil.');
    }
    return new Promise<{
      imageBase64: string;
      aiImageBase64?: string;
      screenDiffPct?: number;
      width: number;
      height: number;
      cursorX?: number;
      cursorY?: number;
    }>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        captureResolverRef.current = null;
        captureRejecterRef.current = null;
        reject(new Error('Ekran görüntüsü zaman aşımına uğradı.'));
      }, 9000);

      captureResolverRef.current = (frame) => {
        window.clearTimeout(timeout);
        captureResolverRef.current = null;
        captureRejecterRef.current = null;
        resolve(frame);
      };
      captureRejecterRef.current = (err) => {
        window.clearTimeout(timeout);
        captureResolverRef.current = null;
        captureRejecterRef.current = null;
        reject(err);
      };

      ws.send(JSON.stringify({ type: 'capture' }));
    });
  }, []);

  const executeMainPcAction = useCallback(async (action: DesktopAction) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error('Ana PC köprüsü bağlı değil.');
    }
    return new Promise<'done' | 'deferred'>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        actionResolverRef.current = null;
        actionRejecterRef.current = null;
        reject(new Error('Masaüstü eylemi yanıt vermedi.'));
      }, 12000);

      actionResolverRef.current = (res) => {
        window.clearTimeout(timeout);
        actionResolverRef.current = null;
        actionRejecterRef.current = null;
        resolve(res);
      };
      actionRejecterRef.current = (err) => {
        window.clearTimeout(timeout);
        actionResolverRef.current = null;
        actionRejecterRef.current = null;
        reject(err);
      };

      ws.send(JSON.stringify({ type: 'execute', action }));
    });
  }, []);

  const connectMainPc = useCallback(() => {
    setConnectionError(null);
    const trimmedUrl = wsUrl.trim();
    const trimmedToken = pairingToken.trim();

    if (!isSafeLocalAgentUrl(trimmedUrl)) {
      setConnectionError(
        'Güvenlik için yalnızca yerel köprü adresi (ws://127.0.0.1:8765 veya ws://localhost:8765) kabul edilir.'
      );
      return;
    }
    if (trimmedToken.length < 4) {
      setConnectionError('Başlatıcı penceresinde yazan 12 haneli Eşleştirme Kodunu yapıştırın.');
      return;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    setConnecting(true);
    let opened = false;

    try {
      const ws = new WebSocket(trimmedUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        opened = true;
        ws.send(JSON.stringify({ type: 'auth', token: trimmedToken }));
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as {
            type?: string;
            error?: string;
            version?: string;
            remainingSec?: number;
            imageBase64?: string;
            aiImageBase64?: string;
            screenDiffPct?: number;
            width?: number;
            height?: number;
            cursorX?: number;
            cursorY?: number;
          };

          if (msg.type === 'auth_ok') {
            setConnecting(false);
            setMode('connected');
            setAgentVersion(msg.version || DESKTOP_AGENT_VERSION);
            setConnectionError(null);
            ws.send(JSON.stringify({ type: 'set_delay', seconds: resumeDelayRef.current }));
            appendLog({
              kind: 'info',
              title: 'Ana PC bağlandı',
              detail: `Köprü v${msg.version || DESKTOP_AGENT_VERSION} · Türkçe Q Win32 Unicode aktif`,
            });
            void captureMainPcScreen().catch(() => {});
            return;
          }

          if (msg.type === 'auth_error') {
            setConnecting(false);
            setConnectionError(msg.error || 'Eşleştirme kodu eşleşmedi.');
            ws.close();
            return;
          }

          if (msg.type === 'owner_override') {
            const rem = Math.max(0.2, Number(msg.remainingSec) || resumeDelayRef.current);
            const wasActive = ownerOverrideRef.current;
            ownerOverrideRef.current = true;
            setOwnerOverrideRemaining(rem);
            if (!wasActive) {
              appendLog({
                kind: 'owner',
                title: 'Kontrol sende',
                detail: `Fare/klavye hareketin algılandı (${resumeDelayRef.current} sn boyunca AI bekliyor).`,
              });
            }
            return;
          }

          if (msg.type === 'screenshot' && msg.imageBase64) {
            setScreenshotBase64(msg.imageBase64);
            const w = Number(msg.width) || 1920;
            const h = Number(msg.height) || 1080;
            setScreenSize({ width: w, height: h });
            const diffVal =
              typeof msg.screenDiffPct === 'number' ? msg.screenDiffPct : undefined;
            setLastScreenDiffPct(diffVal ?? null);
            captureResolverRef.current?.({
              imageBase64: msg.imageBase64,
              aiImageBase64: typeof msg.aiImageBase64 === 'string' ? msg.aiImageBase64 : undefined,
              screenDiffPct:
                typeof msg.screenDiffPct === 'number' ? msg.screenDiffPct : undefined,
              width: w,
              height: h,
              cursorX: typeof msg.cursorX === 'number' ? msg.cursorX : undefined,
              cursorY: typeof msg.cursorY === 'number' ? msg.cursorY : undefined,
            });
            return;
          }

          if (msg.type === 'action_done') {
            actionResolverRef.current?.('done');
            return;
          }

          if (msg.type === 'action_deferred') {
            ownerOverrideRef.current = true;
            setOwnerOverrideRemaining(
              Math.max(0.5, Number(msg.remainingSec) || resumeDelayRef.current)
            );
            actionResolverRef.current?.('deferred');
          }
        } catch {
          // Ignore malformed JSON frame
        }
      };

      ws.onerror = () => {
        setConnecting(false);
        setConnectionError(
          opened
            ? 'Ana PC köprüsü ile veri akışı kesildi.'
            : 'Ana PC köprüsüne ulaşılamadı. Önce terminalde helyume_pc_agent.py dosyasını çalıştırdığınızdan emin olun.'
        );
      };

      ws.onclose = () => {
        setConnecting(false);
        if (wsRef.current === ws) {
          wsRef.current = null;
          setMode('disconnected');
          setAgentVersion(null);
          runTokenRef.current += 1;
          setRunStatus((prev) => (prev === 'running' || prev === 'paused' ? 'idle' : prev));
        }
      };
    } catch {
      setConnecting(false);
      setConnectionError('WebSocket bağlantısı başlatılamadı.');
    }
  }, [appendLog, captureMainPcScreen, pairingToken, wsUrl]);

  const stopMission = useCallback(() => {
    runTokenRef.current += 1;
    pausedRef.current = false;
    setLastPointer(null);
    setRunStatus((prev) => (prev === 'done' ? 'done' : 'idle'));
  }, []);

  const waitIfPausedOrOwner = useCallback(async (token: number): Promise<boolean> => {
    while (runTokenRef.current === token) {
      if (!pausedRef.current && !ownerOverrideRef.current) {
        return true;
      }
      await sleep(160);
    }
    return false;
  }, []);

  const sendAgentStatus = useCallback(
    (text: string, state: 'idle' | 'working' | 'paused' | 'done' | 'error' = 'working') => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'status', text, state }));
        } catch {
          // Ignore send status error
        }
      }
    },
    []
  );

  const speakPhraseOnPc = useCallback(
    async (
      phrase: string,
      statusState: 'idle' | 'working' | 'paused' | 'done' | 'error' = 'done'
    ) => {
      sendAgentStatus(phrase, statusState);

      let audioBase64 = '';
      try {
        const resp = await fetch('/api/pc-control/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: phrase }),
        });
        const raw = await resp.text();
        if (resp.ok && raw) {
          const parsed = JSON.parse(raw) as { audioBase64?: string | null };
          if (parsed.audioBase64) audioBase64 = parsed.audioBase64;
        }
      } catch {
        // Ignore TTS fetch error and fall back to local speech
      }

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'speak', text: phrase, audioBase64 }));
          return;
        } catch {
          // Fallback to browser audio below
        }
      }

      if (audioBase64) {
        try {
          const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
          await audio.play();
          return;
        } catch {
          // Fallback to speechSynthesis
        }
      }

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          const utter = new SpeechSynthesisUtterance(phrase);
          utter.lang = 'tr-TR';
          utter.rate = 1;
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utter);
        } catch {
          // Ignore speechSynthesis errors
        }
      }
    },
    [sendAgentStatus]
  );

  const announceDoneVoice = useCallback(async () => {
    await speakPhraseOnPc('Bitti Efendim!', 'done');
  }, [speakPhraseOnPc]);

  const testVoiceFeedback = useCallback(async () => {
    if (testingVoice) return;
    setTestingVoice(true);
    try {
      await speakPhraseOnPc('Hazırım Efendim!', 'idle');
      appendLog({
        kind: 'info',
        title: 'Sesli yanıt test edildi',
        detail: 'Masaüstü köprüsüne "Hazırım Efendim!" ses komutu gönderildi.',
      });
    } finally {
      window.setTimeout(() => setTestingVoice(false), 1200);
    }
  }, [appendLog, speakPhraseOnPc, testingVoice]);

  const startMission = useCallback(
    async (overrideInstruction?: string) => {
      const instruction = (overrideInstruction ?? commandInput).trim();
      if (instruction.length < 2) {
        setConnectionError('Lütfen ana bilgisayarınızda yapılmasını istediğiniz görevi yazın.');
        return;
      }
      if (mode !== 'connected' || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setConnectionError('Önce Ana PC köprüsüne bağlanın.');
        return;
      }

      if (overrideInstruction) setCommandInput(overrideInstruction);
      setConnectionError(null);
      setRunStatus('running');
      pausedRef.current = false;
      setStepCount(0);
      setUnderstoodGoal(null);
      setScratchpadNote(null);
      setLogs([]);
      setMobilePane('screen');

      const token = ++runTokenRef.current;
      const history: string[] = [];
      let scratchpad = '';
      let executedActionsCount = 0;
      let verifyNextTurn = false;
      let lastActionSig = '';
      let repeatCount = 0;

      appendLog({
        kind: 'info',
        title: 'Görev başlatıldı',
        detail: instruction,
      });
      sendAgentStatus('Ekran inceleniyor...', 'working');

      try {
        for (let turn = 1; turn <= DEFAULT_STEP_LIMIT; turn += 1) {
          const canContinue = await waitIfPausedOrOwner(token);
          if (!canContinue || runTokenRef.current !== token) return;

          setStepCount(turn);
          const shot = await captureMainPcScreen();
          if (runTokenRef.current !== token) return;

          const stuckHint =
            repeatCount >= 2
              ? `Son ${repeatCount + 1} hamle benzer noktada tekrarlandı. Fare ile ekrandaki farklı bir simge/butona tıkla veya sayfayı kaydır.`
              : undefined;

          type StepResponsePayload = {
            actions?: DesktopAction[];
            action?: DesktopAction;
            understoodGoal?: string;
            observation?: string;
            thought?: string;
            scratchpad?: string;
            needsVerificationPass?: boolean;
            engine?: string;
            latencyMs?: number;
            error?: string;
          };

          let data: StepResponsePayload | null = null;
          let lastStepErr = 'Sunucu yanıtı alınamadı.';

          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (runTokenRef.current !== token) return;
            try {
              const resp = await fetch('/api/pc-control/step', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  instruction,
                  screenshotBase64: shot.imageBase64,
                  aiScreenshotBase64: shot.aiImageBase64 || shot.imageBase64,
                  screenWidth: shot.width,
                  screenHeight: shot.height,
                  cursorX: shot.cursorX,
                  cursorY: shot.cursorY,
                  screenDiffPct: shot.screenDiffPct,
                  executedSteps: executedActionsCount,
                  verifyCompletion: verifyNextTurn,
                  stuckHint,
                  scratchpad,
                  history: history.slice(-18),
                  engineMode: engineModeRef.current,
                }),
              });

              const rawBody = await resp.text();
              let parsedBody: StepResponsePayload | null = null;
              try {
                parsedBody = JSON.parse(rawBody) as StepResponsePayload;
              } catch {
                parsedBody = null;
              }

              if (resp.ok && parsedBody) {
                data = parsedBody;
                break;
              }

              lastStepErr =
                parsedBody?.error ||
                (resp.status >= 500
                  ? 'Sunucu yanıtı gecikti, yeniden deneniyor.'
                  : `Sunucu hatası (${resp.status})`);
            } catch (fetchErr) {
              lastStepErr =
                fetchErr instanceof Error ? fetchErr.message : 'Ağ bağlantısı kesildi.';
            }

            if (attempt < 2) {
              sendAgentStatus('Bağlantı yenileniyor...', 'working');
              await sleep(1100);
            }
          }

          if (runTokenRef.current !== token) return;
          if (!data) {
            throw new Error(lastStepErr);
          }

          if (data.understoodGoal) setUnderstoodGoal(data.understoodGoal);
          if (typeof data.scratchpad === 'string' && data.scratchpad.trim()) {
            scratchpad = data.scratchpad.trim();
            setScratchpadNote(scratchpad);
          }

          if (data.observation || data.thought) {
            appendLog({
              kind: 'thought',
              title: data.observation || 'Ekran incelendi',
              detail: data.thought,
              meta: `${data.engine ?? 'gemini'} · ${data.latencyMs ?? 0} ms`,
            });
            if (data.thought) {
              sendAgentStatus(data.thought, 'working');
            }
          }

          if (data.needsVerificationPass) {
            verifyNextTurn = true;
            sendAgentStatus('Son kontrol yapılıyor...', 'working');
            appendLog({
              kind: 'verify',
              title: 'Tamamlanma doğrulanıyor',
              detail: 'İş bitmiş görünüyor — yeni ekran karesiyle son kontrol yapılıyor.',
            });
            await sleep(650);
            continue;
          }

          const rawActions = Array.isArray(data.actions)
            ? data.actions
            : data.action
              ? [data.action]
              : [];
          const actions = sanitizeDesktopActions(rawActions, {
            allowDone: verifyNextTurn && executedActionsCount > 0,
            maxSteps: 2,
          });

          // Confirmed final completion ONLY after fresh-screen verifyNextTurn pass
          if (actions.length === 1 && actions[0].type === 'done' && verifyNextTurn) {
            setLastPointer(null);
            setRunStatus('done');
            appendLog({
              kind: 'done',
              title: 'Bitti Efendim!',
              detail: actions[0].evidence || actions[0].reason,
            });
            void announceDoneVoice();
            return;
          }

          // Reset verification flag if agent returned continuation actions
          verifyNextTurn = false;

          for (const action of actions) {
            const ready = await waitIfPausedOrOwner(token);
            if (!ready || runTokenRef.current !== token) return;

            if (typeof action.x === 'number' && typeof action.y === 'number') {
              setLastPointer({ x: action.x, y: action.y, label: action.reason });
            }

            const sig = `${action.type}:${action.x ?? ''}:${action.y ?? ''}:${action.text ?? ''}:${action.replace ? 'R' : ''}:${action.key ?? ''}:${action.dy ?? ''}`;
            if (sig === lastActionSig && action.type !== 'wait') {
              repeatCount += 1;
            } else {
              lastActionSig = sig;
              repeatCount = 0;
            }

            sendAgentStatus(action.reason || 'İşlem uygulanıyor...', 'working');
            const execResult = await executeMainPcAction(action);
            if (runTokenRef.current !== token) return;

            if (execResult === 'deferred') {
              appendLog({
                kind: 'owner',
                title: 'Hamle ertelendi (kullanıcı aktif)',
                detail: 'Kontrol sana bırakıldı; boşta kalınca taze ekranla devam edecek.',
              });
              break;
            }

            executedActionsCount += 1;
            const coordTag =
              typeof action.x === 'number' && typeof action.y === 'number'
                ? `@(${action.x},${action.y})`
                : '';
            const textTag = action.text
              ? `(${action.replace ? 'sil+' : ''}"${action.text.replace(/\s+/g, ' ').slice(0, 160)}")`
              : action.key
                ? `(${action.key})`
                : '';
            const summary = `${action.type}${coordTag}${textTag} — ${action.reason}`;
            history.push(summary);
            appendLog({
              kind: 'action',
              title: action.reason,
              detail: action.type,
            });

            if (action.type !== 'wait') {
              await sleep(220);
            }
          }
        }

        if (runTokenRef.current === token) {
          setLastPointer(null);
          setRunStatus('paused');
          pausedRef.current = true;
          sendAgentStatus('Duraklatıldı — Devam Et bekleniyor', 'paused');
          appendLog({
            kind: 'verify',
            title: 'Uzun süreli görev duraklatıldı',
            detail: 'Devam etmek için "Devam Et" butonuna basabilirsin.',
          });
        }
      } catch (err) {
        if (runTokenRef.current !== token) return;
        const msg = err instanceof Error ? err.message : 'Görev sırasında hata oluştu.';
        setRunStatus('error');
        setLastPointer(null);
        sendAgentStatus('Hata oluştu', 'error');
        appendLog({
          kind: 'error',
          title: 'Görev durduruldu',
          detail: msg,
        });
      }
    },
    [
      announceDoneVoice,
      appendLog,
      captureMainPcScreen,
      commandInput,
      executeMainPcAction,
      mode,
      sendAgentStatus,
      waitIfPausedOrOwner,
    ]
  );

  const handleDownloadPy = () => {
    downloadTextFile(
      'helyume_pc_agent.py',
      generateDesktopAgentPythonScript(resumeDelaySec)
    );
  };

  const handleCopyInstallCmd = async () => {
    try {
      await navigator.clipboard.writeText(INSTALL_CMD);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyRunCmd = async () => {
    try {
      await navigator.clipboard.writeText(RUN_CMD);
      setCopiedRun(true);
      window.setTimeout(() => setCopiedRun(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyPythonCode = async () => {
    try {
      await navigator.clipboard.writeText(generateDesktopAgentPythonScript(resumeDelaySec));
      setCopiedPy(true);
      window.setTimeout(() => setCopiedPy(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const isRunning = runStatus === 'running';

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#111214] text-[#EAECEF]">
      {/* Header Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#16171A] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              disconnectBridge();
              onBackToChat();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#18191D] px-3 py-1.5 text-xs font-medium text-[#EAECEF] whitespace-nowrap shrink-0 transition-colors hover:bg-[#22242A] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Sohbete Dön</span>
          </button>

          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-sm font-semibold tracking-tight text-white whitespace-nowrap">
              Ana PC Kontrolü
            </h1>
            <span className="hidden text-xs text-[#868A94] sm:inline" aria-hidden="true">
              ·
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                mode === 'connected' ? 'text-emerald-400' : 'text-[#868A94]'
              }`}
            >
              {mode === 'connected' ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Bağlı (v{agentVersion})</span>
                </>
              ) : (
                <span>Bağlı Değil</span>
              )}
            </span>
          </div>
        </div>

        {/* Engine, Owner Yield, Step Budget */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#18191D] p-0.5">
            <button
              type="button"
              onClick={() => setEngineMode('smart')}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                engineMode === 'smart'
                  ? 'bg-[#A8C7FA] text-[#111214]'
                  : 'text-[#B8BCC4] hover:text-white'
              }`}
            >
              Derin · Hydrogen
            </button>
            <button
              type="button"
              onClick={() => setEngineMode('fast')}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                engineMode === 'fast'
                  ? 'bg-[#A8C7FA] text-[#111214]'
                  : 'text-[#B8BCC4] hover:text-white'
              }`}
            >
              Hızlı · Helium
            </button>
          </div>

          <div className="hidden items-center gap-1 rounded-xl border border-white/[0.08] bg-[#18191D] px-2.5 py-1 text-xs text-[#B8BCC4] md:inline-flex">
            <Hand className="h-3.5 w-3.5 text-[#A8C7FA]" />
            <span className="whitespace-nowrap">Bırakma:</span>
            {DELAY_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setResumeDelaySec(sec)}
                className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition-colors cursor-pointer ${
                  resumeDelaySec === sec
                    ? 'bg-[#A8C7FA]/20 text-[#A8C7FA]'
                    : 'text-[#868A94] hover:text-white'
                }`}
              >
                {sec === 0 ? 'Kesintisiz' : `${sec}s`}
              </button>
            ))}
          </div>

          {mode === 'connected' && (
            <button
              type="button"
              onClick={disconnectBridge}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-200 whitespace-nowrap shrink-0 hover:bg-red-500/20 cursor-pointer"
            >
              <Unplug className="h-3.5 w-3.5" />
              <span>Kes</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Tab Switcher */}
      <div className="border-b border-white/[0.08] bg-[#16171A] px-3 py-1.5 lg:hidden">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#18191D] p-0.5">
          <button
            type="button"
            onClick={() => setMobilePane('screen')}
            className={`rounded-lg py-1.5 text-xs font-medium cursor-pointer ${
              mobilePane === 'screen' ? 'bg-[#A8C7FA] text-[#111214]' : 'text-[#B8BCC4]'
            }`}
          >
            Ana PC Ekranı
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('console')}
            className={`rounded-lg py-1.5 text-xs font-medium cursor-pointer ${
              mobilePane === 'console' ? 'bg-[#A8C7FA] text-[#111214]' : 'text-[#B8BCC4]'
            }`}
          >
            Görev & Canlı Akış
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* LEFT STAGE: Live Main PC Desktop OR Focused 1-Click Setup */}
        <section
          className={`${
            mobilePane === 'screen' ? 'flex' : 'hidden lg:flex'
          } min-h-0 flex-col bg-[#111214] p-4`}
        >
          {mode === 'disconnected' ? (
            <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col overflow-y-auto py-4">
              {/* Primary Connection Surface */}
              <div className="my-auto rounded-2xl border border-white/[0.1] bg-[#18191D] p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-white">
                      Ana Bilgisayarına Bağlan
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-[#9AA0A6]">
                      Tarayıcılar güvenlik gereği doğrudan Windows fare ve klavyesine erişemez.
                      Yerel Python köprüsünü çalıştır, oluşan 12 haneli kodu aşağıya yapıştır.
                    </p>
                  </div>
                  <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#A8C7FA]/12 text-[#A8C7FA] sm:flex">
                    <Monitor className="h-5 w-5" />
                  </div>
                </div>

                {/* Step 1: Manual Python Bridge */}
                <div className="mt-5 border-t border-white/[0.08] pt-5">
                  <div className="text-xs font-medium text-[#C4C7C5]">
                    1. Yerel Python Köprüsünü Kur ve Çalıştır
                  </div>

                  <div className="mt-3 space-y-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#131314] px-3 py-2 font-mono text-xs text-[#C4C7C5]">
                        <span className="truncate">{INSTALL_CMD}</span>
                        <button
                          type="button"
                          onClick={handleCopyInstallCmd}
                          className="inline-flex shrink-0 items-center gap-1 rounded bg-white/[0.08] px-2 py-1 text-[11px] text-white hover:bg-white/[0.14]"
                        >
                          {copiedCmd ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedCmd ? 'Kopyalandı' : 'Pip Kopyala'}</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-[#8E918F]">
                        Hata verirse{' '}
                        <span className="font-mono text-[#C4C7C5]">
                          py -m pip install websockets pyautogui pynput mss pillow
                        </span>{' '}
                        komutunu kullan.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadPy}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#A8C7FA] px-4 py-2 text-xs font-semibold text-[#131314] transition-opacity hover:opacity-90"
                      >
                        <Download className="h-4 w-4" />
                        <span>helyume_pc_agent.py İndir</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyPythonCode}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131314] px-3.5 py-2 text-xs font-medium text-[#C4C7C5] hover:text-white"
                      >
                        {copiedPy ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <FileCode2 className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedPy ? 'Python Kodu Kopyalandı' : 'Python Kodunu Kopyala'}</span>
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#131314] px-3 py-2 font-mono text-xs text-[#C4C7C5]">
                        <span className="truncate">{RUN_CMD}</span>
                        <button
                          type="button"
                          onClick={handleCopyRunCmd}
                          className="inline-flex shrink-0 items-center gap-1 rounded bg-white/[0.08] px-2 py-1 text-[11px] text-white hover:bg-white/[0.14]"
                        >
                          {copiedRun ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedRun ? 'Kopyalandı' : 'Komutu Kopyala'}</span>
                        </button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-[#8E918F]">
                        <strong className="font-medium text-[#C4C7C5]">Win + R</strong> →{' '}
                        <span className="font-mono text-[#C4C7C5]">cmd</span> yazıp yukarıdaki
                        komutu yapıştır (veya <strong className="font-medium text-[#C4C7C5]">İndirilenler</strong>{' '}
                        klasörünü açıp adres çubuğuna <span className="font-mono text-[#C4C7C5]">cmd</span>{' '}
                        yazdıktan sonra <span className="font-mono text-[#C4C7C5]">python helyume_pc_agent.py</span>{' '}
                        çalıştır).
                      </p>
                    </div>
                  </div>
                </div>

                {/* Step 2: Connect Form */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    connectMainPc();
                  }}
                  className="mt-5 border-t border-white/[0.08] pt-5"
                >
                  <div className="text-xs font-medium text-[#C4C7C5]">
                    2. Ekranda Çıkan Kodu Yapıştır ve Bağlan
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                    <div>
                      <label
                        htmlFor="pc-ws-url"
                        className="mb-1 block text-[11px] text-[#9AA0A6]"
                      >
                        Yerel Köprü Adresi
                      </label>
                      <input
                        id="pc-ws-url"
                        type="text"
                        value={wsUrl}
                        onChange={(e) => setWsUrl(e.target.value)}
                        className="w-full rounded-lg border border-white/[0.12] bg-[#131314] px-3 py-2 font-mono text-xs text-white focus:border-[#A8C7FA] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="pc-pairing-token"
                        className="mb-1 block text-[11px] text-[#9AA0A6]"
                      >
                        Eşleştirme Kodu
                      </label>
                      <input
                        id="pc-pairing-token"
                        type="text"
                        value={pairingToken}
                        onChange={(e) => setPairingToken(e.target.value)}
                        placeholder="Örn. a3f9c2810b4e"
                        className="w-full rounded-lg border border-white/[0.12] bg-[#131314] px-3 py-2 font-mono text-xs text-white placeholder-[#686C70] focus:border-[#A8C7FA] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="submit"
                        disabled={connecting}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#E3E3E3] px-4 py-2 text-xs font-semibold text-[#131314] transition-opacity hover:opacity-90 disabled:opacity-50 sm:w-auto"
                      >
                        {connecting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        )}
                        <span>{connecting ? 'Bağlanıyor...' : "Ana PC'ye Bağlan"}</span>
                      </button>
                    </div>
                  </div>

                  {connectionError && (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                      <span>{connectionError}</span>
                    </div>
                  )}
                </form>
              </div>
            </div>
          ) : (
            /* CONNECTED LIVE MAIN PC VIEWPORT */
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0B0C0E]">
              {/* Clean Telemetry Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#16171A] px-3.5 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-[#B8BCC4]">
                  <span className="font-medium text-white">Canlı Masaüstü</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#868A94]">
                    {screenSize.width}×{screenSize.height}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#868A94]">
                    Hamle {stepCount}
                  </span>
                  {lastScreenDiffPct !== null ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#868A94]">
                        Değişim %{lastScreenDiffPct.toFixed(1)}
                      </span>
                    </>
                  ) : null}
                  <span aria-hidden="true">·</span>
                  <span className="text-[#868A94]">Türkçe Q</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void testVoiceFeedback()}
                    disabled={testingVoice}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#18191D] px-2.5 py-1 text-[11px] font-medium text-[#EAECEF] hover:bg-[#22242A] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Volume2 className="h-3 w-3 text-[#A8C7FA]" />
                    <span>{testingVoice ? 'Seslendiriliyor...' : 'Sesi Test Et'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void captureMainPcScreen().catch(() => {})}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#18191D] px-2.5 py-1 text-[11px] font-medium text-[#EAECEF] hover:bg-[#22242A] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Ekranı Yenile</span>
                  </button>
                </div>
              </div>

              {/* Screen Surface */}
              <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
                {ownerOverrideRemaining > 0 && (
                  <div className="absolute inset-x-4 top-4 z-30 flex items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-[#231E12]/95 px-4 py-2.5 text-xs text-amber-100 shadow-lg backdrop-blur">
                    <div className="flex items-center gap-2">
                      <Hand className="h-4 w-4 text-amber-300" />
                      <span>
                        Fare/klavye hareketin algılandı — kontrol sende (
                        <span className="font-mono tabular-nums">
                          {ownerOverrideRemaining.toFixed(1)}s
                        </span>
                        )
                      </span>
                    </div>
                  </div>
                )}

                {screenshotBase64 ? (
                  <div className="relative max-h-full max-w-full overflow-hidden rounded-lg border border-white/[0.08]">
                    <img
                      src={`data:image/jpeg;base64,${screenshotBase64}`}
                      alt="Ana bilgisayar canlı ekran görüntüsü"
                      className="block max-h-[72vh] w-auto object-contain"
                    />
                    {lastPointer && isRunning && (
                      <div
                        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-300"
                        style={{
                          left: `${lastPointer.x / 10}%`,
                          top: `${lastPointer.y / 10}%`,
                        }}
                      >
                        <div className="relative flex items-center justify-center">
                          <span className="h-6 w-6 rounded-full border-2 border-[#A8C7FA] bg-[#A8C7FA]/25 shadow-lg" />
                          <span className="absolute left-7 whitespace-nowrap rounded bg-[#131314]/95 px-2 py-0.5 text-[11px] font-medium text-[#A8C7FA]">
                            {lastPointer.label}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 text-xs text-[#9AA0A6]">
                    <Loader2 className="h-5 w-5 animate-spin text-[#A8C7FA]" />
                    <span>Ana bilgisayar ekran görüntüsü alınıyor...</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT CONSOLE: Understood Goal, Checklist, Log Stream, Command Input */}
        <aside
          className={`${
            mobilePane === 'console' ? 'flex' : 'hidden lg:flex'
          } min-h-0 flex-col border-l border-white/[0.08] bg-[#16171A]`}
        >
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {/* Active Autonomous Goal */}
            {understoodGoal ? (
              <div className="rounded-xl border border-white/[0.1] bg-[#18191D] p-3.5">
                <div className="flex items-center justify-between gap-2 text-xs text-[#A8C7FA]">
                  <span className="font-semibold">Aktif Görev</span>
                  <span className="font-mono tabular-nums text-[#868A94]">
                    Hamle {stepCount}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-white">{understoodGoal}</p>
                {scratchpadNote && (
                  <p className="mt-2 border-t border-white/[0.08] pt-2 text-[11px] leading-relaxed text-[#B8BCC4]">
                    {scratchpadNote}
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-white/[0.08] bg-[#18191D] p-3.5">
                <p className="text-xs font-semibold text-white">Hazır Komutlar</p>
                <p className="mt-1 text-xs leading-relaxed text-[#868A94]">
                  Yapay zeka nasıl yapacağını kendi belirler, fareyi gerçekçi biçimde ilerleterek
                  işi tamamlar ve bitince sesli olarak &ldquo;Bitti Efendim!&rdquo; der.
                </p>
                <div className="mt-3 space-y-1.5">
                  {QUICK_COMMANDS.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => {
                        setCommandInput(cmd);
                        if (mode === 'connected') {
                          void startMission(cmd);
                        }
                      }}
                      className="block w-full rounded-xl border border-white/[0.08] bg-[#111214] px-3 py-2 text-left text-xs text-[#B8BCC4] transition-colors hover:border-[#A8C7FA]/40 hover:bg-[#22242A]/50 hover:text-white cursor-pointer"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Action Log Stream */}
            {logs.length > 0 && (
              <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#18191D]">
                {logs.map((entry) => (
                  <div key={entry.id} className="px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-medium ${
                          entry.kind === 'error'
                            ? 'text-red-300'
                            : entry.kind === 'done'
                              ? 'text-emerald-300'
                              : entry.kind === 'owner'
                                ? 'text-amber-200'
                                : entry.kind === 'verify'
                                  ? 'text-[#A8C7FA]'
                                  : 'text-white'
                        }`}
                      >
                        {entry.title}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#868A94]">
                        {entry.time}
                      </span>
                    </div>
                    {entry.detail && (
                      <p className="mt-1 leading-relaxed text-[#B8BCC4]">{entry.detail}</p>
                    )}
                    {entry.meta && (
                      <div className="mt-1 font-mono text-[10px] tabular-nums text-[#868A94]">
                        {entry.meta}
                      </div>
                    )}
                  </div>
                ))}
                <div ref={logsEndRef} />
              </div>
            )}
          </div>

          {/* Bottom Command Composer */}
          <div className="border-t border-white/[0.08] bg-[#16171A] p-3.5">
            <label htmlFor="pc-command-input" className="sr-only">
              Ana PC komutu
            </label>
            <textarea
              id="pc-command-input"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (mode === 'connected' && !isRunning) {
                    void startMission();
                  }
                }
              }}
              rows={3}
              placeholder={
                mode === 'connected'
                  ? 'Ana PC’de ne yapılmasını istiyorsun? Yaz ve Başlat’a bas...'
                  : 'Önce soldan Ana PC köprüsüne bağlanın...'
              }
              className="w-full resize-none rounded-xl border border-white/[0.12] bg-[#18191D] px-3 py-2.5 text-sm text-white placeholder-[#868A94] focus:border-[#A8C7FA] focus:outline-none"
            />

            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {isRunning && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        pausedRef.current = true;
                        setRunStatus('paused');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/[0.12] bg-[#18191D] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#22242A] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      <span>Duraklat</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopMission}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Square className="h-3.5 w-3.5" />
                      <span>Durdur</span>
                    </button>
                  </>
                )}

                {runStatus === 'paused' && (
                  <button
                    type="button"
                    onClick={() => {
                      pausedRef.current = false;
                      setRunStatus('running');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Devam Et</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={mode !== 'connected' || isRunning || commandInput.trim().length < 2}
                onClick={() => void startMission()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#A8C7FA] px-4 py-2 text-xs font-semibold text-[#111214] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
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
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
