import { LayoutGrid, LogOut, MessageSquare, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import { useState } from 'react';
import { AuthPanelContent, type AuthModalMode } from './AuthPanelContent';
import { RJLogo } from './HelyumeLogo';

interface HelyumeLoginViewProps {
  user: User | null;
  verifiedGmail: string | null;
  onVerifiedGmail: (email: string) => void;
  onSignOut: () => Promise<void>;
  onGoToChat: () => void;
  onGoToApps: () => void;
}

export function HelyumeLoginView({
  user,
  verifiedGmail,
  onVerifiedGmail,
  onSignOut,
  onGoToChat,
  onGoToApps,
}: HelyumeLoginViewProps) {
  const [mode, setMode] = useState<AuthModalMode>('login');

  const displayName =
    user?.displayName?.trim() || user?.email?.split('@')[0] || 'RJ-Helyume Üyesi';

  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 sm:px-6 py-8 sm:py-12 text-[#EAECEF]">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-5 flex flex-col justify-between gap-6 rounded-2xl bg-[#18191D] border border-white/[0.08] p-6 sm:p-7">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[#A8C7FA]">
              <RJLogo className="w-4 h-4" />
              <span>RJ-Helyume Hesap</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-medium tracking-tight text-[#F1F3F4] leading-tight">
              Oturumunu bağla, tüm modülleri aç.
            </h1>
            <p className="text-sm leading-relaxed text-[#B8BCC4]">
              Google hesabınla sohbet geçmişini cihazlar arasında eşitle; RJ-Helyume Pro ve Ultra
              modüllerinin kilidini aç ve 6 haneli Gmail doğrulaması ekle.
            </p>

            <div className="pt-2 overflow-hidden rounded-xl border border-white/[0.08] bg-[#111214]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#8E918F]">
                    <th className="px-3.5 py-2.5 font-medium">Modül</th>
                    <th className="px-3.5 py-2.5 font-medium">Misafir</th>
                    <th className="px-3.5 py-2.5 font-medium text-[#A8C7FA]">Üye</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-[#E3E3E3]">
                  <tr>
                    <td className="px-3.5 py-2.5 font-medium">RJ-Helyume Flash</td>
                    <td className="px-3.5 py-2.5 text-[#C4C7C5]">Açık</td>
                    <td className="px-3.5 py-2.5 text-[#A8C7FA] font-medium">Açık</td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2.5 font-medium">RJ-Helyume Pro</td>
                    <td className="px-3.5 py-2.5 text-[#8E918F]">Kilitli</td>
                    <td className="px-3.5 py-2.5 text-[#A8C7FA] font-medium">Açık</td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2.5 font-medium">RJ-Helyume Ultra</td>
                    <td className="px-3.5 py-2.5 text-[#8E918F]">Kilitli</td>
                    <td className="px-3.5 py-2.5 text-[#A8C7FA] font-medium">Açık</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {user ? (
            <div className="rounded-xl bg-[#111214] border border-white/[0.08] p-4 space-y-3.5">
              <div className="flex items-center gap-3">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-xl object-cover border border-white/10"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-[#A8C7FA] text-[#062E6F] flex items-center justify-center font-semibold">
                    {displayName[0]?.toUpperCase() ?? 'R'}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#F1F3F4] truncate">{displayName}</p>
                  <p className="text-xs text-[#868A94] truncate">{user.email}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-[#A8C7FA]">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {verifiedGmail
                    ? `Gmail kodu doğrulandı (${verifiedGmail})`
                    : 'Google oturumu aktif'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onGoToChat}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#A8C7FA] hover:bg-[#C2D7FC] px-3.5 py-2 text-xs font-medium text-[#062E6F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Playground</span>
                </button>
                <button
                  type="button"
                  onClick={onGoToApps}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#22242A] hover:bg-[#2B2D34] px-3.5 py-2 text-xs font-medium text-[#EAECEF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Apps</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-xs font-medium text-[#B8BCC4] hover:text-[#F28B82] hover:border-[#F28B82]/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Çıkış Yap</span>
                </button>
              </div>
            </div>
          ) : null}
        </section>

        <section className="lg:col-span-7 rounded-2xl bg-[#18191D] border border-white/[0.08] p-6 sm:p-8 flex flex-col justify-center">
          <AuthPanelContent
            mode={mode}
            onModeChange={setMode}
            user={user}
            verifiedGmail={verifiedGmail}
            onVerifiedGmail={onVerifiedGmail}
          />
        </section>
      </div>
    </div>
  );
}
