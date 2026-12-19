import { Check, Copy, Film, Image as ImageIcon, RotateCcw } from 'lucide-react';
import { useState } from 'react';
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
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-[#8E918F] hover:bg-[#282A2C] hover:text-[#E3E3E3] transition-colors cursor-pointer"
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
                        className="max-h-56 max-w-full rounded-2xl border border-white/10 object-contain bg-[#1E1F20]"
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
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#282A2C] px-3 py-1.5 text-xs text-[#E3E3E3]"
                      >
                        {att.kind === 'video' ? (
                          <Film className="w-3.5 h-3.5 text-[#A8C7FA]" />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5 text-[#C4C7C5]" />
                        )}
                        <span>{att.name}</span>
                      </span>
                    )
                  )}
                </div>
              ) : msg.attachmentSummary ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[#282A2C] px-3 py-1.5 text-xs text-[#C4C7C5]">
                  <ImageIcon className="w-3.5 h-3.5 text-[#A8C7FA] shrink-0" aria-hidden="true" />
                  <span>{msg.attachmentSummary}</span>
                </div>
              ) : null}

              {msg.content ? (
                <div className="max-w-[85%] rounded-3xl rounded-tr-lg bg-[#282A2C] px-5 py-3 text-[15px] leading-relaxed text-[#E3E3E3] whitespace-pre-wrap break-words">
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
                  className="rounded-2xl border border-[#F28B82]/30 bg-[#3B1D1D]/60 px-4 py-3 text-sm text-[#FAD2CF]"
                >
                  <p className="leading-relaxed">{msg.error}</p>
                  {onRetry ? (
                    <button
                      type="button"
                      onClick={() => onRetry(msg.id)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#282A2C] px-3.5 py-1.5 text-xs font-medium text-[#E3E3E3] hover:bg-[#333537] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tekrar Dene</span>
                    </button>
                  ) : null}
                </div>
              ) : null}

              {msg.phase === 'done' && msg.content ? (
                <div className="flex items-center gap-2 pt-1 text-xs text-[#8E918F]">
                  <CopyResponseButton text={msg.content} />
                  {typeof msg.durationMs === 'number' ? (
                    <span className="font-mono tabular-nums text-[11px] text-[#8E918F]">
                      {(msg.durationMs / 1000).toFixed(1)} sn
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
