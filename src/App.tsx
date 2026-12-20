import {
  ArrowUpRight,
  Code2,
  Compass,
  LayoutGrid,
  Lightbulb,
  LogIn,
  Menu,
  Monitor,
  PenLine,
  Video,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppsStudioView } from './components/AppsStudioView';
import { AuthModal, type AuthModalMode } from './components/AuthModal';
import { Composer } from './components/Composer';
import { HelyumeLoginView } from './components/HelyumeLoginView';
import { RJLogo } from './components/HelyumeLogo';
import { LiveAssistantModal } from './components/LiveAssistantModal';
import { MessageList } from './components/MessageList';
import { ComposerModelSelector } from './components/ModelSelector';
import { RemotePcControlView } from './components/RemotePcControlView';
import { Sidebar, type AppSectionTab } from './components/Sidebar';
import { ThinkingPresetSelector } from './components/ThinkingPresetSelector';
import { TransitionLoader } from './components/TransitionLoader';
import { prepareMediaAttachment } from './lib/media';
import {
  DEFAULT_THINKING_PRESET,
  GUEST_HELYUME_MODEL,
  PC_CONTROL_MODEL,
  isModelUnlockedForUser,
  isPcControlModel,
  resolveAccessibleHelyumeModel,
  resolveThinkingPreset,
  type HelyumeModelId,
  type ThinkingPreset,
} from './lib/models';
import {
  deleteCloudConversation,
  ensureUserProfile,
  fetchConversationMessages,
  persistConversationMessages,
  signOutAccount,
  subscribeAuthState,
  subscribeUserConversations,
  updateCloudConversationModel,
  updateCloudConversationTitle,
} from './lib/firebase';
import {
  formatFriendlyApiError,
  parseSseChunk,
  type ChatTurn,
  type MediaAttachmentInput,
} from './lib/research';
import {
  buildAttachmentSummary,
  deriveConversationTitle,
  loadConversations,
  sanitizeConversationTitle,
  saveConversations,
  type ChatAttachment,
  type ChatMessage,
  type Conversation,
} from './lib/storage';

const MIN_THINKING_DISPLAY_MS = 0;
const TRANSITION_LOADER_MS = 380;

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

const QUICK_STARTERS = [
  {
    id: 'code',
    kicker: 'Kodlama',
    label: 'Kod yaz ve açıkla',
    prompt: 'TypeScript ile temiz bir debounce fonksiyonu yaz ve nasıl çalıştığını kısaca açıkla.',
    icon: Code2,
  },
  {
    id: 'plan',
    kicker: 'Strateji',
    label: 'Haftalık plan oluştur',
    prompt: 'Günde 2 saat ayırarak React öğrenmek için 6 maddelik pratik bir çalışma planı hazırla.',
    icon: Compass,
  },
  {
    id: 'idea',
    kicker: 'Üretim',
    label: 'Yeni fikirler üret',
    prompt: 'Günlük hayatı kolaylaştıran 5 yaratıcı web uygulaması fikri öner.',
    icon: Lightbulb,
  },
  {
    id: 'write',
    kicker: 'İletişim',
    label: 'Metni düzenle',
    prompt: 'Yeni bir proje fikrini ekip arkadaşlarıma kısaca anlatan profesyonel bir mesaj taslağı yaz.',
    icon: PenLine,
  },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode | null>(null);
  const [verifiedGmail, setVerifiedGmail] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppSectionTab>('chat');
  const [pcControlInitialCommand, setPcControlInitialCommand] = useState<string | undefined>(
    undefined
  );
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loadingConvId, setLoadingConvId] = useState<string | null>(null);

  const [selectedModel, setSelectedModel] = useState<HelyumeModelId>(GUEST_HELYUME_MODEL);
  const [thinkingPreset, setThinkingPreset] = useState<ThinkingPreset>(() => {
    try {
      return resolveThinkingPreset(window.localStorage.getItem('rj_helyume_thinking_preset_v1'));
    } catch {
      return DEFAULT_THINKING_PRESET;
    }
  });
  const [input, setInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isLiveOpen, setIsLiveOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [streamingConvId, setStreamingConvId] = useState<string | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const conversationsRef = useRef<Conversation[]>(conversations);
  const activeIdRef = useRef<string | null>(activeId);
  const streamingConvIdRef = useRef<string | null>(streamingConvId);
  const userRef = useRef<User | null>(user);
  const resolvedTitlesRef = useRef<Map<string, string>>(new Map());

  conversationsRef.current = conversations;
  activeIdRef.current = activeId;
  streamingConvIdRef.current = streamingConvId;
  userRef.current = user;

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  );

  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem('rj_helyume_thinking_preset_v1', thinkingPreset);
    } catch {
      // Ignore storage error
    }
  }, [thinkingPreset]);

  useEffect(() => {
    const unsubscribe = subscribeAuthState((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void ensureUserProfile(nextUser).catch(() => {});
      } else {
        setConversations(loadConversations());
        setActiveId(null);
        setSelectedModel(GUEST_HELYUME_MODEL);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  const navigateWithLoader = (action: () => void) => {
    if (transitionTimerRef.current !== null) {
      clearTimeout(transitionTimerRef.current);
    }
    setIsMobileSidebarOpen(false);
    setIsTransitioning(true);
    transitionTimerRef.current = window.setTimeout(() => {
      transitionTimerRef.current = null;
      action();
      setIsTransitioning(false);
    }, TRANSITION_LOADER_MS);
  };

  useEffect(() => {
    if (!user) return;
    setConversations([]);
    const unsubscribe = subscribeUserConversations(user.uid, (cloudList) => {
      setConversations((prev) => {
        const prevMap = new Map(prev.map((c) => [c.id, c]));
        const cloudIds = new Set(cloudList.map((c) => c.id));
        const merged = cloudList.map((cloudConv) => {
          const existing = prevMap.get(cloudConv.id);
          return existing
            ? {
                ...cloudConv,
                messages: existing.messages,
              }
            : cloudConv;
        });
        for (const existing of prev) {
          if (
            !cloudIds.has(existing.id) &&
            (existing.id === activeIdRef.current || existing.id === streamingConvIdRef.current)
          ) {
            merged.unshift(existing);
          }
        }
        return merged;
      });
    });
    return unsubscribe;
  }, [user?.uid]);

  useEffect(() => {
    if (authReady && !user) {
      saveConversations(conversations);
    }
  }, [conversations, user, authReady]);

  useEffect(() => {
    if (activeConversation) {
      setSelectedModel(resolveAccessibleHelyumeModel(activeConversation.model, Boolean(user)).id);
    }
  }, [activeConversation?.id, user]);

  const scrollToBottom = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  };

  useEffect(() => {
    if (activeTab === 'chat' && activeConversation && activeConversation.messages.length > 0) {
      scrollToBottom();
    }
  }, [activeConversation?.messages.length, streamingConvId, activeTab]);

  const handleModelChange = (modelId: HelyumeModelId) => {
    const authenticated = Boolean(user);
    if (!isModelUnlockedForUser(modelId, authenticated)) {
      setAuthModalMode('login');
      return;
    }
    setSelectedModel(modelId);

    if (isPcControlModel(modelId)) {
      if (streamingConvId) {
        abortRef.current?.abort();
        setStreamingConvId(null);
      }
      setActiveTab('pc-control');
      return;
    }

    if (activeTab === 'pc-control') {
      setActiveTab('chat');
    }

    if (activeId) {
      setConversations((prev) =>
        prev.map((c) => (c.id === activeId ? { ...c, model: modelId } : c))
      );
      if (user) {
        void updateCloudConversationModel(user.uid, activeId, modelId).catch(() => {});
      }
    }
  };

  const handleSelectTabWithLoader = (nextTab: AppSectionTab) => {
    setIsMobileSidebarOpen(false);
    if (nextTab === 'pc-control') {
      if (streamingConvId) {
        abortRef.current?.abort();
        setStreamingConvId(null);
      }
      if (!isPcControlModel(selectedModel)) {
        setSelectedModel(PC_CONTROL_MODEL);
      }
    } else if (isPcControlModel(selectedModel)) {
      setSelectedModel(GUEST_HELYUME_MODEL);
    }
    if (nextTab === activeTab) return;
    navigateWithLoader(() => {
      setActiveTab(nextTab);
    });
  };

  const handleNewChat = () => {
    setIsMobileSidebarOpen(false);
    if (streamingConvId) {
      abortRef.current?.abort();
      setStreamingConvId(null);
    }
    setActiveId(null);
    setLoadingConvId(null);
    setInput('');
    setPendingAttachments([]);
    setAttachmentError(null);
    setActiveTab('chat');
  };

  const handleAddFiles = async (fileList: FileList | File[]) => {
    setAttachmentError(null);
    const incomingFiles = Array.from(fileList);
    if (incomingFiles.length === 0) return;

    const remainingSlots = Math.max(0, 4 - pendingAttachments.length);
    if (remainingSlots === 0) {
      setAttachmentError('Bir mesajda en fazla 4 görsel veya video ekleyebilirsiniz.');
      return;
    }

    const added: ChatAttachment[] = [];
    for (const file of incomingFiles.slice(0, remainingSlots)) {
      try {
        const prepared = await prepareMediaAttachment(file);
        added.push(prepared);
      } catch (err) {
        setAttachmentError(err instanceof Error ? err.message : 'Dosya eklenemedi.');
      }
    }
    if (added.length > 0) {
      setPendingAttachments((prev) => [...prev, ...added].slice(0, 4));
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachmentError(null);
    setPendingAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSelectChat = (id: string) => {
    setIsMobileSidebarOpen(false);
    if (streamingConvId && streamingConvId !== id) {
      abortRef.current?.abort();
      setStreamingConvId(null);
    }
    setActiveId(id);
    setActiveTab('chat');

    const currentUser = userRef.current;
    const target = conversationsRef.current.find((c) => c.id === id);
    if (currentUser && target && target.messages.length === 0) {
      setLoadingConvId(id);
      void fetchConversationMessages(currentUser.uid, id)
        .then((loadedMessages) => {
          setConversations((prev) =>
            prev.map((c) => (c.id === id ? { ...c, messages: loadedMessages } : c))
          );
        })
        .finally(() => {
          setLoadingConvId((prev) => (prev === id ? null : prev));
        });
    }
  };

  const handleRenameChat = (id: string, nextTitle: string) => {
    const cleanTitle = sanitizeConversationTitle(nextTitle, '');
    if (!cleanTitle) return;
    resolvedTitlesRef.current.set(id, cleanTitle);
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, title: cleanTitle } : c))
    );
    const currentUser = userRef.current;
    if (currentUser) {
      void updateCloudConversationTitle(currentUser.uid, id, cleanTitle).catch(() => {});
    }
  };

  const requestAiConversationTitle = async (
    targetConvId: string,
    promptForTitle: string,
    fallbackTitle: string
  ) => {
    try {
      const response = await fetch('/api/chat/title', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: promptForTitle }),
      });
      if (!response.ok) return;
      const data = (await response.json()) as { title?: string };
      const aiTitle = sanitizeConversationTitle(data?.title, fallbackTitle);
      if (!aiTitle) return;

      const existingManual = resolvedTitlesRef.current.get(targetConvId);
      if (existingManual && existingManual !== fallbackTitle) return;

      resolvedTitlesRef.current.set(targetConvId, aiTitle);
      setConversations((prev) =>
        prev.map((c) => (c.id === targetConvId ? { ...c, title: aiTitle } : c))
      );

      const currentUser = userRef.current;
      if (currentUser) {
        void updateCloudConversationTitle(currentUser.uid, targetConvId, aiTitle).catch(() => {});
      }
    } catch {
      // Keep local fallback title silently when offline or unavailable
    }
  };

  const handleDeleteChat = (id: string) => {
    resolvedTitlesRef.current.delete(id);
    if (streamingConvId === id) {
      abortRef.current?.abort();
      setStreamingConvId(null);
    }
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeId === id) {
      setActiveId(null);
    }
    if (user) {
      void deleteCloudConversation(user.uid, id);
    }
  };

  const handleSignOut = async () => {
    if (streamingConvId) {
      abortRef.current?.abort();
      setStreamingConvId(null);
    }
    await signOutAccount();
    setVerifiedGmail(null);
    setActiveId(null);
    setIsMobileSidebarOpen(false);
  };

  const handleStop = () => {
    abortRef.current?.abort();
    if (!streamingConvId) return;
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== streamingConvId) return c;
        return {
          ...c,
          messages: c.messages.map((m) =>
            m.phase === 'thinking' || m.phase === 'streaming'
              ? { ...m, phase: 'done' as const }
              : m
          ),
        };
      })
    );
    setStreamingConvId(null);
  };

  const updateAssistantMessage = (
    convId: string,
    assistantId: string,
    updater: (msg: ChatMessage) => ChatMessage
  ) => {
    setConversations((prev) =>
      prev.map((conv) => {
        if (conv.id !== convId) return conv;
        return {
          ...conv,
          updatedAt: Date.now(),
          messages: conv.messages.map((m) => (m.id === assistantId ? updater(m) : m)),
        };
      })
    );
  };

  const streamToAssistant = async (
    targetConvId: string,
    assistantId: string,
    historyTurns: ChatTurn[],
    modelToUse: HelyumeModelId,
    cloudContext?: {
      title: string;
      isNewConversation: boolean;
      userMessage: ChatMessage;
    }
  ) => {
    setStreamingConvId(targetConvId);
    const controller = new AbortController();
    abortRef.current = controller;
    const streamStartedAt = Date.now();
    let deltaUnlocked = false;
    let pendingDeltaText = '';
    let unlockTimer: number | null = null;
    let pendingDoneEvent: { engine: 'api' | 'none'; durationMs: number } | null = null;

    const flushPendingDelta = () => {
      if (!pendingDeltaText || controller.signal.aborted) return;
      const chunkToFlush = pendingDeltaText;
      pendingDeltaText = '';
      updateAssistantMessage(targetConvId, assistantId, (msg) => ({
        ...msg,
        phase: 'streaming',
        content: msg.content + chunkToFlush,
      }));
      scrollToBottom();
    };

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyTurns,
          model: modelToUse,
          thinkingPreset,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errPayload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errPayload?.error || `Sunucu hatası (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let carry = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const textChunk = decoder.decode(value, { stream: true });
        const parsed = parseSseChunk(textChunk, carry);
        carry = parsed.carry;

        for (const ev of parsed.events) {
          if (ev.type === 'status') {
            updateAssistantMessage(targetConvId, assistantId, (msg) => ({
              ...msg,
              phase: ev.phase,
              statusLabel: ev.label,
              error: undefined,
              content: ev.phase === 'thinking' ? '' : msg.content,
            }));
          } else if (ev.type === 'delta') {
            const elapsed = Date.now() - streamStartedAt;
            if (!deltaUnlocked && elapsed < MIN_THINKING_DISPLAY_MS) {
              pendingDeltaText += ev.text;
              if (unlockTimer === null) {
                unlockTimer = window.setTimeout(() => {
                  unlockTimer = null;
                  deltaUnlocked = true;
                  flushPendingDelta();
                }, MIN_THINKING_DISPLAY_MS - elapsed);
              }
            } else {
              deltaUnlocked = true;
              if (pendingDeltaText) {
                pendingDeltaText += ev.text;
                flushPendingDelta();
              } else {
                updateAssistantMessage(targetConvId, assistantId, (msg) => ({
                  ...msg,
                  phase: 'streaming',
                  content: msg.content + ev.text,
                }));
                scrollToBottom();
              }
            }
          } else if (ev.type === 'done') {
            if (!deltaUnlocked && pendingDeltaText) {
              pendingDoneEvent = { engine: ev.engine, durationMs: ev.durationMs };
            } else {
              updateAssistantMessage(targetConvId, assistantId, (msg) => ({
                ...msg,
                phase: 'done',
                engine: msg.engine ?? ev.engine,
                durationMs: ev.durationMs,
              }));
            }
          } else if (ev.type === 'error') {
            if (unlockTimer !== null) {
              clearTimeout(unlockTimer);
              unlockTimer = null;
            }
            pendingDeltaText = '';
            updateAssistantMessage(targetConvId, assistantId, (msg) => ({
              ...msg,
              phase: 'error',
              error: formatFriendlyApiError(ev.message),
            }));
          }
        }
      }

      if (pendingDeltaText && !controller.signal.aborted) {
        const remaining = Math.max(0, MIN_THINKING_DISPLAY_MS - (Date.now() - streamStartedAt));
        if (remaining > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, remaining));
        }
        if (!controller.signal.aborted) {
          deltaUnlocked = true;
          flushPendingDelta();
        }
      }

      if (pendingDoneEvent && !controller.signal.aborted) {
        const doneEv = pendingDoneEvent;
        updateAssistantMessage(targetConvId, assistantId, (msg) => ({
          ...msg,
          phase: 'done',
          engine: msg.engine ?? doneEv.engine,
          durationMs: doneEv.durationMs,
        }));
      }

      updateAssistantMessage(targetConvId, assistantId, (msg) =>
        msg.phase === 'done' || msg.phase === 'error' ? msg : { ...msg, phase: 'done' }
      );
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        updateAssistantMessage(targetConvId, assistantId, (msg) => ({
          ...msg,
          phase: 'error',
          error: formatFriendlyApiError(error),
        }));
      }
    } finally {
      if (unlockTimer !== null) {
        clearTimeout(unlockTimer);
        unlockTimer = null;
      }
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setStreamingConvId(null);

      const currentUser = userRef.current;
      if (currentUser && cloudContext) {
        const latestConv = conversationsRef.current.find((c) => c.id === targetConvId);
        const latestAsst = latestConv?.messages.find((m) => m.id === assistantId);
        const titleToPersist =
          resolvedTitlesRef.current.get(targetConvId) ??
          latestConv?.title ??
          cloudContext.title;
        if (latestAsst && latestAsst.content.trim().length > 0) {
          void persistConversationMessages({
            userId: currentUser.uid,
            conversationId: targetConvId,
            title: titleToPersist,
            model: modelToUse,
            isNewConversation: cloudContext.isNewConversation,
            userMessage: cloudContext.userMessage,
            assistantMessage: latestAsst,
          });
        }
      }
    }
  };

  const toApiAttachments = (items?: ChatAttachment[]): MediaAttachmentInput[] | undefined => {
    if (!items || items.length === 0) return undefined;
    const mapped = items
      .filter((att) => typeof att.dataBase64 === 'string' && att.dataBase64.length > 0)
      .map((att) => ({
        kind: att.kind,
        mimeType: att.mimeType,
        dataBase64: att.dataBase64!,
        name: att.name,
      }));
    return mapped.length > 0 ? mapped : undefined;
  };

  const runPrompt = async (promptText: string, overrideConvId?: string) => {
    const trimmed = promptText.trim();
    const currentAttachments = overrideConvId === undefined ? pendingAttachments : [];
    if ((!trimmed && currentAttachments.length === 0) || streamingConvId) return;

    setActiveTab('chat');
    const targetConvId = overrideConvId ?? activeId ?? createId('conv');
    const existingConv = conversations.find((c) => c.id === targetConvId);
    const validPriorTurns: ChatTurn[] = (existingConv?.messages ?? [])
      .filter((m) => (m.content.trim().length > 0 || (m.attachments?.length ?? 0) > 0) && !m.error)
      .map((m) => ({
        role: m.role,
        content: m.content,
        ...(toApiAttachments(m.attachments) ? { attachments: toApiAttachments(m.attachments) } : {}),
      }));

    const attachmentSummary = buildAttachmentSummary(currentAttachments);
    const displayText = trimmed;

    const userMsg: ChatMessage = {
      id: createId('msg'),
      role: 'user',
      content: displayText,
      ...(currentAttachments.length > 0 ? { attachments: currentAttachments } : {}),
      ...(attachmentSummary ? { attachmentSummary } : {}),
    };
    const rawModel = resolveAccessibleHelyumeModel(selectedModel, Boolean(userRef.current)).id;
    const effectiveModel = isPcControlModel(rawModel) ? GUEST_HELYUME_MODEL : rawModel;

    const assistantId = createId('msg');
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      model: effectiveModel,
      phase: 'thinking',
      statusLabel: 'RJ-Helyume düşünüyor',
    };

    const apiAttachments = toApiAttachments(currentAttachments);
    const historyTurns: ChatTurn[] = [
      ...validPriorTurns,
      {
        role: 'user',
        content: displayText,
        ...(apiAttachments ? { attachments: apiAttachments } : {}),
      },
    ];

    const titleSeed = trimmed || attachmentSummary || currentAttachments[0]?.name || 'Medya Analizi';
    const convTitle = deriveConversationTitle(titleSeed);
    const resolvedTitle = existingConv?.title ?? convTitle;

    if (existingConv) {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                model: effectiveModel,
                updatedAt: Date.now(),
                messages: [...c.messages, userMsg, assistantPlaceholder],
              }
            : c
        )
      );
    } else {
      resolvedTitlesRef.current.set(targetConvId, resolvedTitle);
      const newConv: Conversation = {
        id: targetConvId,
        title: resolvedTitle,
        model: effectiveModel,
        updatedAt: Date.now(),
        messages: [userMsg, assistantPlaceholder],
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveId(targetConvId);
      void requestAiConversationTitle(targetConvId, titleSeed, resolvedTitle);
    }

    setInput('');
    setPendingAttachments([]);
    setAttachmentError(null);
    await streamToAssistant(targetConvId, assistantId, historyTurns, effectiveModel, {
      title: resolvedTitle,
      isNewConversation: !existingConv,
      userMessage: userMsg,
    });
  };

  const handleLaunchAppInPlayground = (promptText: string) => {
    const clean = promptText.trim();
    navigateWithLoader(() => {
      const freshConvId = createId('conv');
      setActiveId(null);
      if (isPcControlModel(selectedModel)) {
        setSelectedModel(GUEST_HELYUME_MODEL);
      }
      setActiveTab('chat');
      if (clean) {
        void runPrompt(clean, freshConvId);
      }
    });
  };

  const handleLaunchAppInPcControl = (promptText: string) => {
    const clean = promptText.trim();
    if (streamingConvId) {
      abortRef.current?.abort();
      setStreamingConvId(null);
    }
    setPcControlInitialCommand(clean || undefined);
    setSelectedModel(PC_CONTROL_MODEL);
    navigateWithLoader(() => {
      setActiveTab('pc-control');
    });
  };

  const handleRetryMessage = (failedAssistantId: string) => {
    if (!activeConversation || streamingConvId) return;
    const idx = activeConversation.messages.findIndex((m) => m.id === failedAssistantId);
    if (idx === -1) return;

    const priorMessages = activeConversation.messages.slice(0, idx);
    const historyTurns: ChatTurn[] = priorMessages
      .filter((m) => (m.content.trim().length > 0 || (m.attachments?.length ?? 0) > 0) && !m.error)
      .map((m) => ({
        role: m.role,
        content: m.content,
        ...(toApiAttachments(m.attachments) ? { attachments: toApiAttachments(m.attachments) } : {}),
      }));

    const lastUserTurn = [...historyTurns].reverse().find((t) => t.role === 'user');
    if (!lastUserTurn) return;

    const userMsg = [...priorMessages].reverse().find((m) => m.role === 'user');
    const rawModel = resolveAccessibleHelyumeModel(selectedModel, Boolean(userRef.current)).id;
    const effectiveModel = isPcControlModel(rawModel) ? GUEST_HELYUME_MODEL : rawModel;

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? {
              ...c,
              model: effectiveModel,
              updatedAt: Date.now(),
              messages: c.messages.map((m) =>
                m.id === failedAssistantId
                  ? {
                      ...m,
                      content: '',
                      error: undefined,
                      durationMs: undefined,
                      engine: undefined,
                      model: effectiveModel,
                      phase: 'thinking' as const,
                      statusLabel: 'RJ-Helyume düşünüyor',
                    }
                  : m
              ),
            }
          : c
      )
    );

    void streamToAssistant(
      activeConversation.id,
      failedAssistantId,
      historyTurns,
      effectiveModel,
      userMsg
        ? {
            title: activeConversation.title,
            isNewConversation: false,
            userMessage: userMsg,
          }
        : undefined
    );
  };

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsMobileSidebarOpen((v) => !v);
    } else {
      setIsSidebarOpen((v) => !v);
    }
  };

  const isStreaming = streamingConvId !== null;
  const userLabel =
    user?.displayName?.trim() || user?.email?.split('@')[0] || 'Giriş yap';
  const userFirstName = user?.displayName?.trim().split(/\s+/)[0] || '';
  const userSublabel = user?.email ?? 'Misafir modu · Flash açık';

  const effectiveSelectedModel = resolveAccessibleHelyumeModel(
    selectedModel,
    Boolean(user)
  ).id;

  const isChatEmpty =
    activeTab === 'chat' &&
    (!loadingConvId || loadingConvId !== activeId) &&
    (!activeConversation || activeConversation.messages.length === 0);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#111214] text-[#EAECEF]">
      {/* Collapsible LEFT sidebar */}
      <Sidebar
        isOpen={isSidebarOpen}
        isMobileOpen={isMobileSidebarOpen}
        activeTab={activeTab}
        isAuthenticated={Boolean(user)}
        userLabel={user ? userLabel : 'Giriş yap'}
        userSublabel={userSublabel}
        conversations={conversations}
        activeId={activeId}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onNavigateTab={(tab) => handleSelectTabWithLoader(tab === 'home' ? 'chat' : tab)}
        onNewChat={handleNewChat}
        onSelectChat={handleSelectChat}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
      />

      {/* Right Main Column */}
      <div className="flex min-w-0 flex-1 flex-col h-full bg-[#111214]">
        {/* Crisp 3-Zone Top Bar */}
        <header className="shrink-0 h-14 flex items-center justify-between gap-4 border-b border-white/[0.06] px-3 sm:px-5 bg-[#111214]/95 backdrop-blur-sm z-20">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleToggleSidebar}
              aria-label="Kenar çubuğunu aç veya kapat"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#B8BCC4] hover:bg-[#22242A] hover:text-white transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-4.5 h-4.5" />
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              className={`inline-flex items-center gap-2 rounded-xl px-2 py-1 hover:bg-[#22242A]/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isSidebarOpen ? 'md:hidden' : ''
              }`}
            >
              <RJLogo className="w-5 h-5 block shrink-0" />
              <span className="font-display text-[16.5px] font-semibold tracking-tight text-white">
                RJ-Helyume
              </span>
            </button>

            <div className="hidden sm:inline-flex items-center gap-2">
              <ComposerModelSelector
                selectedModel={effectiveSelectedModel}
                onSelect={handleModelChange}
                isAuthenticated={Boolean(user)}
                onRequireAuth={() => setAuthModalMode('login')}
                disabled={isStreaming}
                align="left"
                direction="down"
                variant="topbar"
              />
              {activeTab !== 'pc-control' && (
                <ThinkingPresetSelector
                  value={thinkingPreset}
                  onChange={setThinkingPreset}
                  disabled={isStreaming}
                  compact
                />
              )}
            </div>

            {activeTab === 'apps' ? (
              <span className="hidden lg:inline-block text-[13px] text-[#868A94] pl-2.5 border-l border-white/10">
                Apps
              </span>
            ) : activeTab === 'chat' && activeConversation ? (
              <span className="hidden lg:inline-block truncate max-w-[260px] text-[13px] text-[#868A94] pl-2.5 border-l border-white/10">
                {activeConversation.title}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectTabWithLoader(activeTab === 'apps' ? 'chat' : 'apps')}
              aria-current={activeTab === 'apps' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'apps'
                  ? 'bg-[#22242A] text-[#A8C7FA]'
                  : 'text-[#B8BCC4] hover:bg-[#22242A] hover:text-white'
              }`}
            >
              <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Apps</span>
            </button>

            <button
              type="button"
              onClick={() => setIsLiveOpen(true)}
              aria-label="Canlı görüşmeyi başlat"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-medium text-[#B8BCC4] hover:bg-[#22242A] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Video className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Canlı</span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => handleSelectTabWithLoader('login')}
                aria-label="Hesap ayarları"
                className="inline-flex items-center gap-2 rounded-xl pl-1.5 pr-2.5 py-1 hover:bg-[#22242A] transition-colors shrink-0 cursor-pointer"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={userLabel}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-lg object-cover"
                  />
                ) : (
                  <span className="w-7 h-7 rounded-lg bg-[#A8C7FA] text-[#062E6F] flex items-center justify-center text-xs font-semibold">
                    {userLabel[0]?.toUpperCase() ?? 'R'}
                  </span>
                )}
                <span className="hidden md:inline max-w-[110px] truncate text-[13px] font-medium text-[#EAECEF]">
                  {userLabel}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalMode('login')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#A8C7FA] hover:bg-[#C2D7FC] text-[#062E6F] px-3.5 py-1.5 text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Giriş yap</span>
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Content Region */}
        <main
          ref={scrollContainerRef}
          className={`relative flex-1 ${
            activeTab === 'pc-control' ? 'overflow-hidden' : 'overflow-y-auto'
          } ${isChatEmpty ? 'rj-canvas-ambient' : ''}`}
        >
          {activeTab === 'pc-control' ? (
            isPcControlModel(effectiveSelectedModel) ? (
              <RemotePcControlView
                initialCommand={pcControlInitialCommand}
                thinkingPreset={thinkingPreset}
                onChangeThinkingPreset={setThinkingPreset}
                onBackToChat={() => {
                  setSelectedModel(GUEST_HELYUME_MODEL);
                  setActiveTab('chat');
                }}
              />
            ) : (
              <div className="mx-auto flex min-h-full w-full max-w-lg flex-col items-center justify-center px-6 py-12 text-center">
                <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#18191D] border border-white/10 text-[#A8C7FA]">
                  <Monitor className="w-7 h-7" />
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#F1F3F4]">
                  Önce RJ-Helyume Control modelini seç
                </h1>
                <p className="mt-2.5 text-sm leading-relaxed text-[#B8BCC4]">
                  Uzaktan PC kontrolünü başlatmak için yukarıdaki model menüsünden{' '}
                  <strong className="text-[#F1F3F4]">RJ-Helyume Control</strong> seçeneğini
                  aktif etmen gerekiyor.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleModelChange(PC_CONTROL_MODEL)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#A8C7FA] hover:bg-[#C2D7FC] px-5 py-2.5 text-sm font-medium text-[#062E6F] transition-colors cursor-pointer"
                  >
                    <Monitor className="w-4 h-4" />
                    <span>RJ-Helyume Control Modelini Seç</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('chat')}
                    className="rounded-xl bg-[#18191D] hover:bg-[#22242A] border border-white/[0.08] px-4 py-2.5 text-sm font-medium text-[#B8BCC4] transition-colors cursor-pointer"
                  >
                    Playground&apos;a Dön
                  </button>
                </div>
              </div>
            )
          ) : activeTab === 'apps' ? (
            <AppsStudioView
              onLaunchPlayground={handleLaunchAppInPlayground}
              onLaunchPcControl={handleLaunchAppInPcControl}
              onOpenLive={() => setIsLiveOpen(true)}
            />
          ) : activeTab === 'login' ? (
            <HelyumeLoginView
              user={user}
              verifiedGmail={verifiedGmail}
              onVerifiedGmail={setVerifiedGmail}
              onSignOut={handleSignOut}
              onGoToChat={() => handleSelectTabWithLoader('chat')}
              onGoToApps={() => handleSelectTabWithLoader('apps')}
            />
          ) : loadingConvId && loadingConvId === activeId ? (
            <div className="flex min-h-full items-center justify-center px-6 py-12">
              <p className="text-sm text-[#868A94]">Oturum yükleniyor...</p>
            </div>
          ) : isChatEmpty ? (
            /* Centered AI Studio Playground Prompt Canvas + Starter Grid */
            <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col items-center justify-center px-4 sm:px-6 py-10">
              <div className="w-full max-w-[740px] mb-7 sm:mb-8">
                <p className="text-xs font-medium text-[#A8C7FA] mb-2">
                  RJ-Helyume Studio · Playground
                </p>
                <h1 className="rj-greeting-gradient inline-block font-display text-4xl sm:text-[50px] font-semibold tracking-tight leading-[1.12]">
                  {userFirstName ? `Merhaba, ${userFirstName}` : 'Bugün ne inşa edelim?'}
                </h1>
                <p className="mt-2 font-display text-xl sm:text-[26px] font-normal tracking-tight text-[#868A94]">
                  Kodla, analiz et, uygulama başlat veya bilgisayarını yönet.
                </p>
              </div>

              <Composer
                value={input}
                onChange={setInput}
                onSubmit={() => runPrompt(input)}
                onStop={handleStop}
                isStreaming={isStreaming}
                selectedModel={effectiveSelectedModel}
                onSelectModel={handleModelChange}
                thinkingPreset={thinkingPreset}
                onChangeThinkingPreset={setThinkingPreset}
                isAuthenticated={Boolean(user)}
                onRequireAuth={() => setAuthModalMode('login')}
                attachments={pendingAttachments}
                onAddFiles={handleAddFiles}
                onRemoveAttachment={handleRemoveAttachment}
                attachmentError={attachmentError}
                onOpenLiveAssistant={() => setIsLiveOpen(true)}
                variant="centered"
              />

              <div className="mt-5 grid w-full max-w-[740px] grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {QUICK_STARTERS.map((starter) => {
                  const Icon = starter.icon;
                  return (
                    <button
                      key={starter.id}
                      type="button"
                      onClick={() => void runPrompt(starter.prompt)}
                      className="group flex flex-col justify-between gap-4 rounded-xl bg-[#18191D] hover:bg-[#1E2026] border border-white/[0.07] hover:border-white/[0.16] p-4 text-left transition-[background-color,border-color,transform] duration-150 hover:-translate-y-0.5 cursor-pointer"
                    >
                      <div className="space-y-1">
                        <span className="block text-[11px] font-medium text-[#868A94]">
                          {starter.kicker}
                        </span>
                        <span className="block text-[13.5px] font-medium leading-snug text-[#EAECEF]">
                          {starter.label}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#868A94] group-hover:text-[#A8C7FA] transition-colors">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                        <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex w-full max-w-[740px] items-center justify-between text-xs text-[#868A94]">
                <span>Hazır uygulama şablonları ve masaüstü otomasyonları için Apps sekmesini aç.</span>
                <button
                  type="button"
                  onClick={() => handleSelectTabWithLoader('apps')}
                  className="inline-flex items-center gap-1 font-medium text-[#A8C7FA] hover:text-[#C2D7FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Apps&apos;e Git</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <MessageList messages={activeConversation!.messages} onRetry={handleRetryMessage} />
          )}
        </main>

        {/* Bottom floating composer only when inside an active conversation */}
        {activeTab === 'chat' && !isChatEmpty ? (
          <Composer
            value={input}
            onChange={setInput}
            onSubmit={() => runPrompt(input)}
            onStop={handleStop}
            isStreaming={isStreaming}
            selectedModel={effectiveSelectedModel}
            onSelectModel={handleModelChange}
            thinkingPreset={thinkingPreset}
            onChangeThinkingPreset={setThinkingPreset}
            isAuthenticated={Boolean(user)}
            onRequireAuth={() => setAuthModalMode('login')}
            attachments={pendingAttachments}
            onAddFiles={handleAddFiles}
            onRemoveAttachment={handleRemoveAttachment}
            attachmentError={attachmentError}
            onOpenLiveAssistant={() => setIsLiveOpen(true)}
            variant="docked"
          />
        ) : null}
      </div>

      <TransitionLoader visible={isTransitioning} />

      <AuthModal
        isOpen={authModalMode !== null}
        initialMode={authModalMode ?? 'login'}
        user={user}
        verifiedGmail={verifiedGmail}
        onVerifiedGmail={setVerifiedGmail}
        onClose={() => setAuthModalMode(null)}
      />

      <LiveAssistantModal isOpen={isLiveOpen} onClose={() => setIsLiveOpen(false)} />
    </div>
  );
}
