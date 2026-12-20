import { Check, ChevronDown, Lock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  HELYUME_MODELS,
  isModelUnlockedForUser,
  resolveAccessibleHelyumeModel,
  type HelyumeModelId,
} from '../lib/models';

interface ComposerModelSelectorProps {
  selectedModel: HelyumeModelId;
  onSelect: (modelId: HelyumeModelId) => void;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  disabled?: boolean;
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  variant?: 'topbar' | 'composer';
}

export function ComposerModelSelector({
  selectedModel,
  onSelect,
  isAuthenticated,
  onRequireAuth,
  disabled = false,
  align = 'left',
  direction = 'down',
  variant = 'topbar',
}: ComposerModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const activeConfig = resolveAccessibleHelyumeModel(selectedModel, isAuthenticated);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleSelectOption = (modelId: HelyumeModelId) => {
    setOpen(false);
    const unlocked = isModelUnlockedForUser(modelId, isAuthenticated);
    if (!unlocked) {
      onRequireAuth();
      return;
    }
    onSelect(modelId);
  };

  const triggerClasses =
    variant === 'composer'
      ? 'inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#111214] px-2.5 py-1 text-[12.5px] font-medium text-[#EAECEF] hover:bg-[#22242A] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer'
      : 'inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#18191D] px-3 py-1.5 text-[13px] font-medium text-[#EAECEF] hover:bg-[#22242A] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer';

  const menuPosition =
    direction === 'up' ? 'bottom-full mb-2' : 'top-full mt-2';
  const menuAlign = align === 'right' ? 'right-0' : 'left-0';

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`RJ-Helyume modül seçimi: ${activeConfig.name}`}
        onClick={() => setOpen((prev) => !prev)}
        className={triggerClasses}
      >
        <span>{activeConfig.shortLabel}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 opacity-80 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label="RJ-Helyume modülleri"
          className={`absolute ${menuPosition} ${menuAlign} z-50 w-[276px] rounded-2xl bg-[#1C1E23] border border-white/12 p-1.5 shadow-[0_16px_42px_rgba(0,0,0,0.6)]`}
        >
          {HELYUME_MODELS.map((model) => {
            const unlocked = isModelUnlockedForUser(model.id, isAuthenticated);
            const isSelected = activeConfig.id === model.id;

            return (
              <button
                key={model.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-locked={!unlocked ? 'true' : 'false'}
                onClick={() => handleSelectOption(model.id)}
                className={`w-full flex items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#333537] text-[#E3E3E3]'
                    : 'text-[#E3E3E3] hover:bg-white/[0.06]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13.5px] font-medium text-[#E3E3E3]">
                      {model.name}
                    </span>
                    {!unlocked ? (
                      <Lock
                        className="w-3.5 h-3.5 text-[#8E918F] shrink-0"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-[#8E918F]">
                    {unlocked ? model.description : 'Giriş yaparak kilidi aç'}
                  </p>
                </div>

                {isSelected ? (
                  <Check
                    className="w-4 h-4 text-[#A8C7FA] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
