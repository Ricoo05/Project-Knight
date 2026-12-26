import type { ReactNode } from 'react';

/** The mark: a great helm with its eye slits, seen from the front. */
export function Helm() {
  return (
    <svg viewBox="0 0 24 28" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M3.4 4.8C5.6.9 18.4.9 20.6 4.8L21.7 15.4 12 27.3 2.3 15.4ZM4.6 9.9v2.9l6.4.9v-2.9ZM19.4 9.9 13 10.8v2.9l6.4-.9ZM11.3 16.2v7.6h1.4v-7.6Z"
      />
    </svg>
  );
}

const icon = (children: ReactNode) => () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {children}
  </svg>
);

export const Gear = icon(
  <>
    <path d="M3 7h9M18 7h3M3 17h3M12 17h9" />
    <circle cx="15" cy="7" r="2.6" />
    <circle cx="9" cy="17" r="2.6" />
  </>,
);
export const Book = icon(
  <>
    <path d="M9 9.2a3.1 3.1 0 1 1 4.5 2.8c-1 .5-1.5 1.2-1.5 2.3" />
    <path d="M12 17.6v.1" />
    <circle cx="12" cy="12" r="9.2" />
  </>,
);
export const Mic = icon(
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
  </>,
);
export const MicOff = icon(
  <path d="M9 9V6a3 3 0 0 1 6 0v5M5.5 11.5a6.5 6.5 0 0 0 10.5 5M18.5 11.5c0 .7-.1 1.3-.3 1.9M12 18v3M4 3.5l16 17" />,
);
export const Camera = icon(
  <>
    <rect x="2.5" y="6.5" width="13" height="11" />
    <path d="m15.5 10.5 6-3v9l-6-3" />
  </>,
);
export const CameraOff = icon(<path d="M6 6.5h9.5v7M15.5 10.5l6-3v9l-3-1.5M13 17.5H2.5v-11M4 3.5l16 17" />);
export const Close = icon(<path d="m5.5 5.5 13 13m0-13-13 13" />);
export const Mini = icon(
  <>
    <rect x="3" y="4.5" width="18" height="15" />
    <rect x="12" y="11.5" width="6.5" height="5.5" fill="currentColor" stroke="none" />
  </>,
);
export const Full = icon(<path d="M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5" />);
export const Keys = icon(
  <>
    <rect x="2.5" y="6" width="19" height="12.5" />
    <path d="M6 10h.1M9.5 10h.1M13 10h.1M16.5 10h.1M8 14.5h8" />
  </>,
);
export const Swap = icon(<path d="M4 8.5h15M15 4.5l4 4-4 4M20 15.5H5M9 11.5l-4 4 4 4" />);
