import type { GameId } from '../types/api';

export function CardArtwork({ id, inkText }: { id: GameId; inkText: boolean }) {
  const stroke = inkText ? '#0E0D0B' : '#FFF6E5';
  const fillAlt = inkText ? '#FFF6E5' : '#0E0D0B';

  switch (id) {
    case 'reaction_time':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <path
            d="M54 8 L22 52 H46 L38 88 L74 42 H50 Z"
            fill="#D9FF00"
            stroke="#0E0D0B"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <circle cx="76" cy="20" r="5" fill="#FF73E6" stroke="#0E0D0B" strokeWidth="2.5" />
        </svg>
      );
    case 'aim_trainer':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <circle cx="48" cy="48" r="36" fill="#FFF6E5" stroke="#0E0D0B" strokeWidth="3.5" />
          <circle cx="48" cy="48" r="24" fill="#FF4D2E" stroke="#0E0D0B" strokeWidth="3" />
          <circle cx="48" cy="48" r="11" fill="#D9FF00" stroke="#0E0D0B" strokeWidth="3" />
          <circle cx="48" cy="48" r="3.5" fill="#0E0D0B" />
        </svg>
      );
    case 'typing_speed':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <rect x="10" y="34" width="32" height="32" rx="6" fill="#D9FF00" stroke="#0E0D0B" strokeWidth="3" />
          <text x="26" y="56" textAnchor="middle" fontWeight="800" fontSize="16" fill="#0E0D0B" fontFamily="monospace">A</text>
          <rect x="46" y="22" width="36" height="36" rx="6" fill="#FF73E6" stroke="#0E0D0B" strokeWidth="3" />
          <text x="64" y="46" textAnchor="middle" fontWeight="800" fontSize="18" fill="#0E0D0B" fontFamily="monospace">W</text>
          <rect x="38" y="58" width="46" height="22" rx="5" fill="#2E5BFF" stroke="#0E0D0B" strokeWidth="3" />
        </svg>
      );
    case 'wordle':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <rect x="11" y="22" width="22" height="22" rx="5" fill="#3DFFAE" stroke="#0E0D0B" strokeWidth="3" />
          <text x="22" y="39" textAnchor="middle" fontWeight="800" fontSize="14" fill="#0E0D0B" fontFamily="monospace">W</text>
          <rect x="37" y="22" width="22" height="22" rx="5" fill="#FFB800" stroke="#0E0D0B" strokeWidth="3" />
          <text x="48" y="39" textAnchor="middle" fontWeight="800" fontSize="14" fill="#0E0D0B" fontFamily="monospace">O</text>
          <rect x="63" y="22" width="22" height="22" rx="5" fill="#2B2721" stroke="#0E0D0B" strokeWidth="3" />
          <text x="74" y="39" textAnchor="middle" fontWeight="800" fontSize="14" fill="#FFF6E5" fontFamily="monospace">R</text>
          <rect x="11" y="50" width="22" height="22" rx="5" fill="#3DFFAE" stroke="#0E0D0B" strokeWidth="3" />
          <text x="22" y="67" textAnchor="middle" fontWeight="800" fontSize="14" fill="#0E0D0B" fontFamily="monospace">D</text>
          <rect x="37" y="50" width="22" height="22" rx="5" fill="#3DFFAE" stroke="#0E0D0B" strokeWidth="3" />
          <text x="48" y="67" textAnchor="middle" fontWeight="800" fontSize="14" fill="#0E0D0B" fontFamily="monospace">L</text>
          <rect x="63" y="50" width="22" height="22" rx="5" fill="#3DFFAE" stroke="#0E0D0B" strokeWidth="3" />
          <text x="74" y="67" textAnchor="middle" fontWeight="800" fontSize="14" fill="#0E0D0B" fontFamily="monospace">E</text>
        </svg>
      );
    case 'verbal_memory':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <rect x="14" y="22" width="44" height="56" rx="8" fill="#FFF6E5" stroke="#0E0D0B" strokeWidth="3" transform="rotate(-8 36 50)" />
          <rect x="38" y="16" width="44" height="56" rx="8" fill="#3DFFAE" stroke="#0E0D0B" strokeWidth="3" transform="rotate(9 60 44)" />
          <text x="61" y="52" textAnchor="middle" fontWeight="800" fontSize="24" fill="#0E0D0B">Aa</text>
        </svg>
      );
    case 'chimp_test':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <rect x="14" y="16" width="28" height="28" rx="6" fill="#FFF6E5" stroke="#0E0D0B" strokeWidth="3" />
          <text x="28" y="36" textAnchor="middle" fontWeight="800" fontSize="16" fill="#0E0D0B" fontFamily="monospace">1</text>
          <rect x="52" y="18" width="28" height="28" rx="6" fill="#FF4D2E" stroke="#0E0D0B" strokeWidth="3" />
          <text x="66" y="38" textAnchor="middle" fontWeight="800" fontSize="16" fill="#FFF6E5" fontFamily="monospace">2</text>
          <rect x="34" y="52" width="28" height="28" rx="6" fill="#2E5BFF" stroke="#0E0D0B" strokeWidth="3" />
          <text x="48" y="72" textAnchor="middle" fontWeight="800" fontSize="16" fill="#FFF6E5" fontFamily="monospace">3</text>
        </svg>
      );
    case 'visual_memory':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          {[0, 1, 2].map((r) =>
            [0, 1, 2].map((c) => {
              const lit = (r + c) % 2 === 0;
              return (
                <rect
                  key={`${r}-${c}`}
                  x={15 + c * 23}
                  y={15 + r * 23}
                  width="19"
                  height="19"
                  rx="4"
                  fill={lit ? '#3DFFAE' : '#1A142E'}
                  stroke="#0E0D0B"
                  strokeWidth="2.8"
                />
              );
            })
          )}
        </svg>
      );
    case 'sequence_memory':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <rect x="16" y="16" width="28" height="28" rx="6" fill="#D9FF00" stroke="#0E0D0B" strokeWidth="3" />
          <rect x="52" y="16" width="28" height="28" rx="6" fill="#FF73E6" stroke="#0E0D0B" strokeWidth="3" />
          <rect x="16" y="52" width="28" height="28" rx="6" fill="#FFF6E5" stroke="#0E0D0B" strokeWidth="3" />
          <rect x="52" y="52" width="28" height="28" rx="6" fill="#2E5BFF" stroke="#0E0D0B" strokeWidth="3" />
        </svg>
      );
    case 'number_memory':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <rect x="10" y="28" width="76" height="40" rx="8" fill="#FFF6E5" stroke="#0E0D0B" strokeWidth="3" />
          <line x1="35" y1="28" x2="35" y2="68" stroke="#0E0D0B" strokeWidth="2.5" />
          <line x1="61" y1="28" x2="61" y2="68" stroke="#0E0D0B" strokeWidth="2.5" />
          <text x="23" y="55" textAnchor="middle" fontWeight="800" fontSize="18" fill="#0E0D0B" fontFamily="monospace">7</text>
          <text x="48" y="55" textAnchor="middle" fontWeight="800" fontSize="18" fill="#FF4D2E" fontFamily="monospace">3</text>
          <text x="73" y="55" textAnchor="middle" fontWeight="800" fontSize="18" fill="#2E5BFF" fontFamily="monospace">9</text>
        </svg>
      );
    case 'percept_count':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <circle cx="28" cy="30" r="10" fill="#FF73E6" stroke="#0E0D0B" strokeWidth="3" />
          <circle cx="64" cy="26" r="8" fill="#D9FF00" stroke="#0E0D0B" strokeWidth="3" />
          <circle cx="48" cy="50" r="12" fill="#FFF6E5" stroke="#0E0D0B" strokeWidth="3" />
          <circle cx="26" cy="68" r="9" fill="#2E5BFF" stroke="#0E0D0B" strokeWidth="3" />
          <circle cx="70" cy="66" r="11" fill="#FF4D2E" stroke="#0E0D0B" strokeWidth="3" />
        </svg>
      );
    case 'percept_track':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <path d="M12 64 Q44 16 82 54" fill="none" stroke="#D9FF00" strokeWidth="4" strokeDasharray="6 5" strokeLinecap="round" />
          <circle cx="82" cy="54" r="10" fill="#FF73E6" stroke="#0E0D0B" strokeWidth="3" />
          <line x1="82" y1="18" x2="82" y2="82" stroke={stroke} strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'percept_angle':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <circle cx="48" cy="48" r="34" fill="#FFF6E5" stroke="#0E0D0B" strokeWidth="3.5" />
          <path d="M48 48 L48 14 A34 34 0 0 1 78 65 Z" fill="#FF4D2E" stroke="#0E0D0B" strokeWidth="2.5" />
          <circle cx="48" cy="48" r="5" fill="#0E0D0B" />
        </svg>
      );
    case 'percept_tempo':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <circle cx="48" cy="48" r="34" fill="none" stroke="#D9FF00" strokeWidth="3.5" />
          <circle cx="48" cy="48" r="22" fill="#FFF6E5" stroke="#0E0D0B" strokeWidth="3" />
          <circle cx="48" cy="48" r="10" fill="#0E0D0B" />
        </svg>
      );
    case 'percept_split':
      return (
        <svg viewBox="0 0 96 96" className="w-24 h-24">
          <rect x="10" y="38" width="76" height="22" rx="4" fill={fillAlt} stroke="#0E0D0B" strokeWidth="3" />
          <rect x="10" y="38" width="46" height="22" rx="4" fill="#FF73E6" stroke="#0E0D0B" strokeWidth="3" />
          <line x1="56" y1="20" x2="56" y2="76" stroke="#FF4D2E" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );
  }
}
