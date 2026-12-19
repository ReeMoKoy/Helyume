import { RJLogo } from './HelyumeLogo';

interface ResearchIndicatorProps {
  label?: string;
}

export function ResearchIndicator({ label = 'RJ-Helyume düşünüyor' }: ResearchIndicatorProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="research-status"
      data-phase="thinking"
      className="py-1 flex items-center gap-3"
    >
      <RJLogo className="w-6 h-6 rj-spin shrink-0" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
