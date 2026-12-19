import { RJLogo } from './HelyumeLogo';

interface TransitionLoaderProps {
  visible: boolean;
}

export function TransitionLoader({ visible }: TransitionLoaderProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="rj-transition-loader"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#131314]/92 backdrop-blur-sm px-6"
    >
      <div className="flex flex-col items-center text-center space-y-4">
        <RJLogo className="w-11 h-11 rj-spin" />
        <p className="font-display text-lg font-medium text-[#E3E3E3]">RJ-Helyume</p>
        <div className="w-36 h-1 rounded-full bg-white/10 overflow-hidden">
          <div className="rj-loader-bar h-full w-full rounded-full bg-gradient-to-r from-[#4285F4] via-[#9B72CB] to-[#D96570]" />
        </div>
      </div>
    </div>
  );
}
