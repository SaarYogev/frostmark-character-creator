import React from 'react';
import type { DieSize } from '../utils/textFormatter';

interface DieIconProps {
  sides: DieSize;
  className?: string;
}

export const DieIcon: React.FC<DieIconProps> = ({ sides, className = '' }) => {
  const commonProps = {
    viewBox: '0 0 216 216',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 12,
    strokeLinejoin: 'round' as const,
    strokeLinecap: 'round' as const,
    className: `die-icon die-d${sides} ${className}`.trim(),
    'aria-hidden': 'true',
  };

  switch (sides) {
    case 4:
      return (
        <svg {...commonProps}>
          <path d="M108,108 L24.86,156 M108,12 L108,108 M191.14,156 L108,108 M108,12 L191.14,156 L24.86,156z" />
        </svg>
      );
    case 6:
      return (
        <svg {...commonProps}>
          <path d="M24.9,60 L108,108 M191.1,60 L108,108 M108,204 L108,108 M191.1,60 L191.1,156 L108,204 L24.9,156 L24.9,60 L108,12z" />
        </svg>
      );
    case 8:
      return (
        <svg {...commonProps}>
          <path d="m24.86,60 L191.13,60 L108,204z M24.86,156 L24.86,60 L108,12 L191.13,60 L191.14,156 L108,204z" />
        </svg>
      );
    case 10:
      return (
        <svg {...commonProps}>
          <path d="M108,16 L184,88 L108,200 L32,88z M108,16 L108,120 L108,200 M32,88 L108,120 L184,88 M68,172 L108,120 L148,172 M108,200 L68,172 M108,200 L148,172" />
        </svg>
      );
    case 12:
      return (
        <svg {...commonProps}>
          <path d="M157.88,50.4 L108.7,60.14 L58.12,50.4 L83.06,36 L136.5,36z M157.88,50.4 L182.83,93.6 L149.57,132 L108.7,108.4 L108.33,108.61 L107.99,108 L108.7,60.14z M182.83,93.6 L182.82,122.4 L157.88,165.6 L132.94,180 L149.57,132z M149.57,132 L132.94,180 L83.08,180 L66.43,132 L108.33,108.61 L108.7,108.4z M66.43,132 L83.08,180 L58.12,165.6 L33.18,122.4 L33.17,93.6z M108.7,60.14 L107.99,108 L108.33,108.61 L66.43,132 L33.17,93.6 L58.12,50.4z" />
        </svg>
      );
    case 20:
      return (
        <svg {...commonProps}>
          <path d="M191.14,60 L191.14,156 L159.96,78z M159.96,78 L191.14,156 L108,168z M191.14,60 L159.96,78 L108,12z M191.14,156 L108,204 L108,168z M108,12 L159.96,78 L56.04,78z M159.96,78 L108,168 L56.04,78z M108,168 L108,204 L24.86,156z M108,12 L56.04,78 L24.86,60z M56.04,78 L108,168 L24.86,156z M56.04,78 L24.86,156 L24.86,60z" />
        </svg>
      );
    case 100:
      return (
        <svg {...commonProps}>
          <path d="M72,24 L120,72 L72,152 L24,72z M72,24 L72,88 L72,152 M24,72 L72,88 L120,72 M144,64 L192,112 L144,192 L96,112z M144,64 L144,128 L144,192 M96,112 L144,128 L192,112" />
        </svg>
      );
    default:
      return null;
  }
};
