import { X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { AuthPanelContent, type AuthModalMode } from './AuthPanelContent';

export type { AuthModalMode };

interface AuthModalProps {
  isOpen: boolean;
  initialMode: AuthModalMode;
  user: User | null;
  verifiedGmail: string | null;
  onVerifiedGmail: (email: string) => void;
  onClose: () => void;
}

export function AuthModal({
  isOpen,
  initialMode,
  user,
  verifiedGmail,
  onVerifiedGmail,
  onClose,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rj-auth-title"
    >
      <div className="fixed inset-0" aria-hidden="true" onClick={onClose} />

      <div className="relative z-10 w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl border border-white/10 bg-[#1E1F20] p-6 sm:p-7 shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Kapat"
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-[#8E918F] hover:bg-[#333537] hover:text-[#E3E3E3] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <AuthPanelContent
          mode={mode}
          onModeChange={setMode}
          user={user}
          verifiedGmail={verifiedGmail}
          onVerifiedGmail={onVerifiedGmail}
          onSuccess={onClose}
          onSecondaryClose={onClose}
          secondaryLabel="Şimdilik misafir olarak devam et"
        />
      </div>
    </div>
  );
}
