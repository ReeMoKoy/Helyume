import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Hand,
  Keyboard,
  Monitor,
  MonitorUp,
  MousePointerClick,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Unplug,
  Zap,
  AlertTriangle,
  History,
  X,
} from 'lucide-react';
import {
  DEFAULT_AGENT_WS_URL,
  DEFAULT_OWNER_RESUME_DELAY_SEC,
  DEFAULT_STEP_LIMIT,
  DESKTOP_AGENT_VERSION,
  STEP_LIMIT_OPTIONS,
  type DesktopAction,
  type DesktopAgentLogEntry,
  type PcControlMode,
  type PcEngineMode,
  generateDesktopAgentPythonScript,
  isSafeLocalAgentUrl,
  sanitizeDesktopActions,
} from '../lib/pcControl';

const INSTALL_CMD = 'py -m pip install websockets pyautogui pynput mss pillow';
const DELAY_OPTIONS = [1.5, 2.5, 4] as const;

const QUICK_COMMANDS = [
  'Tarayıcıda yeni sekme aç ve youtube.com adresine git',
  'Ekranın ortasındaki arama kutusunu bul ve tıkla',
  'Masaüstündeki en güncel klasörü aç',
] as const;

interface RemotePcControlViewProps {
  onBackToChat: () => void;
}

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

export function RemotePcControlView({ onBackToChat }: RemotePcControlViewProps) {
  const [wsUrl, setWsUrl] = useState(DEFAULT_AGENT_WS_URL);
  const [pairingToken, setPairingToken] = useState('');
  const [resumeDelaySec, setResumeDelaySec] = useState<number>(DEFAULT_OWNER_RESUME_DELAY_SEC);
  const [engineMode, setEngineMode] = useState<PcEngineMode>('smart');
  const [stepLimit, setStepLimit] = useState<number>(DEFAULT_STEP_LIMIT);
  const [mode, setMode] = useState<PcControlMode>('disconnected');
  const [agentConnected, setAgentConnected] = useState(false);
  const [agentVersion, setAgentVersion] = useState<string | null>(null);
  const [screenShareActive, setScreenShareActive] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [copiedInstall, setCopiedInstall] = useState(false);

  const [screenshotBase64, setScreenshotBase64] = useState<string | null>(null);
  const [screenSize, setScreenSize] = useState<{ width: number; height: number }>({
    width: 1920,
    height: 1080,
  });
  const [lastPointer, setLastPointer] = useState<{ x: number; y: number; label: string } | null>(
    null
  );
  const [ownerOverrideRemaining, setOwnerOverrideRemaining] = useState(0);
  const [commandInput, setCommandInput] = useState('');
  const [stepCount, setStepCount] = useState(0);
  const [logs, setLogs] = useState<DesktopAgentLogEntry[]>([]);
  const [showMobileHistory, setShowMobileHistory] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const runTokenRef = useRef(0);
  const ownerOverrideRef = useRef(false);
  const pausedRef = useRef(false);
  const resumeDelayRef = useRef(resumeDelaySec);
  const engineModeRef = useRef(engineMode);
  const stepLimitRef = useRef(stepLimit);
  const screenSizeRef = useRef(screenSize);
  const historyRef = useRef<string[]>([]);
  const captureResolverRef = useRef<((frame: {
    imageBase64: string;
    width: number;
    height: number;
    cursorX?: number;
    cursorY?: number;
  }) => void) | null>(null);
  const captureRejecterRef = useRef<((err: Error) => void) | null>(null);
  const actionResolverRef = useRef<((status: 'done' | 'deferred') => void) | null>(null);

  useEffect(() => {
    resumeDelayRef.current = resumeDelaySec;
  }, [resumeDelaySec]);

  useEffect(() => {
    engineModeRef.current = engineMode;
  }, [engineMode]);

  useEffect(() => {
    stepLimitRef.current = stepLimit;
  }, [stepLimit]);

  useEffect(() => {
    screenSizeRef.current = screenSize;
  }, [screenSize]);

  const appendLog = useCallback(
    (kind: DesktopAgentLogEntry['kind'], text: string, meta?: string) => {
      setLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          time: nowTimeLabel(),
          kind,
          text,
          meta,
        },
        ...prev.slice(0, 59),
      ]);
    },
    []
  );

  const stopScreenShare = useCallback(() => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScreenShareActive(false);
  }, []);

  const abortPendingWaiters = useCallback((reason: string) => {
    if (captureRejecterRef.current) {
      captureRejecterRef.current(new Error(reason));
      captureResolverRef.current = null;
      captureRejecterRef.current = null;
    }
    if (actionResolverRef.current) {
      actionResolverRef.current('deferred');
      actionResolverRef.current = null;
    }
  }, []);

  const disconnectAll = useCallback(
    (logMessage?: string) => {
      runTokenRef.current += 1;
      pausedRef.current = false;
      ownerOverrideRef.current = false;
      setOwnerOverrideRemaining(0);
      abortPendingWaiters('Bağlantı kapatıldı.');

      if (wsRef.current) {
        try {
          wsRef.current.onclose = null;
          wsRef.current.close();
        } catch {
          // ignore close errors
        }
        wsRef.current = null;
      }
      stopScreenShare();
      setAgentConnected(false);
      setScreenshotBase64(null);
      setLastPointer(null);
      setStepCount(0);
      setMode('disconnected');
      if (logMessage) appendLog('info', logMessage);
    },
    [abortPendingWaiters, appendLog, stopScreenShare]
  );

  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) {
          track.stop();
        }
      }
    };
  }, []);

  const handleDownloadAgent = () => {
    const content = generateDesktopAgentPythonScript(resumeDelaySec);
    const blob = new Blob([content], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rj_helyume_desktop_agent.py';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    appendLog('info', 'rj_helyume_desktop_agent.py indirildi.');
  };

  const handleCopyInstall = async () => {
    try {
      await navigator.clipboard.writeText(INSTALL_CMD);
      setCopiedInstall(true);
      window.setTimeout(() => setCopiedInstall(false), 1800);
    } catch {
      setCopiedInstall(false);
    }
  };

  const handleDelayChange = (seconds: number) => {
    setResumeDelaySec(seconds);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'set_delay', seconds }));
      appendLog('info', `Fare bırakma süresi ${seconds} sn olarak güncellendi.`);
    }
  };

  const requestCapture = useCallback((): Promise<{
    imageBase64: string;
    width: number;
    height: number;
    cursorX?: number;
    cursorY?: number;
  }> => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Yerel ajan bağlı değil.'));
    }
    return new Promise((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        if (captureRejecterRef.current) {
          captureResolverRef.current = null;
          captureRejecterRef.current = null;
          reject(new Error('Ekran görüntüsü alınırken zaman aşımı oluştu.'));
        }
      }, 10000);

      captureResolverRef.current = (frame) => {
        window.clearTimeout(timeoutId);
        captureResolverRef.current = null;
        captureRejecterRef.current = null;
        resolve(frame);
      };
      captureRejecterRef.current = (err) => {
        window.clearTimeout(timeoutId);
        captureResolverRef.current = null;
        captureRejecterRef.current = null;
        reject(err);
      };

      ws.send(JSON.stringify({ type: 'capture' }));
    });
  }, []);

  const sendOsAction = useCallback((action: DesktopAction): Promise<'done' | 'deferred'> => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Yerel ajan bağlantısı koptu.'));
    }
    return new Promise((resolve) => {
      const timeoutId = window.setTimeout(() => {
        if (actionResolverRef.current) {
          actionResolverRef.current = null;
          resolve('done');
        }
      }, 12000);

      actionResolverRef.current = (status) => {
        window.clearTimeout(timeoutId);
        actionResolverRef.current = null;
        resolve(status);
      };

      ws.send(JSON.stringify({ type: 'action', action }));
    });
  }, []);

  const handleManualRefreshCapture = async () => {
    if (!agentConnected) return;
    try {
      const frame = await requestCapture();
      setScreenshotBase64(frame.imageBase64);
      setScreenSize({ width: frame.width, height: frame.height });
    } catch (err) {
      appendLog('error', (err as Error).message || 'Ekran görüntüsü alınamadı.');
    }
  };

  const handleConnectAgent = () => {
    setConnectionError(null);
    const trimmedUrl = wsUrl.trim();
    const trimmedToken = pairingToken.trim();

    if (!isSafeLocalAgentUrl(trimmedUrl)) {
      setConnectionError(
        'Güvenlik gereği yalnızca yerel adreslere (ws://127.0.0.1:8765 veya ws://localhost:8765) bağlanılabilir.'
      );
      return;
    }
    if (!trimmedToken) {
      setConnectionError(
        'Lütfen terminalde ajanın ürettiği eşleştirme kodunu girin.'
      );
      return;
    }

    disconnectAll();
    setMode('connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(trimmedUrl);
    } catch {
      setMode('disconnected');
      setConnectionError('WebSocket bağlantısı başlatılamadı. Adresi kontrol edin.');
      return;
    }

    wsRef.current = ws;
    let authenticated = false;

    const isEmbeddedFrame = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    const connectTimer = window.setTimeout(() => {
      if (!authenticated) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        setMode('disconnected');
        setConnectionError(
          isEmbeddedFrame
            ? 'Önizleme çerçevesi yerel bilgisayara bağlantıyı engelliyor olabilir. Aşağıdaki "Yeni Sekmede Aç" bağlantısından RJ-Helyume\'yi kendi sekmesinde açıp tekrar dene.'
            : 'Yerel ajana ulaşılamadı. Siyah pencerede "py Downloads\\rj_helyume_desktop_agent.py" çalıştığından ve eşleştirme kodunun doğru olduğundan emin ol.'
        );
      }
    }, 6000);

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token: trimmedToken }));
    };

    ws.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      const mtype = String(msg.type || '');

      if (mtype === 'ready') {
        window.clearTimeout(connectTimer);
        authenticated = true;
        const w = Number(msg.width) || 1920;
        const h = Number(msg.height) || 1080;
        const ver = typeof msg.version === 'string' ? msg.version : '1.0';
        setAgentVersion(ver);
        setScreenSize({ width: w, height: h });
        setAgentConnected(true);
        setMode('ready');
        setConnectionError(null);
        appendLog(
          'info',
          ver === DESKTOP_AGENT_VERSION
            ? `Ana PC bağlandı (${w}×${h}) · Türkçe Q aktif.`
            : `Ana PC bağlandı (${w}×${h}) · Daha hızlı Türkçe Q için v${DESKTOP_AGENT_VERSION} ajanını indirmeni öneririz.`,
          `v${ver}`
        );
        ws.send(JSON.stringify({ type: 'set_delay', seconds: resumeDelayRef.current }));
        ws.send(JSON.stringify({ type: 'capture' }));
      } else if (mtype === 'screenshot') {
        const imageBase64 = typeof msg.imageBase64 === 'string' ? msg.imageBase64 : '';
        const width = Number(msg.width) || screenSizeRef.current.width;
        const height = Number(msg.height) || screenSizeRef.current.height;
        const cursorX = typeof msg.cursorX === 'number' ? msg.cursorX : undefined;
        const cursorY = typeof msg.cursorY === 'number' ? msg.cursorY : undefined;
        if (imageBase64) {
          setScreenshotBase64(imageBase64);
          setScreenSize({ width, height });
          if (captureResolverRef.current) {
            captureResolverRef.current({ imageBase64, width, height, cursorX, cursorY });
          }
        }
      } else if (mtype === 'owner_override') {
        const active = Boolean(msg.active);
        const rem = Math.max(0, Number(msg.remainingSec) || 0);
        if (active) {
          const wasActive = ownerOverrideRef.current;
          ownerOverrideRef.current = true;
          setOwnerOverrideRemaining(rem);
          setMode((prev) => (prev === 'running' ? 'owner_override' : prev));
          if (!wasActive) {
            appendLog('owner', 'Fare hareketi algılandı — kontrol ana kullanıcıya bırakıldı.');
          }
        } else {
          ownerOverrideRef.current = false;
          setOwnerOverrideRemaining(0);
          setMode((prev) => (prev === 'owner_override' ? 'running' : prev));
          appendLog('info', 'Fare bırakıldı — RJ-Helyume kaldığı yerden devam ediyor.');
        }
      } else if (mtype === 'action_done') {
        if (actionResolverRef.current) {
          actionResolverRef.current('done');
        }
      } else if (mtype === 'action_deferred') {
        if (actionResolverRef.current) {
          actionResolverRef.current('deferred');
        }
      } else if (mtype === 'error') {
        const errMsg =
          typeof msg.message === 'string' && msg.message.trim()
            ? msg.message.trim()
            : 'Yerel ajan hatası oluştu.';
        if (!authenticated) {
          window.clearTimeout(connectTimer);
          setConnectionError(errMsg);
          setMode('disconnected');
        }
        appendLog('error', errMsg);
      }
    };

    ws.onerror = () => {
      if (!authenticated) {
        window.clearTimeout(connectTimer);
        setMode('disconnected');
        setConnectionError(
          isEmbeddedFrame
            ? 'Önizleme çerçevesi (iframe) tarayıcı güvenliği nedeniyle yerel bilgisayara (127.0.0.1) bağlantıyı engelliyor. RJ-Helyume\'yi kendi sekmesinde açıp tekrar "Ana PC\'ye Bağlan" butonuna bas.'
            : 'Yerel ajana bağlanılamadı. Siyah pencerede ajanın açık olduğunu, eşleştirme kodunun birebir aynı olduğunu (sıfır 0 ile O harfine dikkat) ve tarayıcının "Yerel ağ" iznini engellemediğini kontrol et.'
        );
      }
    };

    ws.onclose = () => {
      window.clearTimeout(connectTimer);
      if (authenticated) {
        runTokenRef.current += 1;
        abortPendingWaiters('Bağlantı kesildi.');
        setAgentConnected(false);
        setMode('disconnected');
        ownerOverrideRef.current = false;
        setOwnerOverrideRemaining(0);
        appendLog('info', 'Yerel ajan bağlantısı kapatıldı.');
      }
    };
  };

  const handleStartScreenShareOnly = async () => {
    setConnectionError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setConnectionError('Bu tarayıcı ekran paylaşımını desteklemiyor. Chrome veya Edge kullanın.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      mediaStreamRef.current = stream;
      setScreenShareActive(true);
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          stopScreenShare();
          appendLog('info', 'Ekran izleme sonlandırıldı.');
        };
      }
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 30);
      appendLog('info', 'Ekran izleme başlatıldı (salt okunur — kontrol için yerel ajan gerekli).');
    } catch {
      setConnectionError('Ekran paylaşımı iptal edildi veya izin verilmedi.');
    }
  };

  const waitWhileBlocked = useCallback(async (token: number): Promise<boolean> => {
    while (ownerOverrideRef.current || pausedRef.current) {
      if (runTokenRef.current !== token) return false;
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    }
    return runTokenRef.current === token;
  }, []);

  const handleRunCommand = async (rawInstruction?: string) => {
    const instruction = (rawInstruction ?? commandInput).trim();
    if (!agentConnected || instruction.length < 2) return;
    if (rawInstruction) setCommandInput(rawInstruction);

    const token = runTokenRef.current + 1;
    runTokenRef.current = token;
    pausedRef.current = false;
    historyRef.current = [];
    setStepCount(0);
    setMode(ownerOverrideRef.current ? 'owner_override' : 'running');
    appendLog('info', `Görev başlatıldı: "${instruction}"`);

    try {
      let executedSteps = 0;
      let pendingDoneVerify = false;
      const maxSteps = stepLimitRef.current;

      while (executedSteps < maxSteps) {
        if (!(await waitWhileBlocked(token))) return;

        const frame = await requestCapture();
        if (runTokenRef.current !== token) return;
        setScreenshotBase64(frame.imageBase64);
        setScreenSize({ width: frame.width, height: frame.height });

        const resp = await fetch('/api/pc-control/step', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instruction,
            screenshotBase64: frame.imageBase64,
            screenWidth: frame.width,
            screenHeight: frame.height,
            cursorX: frame.cursorX,
            cursorY: frame.cursorY,
            executedSteps,
            verifyCompletion: pendingDoneVerify,
            history: historyRef.current.slice(-14),
            engineMode: engineModeRef.current,
          }),
        });

        if (runTokenRef.current !== token) return;
        const data = (await resp.json()) as {
          action?: unknown;
          actions?: unknown;
          observation?: string;
          engine?: string;
          latencyMs?: number;
          error?: string;
        };
        if (!resp.ok || (!data.actions && !data.action)) {
          throw new Error(data.error || 'Bir sonraki adım planlanamadı.');
        }

        const batch = sanitizeDesktopActions(data.actions ?? data.action, 3);
        const engineLabel =
          data.engine === 'gemini-helium'
            ? 'Helium'
            : data.engine === 'gemini-4-hydrogen'
              ? 'Hydrogen'
              : 'Flash Lite';
        const metaLabel =
          typeof data.latencyMs === 'number'
            ? `${engineLabel} · ${(data.latencyMs / 1000).toFixed(1)} sn`
            : engineLabel;

        let lastActionType: DesktopAction['type'] = 'wait';
        let lastKey: string | undefined;
        let wasDeferred = false;

        for (let i = 0; i < batch.length; i += 1) {
          const action = batch[i];
          if (action.type === 'done') {
            if (!pendingDoneVerify) {
              // First time Gemini claims completion: wait briefly and double-check on a fresh screenshot
              pendingDoneVerify = true;
              appendLog(
                'info',
                `Doğrulanıyor: ${action.evidence || action.reason || 'Ekran durumu kontrol ediliyor...'}`,
                metaLabel
              );
              await new Promise((resolve) => window.setTimeout(resolve, 650));
              break;
            }
            setLastPointer(null);
            setMode('completed');
            appendLog(
              'done',
              action.reason || 'Görev doğrulandı ve tamamlandı.',
              i === 0 ? metaLabel : undefined
            );
            return;
          }

          pendingDoneVerify = false;
          if (!(await waitWhileBlocked(token))) return;

          executedSteps += 1;
          setStepCount(executedSteps);
          lastActionType = action.type;
          lastKey = action.key;

          if (typeof action.x === 'number' && typeof action.y === 'number') {
            setLastPointer({ x: action.x, y: action.y, label: action.reason });
          } else {
            setLastPointer(null);
          }

          appendLog('action', `${executedSteps}. ${action.reason}`, i === 0 ? metaLabel : undefined);
          const status = await sendOsAction(action);
          if (runTokenRef.current !== token) return;

          if (status === 'deferred') {
            wasDeferred = true;
            break;
          }

          const actionTarget = action.text
            ? `("${action.text.slice(0, 40)}")`
            : action.key
              ? `(${action.key})`
              : typeof action.x === 'number' && typeof action.y === 'number'
                ? `(${action.x},${action.y})`
                : '';

          historyRef.current = [
            ...historyRef.current.slice(-13),
            `${action.type}${actionTarget}: ${action.reason}`,
          ];

          if (executedSteps >= maxSteps) break;
        }

        if (wasDeferred) continue;

        const settleMs =
          lastActionType === 'wait'
            ? 80
            : lastActionType === 'hotkey' ||
                lastActionType === 'double_click' ||
                (lastActionType === 'key' && lastKey === 'enter')
              ? 750
              : 280;
        await new Promise((resolve) => window.setTimeout(resolve, settleMs));
      }

      if (runTokenRef.current === token) {
        setMode('completed');
        appendLog('info', `Güvenlik sınırı olan ${maxSteps} adıma ulaşıldı ve durduruldu.`);
      }
    } catch (err) {
      if (runTokenRef.current === token) {
        setMode(agentConnected ? 'ready' : 'disconnected');
        appendLog('error', (err as Error).message || 'Komut yürütülürken hata oluştu.');
      }
    }
  };

  const handleTogglePause = () => {
    if (mode === 'running') {
      pausedRef.current = true;
      setMode('paused');
      appendLog('info', 'Kontrol kullanıcı tarafından duraklatıldı.');
    } else if (mode === 'paused') {
      pausedRef.current = false;
      setMode(ownerOverrideRef.current ? 'owner_override' : 'running');
      appendLog('info', 'Kontrol devam ettiriliyor.');
    }
  };

  const handleStop = () => {
    runTokenRef.current += 1;
    pausedRef.current = false;
    abortPendingWaiters('Kullanıcı tarafından durduruldu.');
    setLastPointer(null);
    setMode(agentConnected ? 'ready' : 'disconnected');
    appendLog('info', 'Görev durduruldu.');
  };

  const isRunningLike = mode === 'running' || mode === 'owner_override' || mode === 'paused';
  const progressRatio =
    resumeDelaySec > 0 ? Math.max(0, Math.min(1, ownerOverrideRemaining / resumeDelaySec)) : 0;

  let statusLabel = 'Ana PC Bağlı Değil';
  let statusDotClass = 'bg-[#8E918F]';
  if (mode === 'connecting') {
    statusLabel = 'Bağlanıyor...';
    statusDotClass = 'bg-[#FDD663] animate-pulse';
  } else if (mode === 'ready') {
    statusLabel = agentVersion ? `Ana PC Hazır · v${agentVersion}` : 'Ana PC Hazır';
    statusDotClass = 'bg-[#81C995]';
  } else if (mode === 'running') {
    statusLabel = `RJ-Helyume Kontrol Ediyor${stepCount ? ` · ${stepCount}` : ''}`;
    statusDotClass = 'bg-[#A8C7FA] animate-pulse';
  } else if (mode === 'owner_override') {
    statusLabel = `Fare Sende — ${ownerOverrideRemaining.toFixed(1)} sn`;
    statusDotClass = 'bg-[#FDD663]';
  } else if (mode === 'paused') {
    statusLabel = 'Duraklatıldı';
    statusDotClass = 'bg-[#F28B82]';
  } else if (mode === 'completed') {
    statusLabel = 'Tamamlandı';
    statusDotClass = 'bg-[#81C995]';
  } else if (screenShareActive) {
    statusLabel = 'Yalnızca Ekran İzleme';
    statusDotClass = 'bg-[#A8C7FA]';
  }

  return (
    <div className="flex h-full w-full flex-col bg-[#131314] text-[#E3E3E3] overflow-hidden">
      {/* Top Control Strip */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#131314] px-3 sm:px-5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              disconnectAll();
              onBackToChat();
            }}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium text-[#C4C7C5] hover:bg-[#282A2C] hover:text-[#E3E3E3] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Sohbet</span>
          </button>

          <div className="inline-flex items-center gap-2 rounded-full bg-[#1E1F20] border border-white/[0.08] px-3 py-1.5 text-[12px] font-medium text-[#E3E3E3] min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`} />
            <span className="truncate">{statusLabel}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <div className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-[#1E1F20] border border-white/[0.08] px-2.5 py-1 text-[11.5px] font-medium text-[#C4C7C5]">
            <Keyboard className="w-3.5 h-3.5 text-[#81C995]" />
            <span>Türkçe Q</span>
          </div>

          {/* Gemini Engine Toggle */}
          <div className="inline-flex items-center gap-0.5 rounded-full bg-[#1E1F20] border border-white/[0.08] p-0.5 text-[11.5px]">
            <button
              type="button"
              onClick={() => setEngineMode('fast')}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                engineMode === 'fast'
                  ? 'bg-[#282A2C] text-[#A8C7FA]'
                  : 'text-[#C4C7C5] hover:text-[#E3E3E3]'
              }`}
              title="Gemini 3.5 Flash Lite — en hızlı"
            >
              <Zap className="w-3 h-3" />
              <span>Hızlı</span>
            </button>
            <button
              type="button"
              onClick={() => setEngineMode('smart')}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                engineMode === 'smart'
                  ? 'bg-[#282A2C] text-[#A8C7FA]'
                  : 'text-[#C4C7C5] hover:text-[#E3E3E3]'
              }`}
              title="Gemini Helium — daha yüksek doğruluk"
            >
              <Sparkles className="w-3 h-3" />
              <span>Akıllı</span>
            </button>
          </div>

          {/* Step Limit Selector */}
          <div className="hidden sm:inline-flex items-center gap-0.5 rounded-full bg-[#1E1F20] border border-white/[0.08] p-0.5 text-[11.5px]">
            <span className="pl-2 pr-1 text-[#8E918F]">Adım:</span>
            {STEP_LIMIT_OPTIONS.map((limit) => (
              <button
                key={limit}
                type="button"
                onClick={() => setStepLimit(limit)}
                className={`rounded-full px-2 py-1 font-medium transition-colors cursor-pointer ${
                  stepLimit === limit
                    ? 'bg-[#282A2C] text-[#A8C7FA]'
                    : 'text-[#C4C7C5] hover:text-[#E3E3E3]'
                }`}
              >
                {limit}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-0.5 rounded-full bg-[#1E1F20] border border-white/[0.08] p-0.5 text-[11.5px]">
            <span className="hidden xl:inline pl-2 pr-1 text-[#8E918F]">Bırakma:</span>
            {DELAY_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => handleDelayChange(sec)}
                className={`rounded-full px-2 py-1 font-medium transition-colors cursor-pointer ${
                  resumeDelaySec === sec
                    ? 'bg-[#282A2C] text-[#A8C7FA]'
                    : 'text-[#C4C7C5] hover:text-[#E3E3E3]'
                }`}
              >
                {sec} sn
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleDownloadAgent}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-white/[0.08] px-3 py-1.5 text-[12px] font-medium text-[#E3E3E3] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#A8C7FA]" />
            <span>Ajan v{DESKTOP_AGENT_VERSION}</span>
          </button>

          {(agentConnected || screenShareActive) && (
            <>
              <button
                type="button"
                onClick={() => setShowMobileHistory((v) => !v)}
                aria-label="İşlem geçmişi"
                className="inline-flex lg:hidden items-center justify-center rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-white/[0.08] w-8 h-8 text-[#C4C7C5] cursor-pointer"
              >
                <History className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => disconnectAll('Bağlantı kullanıcı tarafından kesildi.')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1F20] hover:bg-[#3A2223] border border-white/[0.08] px-3 py-1.5 text-[12px] font-medium text-[#F28B82] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Unplug className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Kes</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {!agentConnected && !screenShareActive ? (
          /* Disconnected Real-PC Setup View (No fake OS desktop!) */
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 sm:py-10">
            <div className="mx-auto w-full max-w-[680px]">
              <div className="rounded-3xl bg-[#1E1F20] border border-white/[0.08] p-5 sm:p-8 shadow-xl">
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#282A2C] text-[#A8C7FA]">
                    <Monitor className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="font-display text-xl sm:text-2xl font-medium text-[#F1F3F4]">
                      Ana PC Kontrol Merkezi
                    </h1>
                    <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#C4C7C5]">
                      Tarayıcı güvenliği gereği web sayfaları işletim sistemi faresini doğrudan
                      oynatamaz. Gerçek ana bilgisayarına erişim ve fareyi oynattığında kontrolün
                      anında sana bırakılması için hafif yerel ajanı çalıştırıp eşleştir.
                    </p>
                  </div>
                </div>

                {/* Step 1 */}
                <div className="mt-6 space-y-4">
                  <div className="rounded-2xl bg-[#131314] border border-white/[0.06] p-4">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[#E3E3E3] min-w-0">
                        <Terminal className="w-4 h-4 text-[#A8C7FA] shrink-0" />
                        <span className="truncate">1. Gerekli paketleri kur</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyInstall}
                        className="inline-flex items-center gap-1 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] px-2.5 py-1 text-[11.5px] font-medium text-[#C4C7C5] transition-colors cursor-pointer shrink-0"
                      >
                        {copiedInstall ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#81C995]" />
                            <span>Kopyalandı</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Kopyala</span>
                          </>
                        )}
                      </button>
                    </div>
                    <code className="block overflow-x-auto rounded-xl bg-[#1E1F20] px-3 py-2.5 text-[12.5px] text-[#A8C7FA] font-mono select-all">
                      {INSTALL_CMD}
                    </code>
                  </div>

                  {/* Step 2 */}
                  <div className="rounded-2xl bg-[#131314] border border-white/[0.06] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[#E3E3E3]">
                        2. Yerel ajanı indir ve çalıştır
                      </p>
                      <code className="mt-1.5 inline-block max-w-full rounded-lg bg-[#1E1F20] px-2.5 py-1.5 text-[11.5px] sm:text-[12px] text-[#C4C7C5] font-mono break-all select-all">
                        py Downloads\rj_helyume_desktop_agent.py
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadAgent}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-[#282A2C] hover:bg-[#333639] px-4 py-2 text-[13px] font-medium text-[#E3E3E3] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Download className="w-4 h-4 text-[#A8C7FA]" />
                      <span>Ajanı İndir (v{DESKTOP_AGENT_VERSION})</span>
                    </button>
                  </div>

                  {/* Step 3 */}
                  <div className="rounded-2xl bg-[#131314] border border-white/[0.06] p-4 space-y-3">
                    <p className="text-[13px] font-medium text-[#E3E3E3]">
                      3. Yerel ajanla eşleştir ve bağlan
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="mb-1 block text-[11.5px] text-[#8E918F]">
                          Yerel WebSocket Adresi
                        </span>
                        <input
                          type="text"
                          value={wsUrl}
                          onChange={(e) => setWsUrl(e.target.value)}
                          placeholder="ws://127.0.0.1:8765"
                          className="w-full rounded-xl bg-[#1E1F20] border border-white/[0.1] px-3 py-2 text-[13px] text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none focus:border-[#A8C7FA]"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11.5px] text-[#8E918F]">
                          Eşleştirme Kodu
                        </span>
                        <input
                          type="text"
                          value={pairingToken}
                          onChange={(e) => setPairingToken(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleConnectAgent();
                          }}
                          placeholder="Terminaldeki 12 haneli kod"
                          className="w-full rounded-xl bg-[#1E1F20] border border-white/[0.1] px-3 py-2 text-[13px] text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none focus:border-[#A8C7FA]"
                        />
                      </label>
                    </div>

                    {(() => {
                      let inIframe = false;
                      try {
                        inIframe = window.self !== window.top;
                      } catch {
                        inIframe = true;
                      }
                      if (!inIframe) return null;
                      return (
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl bg-[#A8C7FA]/10 border border-[#A8C7FA]/30 px-3.5 py-2.5 text-[12.5px] text-[#E3E3E3]">
                          <span className="leading-snug text-[#C4C7C5]">
                            Şu an önizleme penceresi içindesin; tarayıcı bu çerçeveden yerel PC bağlantısını engelleyebilir. Bağlanmak için yeni sekmede aç:
                          </span>
                          <a
                            href={typeof window !== 'undefined' ? window.location.href : '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#A8C7FA] hover:bg-[#C2D7FC] px-3.5 py-1.5 text-[12px] font-medium text-[#062E6F] whitespace-nowrap shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Yeni Sekmede Aç</span>
                          </a>
                        </div>
                      );
                    })()}

                    {connectionError && (
                      <div className="flex items-start gap-2 rounded-xl bg-[#3A2223]/70 border border-[#F28B82]/30 px-3 py-2.5 text-[12.5px] text-[#F28B82]">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{connectionError}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={handleConnectAgent}
                        disabled={mode === 'connecting'}
                        className="inline-flex items-center justify-center gap-2 rounded-full bg-[#A8C7FA] hover:bg-[#C2D7FC] disabled:opacity-60 px-5 py-2.5 text-[13.5px] font-medium text-[#062E6F] transition-colors cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>{mode === 'connecting' ? 'Bağlanılıyor...' : "Ana PC'ye Bağlan"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleStartScreenShareOnly}
                        className="inline-flex items-center justify-center gap-2 rounded-full bg-[#282A2C] hover:bg-[#333639] px-4 py-2.5 text-[13px] font-medium text-[#E3E3E3] transition-colors cursor-pointer"
                      >
                        <MonitorUp className="w-4 h-4 text-[#A8C7FA]" />
                        <span>Sadece Ekranımı İzle</span>
                      </button>
                    </div>
                    <p className="text-[11.5px] text-[#8E918F]">
                      “Sadece Ekranımı İzle” yalnızca görüntüyü gösterir; fare ve klavye kontrolü
                      için yerel ajan gereklidir. Fareyi ekranın sol-üst köşesine götürerek acil
                      durdurma yapabilirsin.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Connected Live Main-PC Viewport */
          <>
            <div className="relative flex-1 min-w-0 flex items-center justify-center bg-[#0C0C0D] p-2 sm:p-4 overflow-hidden">
              {agentConnected ? (
                screenshotBase64 ? (
                  <div className="relative max-h-full max-w-full flex items-center justify-center overflow-hidden rounded-2xl border border-white/[0.1] bg-black shadow-2xl">
                    <img
                      src={`data:image/jpeg;base64,${screenshotBase64}`}
                      alt="Ana PC canlı ekran görüntüsü"
                      className="block max-h-[calc(100vh-210px)] max-w-full object-contain select-none"
                      draggable={false}
                    />
                    {lastPointer && mode === 'running' && (
                      <div
                        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-200"
                        style={{
                          left: `${lastPointer.x / 10}%`,
                          top: `${lastPointer.y / 10}%`,
                        }}
                      >
                        <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#A8C7FA] bg-[#A8C7FA]/20 shadow-[0_0_20px_rgba(168,199,250,0.65)]">
                          <MousePointerClick className="w-4 h-4 text-[#E3E3E3]" />
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 text-center px-6">
                    <Monitor className="w-10 h-10 text-[#8E918F]" />
                    <p className="text-sm text-[#C4C7C5]">Ana PC ekran görüntüsü bekleniyor...</p>
                    <button
                      type="button"
                      onClick={handleManualRefreshCapture}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] px-4 py-2 text-[13px] font-medium text-[#E3E3E3] cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4 text-[#A8C7FA]" />
                      <span>Ekran Görüntüsü Al</span>
                    </button>
                  </div>
                )
              ) : (
                <div className="relative max-h-full max-w-full flex items-center justify-center overflow-hidden rounded-2xl border border-white/[0.1] bg-black shadow-2xl">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="block max-h-[calc(100vh-210px)] max-w-full object-contain"
                  />
                  <div className="absolute top-3 left-3 rounded-full bg-[#131314]/85 backdrop-blur border border-white/[0.1] px-3 py-1 text-[11.5px] font-medium text-[#C4C7C5]">
                    Salt okunur ekran izleme — fare/klavye kontrolü için yerel ajan gerekli
                  </div>
                </div>
              )}

              {/* Floating Owner Override Banner */}
              {mode === 'owner_override' && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(92%,460px)] rounded-2xl bg-[#1E1F20]/95 backdrop-blur-md border border-[#FDD663]/40 px-4 py-3 shadow-2xl">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FDD663]/15 text-[#FDD663]">
                        <Hand className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-[#F1F3F4] truncate">
                          Fare hareketi algılandı — Kontrol sende
                        </p>
                        <p className="text-[11.5px] text-[#C4C7C5]">
                          {ownerOverrideRemaining.toFixed(1)} sn hareketsiz kalınca devam edecek
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className="h-full origin-left bg-[#FDD663] transition-transform duration-150"
                      style={{ transform: `scaleX(${progressRatio})` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Right-side Compact History Panel (Desktop) */}
            <aside
              className={`${
                showMobileHistory
                  ? 'absolute inset-y-0 right-0 z-30 flex w-[280px] shadow-2xl'
                  : 'hidden lg:flex lg:w-[280px]'
              } shrink-0 flex-col border-l border-white/[0.08] bg-[#1E1F20]`}
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-[#A8C7FA]" />
                  <h2 className="text-[13px] font-medium text-[#F1F3F4]">İşlem Geçmişi</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMobileHistory(false)}
                  className="lg:hidden rounded-full p-1 text-[#C4C7C5] hover:bg-[#282A2C] cursor-pointer"
                  aria-label="Kapat"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2">
                {logs.length === 0 ? (
                  <p className="px-1 py-2 text-[12px] text-[#8E918F]">
                    Henüz bir işlem yapılmadı. Aşağıdan komut yazıp başlatabilirsin.
                  </p>
                ) : (
                  logs.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl bg-[#131314] border border-white/[0.05] px-3 py-2 text-[12px]"
                    >
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span
                          className={
                            entry.kind === 'owner'
                              ? 'text-[#FDD663] font-medium'
                              : entry.kind === 'error'
                                ? 'text-[#F28B82] font-medium'
                                : entry.kind === 'done'
                                  ? 'text-[#81C995] font-medium'
                                  : entry.kind === 'action'
                                    ? 'text-[#A8C7FA] font-medium'
                                    : 'text-[#8E918F] font-medium'
                          }
                        >
                          {entry.kind === 'owner'
                            ? 'Sahip Müdahalesi'
                            : entry.kind === 'error'
                              ? 'Hata'
                              : entry.kind === 'done'
                                ? 'Tamamlandı'
                                : entry.kind === 'action'
                                  ? 'Eylem'
                                  : 'Bilgi'}
                        </span>
                        <span className="text-[10.5px] text-[#8E918F] tabular-nums">{entry.time}</span>
                      </div>
                      <p className="text-[#C4C7C5] leading-snug">{entry.text}</p>
                      {entry.meta && (
                        <p className="mt-1 text-[10.5px] text-[#8E918F] tabular-nums">{entry.meta}</p>
                      )}
                    </div>
                  ))
                )}
              </div>

              {agentConnected && !isRunningLike && (
                <div className="border-t border-white/[0.08] p-3 space-y-1.5">
                  <p className="px-1 text-[11px] font-medium text-[#8E918F]">Hızlı Komutlar</p>
                  {QUICK_COMMANDS.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => {
                        setShowMobileHistory(false);
                        void handleRunCommand(cmd);
                      }}
                      className="w-full text-left rounded-xl bg-[#131314] hover:bg-[#282A2C] border border-white/[0.05] px-2.5 py-2 text-[11.5px] text-[#C4C7C5] hover:text-[#F1F3F4] transition-colors cursor-pointer"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              )}
            </aside>
          </>
        )}
      </div>

      {/* Bottom Gemini Pill Command Bar */}
      <div className="shrink-0 border-t border-white/[0.08] bg-[#131314] px-3 sm:px-5 py-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRunCommand();
          }}
          className="mx-auto flex w-full max-w-[820px] items-center gap-2 rounded-full bg-[#1E1F20] border border-white/[0.08] pl-4 pr-2 py-1.5"
        >
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            disabled={!agentConnected}
            placeholder={
              agentConnected
                ? "Ana PC'de ne yapmamı istersin?"
                : screenShareActive
                  ? 'Kontrol için yerel ajan bağlantısı gerekli'
                  : 'Önce yerel ajanla ana PC bağlantısını kur'
            }
            className="min-w-0 flex-1 bg-transparent py-1.5 text-[14px] text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none disabled:opacity-60"
          />

          {isRunningLike ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleTogglePause}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#282A2C] hover:bg-[#333639] px-3.5 py-2 text-[12.5px] font-medium text-[#E3E3E3] transition-colors cursor-pointer"
              >
                {mode === 'paused' ? (
                  <>
                    <Play className="w-3.5 h-3.5 text-[#81C995]" />
                    <span className="hidden sm:inline">Devam</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5 text-[#FDD663]" />
                    <span className="hidden sm:inline">Duraklat</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#3A2223] hover:bg-[#4A2B2D] px-3.5 py-2 text-[12.5px] font-medium text-[#F28B82] transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Durdur</span>
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={!agentConnected || commandInput.trim().length < 2}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#A8C7FA] hover:bg-[#C2D7FC] disabled:bg-[#282A2C] disabled:text-[#8E918F] px-4 py-2 text-[13px] font-medium text-[#062E6F] transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Başlat</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
