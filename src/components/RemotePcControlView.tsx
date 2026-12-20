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
  Radar,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  Unplug,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_THINKING_PRESET,
  resolveThinkingPreset,
  type ThinkingPreset,
} from '../lib/models';
import {
  DEFAULT_AGENT_WS_URL,
  DEFAULT_OWNER_RESUME_DELAY_SEC,
  DELAY_OPTIONS,
  DESKTOP_AGENT_VERSION,
  PC_SCAN_STORAGE_KEY,
  generateDesktopAgentPythonScript,
  isSafeLocalAgentUrl,
  mergeScanDetectionsIntoProfile,
  sanitizeDesktopAction,
  sanitizeDesktopActions,
  sanitizePcScanDetections,
  type DesktopAction,
  type DesktopAgentLogEntry,
  type PcControlMode,
  type PcScanDetection,
  type PcScanProfile,
} from '../lib/pcControl';
import {
  GameplayFrameRecorder,
  clearAllGameAssets,
  cropNormalizedImageDataUrl,
  deleteGameAsset,
  deleteGameRecording,
  formatGameAssetsForPrompt,
  loadAllGameAssets,
  loadAllGameRecordings,
  mergeGameAssets,
  putGameAssets,
  putGameRecording,
  sanitizeGameAssetDetections,
  slugifyAssetKey,
  type GameAssetDetectionInput,
  type GameMemoryAsset,
  type GameVideoRecording,
} from '../lib/gameMemory';
import { normalizeTurkishSpeechText, speakTurkishInBrowser } from '../lib/speech';
import { GameMemoryPanel } from './GameMemoryPanel';
import { PixelGlobeIcon } from './PixelGlobeIcon';
import { ThinkingPresetSelector } from './ThinkingPresetSelector';

interface RemotePcControlViewProps {
  onBackToChat: () => void;
  initialCommand?: string;
  thinkingPreset?: ThinkingPreset;
  onChangeThinkingPreset?: (preset: ThinkingPreset) => void;
}

const INSTALL_CMD = 'pip install websockets pyautogui pynput mss pillow';
const RUN_CMD = 'cd /d "%USERPROFILE%\\Downloads" && py helyume_pc_agent.py';

const QUICK_COMMANDS = [
  "PowerPoint'te 4 slaytlık 'Yapay Zeka Geleceği' sunumu hazırla",
  'Chrome’u aç ve youtube.com adresine git',
  'Not Defteri aç ve günlük yapılacaklar listesi yaz',
  "Hay Day'de fırından kurabiye üret",
] as const;

function loadSavedScanProfile(): PcScanProfile | null {
  try {
    const raw = window.localStorage.getItem(PC_SCAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PcScanProfile;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      scannedAt: Number(parsed.scannedAt) || Date.now(),
      screenWidth: Number(parsed.screenWidth) || 1920,
      screenHeight: Number(parsed.screenHeight) || 1080,
      openWindows: Array.isArray(parsed.openWindows) ? parsed.openWindows : [],
      ...(typeof parsed.gameName === 'string' && parsed.gameName ? { gameName: parsed.gameName } : {}),
      apps: Array.isArray(parsed.apps) ? parsed.apps : [],
      gameStations: Array.isArray(parsed.gameStations) ? parsed.gameStations : [],
    };
  } catch {
    return null;
  }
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
  thinkingPreset: controlledPreset,
  onChangeThinkingPreset,
}: RemotePcControlViewProps) {
  const [wsUrl, setWsUrl] = useState(DEFAULT_AGENT_WS_URL);
  const [pairingToken, setPairingToken] = useState('');
  const [resumeDelaySec, setResumeDelaySec] = useState<number>(DEFAULT_OWNER_RESUME_DELAY_SEC);
  const [localPreset, setLocalPreset] = useState<ThinkingPreset>(DEFAULT_THINKING_PRESET);
  const activePreset = resolveThinkingPreset(controlledPreset ?? localPreset);
  const handlePresetChange = (next: ThinkingPreset) => {
    setLocalPreset(next);
    onChangeThinkingPreset?.(next);
  };

  const [voiceNarration, setVoiceNarration] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('rj_helyume_pc_voice_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [scanProfile, setScanProfile] = useState<PcScanProfile | null>(() => loadSavedScanProfile());
  const [scanBoxes, setScanBoxes] = useState<PcScanDetection[]>([]);
  const [isScanning, setIsScanning] = useState(false);

  const [gameAssets, setGameAssets] = useState<GameMemoryAsset[]>([]);
  const [gameRecordings, setGameRecordings] = useState<GameVideoRecording[]>([]);
  const [gameScanActive, setGameScanActive] = useState(false);
  const [gameScanPaused, setGameScanPaused] = useState(false);
  const [detectedGameName, setDetectedGameName] = useState<string>(
    () => loadSavedScanProfile()?.gameName || ''
  );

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
  const presetRef = useRef(activePreset);
  const voiceNarrationRef = useRef(voiceNarration);
  const scanProfileRef = useRef(scanProfile);
  const gameAssetsRef = useRef<GameMemoryAsset[]>(gameAssets);
  const detectedGameNameRef = useRef<string>(detectedGameName);
  const gameScanTokenRef = useRef(0);
  const gameScanPausedRef = useRef(false);
  const recorderRef = useRef<GameplayFrameRecorder | null>(null);
  const activeMissionPhotosRef = useRef<
    Array<{ name: string; kind: 'machine' | 'item'; imageDataUrl: string }>
  >([]);
  const activeMissionMetaRef = useRef<{
    instruction: string;
    gameName: string;
    history: string[];
  } | null>(null);
  const lastSpokenAtRef = useRef(0);
  const lastSpokenTextRef = useRef('');
  const screenSizeRef = useRef(screenSize);
  const captureResolverRef = useRef<
    | ((frame: {
        imageBase64: string;
        aiImageBase64?: string;
        screenDiffPct?: number;
        openWindows?: string[];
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
    presetRef.current = activePreset;
  }, [activePreset]);

  useEffect(() => {
    voiceNarrationRef.current = voiceNarration;
    try {
      window.localStorage.setItem('rj_helyume_pc_voice_v1', voiceNarration ? '1' : '0');
    } catch {
      // Ignore storage error
    }
  }, [voiceNarration]);

  useEffect(() => {
    scanProfileRef.current = scanProfile;
    try {
      if (scanProfile) {
        window.localStorage.setItem(PC_SCAN_STORAGE_KEY, JSON.stringify(scanProfile));
      } else {
        window.localStorage.removeItem(PC_SCAN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage error
    }
  }, [scanProfile]);

  useEffect(() => {
    screenSizeRef.current = screenSize;
  }, [screenSize]);

  useEffect(() => {
    gameAssetsRef.current = gameAssets;
  }, [gameAssets]);

  useEffect(() => {
    detectedGameNameRef.current = detectedGameName;
  }, [detectedGameName]);

  useEffect(() => {
    let alive = true;
    void Promise.all([loadAllGameAssets(), loadAllGameRecordings()]).then(([assets, recs]) => {
      if (!alive) return;
      setGameAssets(assets);
      setGameRecordings(recs);
    });
    return () => {
      alive = false;
    };
  }, []);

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
    gameScanTokenRef.current += 1;
    gameScanPausedRef.current = false;
    pausedRef.current = false;
    ownerOverrideRef.current = false;
    setOwnerOverrideRemaining(0);
    setRunStatus('idle');
    setIsScanning(false);
    setGameScanActive(false);
    setGameScanPaused(false);
    setScanBoxes([]);
    if (recorderRef.current) {
      const activeRec = recorderRef.current;
      recorderRef.current = null;
      void activeRec.stop().catch(() => {});
    }
    activeMissionMetaRef.current = null;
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
        wsRef.current.send(JSON.stringify({ type: 'scan_fx', active: false, boxes: [], title: '' }));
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
      gameScanTokenRef.current += 1;
      if (recorderRef.current) {
        const activeRec = recorderRef.current;
        recorderRef.current = null;
        void activeRec.stop().catch(() => {});
      }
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
      openWindows?: string[];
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
            openWindows?: string[];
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
              detail: `Köprü v${msg.version || DESKTOP_AGENT_VERSION} · Pikselli Dünya HUD + Türkçe Q aktif`,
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
              openWindows: Array.isArray(msg.openWindows)
                ? msg.openWindows.filter((win): win is string => typeof win === 'string')
                : undefined,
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

  const sendScanFx = useCallback(
    (active: boolean, boxes: PcScanDetection[] = [], title = '') => {
      setScanBoxes(active ? boxes : []);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: 'scan_fx',
              active,
              boxes,
              title,
            })
          );
        } catch {
          // Ignore scan_fx error
        }
      }
    },
    []
  );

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
    (
      text: string,
      state: 'idle' | 'working' | 'scanning' | 'paused' | 'done' | 'error' = 'working'
    ) => {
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
      statusState: 'idle' | 'working' | 'scanning' | 'paused' | 'done' | 'error' = 'done',
      interrupt = false
    ) => {
      const normalizedPhrase = normalizeTurkishSpeechText(phrase, 140) || 'Bitti Efendim!';
      sendAgentStatus(phrase, statusState);

      let audioBase64 = '';
      try {
        const resp = await fetch('/api/pc-control/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: normalizedPhrase }),
        });
        const raw = await resp.text();
        if (resp.ok && raw) {
          const parsed = JSON.parse(raw) as { audioBase64?: string | null };
          if (parsed.audioBase64) audioBase64 = parsed.audioBase64;
        }
      } catch {
        // Ignore TTS fetch error and fall back to strict Turkish local speech
      }

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: 'speak',
              text: normalizedPhrase,
              audioBase64,
              state: statusState,
              interrupt,
            })
          );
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
          // Fallback to strict Turkish speechSynthesis
        }
      }

      speakTurkishInBrowser(normalizedPhrase, { rate: 1 });
    },
    [sendAgentStatus]
  );

  const speakNarrationThrottled = useCallback(
    (
      phrase: string,
      statusState: 'working' | 'scanning' | 'done' = 'working',
      force = false
    ) => {
      const clean = phrase.trim().slice(0, 120);
      if (!clean) return;
      if (!voiceNarrationRef.current) {
        sendAgentStatus(clean, statusState);
        return;
      }
      const now = Date.now();
      if (
        !force &&
        (clean === lastSpokenTextRef.current || now - lastSpokenAtRef.current < 2100)
      ) {
        sendAgentStatus(clean, statusState);
        return;
      }
      lastSpokenTextRef.current = clean;
      lastSpokenAtRef.current = now;
      void speakPhraseOnPc(clean, statusState, force);
    },
    [sendAgentStatus, speakPhraseOnPc]
  );

  const announceDoneVoice = useCallback(async () => {
    await speakPhraseOnPc('Bitti Efendim!', 'done', true);
  }, [speakPhraseOnPc]);

  const finalizeMissionRecording = useCallback(
    async (opts?: { speakSummary?: boolean; thenDoneVoice?: boolean }) => {
      const recorder = recorderRef.current;
      const meta = activeMissionMetaRef.current;
      recorderRef.current = null;
      activeMissionMetaRef.current = null;
      if (!recorder || !meta) {
        if (opts?.thenDoneVoice) {
          await announceDoneVoice();
        }
        return;
      }

      const capturedPhotos = activeMissionPhotosRef.current.slice(0, 12);
      activeMissionPhotosRef.current = [];
      const recResult = await recorder.stop();

      let summary = '';
      try {
        const resp = await fetch('/api/pc-control/video-summary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instruction: meta.instruction,
            gameName: meta.gameName || 'Oyun',
            durationSec: recResult.durationSec,
            stepsTaken: meta.history.slice(-30),
            capturedAssetNames: Array.from(new Set(capturedPhotos.map((p) => p.name))).slice(0, 20),
            keyFramesBase64: recResult.keyFrames.slice(0, 6),
          }),
        });
        const raw = await resp.text();
        if (resp.ok && raw) {
          const parsed = JSON.parse(raw) as { summary?: string };
          if (parsed.summary) summary = parsed.summary.trim();
        }
      } catch {
        // Fallback below
      }

      if (!summary) {
        summary = `${recResult.durationSec} sn içinde ${meta.history.length} hamle kaydedildi.`;
      }

      const recording: GameVideoRecording = {
        id: makeId('vid'),
        gameName: meta.gameName || 'Oyun',
        instruction: meta.instruction,
        createdAt: Date.now(),
        durationSec: recResult.durationSec,
        mimeType: recResult.mimeType,
        summary,
        stepsTaken: meta.history.slice(-30),
        capturedPhotos,
        ...(recResult.blob ? { videoBlob: recResult.blob } : {}),
      };

      setGameRecordings((prev) => [recording, ...prev].slice(0, 30));
      void putGameRecording(recording);

      appendLog({
        kind: 'info',
        title: `Video kaydedildi (${recResult.durationSec} sn)`,
        detail: summary,
        ...(capturedPhotos.length > 0 ? { photos: capturedPhotos.slice(0, 6) } : {}),
      });

      if (opts?.speakSummary && voiceNarrationRef.current) {
        const spoken = opts.thenDoneVoice ? `Bitti Efendim! ${summary}` : summary;
        await speakPhraseOnPc(spoken.slice(0, 140), opts.thenDoneVoice ? 'done' : 'idle', true);
      } else if (opts?.thenDoneVoice) {
        await announceDoneVoice();
      }
    },
    [announceDoneVoice, appendLog, speakPhraseOnPc]
  );

  const stopMission = useCallback(() => {
    runTokenRef.current += 1;
    pausedRef.current = false;
    setIsScanning(false);
    sendScanFx(false, [], '');
    setLastPointer(null);
    setRunStatus((prev) => (prev === 'done' ? 'done' : 'idle'));
    if (recorderRef.current) {
      void finalizeMissionRecording({ speakSummary: false, thenDoneVoice: false });
    }
  }, [finalizeMissionRecording, sendScanFx]);

  const saveGameSnapshotsFromFrame = useCallback(
    async (
      rawBase64Jpeg: string,
      gameName: string,
      detections: GameAssetDetectionInput[]
    ): Promise<Array<{ name: string; kind: 'machine' | 'item'; imageDataUrl: string }>> => {
      if (!detections.length || !rawBase64Jpeg) return [];
      const cleanGame = (gameName || detectedGameNameRef.current || 'Oyun').trim().slice(0, 60);
      const now = Date.now();
      const newAssets: GameMemoryAsset[] = [];

      for (const det of detections) {
        const imageDataUrl = await cropNormalizedImageDataUrl(rawBase64Jpeg, det.cropBox, 300);
        newAssets.push({
          id: slugifyAssetKey(cleanGame, det.kind, det.name),
          gameName: cleanGame,
          name: det.name,
          kind: det.kind,
          imageDataUrl,
          ...(det.parentMachine ? { parentMachine: det.parentMachine } : {}),
          ...(det.recipeNeeds && det.recipeNeeds.length > 0 ? { recipeNeeds: det.recipeNeeds } : {}),
          ...(det.note ? { note: det.note } : {}),
          capturedAt: now,
        });
      }

      if (newAssets.length === 0) return [];
      setGameAssets((prev) => mergeGameAssets(prev, newAssets));
      void putGameAssets(newAssets);

      return newAssets
        .filter((a) => Boolean(a.imageDataUrl))
        .map((a) => ({ name: a.name, kind: a.kind, imageDataUrl: a.imageDataUrl }));
    },
    []
  );

  const togglePausePassiveGameScan = useCallback(() => {
    setGameScanPaused((prev) => {
      const next = !prev;
      gameScanPausedRef.current = next;
      sendAgentStatus(
        next ? 'Oyun taraması duraklatıldı' : 'Oyun taranıyor — kontrol sende',
        next ? 'paused' : 'scanning'
      );
      appendLog({
        kind: 'scan',
        title: next ? 'Oyun taraması duraklatıldı' : 'Oyun taraması devam ediyor',
        detail: next
          ? 'Hazır olduğunda Devam’a bas veya Bitir ile kapat.'
          : 'Ekran pasif olarak izleniyor; fare kontrolü tamamen sende.',
      });
      return next;
    });
  }, [appendLog, sendAgentStatus]);

  const finishPassiveGameScan = useCallback(() => {
    gameScanTokenRef.current += 1;
    gameScanPausedRef.current = false;
    setGameScanActive(false);
    setGameScanPaused(false);
    sendAgentStatus('Oyun taraması tamamlandı', 'done');
    appendLog({
      kind: 'done',
      title: 'Oyun taraması bitirildi',
      detail: `Toplam ${gameAssetsRef.current.length} oyun makinesi ve malzeme resmi hafızada.`,
    });
    void speakPhraseOnPc('Oyun taraması tamamlandı Efendim!', 'done', true);
  }, [appendLog, sendAgentStatus, speakPhraseOnPc]);

  const startPassiveGameScan = useCallback(async () => {
    if (mode !== 'connected' || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setConnectionError('Oyun taraması için önce Ana PC köprüsüne bağlanın.');
      return;
    }

    // Never control mouse/keyboard and never flash the green overlay in passive mode.
    setConnectionError(null);
    setIsScanning(false);
    sendScanFx(false, [], '');
    gameScanPausedRef.current = false;
    setGameScanPaused(false);
    setGameScanActive(true);
    setMobilePane('screen');

    const token = ++gameScanTokenRef.current;
    const seenInSession = new Set<string>();

    sendAgentStatus('Oyun taranıyor — kontrol sende', 'scanning');
    appendLog({
      kind: 'scan',
      title: 'Oyun Tarama Alanı açıldı (Pasif)',
      detail:
        'Kontrol sende! Oyunu ve makineleri kendin aç; Helyume fareye dokunmadan temiz resimlerini çekip kaydeder.',
    });
    speakNarrationThrottled('Oyun taraması başladı, kontrol sende Efendim', 'scanning', true);

    try {
      while (gameScanTokenRef.current === token) {
        if (gameScanPausedRef.current) {
          await sleep(260);
          continue;
        }

        let shot;
        try {
          shot = await captureMainPcScreen();
        } catch {
          if (gameScanTokenRef.current !== token) return;
          await sleep(900);
          continue;
        }
        if (gameScanTokenRef.current !== token) return;
        if (gameScanPausedRef.current) continue;

        type GameScanPayload = {
          gameName?: string;
          observation?: string;
          speechText?: string;
          assets?: unknown;
          engine?: string;
          latencyMs?: number;
          error?: string;
        };

        let data: GameScanPayload | null = null;
        try {
          const resp = await fetch('/api/pc-control/game-scan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              screenshotBase64: shot.imageBase64,
              gameName: detectedGameNameRef.current || undefined,
              knownAssetNames: gameAssetsRef.current.map((a) => a.name).slice(0, 60),
              thinkingPreset: presetRef.current,
            }),
          });
          const raw = await resp.text();
          if (resp.ok && raw) {
            data = JSON.parse(raw) as GameScanPayload;
          }
        } catch {
          data = null;
        }

        if (gameScanTokenRef.current !== token) return;
        if (data) {
          const gName = (data.gameName || detectedGameNameRef.current || 'Oyun').trim();
          if (gName && gName !== detectedGameNameRef.current) {
            setDetectedGameName(gName);
          }

          const detections = sanitizeGameAssetDetections(data.assets);
          const newlyNamed = detections.filter(
            (d) => !seenInSession.has(`${d.kind}:${d.name.toLowerCase()}`)
          );
          if (detections.length > 0) {
            const photos = await saveGameSnapshotsFromFrame(shot.imageBase64, gName, detections);
            for (const d of detections) {
              seenInSession.add(`${d.kind}:${d.name.toLowerCase()}`);
            }

            if (newlyNamed.length > 0 || photos.length > 0) {
              appendLog({
                kind: 'scan',
                title: data.observation || `${detections.length} oyun öğesi kaydedildi`,
                detail: detections.map((d) => d.name).join(' · '),
                meta: `${data.engine ?? 'gemini'} · ${data.latencyMs ?? 0} ms`,
                ...(photos.length > 0 ? { photos: photos.slice(0, 6) } : {}),
              });
            }

            if (newlyNamed.length > 0 && data.speechText) {
              speakNarrationThrottled(data.speechText, 'scanning', false);
            }
          }
        }

        await sleep(1600);
      }
    } finally {
      if (gameScanTokenRef.current === token) {
        gameScanPausedRef.current = false;
        setGameScanActive(false);
        setGameScanPaused(false);
      }
    }
  }, [
    appendLog,
    captureMainPcScreen,
    mode,
    saveGameSnapshotsFromFrame,
    sendAgentStatus,
    sendScanFx,
    speakNarrationThrottled,
  ]);

  const testVoiceFeedback = useCallback(async () => {
    if (testingVoice) return;
    setTestingVoice(true);
    try {
      await speakPhraseOnPc('Hazırım Efendim!', 'idle', true);
      appendLog({
        kind: 'info',
        title: 'Sesli yanıt test edildi',
        detail: 'Masaüstü köprüsüne "Hazırım Efendim!" ses komutu gönderildi.',
      });
    } finally {
      window.setTimeout(() => setTestingVoice(false), 1200);
    }
  }, [appendLog, speakPhraseOnPc, testingVoice]);

  const startPcScan = useCallback(async () => {
    if (mode !== 'connected' || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setConnectionError('Tarama başlatmak için önce Ana PC köprüsüne bağlanın.');
      return;
    }

    setConnectionError(null);
    setRunStatus('running');
    setIsScanning(true);
    pausedRef.current = false;
    setStepCount(0);
    setUnderstoodGoal('PC ve açık uygulamalar derin taranıyor (Pikselli Yeşil Tarama + Oyun İnceleme)');
    setScratchpadNote(null);
    setLogs([]);
    setMobilePane('screen');

    const token = ++runTokenRef.current;
    const inspectedLabels: string[] = [];
    const visitedWindows: string[] = [];
    let workingProfile: PcScanProfile | null = scanProfileRef.current;

    const markWindowVisited = (label: string) => {
      const clean = label.trim();
      if (!clean) return;
      if (!visitedWindows.some((w) => w.toLowerCase() === clean.toLowerCase())) {
        visitedWindows.push(clean);
      }
    };

    appendLog({
      kind: 'scan',
      title: 'Derin PC & Oyun Taraması başlatıldı',
      detail: 'Ekran yeşil tarama moduna geçti — açık ve yeni açılan uygulamalar tek tek odaklanıp etiketleniyor.',
    });
    sendScanFx(true, [], 'HELYUME DERİN TARAMA · BAŞLATILDI');
    speakNarrationThrottled('Bilgisayar ve açık uygulamalar taranıyor Efendim', 'scanning', true);

    try {
      for (let turn = 1; runTokenRef.current === token; turn += 1) {
        const canContinue = await waitIfPausedOrOwner(token);
        if (!canContinue || runTokenRef.current !== token) return;

        setStepCount(turn);
        const shot = await captureMainPcScreen();
        if (runTokenRef.current !== token) return;

        if (turn === 1 && shot.openWindows && shot.openWindows.length > 0) {
          markWindowVisited(shot.openWindows[0]);
        }

        type ScanResponsePayload = {
          observation?: string;
          speechText?: string;
          gameName?: string;
          detections?: unknown;
          inspectedStationLabel?: string;
          nextAction?: unknown;
          done?: boolean;
          engine?: string;
          latencyMs?: number;
          error?: string;
        };

        let data: ScanResponsePayload | null = null;
        let lastScanErr = 'Tarama sunucu yanıtı alınamadı.';

        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (runTokenRef.current !== token) return;
          try {
            const resp = await fetch('/api/pc-control/scan', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                screenshotBase64: shot.imageBase64,
                aiScreenshotBase64: shot.aiImageBase64 || shot.imageBase64,
                screenWidth: shot.width,
                screenHeight: shot.height,
                openWindows: shot.openWindows ?? [],
                visitedWindows,
                scanProfile: workingProfile,
                inspectedLabels,
                turn,
                thinkingPreset: presetRef.current,
              }),
            });

            const rawBody = await resp.text();
            let parsedBody: ScanResponsePayload | null = null;
            try {
              parsedBody = JSON.parse(rawBody) as ScanResponsePayload;
            } catch {
              parsedBody = null;
            }

            if (resp.ok && parsedBody) {
              data = parsedBody;
              break;
            }

            lastScanErr =
              parsedBody?.error ||
              (resp.status >= 500
                ? 'Sunucu yanıtı gecikti, otomatik yeniden deneniyor.'
                : `Tarama hatası (${resp.status})`);
            const shouldRetry =
              resp.status >= 500 ||
              lastScanErr.includes('503') ||
              lastScanErr.includes('429') ||
              lastScanErr.includes('yoğunluk') ||
              lastScanErr.includes('aşıldı');
            if (!shouldRetry) {
              throw new Error(lastScanErr);
            }
          } catch (fetchErr) {
            lastScanErr =
              fetchErr instanceof Error ? fetchErr.message : 'Tarama ağ bağlantısı kesildi.';
          }

          if (attempt === 0) {
            sendAgentStatus('Alternatif model deneniyor...', 'scanning');
            await sleep(1200);
          }
        }

        if (runTokenRef.current !== token) return;
        if (!data) {
          throw new Error(lastScanErr);
        }

        const detections = sanitizePcScanDetections(data.detections);
        if (data.inspectedStationLabel && !inspectedLabels.includes(data.inspectedStationLabel)) {
          inspectedLabels.push(data.inspectedStationLabel);
        }
        for (const d of detections) {
          if (d.inspected && !inspectedLabels.includes(d.label)) {
            inspectedLabels.push(d.label);
          }
        }

        workingProfile = mergeScanDetectionsIntoProfile(workingProfile, {
          screenWidth: shot.width,
          screenHeight: shot.height,
          openWindows: shot.openWindows ?? [],
          gameName: data.gameName,
          detections,
        });
        setScanProfile(workingProfile);

        // Keep live overlay synced to the currently visible screen (including newly opened windows or own UI)
        const liveOverlayBoxes =
          detections.length > 0
            ? detections.slice(0, 20)
            : [...workingProfile.apps, ...workingProfile.gameStations].slice(0, 20);

        sendScanFx(
          true,
          liveOverlayBoxes,
          data.gameName
            ? `TARANIYOR · ${data.gameName.toUpperCase()} (${liveOverlayBoxes.length} ÖĞE)`
            : `TARANIYOR · ${liveOverlayBoxes.length} EKRAN ÖĞESİ`
        );

        appendLog({
          kind: 'scan',
          title: data.observation || 'Tarama karesi işlendi',
          detail:
            detections.length > 0
              ? detections
                  .map((d) =>
                    d.items && d.items.length > 0
                      ? `${d.label} (${d.items.join(', ')})`
                      : d.label
                  )
                  .join(' · ')
              : data.speechText,
          meta: `${data.engine ?? 'gemini'} · ${data.latencyMs ?? 0} ms`,
        });

        if (data.speechText) {
          speakNarrationThrottled(
            data.speechText,
            'scanning',
            turn === 1 || Boolean(data.inspectedStationLabel)
          );
        }

        if (data.done || !data.nextAction) {
          await sleep(1100);
          if (runTokenRef.current !== token) return;
          setIsScanning(false);
          sendScanFx(false, [], '');
          setLastPointer(null);
          setRunStatus('done');
          appendLog({
            kind: 'done',
            title: 'Tarama tamamlandı Efendim!',
            detail: `${workingProfile.apps.length} uygulama ve ${workingProfile.gameStations.length} oyun birimi hafızaya kaydedildi.`,
          });
          await speakPhraseOnPc('Tarama tamamlandı Efendim!', 'done', true);
          return;
        }

        const nextAct = sanitizeDesktopAction(data.nextAction);
        if (nextAct.type === 'focus_window' && nextAct.text) {
          markWindowVisited(nextAct.text);
          const lowerTarget = nextAct.text.toLowerCase();
          for (const winTitle of shot.openWindows ?? []) {
            if (
              winTitle.toLowerCase().includes(lowerTarget) ||
              lowerTarget.includes(winTitle.toLowerCase())
            ) {
              markWindowVisited(winTitle);
            }
          }
        }
        if (typeof nextAct.x === 'number' && typeof nextAct.y === 'number') {
          setLastPointer({ x: nextAct.x, y: nextAct.y, label: nextAct.reason });
        }
        await executeMainPcAction(nextAct);
        await sleep(nextAct.type === 'focus_window' ? 750 : 550);
      }

      if (runTokenRef.current === token) {
        setIsScanning(false);
        sendScanFx(false, [], '');
        setLastPointer(null);
        setRunStatus('done');
        await speakPhraseOnPc('Tarama tamamlandı Efendim!', 'done', true);
      }
    } catch (err) {
      if (runTokenRef.current !== token) return;
      if (workingProfile) {
        setScanProfile(workingProfile);
      }
      setIsScanning(false);
      sendScanFx(false, [], '');
      setLastPointer(null);
      setRunStatus('error');
      const msg = err instanceof Error ? err.message : 'Tarama sırasında hata oluştu.';
      sendAgentStatus('Tarama hatası', 'error');
      appendLog({
        kind: 'error',
        title: 'Tarama durduruldu',
        detail: msg,
      });
    }
  }, [
    appendLog,
    captureMainPcScreen,
    executeMainPcAction,
    mode,
    sendAgentStatus,
    sendScanFx,
    speakNarrationThrottled,
    speakPhraseOnPc,
    waitIfPausedOrOwner,
  ]);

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
      if (gameScanActive) {
        gameScanTokenRef.current += 1;
        gameScanPausedRef.current = false;
        setGameScanActive(false);
        setGameScanPaused(false);
      }
      setIsScanning(false);
      sendScanFx(false, [], '');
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

      // Start silent WebM gameplay recorder (records clean raw screenshots).
      const inferredGame =
        detectedGameNameRef.current ||
        scanProfileRef.current?.gameName ||
        (/hay\s*day/i.test(instruction) ? 'Hay Day' : 'Oyun');
      activeMissionPhotosRef.current = [];
      activeMissionMetaRef.current = {
        instruction,
        gameName: inferredGame,
        history,
      };
      const recorder = new GameplayFrameRecorder();
      recorder.start(960, 540);
      recorderRef.current = recorder;

      appendLog({
        kind: 'info',
        title: 'Görev başlatıldı (Video kaydı aktif)',
        detail: instruction,
      });
      speakNarrationThrottled('Hemen başlıyorum Efendim', 'working', true);

      try {
        for (let turn = 1; runTokenRef.current === token; turn += 1) {
          const canContinue = await waitIfPausedOrOwner(token);
          if (!canContinue || runTokenRef.current !== token) return;

          setStepCount(turn);
          const shot = await captureMainPcScreen();
          if (runTokenRef.current !== token) return;
          void recorderRef.current?.pushFrame(shot.imageBase64);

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
            captureSnapshots?: unknown;
            needsVerificationPass?: boolean;
            engine?: string;
            latencyMs?: number;
            error?: string;
            retryable?: boolean;
            isDailyQuota?: boolean;
          };

          const gameAssetsSummary = formatGameAssetsForPrompt(
            gameAssetsRef.current,
            detectedGameNameRef.current || scanProfileRef.current?.gameName
          );

          let data: StepResponsePayload | null = null;
          let lastStepErr = 'Sunucu yanıtı alınamadı.';
          const maxAttempts = 4;

          for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
            if (runTokenRef.current !== token) return;
            let waitMs = 1300;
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
                  openWindows: shot.openWindows,
                  scanProfile: scanProfileRef.current,
                  gameAssetsSummary: gameAssetsSummary || undefined,
                  executedSteps: executedActionsCount,
                  verifyCompletion: verifyNextTurn,
                  stuckHint,
                  scratchpad,
                  history: history.slice(-18),
                  thinkingPreset: presetRef.current,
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

              const isQuotaHit =
                resp.status === 429 ||
                Boolean(parsedBody?.retryable) ||
                lastStepErr.includes('429') ||
                lastStepErr.toLowerCase().includes('kota');

              if (isQuotaHit) {
                waitMs = attempt === 0 ? 4000 : attempt === 1 ? 7000 : 11000;
                sendAgentStatus(
                  `Kota yenileniyor, ${Math.round(waitMs / 1000)} sn bekleniyor...`,
                  'working'
                );
              }
            } catch (fetchErr) {
              lastStepErr =
                fetchErr instanceof Error ? fetchErr.message : 'Ağ bağlantısı kesildi.';
            }

            if (attempt < maxAttempts - 1) {
              if (waitMs <= 1500) {
                sendAgentStatus('Bağlantı yenileniyor...', 'working');
              }
              await sleep(waitMs);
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

          const rawSnapshots = sanitizeGameAssetDetections(data.captureSnapshots);
          const snappedPhotos =
            rawSnapshots.length > 0
              ? await saveGameSnapshotsFromFrame(
                  shot.imageBase64,
                  detectedGameNameRef.current || scanProfileRef.current?.gameName || inferredGame,
                  rawSnapshots
                )
              : [];
          if (snappedPhotos.length > 0) {
            activeMissionPhotosRef.current.push(...snappedPhotos);
          }

          if (data.observation || data.thought || snappedPhotos.length > 0) {
            appendLog({
              kind: 'thought',
              title: data.observation || 'Ekran incelendi',
              detail: data.thought,
              meta: `${data.engine ?? 'gemini'} · ${data.latencyMs ?? 0} ms`,
              ...(snappedPhotos.length > 0 ? { photos: snappedPhotos.slice(0, 6) } : {}),
            });
            if (data.thought) {
              speakNarrationThrottled(data.thought, 'working');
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

          if (actions.length === 1 && actions[0].type === 'done' && verifyNextTurn) {
            setLastPointer(null);
            setRunStatus('done');
            appendLog({
              kind: 'done',
              title: 'Bitti Efendim!',
              detail: actions[0].evidence || actions[0].reason,
            });
            await finalizeMissionRecording({ speakSummary: true, thenDoneVoice: true });
            return;
          }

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
        await finalizeMissionRecording({ speakSummary: false, thenDoneVoice: false });
      }
    },
    [
      appendLog,
      captureMainPcScreen,
      commandInput,
      executeMainPcAction,
      finalizeMissionRecording,
      gameScanActive,
      mode,
      saveGameSnapshotsFromFrame,
      sendAgentStatus,
      sendScanFx,
      speakNarrationThrottled,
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
            <PixelGlobeIcon size={24} scanning={isScanning || gameScanActive} active={isRunning} />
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

        {/* Presets (Default / Plan / Max), Scan (Tara), Voice Narration, Owner Yield */}
        <div className="flex flex-wrap items-center gap-2">
          <ThinkingPresetSelector
            value={activePreset}
            onChange={handlePresetChange}
            disabled={isRunning}
            compact
          />

          <button
            type="button"
            onClick={() => {
              if (isScanning) {
                stopMission();
              } else {
                void startPcScan();
              }
            }}
            disabled={mode !== 'connected' && !isScanning}
            title={
              mode === 'connected'
                ? 'Tüm PC’yi ve açık uygulamaları / oyunları yeşil tarama efektiyle tara'
                : 'Önce Ana PC köprüsüne bağlan'
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
              isScanning
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200 animate-pulse'
                : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/22'
            }`}
          >
            <Radar className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
            <span>{isScanning ? 'Taranıyor...' : 'Tara'}</span>
          </button>

          <button
            type="button"
            aria-pressed={voiceNarration}
            onClick={() => setVoiceNarration((v) => !v)}
            title="Helyume yaptığı işlemleri seslice anlatsın"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              voiceNarration
                ? 'border-[#A8C7FA]/35 bg-[#A8C7FA]/12 text-[#A8C7FA]'
                : 'border-white/[0.08] bg-[#18191D] text-[#868A94] hover:text-white'
            }`}
          >
            {voiceNarration ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Sesli Anlatım</span>
          </button>

          <div className="hidden items-center gap-1 rounded-xl border border-white/[0.08] bg-[#18191D] px-2.5 py-1 text-xs text-[#B8BCC4] xl:inline-flex">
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
                  {gameScanActive && (
                    <>
                      <button
                        type="button"
                        onClick={togglePausePassiveGameScan}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-400/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {gameScanPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                        <span>{gameScanPaused ? 'Devam' : 'Durdur'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={finishPassiveGameScan}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/30 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Square className="h-3 w-3" />
                        <span>Bitir</span>
                      </button>
                    </>
                  )}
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
                {gameScanActive && (
                  <div className="absolute inset-x-4 top-4 z-30 flex items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-[#231E12]/95 px-4 py-2 text-xs text-amber-100 shadow-lg backdrop-blur">
                    <span className="truncate">
                      {gameScanPaused
                        ? 'Pasif oyun taraması duraklatıldı — hazır olduğunda Devam’a bas.'
                        : `Pasif oyun taraması aktif (${detectedGameName || 'Oyun'}) — kontrol sende, resimler sessizce kaydediliyor.`}
                    </span>
                  </div>
                )}

                {ownerOverrideRemaining > 0 && !gameScanActive && (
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
                  <div
                    className={`relative max-h-full max-w-full overflow-hidden rounded-lg border ${
                      isScanning
                        ? 'border-emerald-400 ring-2 ring-emerald-400/50 shadow-[0_0_28px_rgba(16,185,129,0.28)]'
                        : 'border-white/[0.08]'
                    }`}
                  >
                    <img
                      src={`data:image/jpeg;base64,${screenshotBase64}`}
                      alt="Ana bilgisayar canlı ekran görüntüsü"
                      className="block max-h-[72vh] w-auto object-contain"
                    />

                    {/* Green pulsing scan grid & pixelated detection labels in Web monitor */}
                    {isScanning && (
                      <div className="pointer-events-none absolute inset-0 border-2 border-emerald-400/85 bg-emerald-500/[0.08] animate-pulse">
                        {scanBoxes.map((box) => {
                          const left = `${box.x1 / 10}%`;
                          const top = `${box.y1 / 10}%`;
                          const width = `${Math.max(2.4, (box.x2 - box.x1) / 10)}%`;
                          const height = `${Math.max(2.4, (box.y2 - box.y1) / 10)}%`;
                          const itemsText =
                            box.items && box.items.length > 0 ? ` · ${box.items.slice(0, 3).join(', ')}` : '';
                          return (
                            <div
                              key={box.id}
                              style={{ left, top, width, height }}
                              className="absolute border-2 border-emerald-400 bg-emerald-500/20"
                            >
                              <div className="grid h-full w-full grid-cols-4 grid-rows-3 opacity-60">
                                <span className="border border-emerald-400/40 bg-emerald-500/25" />
                                <span className="border border-emerald-400/30" />
                                <span className="border border-emerald-400/40 bg-emerald-500/25" />
                                <span className="border border-emerald-400/30" />
                                <span className="border border-emerald-400/30" />
                                <span className="border border-emerald-400/40 bg-emerald-500/25" />
                                <span className="border border-emerald-400/30" />
                                <span className="border border-emerald-400/40 bg-emerald-500/25" />
                                <span className="border border-emerald-400/40 bg-emerald-500/25" />
                                <span className="border border-emerald-400/30" />
                                <span className="border border-emerald-400/40 bg-emerald-500/25" />
                                <span className="border border-emerald-400/30" />
                              </div>
                              <div className="absolute -top-5 left-0 whitespace-nowrap rounded border border-emerald-400/80 bg-[#052E22]/95 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-100 shadow">
                                {box.label}
                                {itemsText}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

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

        {/* RIGHT CONSOLE: Scan Memory, Understood Goal, Log Stream, Command Input */}
        <aside
          className={`${
            mobilePane === 'console' ? 'flex' : 'hidden lg:flex'
          } min-h-0 flex-col border-l border-white/[0.08] bg-[#16171A]`}
        >
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {/* Persistent PC & Game Scan Memory Panel */}
            <div className="rounded-xl border border-white/[0.08] bg-[#18191D] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                  <Radar className="h-3.5 w-3.5 shrink-0" />
                  <span>Tarama Hafızası</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={mode !== 'connected' || isScanning || isRunning}
                    onClick={() => void startPcScan()}
                    className="rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/22 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {scanProfile ? 'Yeniden Tara' : 'Tara'}
                  </button>
                  {scanProfile && (
                    <button
                      type="button"
                      onClick={() => setScanProfile(null)}
                      aria-label="Tarama hafızasını temizle"
                      title="Tarama hafızasını temizle"
                      className="rounded-lg p-1 text-[#868A94] hover:bg-white/[0.08] hover:text-white cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {scanProfile ? (
                <div className="mt-2.5 space-y-2 text-[11.5px]">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#B8BCC4]">
                    <span>{scanProfile.apps.length} uygulama</span>
                    <span aria-hidden="true">·</span>
                    <span>{scanProfile.gameStations.length} oyun birimi</span>
                    {scanProfile.gameName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-emerald-300">{scanProfile.gameName}</span>
                      </>
                    )}
                  </div>

                  {scanProfile.gameStations.length > 0 && (
                    <div className="space-y-1 border-t border-white/[0.06] pt-2">
                      {scanProfile.gameStations.slice(0, 6).map((st) => (
                        <div key={st.id} className="text-[11px] leading-snug text-[#EAECEF]">
                          <span className="font-medium text-emerald-200">{st.label}</span>
                          {st.items && st.items.length > 0 ? (
                            <span className="text-[#9AA0A6]"> → {st.items.join(', ')}</span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}

                  {scanProfile.apps.length > 0 && (
                    <p className="truncate text-[11px] text-[#868A94]">
                      Açık: {scanProfile.apps.map((a) => a.label).slice(0, 6).join(', ')}
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#868A94]">
                  İlk kullanımda <strong className="text-[#EAECEF]">Tara</strong> butonuna bas:
                  Helyume açık uygulamaları ve oyun binalarını (ör. Fırın → Kurabiye) yeşil
                  pikselli taramayla keşfedip hafızaya kaydeder.
                </p>
              )}
            </div>

            {/* Passive Game Scanner + Saved Assets & Gameplay Videos Panel */}
            <GameMemoryPanel
              assets={gameAssets}
              recordings={gameRecordings}
              connected={mode === 'connected'}
              gameScanActive={gameScanActive}
              gameScanPaused={gameScanPaused}
              isBusy={isRunning || isScanning}
              onStartGameScan={() => void startPassiveGameScan()}
              onTogglePauseGameScan={togglePausePassiveGameScan}
              onFinishGameScan={finishPassiveGameScan}
              onDeleteAsset={(id) => {
                setGameAssets((prev) => prev.filter((a) => a.id !== id));
                void deleteGameAsset(id);
              }}
              onClearAssets={() => {
                setGameAssets([]);
                void clearAllGameAssets();
              }}
              onDeleteRecording={(id) => {
                setGameRecordings((prev) => prev.filter((r) => r.id !== id));
                void deleteGameRecording(id);
              }}
            />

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
                  Helyume ekranında dönen pikselli dünya şeklinde görünür, yaptıklarını seslice
                  söyler ve bitince &ldquo;Bitti Efendim!&rdquo; diye seslenir.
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
                              : entry.kind === 'scan'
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
                    {entry.photos && entry.photos.length > 0 && (
                      <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
                        {entry.photos.map((photo, idx) => (
                          <div
                            key={`${entry.id}-photo-${idx}`}
                            className="w-20 shrink-0 overflow-hidden rounded-lg border border-white/[0.1] bg-[#111214]"
                          >
                            <img
                              src={photo.imageDataUrl}
                              alt={photo.name}
                              className="h-14 w-full object-cover"
                            />
                            <div className="px-1.5 py-0.5">
                              <p className="truncate text-[9.5px] font-medium text-white">
                                {photo.name}
                              </p>
                              <p
                                className={`text-[8.5px] ${
                                  photo.kind === 'machine' ? 'text-amber-300' : 'text-emerald-300'
                                }`}
                              >
                                {photo.kind === 'machine' ? 'Makine' : 'Malzeme'}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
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
