import { useId } from 'react';

interface RJLogoProps {
  className?: string;
}

/**
 * Gemini-inspired 4-point radiant spark emblem for RJ-Helyume
 * with blue, violet, and coral-rose gradient.
 */
export function RJLogo({ className = 'w-6 h-6' }: RJLogoProps) {
  const uid = useId();
  const gradId = `${uid}-rj-grad`;

  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="3" y1="3" x2="33" y2="33" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4285F4" />
          <stop offset="48%" stopColor="#9B72CB" />
          <stop offset="100%" stopColor="#D96570" />
        </linearGradient>
      </defs>
      <path
        d="M18 2C18 11.2 24.8 18 34 18C24.8 18 18 24.8 18 34C18 24.8 11.2 18 2 18C11.2 18 18 11.2 18 2Z"
        fill={`url(#${gradId})`}
      />
    </svg>
  );
}

export const EksenLogo = RJLogo;
export const KoraLogo = RJLogo;
export const HelyumeLogo = RJLogo;
