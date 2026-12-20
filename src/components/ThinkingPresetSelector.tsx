import { Sparkles, ListChecks, Cpu } from 'lucide-react';
import {
  THINKING_PRESETS,
  type ThinkingPreset,
} from '../lib/models';

interface ThinkingPresetSelectorProps {
  value: ThinkingPreset;
  onChange: (preset: ThinkingPreset) => void;
  disabled?: boolean;
  compact?: boolean;
}

const PRESET_ICONS: Record<ThinkingPreset, typeof Sparkles> = {
  default: Sparkles,
  plan: ListChecks,
  max: Cpu,
};

export function ThinkingPresetSelector({
  value,
  onChange,
  disabled = false,
  compact = false,
}: ThinkingPresetSelectorProps) {
  return (
    <div
      role="group"
      aria-label="Düşünme ve çalışma modu"
      className="inline-flex items-center rounded-xl border border-white/[0.08] bg-[#18191D] p-0.5 shrink-0"
    >
      {THINKING_PRESETS.map((preset) => {
        const Icon = PRESET_ICONS[preset.id];
        const active = value === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            title={preset.shortDesc}
            onClick={() => onChange(preset.id)}
            className={`inline-flex items-center gap-1 rounded-lg ${
              compact ? 'px-2 py-1 text-[11.5px]' : 'px-2.5 py-1 text-xs'
            } font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
              active
                ? preset.id === 'max'
                  ? 'bg-[#A8C7FA] text-[#062E6F]'
                  : preset.id === 'plan'
                    ? 'bg-emerald-400/20 text-emerald-200 border border-emerald-400/30'
                    : 'bg-[#2A2D35] text-white'
                : 'text-[#8E919B] hover:text-white'
            }`}
          >
            <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{preset.label}</span>
          </button>
        );
      })}
    </div>
  );
}
