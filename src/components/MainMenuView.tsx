import { MessageSquare, Users, Video } from 'lucide-react';
import { RJLogo } from './HelyumeLogo';

interface MainMenuViewProps {
  isAuthenticated: boolean;
  userName: string;
  onStartChat: (starterPrompt?: string) => void;
  onOpenLive: () => void;
  onOpenCommunity: () => void;
  onOpenLogin: () => void;
}

export function MainMenuView({
  isAuthenticated,
  userName,
  onStartChat,
  onOpenLive,
  onOpenCommunity,
  onOpenLogin,
}: MainMenuViewProps) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col items-center justify-center px-5 py-12 text-center text-[#E3E3E3]">
      <RJLogo className="w-12 h-12 mb-6" />
      <h1 className="rj-greeting-gradient font-display text-4xl sm:text-5xl font-medium tracking-tight">
        {isAuthenticated ? `Merhaba, ${userName}` : 'RJ-Helyume'}
      </h1>
      <p className="mt-3 max-w-md text-sm text-[#C4C7C5]">
        Hızlı yanıtlar, derin analiz ve otomatik sohbet başlıklarıyla yeni nesil sohbet deneyimi.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => onStartChat()}
          className="inline-flex items-center gap-2 rounded-full bg-[#A8C7FA] hover:bg-[#C2D7FC] px-5 py-2.5 text-sm font-medium text-[#062E6F] transition-colors cursor-pointer"
        >
          <MessageSquare className="w-4 h-4" />
          <span>Sohbete Başla</span>
        </button>
        <button
          type="button"
          onClick={onOpenLive}
          className="inline-flex items-center gap-2 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] px-4 py-2.5 text-sm font-medium text-[#E3E3E3] transition-colors cursor-pointer"
        >
          <Video className="w-4 h-4 text-[#A8C7FA]" />
          <span>Canlı</span>
        </button>
        <button
          type="button"
          onClick={onOpenCommunity}
          className="inline-flex items-center gap-2 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] px-4 py-2.5 text-sm font-medium text-[#E3E3E3] transition-colors cursor-pointer"
        >
          <Users className="w-4 h-4 text-[#A8C7FA]" />
          <span>Topluluk</span>
        </button>
        {!isAuthenticated ? (
          <button
            type="button"
            onClick={onOpenLogin}
            className="inline-flex items-center gap-2 rounded-full border border-white/10 px-4 py-2.5 text-sm font-medium text-[#C4C7C5] hover:text-[#E3E3E3] transition-colors cursor-pointer"
          >
            Giriş yap
          </button>
        ) : null}
      </div>
    </div>
  );
}
