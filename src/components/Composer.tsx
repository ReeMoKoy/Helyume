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
import type { HelyumeModelId, ThinkingPreset } from '../lib/models';
import type { ChatAttachment } from '../lib/storage';
import { ComposerModelSelector } from './ModelSelector';
import { ThinkingPresetSelector } from './ThinkingPresetSelector';

interface ComposerProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  isStreaming: boolean;
  selectedModel: HelyumeModelId;
  onSelectModel: (modelId: HelyumeModelId) => void;
  thinkingPreset: ThinkingPreset;
  onChangeThinkingPreset: (preset: ThinkingPreset) => void;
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
  thinkingPreset,
  onChangeThinkingPreset,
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
      : 'shrink-0 bg-[#111214] px-4 sm:px-6 pt-2 pb-4 sm:pb-5';

  return (
    <div className={wrapperClass}>
      <form
        onSubmit={handleFormSubmit}
        className={variant === 'centered' ? 'w-full' : 'mx-auto w-full max-w-[740px]'}
      >
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className="rounded-2xl bg-[#18191D] border border-white/[0.1] focus-within:border-[#A8C7FA]/50 px-4 sm:px-5 pt-3.5 pb-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.4)] transition-colors"
        >
          {attachments.length > 0 ? (
            <div className="flex flex-wrap gap-2 mb-3">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-2 rounded-xl bg-[#22242A] border border-white/10 pr-2 pl-1.5 py-1.5 max-w-[230px]"
                >
                  {att.kind === 'image' && att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="w-9 h-9 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-[#2B2D34] text-[#A8C7FA] flex items-center justify-center shrink-0">
                      <Film className="w-4 h-4" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-[#EAECEF] truncate">{att.name}</p>
                    <p className="text-[10px] text-[#868A94]">
                      {att.kind === 'video' ? 'Video' : 'Görsel'}
                      {att.sizeBytes ? ` · ${formatFileSize(att.sizeBytes)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(att.id)}
                    aria-label={`${att.name} eklentisini kaldır`}
                    className="p-1 rounded-lg text-[#868A94] hover:text-[#EAECEF] hover:bg-white/10 transition-colors cursor-pointer"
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
            className="w-full resize-none bg-transparent text-[15.5px] leading-relaxed text-[#EAECEF] placeholder:text-[#868A94] focus:outline-none max-h-[180px]"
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

          <div className="mt-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isStreaming || attachments.length >= 4}
                aria-label="Görsel veya video ekle"
                title="Görsel veya video ekle"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-[#B8BCC4] hover:bg-[#22242A] hover:text-white disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
              >
                <Plus className="w-5 h-5" aria-hidden="true" />
              </button>

              <span className="hidden md:inline text-[11px] text-[#868A94] pl-1">
                Görsel veya video sürükleyip bırakabilirsin
              </span>

              <div className="sm:hidden flex items-center gap-1.5">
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

            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              <button
                type="button"
                onClick={onOpenLiveAssistant}
                disabled={isStreaming}
                aria-label="Canlı sesli görüşme"
                title="Canlı sesli görüşme"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-[#B8BCC4] hover:bg-[#22242A] hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Mic className="w-4.5 h-4.5" aria-hidden="true" />
              </button>

              {isStreaming ? (
                <button
                  type="submit"
                  aria-label="Yanıtı durdur"
                  title="Yanıtı durdur"
                  className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#2B2D34] text-white hover:bg-[#363942] transition-colors cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!canSend}
                  aria-label="Gönder"
                  title="Gönder"
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                    canSend
                      ? 'bg-[#A8C7FA] text-[#062E6F] hover:bg-[#C2D7FC] cursor-pointer'
                      : 'bg-[#22242A] text-[#5F6368] cursor-not-allowed'
                  }`}
                >
                  <ArrowUp className="w-4.5 h-4.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="w-full sm:hidden pt-0.5">
              <ThinkingPresetSelector
                value={thinkingPreset}
                onChange={onChangeThinkingPreset}
                disabled={isStreaming}
                compact
              />
            </div>
          </div>
        </div>

        {variant === 'docked' ? (
          <p className="mt-2 text-center text-[11px] text-[#868A94]">
            RJ-Helyume hata yapabilir; önemli bilgileri kontrol etmeyi unutma.
          </p>
        ) : null}
      </form>
    </div>
  );
}
