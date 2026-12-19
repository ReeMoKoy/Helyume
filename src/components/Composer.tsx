import { ArrowUp, Film, Mic, Plus, Square, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { formatFileSize } from '../lib/media';
import type { HelyumeModelId } from '../lib/models';
import type { ChatAttachment } from '../lib/storage';
import { ComposerModelSelector } from './ModelSelector';

interface ComposerProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  isStreaming: boolean;
  selectedModel: HelyumeModelId;
  onSelectModel: (modelId: HelyumeModelId) => void;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  attachments: ChatAttachment[];
  onAddFiles: (files: FileList | File[]) => void;
  onRemoveAttachment: (id: string) => void;
  attachmentError: string | null;
  onOpenLiveAssistant: () => void;
  variant?: 'centered' | 'docked';
}

export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  isStreaming,
  selectedModel,
  onSelectModel,
  isAuthenticated,
  onRequireAuth,
  attachments,
  onAddFiles,
  onRemoveAttachment,
  attachmentError,
  onOpenLiveAssistant,
  variant = 'docked',
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const canSend = value.trim().length > 0 || attachments.length > 0;

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && canSend) {
        onSubmit();
      }
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isStreaming) {
      onStop();
      return;
    }
    if (canSend) {
      onSubmit();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.files ?? []);
    if (files.length > 0) {
      e.preventDefault();
      onAddFiles(files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  const wrapperClass =
    variant === 'centered'
      ? 'w-full max-w-[740px] mx-auto'
      : 'shrink-0 bg-[#131314] px-4 sm:px-6 pt-2 pb-4 sm:pb-5';

  return (
    <div className={wrapperClass}>
      <form
        onSubmit={handleFormSubmit}
        className={variant === 'centered' ? 'w-full' : 'mx-auto w-full max-w-[740px]'}
      >
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className="rounded-[28px] bg-[#1E1F20] border border-white/10 focus-within:border-white/20 px-4 sm:px-5 pt-3.5 pb-2.5 shadow-[0_8px_30px_rgba(0,0,0,0.35)] transition-colors"
        >
          {attachments.length > 0 ? (
            <div className="flex flex-wrap gap-2 mb-3">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-2 rounded-2xl bg-[#282A2C] border border-white/10 pr-2 pl-1.5 py-1.5 max-w-[230px]"
                >
                  {att.kind === 'image' && att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="w-9 h-9 rounded-xl object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-xl bg-[#333537] text-[#A8C7FA] flex items-center justify-center shrink-0">
                      <Film className="w-4 h-4" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-[#E3E3E3] truncate">{att.name}</p>
                    <p className="text-[10px] text-[#8E918F]">
                      {att.kind === 'video' ? 'Video' : 'Görsel'}
                      {att.sizeBytes ? ` · ${formatFileSize(att.sizeBytes)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(att.id)}
                    aria-label={`${att.name} eklentisini kaldır`}
                    className="p-1 rounded-full text-[#8E918F] hover:text-[#E3E3E3] hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {attachmentError ? (
            <p role="alert" className="mb-2 text-xs text-[#F28B82]">
              {attachmentError}
            </p>
          ) : null}

          <label htmlFor="rj-helyume-prompt-input" className="sr-only">
            RJ-Helyume&apos;ye sor
          </label>
          <textarea
            ref={textareaRef}
            id="rj-helyume-prompt-input"
            rows={variant === 'centered' ? 2 : 1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder="RJ-Helyume'ye sor..."
            className="w-full resize-none bg-transparent text-[15.5px] leading-relaxed text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none max-h-[180px]"
          />

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAddFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isStreaming || attachments.length >= 4}
                aria-label="Görsel veya video ekle"
                title="Görsel veya video ekle"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#C4C7C5] hover:bg-[#333537] hover:text-[#E3E3E3] disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
              >
                <Plus className="w-5 h-5" aria-hidden="true" />
              </button>

              <div className="sm:hidden">
                <ComposerModelSelector
                  selectedModel={selectedModel}
                  onSelect={onSelectModel}
                  isAuthenticated={isAuthenticated}
                  onRequireAuth={onRequireAuth}
                  disabled={isStreaming}
                  direction={variant === 'centered' ? 'down' : 'up'}
                  variant="composer"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenLiveAssistant}
                disabled={isStreaming}
                aria-label="Canlı sesli görüşme"
                title="Canlı sesli görüşme"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#C4C7C5] hover:bg-[#333537] hover:text-[#E3E3E3] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Mic className="w-4.5 h-4.5" aria-hidden="true" />
              </button>

              {isStreaming ? (
                <button
                  type="submit"
                  aria-label="Yanıtı durdur"
                  title="Yanıtı durdur"
                  className="w-9 h-9 rounded-full flex items-center justify-center bg-[#333537] text-[#E3E3E3] hover:bg-[#444746] transition-colors cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!canSend}
                  aria-label="Gönder"
                  title="Gönder"
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                    canSend
                      ? 'bg-[#A8C7FA] text-[#062E6F] hover:bg-[#C2D7FC] cursor-pointer'
                      : 'bg-[#282A2C] text-[#5F6368] cursor-not-allowed'
                  }`}
                >
                  <ArrowUp className="w-4.5 h-4.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {variant === 'docked' ? (
          <p className="mt-2 text-center text-[11px] text-[#8E918F]">
            RJ-Helyume hata yapabilir; önemli bilgileri kontrol etmeyi unutma.
          </p>
        ) : null}
      </form>
    </div>
  );
}
