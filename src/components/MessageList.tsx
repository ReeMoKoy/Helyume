import { Check, Copy, Film, Image as ImageIcon, RotateCcw, Square, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChatMessage } from '../lib/storage';
import { RJLogo } from './HelyumeLogo';
import { MarkdownContent } from './MarkdownContent';
import { ResearchIndicator } from './ResearchIndicator';

interface MessageListProps {
  messages: ChatMessage[];
  onRetry?: (assistantMessageId: string) => void;
}

function CopyResponseButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label="Yanıtı kopyala"
      title="Yanıtı kopyala"
      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#868A94] hover:bg-[#22242A] hover:text-[#EAECEF] transition-colors cursor-pointer"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-[#A8C7FA]" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
      <span>{copied ? 'Kopyalandı' : 'Kopyala'}</span>
    </button>
  );
}

function SpeakResponseButton({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleToggleSpeak = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    const plain = text
      .replace(/```[\s\S]*?```/g, ' kod bloğu ')
      .replace(/[`*_#>-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200);
    if (!plain) return;

    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(plain);
      utter.lang = 'tr-TR';
      utter.rate = 1.02;
      utter.onend = () => setSpeaking(false);
      utter.onerror = () => setSpeaking(false);
      setSpeaking(true);
      window.speechSynthesis.speak(utter);
    } catch {
      setSpeaking(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggleSpeak}
      aria-label={speaking ? 'Sesli okumayı durdur' : 'Yanıtı sesli dinle'}
      title={speaking ? 'Sesli okumayı durdur' : 'Yanıtı sesli dinle'}
      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition-colors cursor-pointer ${
        speaking
          ? 'bg-[#A8C7FA]/15 text-[#A8C7FA]'
          : 'text-[#868A94] hover:bg-[#22242A] hover:text-[#EAECEF]'
      }`}
    >
      {speaking ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
      <span>{speaking ? 'Durdur' : 'Dinle'}</span>
    </button>
  );
}

export function MessageList({ messages, onRetry }: MessageListProps) {
  return (
    <div className="mx-auto w-full max-w-[740px] px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      {messages.map((msg) => {
        if (msg.role === 'user') {
          const hasLiveAttachments = Boolean(msg.attachments && msg.attachments.length > 0);
          return (
            <section
              key={msg.id}
              aria-label="Sorunuz"
              className="flex flex-col items-end gap-2"
            >
              {hasLiveAttachments ? (
                <div className="flex flex-wrap justify-end gap-2 max-w-[85%]">
                  {msg.attachments!.map((att) =>
                    att.kind === 'image' && att.previewUrl ? (
                      <img
                        key={att.id}
                        src={att.previewUrl}
                        alt={att.name}
                        className="max-h-56 max-w-full rounded-2xl border border-white/10 object-contain bg-[#18191D]"
                      />
                    ) : att.kind === 'video' && att.previewUrl ? (
                      <video
                        key={att.id}
                        src={att.previewUrl}
                        controls
                        playsInline
                        className="max-h-56 max-w-full rounded-2xl border border-white/10 bg-black"
                      />
                    ) : (
                      <span
                        key={att.id}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#22242A] px-3 py-1.5 text-xs text-[#EAECEF]"
                      >
                        {att.kind === 'video' ? (
                          <Film className="w-3.5 h-3.5 text-[#A8C7FA]" />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5 text-[#B8BCC4]" />
                        )}
                        <span>{att.name}</span>
                      </span>
                    )
                  )}
                </div>
              ) : msg.attachmentSummary ? (
                <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#22242A] px-3 py-1.5 text-xs text-[#B8BCC4]">
                  <ImageIcon className="w-3.5 h-3.5 text-[#A8C7FA] shrink-0" aria-hidden="true" />
                  <span>{msg.attachmentSummary}</span>
                </div>
              ) : null}

              {msg.content ? (
                <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-[#22242A] border border-white/[0.06] px-5 py-3 text-[15px] leading-relaxed text-[#EAECEF] whitespace-pre-wrap break-words">
                  {msg.content}
                </div>
              ) : null}
            </section>
          );
        }

        const isThinking = msg.phase === 'thinking' && msg.content.trim().length === 0;

        return (
          <article
            key={msg.id}
            aria-label="RJ-Helyume yanıtı"
            className="flex items-start gap-3.5 sm:gap-4"
          >
            <div className="pt-0.5 shrink-0">
              {isThinking ? (
                <ResearchIndicator label={msg.statusLabel || 'RJ-Helyume düşünüyor'} />
              ) : (
                <RJLogo className="w-6 h-6 block" />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-2.5">
              {msg.content ? <MarkdownContent content={msg.content} /> : null}

              {msg.error ? (
                <div
                  role="alert"
                  className="rounded-xl border border-[#F28B82]/30 bg-[#3B1D1D]/60 px-4 py-3 text-sm text-[#FAD2CF]"
                >
                  <p className="leading-relaxed">{msg.error}</p>
                  {onRetry ? (
                    <button
                      type="button"
                      onClick={() => onRetry(msg.id)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#22242A] px-3.5 py-1.5 text-xs font-medium text-[#EAECEF] hover:bg-[#2B2D34] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tekrar Dene</span>
                    </button>
                  ) : null}
                </div>
              ) : null}

              {msg.phase === 'done' && msg.content ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-[#868A94]">
                  <CopyResponseButton text={msg.content} />
                  <SpeakResponseButton text={msg.content} />
                  {onRetry ? (
                    <button
                      type="button"
                      onClick={() => onRetry(msg.id)}
                      aria-label="Yanıtı yeniden üret"
                      title="Yanıtı yeniden üret"
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#868A94] hover:bg-[#22242A] hover:text-[#EAECEF] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Yeniden Üret</span>
                    </button>
                  ) : null}
                  {typeof msg.durationMs === 'number' ? (
                    <span className="font-mono tabular-nums text-[11px] text-[#868A94] pl-1">
                      · {(msg.durationMs / 1000).toFixed(1)} sn
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}
