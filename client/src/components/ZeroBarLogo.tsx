interface ZeroBarLogoProps {
  size?: number;
  className?: string;
}

/**
 * Minimalist ZeroBar J&K brand emblem combining a map pin, winding mountain road,
 * and saffron location marker on a Deep Brand Navy badge.
 */
export function ZeroBarLogo({ size = 36, className = '' }: ZeroBarLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect width="64" height="64" rx="16" fill="#142A43" />
      <path
        d="M32 11C23.16 11 16 18.02 16 26.68C16 38.3 32 53 32 53C32 53 48 38.3 48 26.68C48 18.02 40.84 11 32 11Z"
        fill="#FFFFFF"
      />
      <path
        d="M23.5 36.5C27.5 33.2 27 28.2 32 25.2C36.8 22.3 36.2 18.5 39 15.5"
        stroke="#142A43"
        stroke-width="3.2"
        strokeLinecap="round"
      />
      <circle cx="32" cy="25.2" r="5.5" fill="#D97706" stroke="#FFFFFF" stroke-width="2" />
    </svg>
  );
}
