import { CheckCircle2, ExternalLink, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import { useEffect, useState } from 'react';
import {
  saveVerifiedGmailBadge,
  signInWithGoogleAccount,
  signInWithGoogleRedirectAccount,
} from '../lib/firebase';
import { RJLogo } from './HelyumeLogo';

export type AuthModalMode = 'login' | 'register';

interface AuthPanelContentProps {
  mode: AuthModalMode;
  onModeChange: (nextMode: AuthModalMode) => void;
  user?: User | null;
  verifiedGmail?: string | null;
  onVerifiedGmail?: (email: string) => void;
  onSuccess?: () => void;
  onSecondaryClose?: () => void;
  secondaryLabel?: string;
}

interface ParsedAuthError {
  message: string;
  showRedirectFallback?: boolean;
}

function mapFirebaseAuthError(err: unknown): ParsedAuthError {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const host = typeof window !== 'undefined' ? window.location.hostname : 'bu alan adı';

  if (raw.includes('auth/unauthorized-domain')) {
    return {
      message: `Bu alan adı (${host}) Firebase yetkili alan adları listesinde değil. Firebase Console → Authentication → Settings → Authorized domains bölümüne "${host}" adresini ekleyin. [auth/unauthorized-domain]`,
    };
  }
  if (raw.includes('auth/popup-blocked')) {
    return {
      message:
        'Tarayıcı Google giriş penceresini engelledi. Açılır pencerelere izin verebilir veya aşağıdaki "Yönlendirme ile Giriş Yap" butonunu kullanabilirsiniz.',
      showRedirectFallback: true,
    };
  }
  if (raw.includes('auth/operation-not-supported-in-this-environment')) {
    return {
      message:
        'Bu tarayıcı ortamında açılır pencere desteklenmiyor. Aşağıdaki yönlendirme seçeneğini deneyebilir veya sayfayı yeni sekmede açabilirsiniz.',
      showRedirectFallback: true,
    };
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return {
      message: 'Giriş penceresi tamamlanmadan kapatıldı. Devam etmek için tekrar deneyebilirsiniz.',
    };
  }
  if (raw.includes('auth/cancelled-popup-request')) {
    return {
      message: 'Önceki giriş penceresi iptal edildi. Lütfen tekrar deneyin.',
    };
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return {
      message:
        'Firebase projesinde Google giriş sağlayıcısı aktif değil. Firebase Console → Authentication → Sign-in method bölümünden Google’ı etkinleştirin.',
    };
  }
  if (raw.includes('auth/network-request-failed')) {
    return {
      message: 'Ağ bağlantısı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.',
    };
  }

  const codeMatch = /auth\/[a-z0-9-]+/i.exec(raw);
  return {
    message: codeMatch
      ? `Hesap doğrulaması sırasında bir sorun oluştu (${codeMatch[0]}). Lütfen tekrar deneyin.`
      : 'Hesap doğrulaması sırasında bir sorun oluştu. Lütfen tekrar deneyin.',
  };
}

export function AuthPanelContent({
  mode,
  onModeChange,
  user,
  verifiedGmail,
  onVerifiedGmail,
  onSuccess,
  onSecondaryClose,
  secondaryLabel,
}: AuthPanelContentProps) {
  const [loading, setLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState<ParsedAuthError | null>(null);

  const [otpEmail, setOtpEmail] = useState(() => user?.email ?? '');
  const [otpCode, setOtpCode] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpNotice, setOtpNotice] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  useEffect(() => {
    if (user?.email && !otpEmail) {
      setOtpEmail(user.email);
    }
  }, [user?.email, otpEmail]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const id = window.setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownSec]);

  const handleGoogleAuth = async () => {
    setLoading(true);
    setErrorInfo(null);
    try {
      const signedInUser = await signInWithGoogleAccount();
      if (signedInUser.email) {
        setOtpEmail(signedInUser.email);
      }
      onSuccess?.();
    } catch (err) {
      setErrorInfo(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleRedirect = async () => {
    setLoading(true);
    setErrorInfo(null);
    try {
      await signInWithGoogleRedirectAccount();
    } catch (err) {
      setErrorInfo(mapFirebaseAuthError(err));
      setLoading(false);
    }
  };

  const handleSendOtp = async () => {
    const cleanEmail = otpEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setOtpError('Lütfen geçerli bir Gmail veya e-posta adresi yazın.');
      return;
    }

    setSendingOtp(true);
    setOtpError(null);
    setOtpNotice(null);

    try {
      const res = await fetch('/api/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        email?: string;
        challengeToken?: string;
        expiresInSeconds?: number;
        error?: string;
      };
      if (!res.ok || !data.challengeToken) {
        throw new Error(data.error || 'Doğrulama kodu gönderilemedi.');
      }

      setChallengeToken(data.challengeToken);
      setCooldownSec(30);
      setOtpNotice(
        `${data.email ?? cleanEmail} adresine 6 haneli doğrulama kodu gönderildi. Gelen kutunuzu ve spam klasörünü kontrol edin.`
      );
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Doğrulama kodu gönderilemedi.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    const cleanEmail = otpEmail.trim().toLowerCase();
    const cleanCode = otpCode.trim();
    if (!challengeToken) {
      setOtpError('Önce Gmail adresinize doğrulama kodu gönderin.');
      return;
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      setOtpError('Lütfen e-postanıza gelen 6 haneli sayısal kodu girin.');
      return;
    }

    setVerifyingOtp(true);
    setOtpError(null);

    try {
      const res = await fetch('/api/auth/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          code: cleanCode,
          challengeToken,
        }),
      });
      const data = (await res.json()) as { verified?: boolean; email?: string; error?: string };
      if (!res.ok || !data.verified) {
        throw new Error(data.error || 'Doğrulama kodu hatalı.');
      }

      const confirmedEmail = data.email ?? cleanEmail;
      setChallengeToken(null);
      setOtpCode('');
      setOtpNotice(`${confirmedEmail} adresi başarıyla doğrulandı.`);
      onVerifiedGmail?.(confirmedEmail);
      if (user) {
        void saveVerifiedGmailBadge(user, confirmedEmail).catch(() => {});
      }
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Kod doğrulanamadı.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  return (
    <div className="space-y-5 text-[#E3E3E3]">
      <div className="flex items-center gap-3">
        <RJLogo className="w-8 h-8 shrink-0" />
        <div>
          <h2 id="rj-auth-title" className="font-display text-xl font-medium text-[#F1F3F4]">
            {mode === 'register' ? 'RJ-Helyume Hesabı Oluştur' : 'RJ-Helyume’ye Giriş Yap'}
          </h2>
          <p className="text-xs text-[#8E918F]">
            Google / Gmail hesabınla bağlan ve 6 haneli kodu tamamla
          </p>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Hesap işlemi seçimi"
        className="grid grid-cols-2 rounded-full bg-[#131314] p-1 border border-white/[0.06]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          onClick={() => {
            onModeChange('login');
            setErrorInfo(null);
          }}
          className={`rounded-full py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
            mode === 'login'
              ? 'bg-[#282A2C] text-[#F1F3F4]'
              : 'text-[#8E918F] hover:text-[#E3E3E3]'
          }`}
        >
          Giriş Yap
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          onClick={() => {
            onModeChange('register');
            setErrorInfo(null);
          }}
          className={`rounded-full py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
            mode === 'register'
              ? 'bg-[#282A2C] text-[#F1F3F4]'
              : 'text-[#8E918F] hover:text-[#E3E3E3]'
          }`}
        >
          Kayıt Ol
        </button>
      </div>

      <div className="space-y-2 text-xs text-[#C4C7C5]">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#A8C7FA] shrink-0" aria-hidden="true" />
          <span>RJ-Helyume Pro ve Ultra modüllerinin kilidi açılır</span>
        </div>
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#8E918F] shrink-0" aria-hidden="true" />
          <span>Tüm sohbetlerin cihazlar arasında otomatik eşitlenir</span>
        </div>
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#8E918F] shrink-0" aria-hidden="true" />
          <span>Google girişine ek olarak 6 haneli Gmail kod doğrulaması</span>
        </div>
      </div>

      {errorInfo ? (
        <div
          role="alert"
          className="rounded-2xl border border-[#F28B82]/30 bg-[#3B1D1D]/60 px-3.5 py-2.5 text-xs text-[#FAD2CF] leading-relaxed space-y-2"
        >
          <p>{errorInfo.message}</p>
          {errorInfo.showRedirectFallback ? (
            <button
              type="button"
              onClick={handleGoogleRedirect}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#282A2C] px-3 py-1.5 text-[11px] font-medium text-[#E3E3E3] transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Yönlendirme ile Giriş Yap</span>
            </button>
          ) : null}
        </div>
      ) : null}

      <button
        type="button"
        onClick={handleGoogleAuth}
        disabled={loading}
        className="w-full inline-flex items-center justify-center gap-2.5 rounded-full px-4 py-3 bg-[#E3E3E3] hover:bg-white text-[#131314] text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
      >
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
        <span>
          {loading
            ? 'Bağlanıyor...'
            : mode === 'register'
              ? 'Google / Gmail ile Kayıt Ol'
              : 'Google / Gmail ile Giriş Yap'}
        </span>
      </button>

      <div className="pt-5 border-t border-white/10 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F1F3F4]">
            <KeyRound className="w-4 h-4 text-[#A8C7FA] shrink-0" aria-hidden="true" />
            <span>Gmail Doğrulama Kodu</span>
          </div>
          {verifiedGmail ? (
            <span className="text-[11px] font-medium text-[#A8C7FA]">
              Doğrulandı · {verifiedGmail}
            </span>
          ) : null}
        </div>

        <p className="text-xs text-[#8E918F] leading-relaxed">
          Gmail adresine 6 haneli tek kullanımlık doğrulama kodu göndererek hesabını doğrula.
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <label className="sr-only" htmlFor="rj-otp-email">
            Gmail adresi
          </label>
          <div className="relative flex-1">
            <Mail
              className="w-3.5 h-3.5 text-[#8E918F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="rj-otp-email"
              type="email"
              value={otpEmail}
              onChange={(e) => setOtpEmail(e.target.value)}
              placeholder="ornek@gmail.com"
              className="w-full rounded-full bg-[#131314] border border-white/10 pl-9 pr-3.5 py-2 text-xs text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none focus:border-[#A8C7FA]/60"
            />
          </div>
          <button
            type="button"
            onClick={handleSendOtp}
            disabled={sendingOtp || cooldownSec > 0}
            className="inline-flex items-center justify-center rounded-full px-4 py-2 bg-[#A8C7FA] hover:bg-[#C2D7FC] disabled:opacity-50 text-xs font-medium text-[#062E6F] whitespace-nowrap transition-colors cursor-pointer"
          >
            {sendingOtp
              ? 'Gönderiliyor...'
              : cooldownSec > 0
                ? `Tekrar Gönder (${cooldownSec}s)`
                : 'Gmail’e Kod Gönder'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <label className="sr-only" htmlFor="rj-otp-code">
            6 haneli doğrulama kodu
          </label>
          <input
            id="rj-otp-code"
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="6 haneli kod (ör. 482910)"
            className="flex-1 rounded-full bg-[#131314] border border-white/10 px-4 py-2 text-xs font-mono tracking-widest text-[#E3E3E3] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#8E918F] focus:outline-none focus:border-[#A8C7FA]/60"
          />
          <button
            type="button"
            onClick={handleVerifyOtp}
            disabled={verifyingOtp || otpCode.trim().length !== 6 || !challengeToken}
            className="inline-flex items-center justify-center rounded-full px-4 py-2 bg-[#282A2C] hover:bg-[#333537] disabled:opacity-45 text-xs font-medium text-[#E3E3E3] whitespace-nowrap transition-colors cursor-pointer"
          >
            {verifyingOtp ? 'Kontrol ediliyor...' : 'Kodu Doğrula'}
          </button>
        </div>

        {otpNotice ? (
          <div className="rounded-2xl border border-[#A8C7FA]/30 bg-[#004A77]/35 px-3.5 py-2.5 text-xs text-[#C2E7FF] leading-relaxed">
            {otpNotice}
          </div>
        ) : null}

        {otpError ? (
          <div
            role="alert"
            className="rounded-2xl border border-[#F28B82]/30 bg-[#3B1D1D]/60 px-3.5 py-2.5 text-xs text-[#FAD2CF] leading-relaxed"
          >
            {otpError}
          </div>
        ) : null}
      </div>

      {onSecondaryClose ? (
        <button
          type="button"
          onClick={onSecondaryClose}
          disabled={loading}
          className="w-full py-2 text-xs font-medium text-[#8E918F] hover:text-[#E3E3E3] transition-colors cursor-pointer"
        >
          {secondaryLabel ?? 'Şimdilik misafir olarak devam et'}
        </button>
      ) : null}
    </div>
  );
}
