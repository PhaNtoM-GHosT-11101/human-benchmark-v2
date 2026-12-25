import {
  Activity,
  BookOpen,
  Brain,
  Compass,
  Crosshair,
  Eye,
  Grid3X3,
  Hash,
  Keyboard,
  Navigation,
  Radio,
  Scissors,
  Sparkles,
  Type,
  Zap,
} from 'lucide-react';
import type { GameCatalogItem, GameId, Pillar } from '../types/api';

export interface DisciplineTheme {
  accentHex: string;
  bgHex: string;
  inkText: boolean;
  shadowColor: string;
  tiltClass: string;
  plainTitle: string;
  codename: string;
  howToPlay: string;
  badgeClass: string;
}

export const DISCIPLINE_META: Record<GameId, DisciplineTheme> = {
  reaction_time: {
    accentHex: '#D9FF00',
    bgHex: '#2E5BFF',
    inkText: false,
    shadowColor: '#D9FF00',
    tiltClass: 'hover:-rotate-1',
    plainTitle: 'Reaction Time',
    codename: '3 MODES',
    howToPlay: 'F1 light gantry, audio snap, or decoy Go/No-Go',
    badgeClass: 'bg-[#D9FF00] text-[#0E0D0B] border-[#0E0D0B]',
  },
  aim_trainer: {
    accentHex: '#FFF6E5',
    bgHex: '#FF4D2E',
    inkText: false,
    shadowColor: '#FFF6E5',
    tiltClass: 'hover:rotate-1',
    plainTitle: 'Aim Trainer',
    codename: '30 TARGETS',
    howToPlay: 'Classic, Micro Precision & Moving Targets',
    badgeClass: 'bg-[#FFF6E5] text-[#0E0D0B] border-[#0E0D0B]',
  },
  typing_speed: {
    accentHex: '#0E0D0B',
    bgHex: '#FFF6E5',
    inkText: true,
    shadowColor: '#FF73E6',
    tiltClass: 'hover:-rotate-1',
    plainTitle: 'Typing Speed',
    codename: 'GHOST RACE',
    howToPlay: 'Mechanical typing deck vs Ghost Pacemaker',
    badgeClass: 'bg-[#0E0D0B] text-[#FFF6E5] border-[#0E0D0B]',
  },
  wordle: {
    accentHex: '#0E0D0B',
    bgHex: '#FFB800',
    inkText: true,
    shadowColor: '#3DFFAE',
    tiltClass: 'hover:rotate-1',
    plainTitle: 'Wordle',
    codename: '100 WORDS',
    howToPlay: 'Crack 5-letter Indian-English words in 6 tries',
    badgeClass: 'bg-[#0E0D0B] text-[#3DFFAE] border-[#0E0D0B]',
  },
  verbal_memory: {
    accentHex: '#0E0D0B',
    bgHex: '#FF73E6',
    inkText: true,
    shadowColor: '#3DFFAE',
    tiltClass: 'hover:rotate-1',
    plainTitle: 'Verbal Memory',
    codename: 'SWIPE DECK',
    howToPlay: 'Flick flashcards SEEN vs NEW before 3 strikes',
    badgeClass: 'bg-[#0E0D0B] text-[#FF73E6] border-[#0E0D0B]',
  },
  chimp_test: {
    accentHex: '#0E0D0B',
    bgHex: '#D9FF00',
    inkText: true,
    shadowColor: '#2E5BFF',
    tiltClass: 'hover:rotate-1',
    plainTitle: 'Chimp Test',
    codename: 'EIDETIC',
    howToPlay: 'Tap ascending numbers after instant mask',
    badgeClass: 'bg-[#0E0D0B] text-[#D9FF00] border-[#0E0D0B]',
  },
  visual_memory: {
    accentHex: '#FFF6E5',
    bgHex: '#8F4FFF',
    inkText: false,
    shadowColor: '#3DFFAE',
    tiltClass: 'hover:-rotate-1',
    plainTitle: 'Visual Memory',
    codename: '3D TILES',
    howToPlay: 'Flipping spatial pattern grid up to 7×7',
    badgeClass: 'bg-[#3DFFAE] text-[#0E0D0B] border-[#0E0D0B]',
  },
  sequence_memory: {
    accentHex: '#0E0D0B',
    bgHex: '#3DFFAE',
    inkText: true,
    shadowColor: '#8F4FFF',
    tiltClass: 'hover:rotate-1',
    plainTitle: 'Sequence Memory',
    codename: 'SYNTH PADS',
    howToPlay: 'Echo musical pentatonic pad chains (1–9)',
    badgeClass: 'bg-[#0E0D0B] text-[#3DFFAE] border-[#0E0D0B]',
  },
  number_memory: {
    accentHex: '#0E0D0B',
    bgHex: '#00D4FF',
    inkText: true,
    shadowColor: '#FF4D2E',
    tiltClass: 'hover:-rotate-1',
    plainTitle: 'Number Memory',
    codename: 'DIGITS',
    howToPlay: 'Hold escalating numeric codes in recall',
    badgeClass: 'bg-[#0E0D0B] text-[#00D4FF] border-[#0E0D0B]',
  },
  percept_count: {
    accentHex: '#0E0D0B',
    bgHex: '#3DFFAE',
    inkText: true,
    shadowColor: '#D9FF00',
    tiltClass: 'hover:-rotate-1',
    plainTitle: 'Dot Swarm',
    codename: 'COUNT',
    howToPlay: 'Estimate drifting pop-art firefly clusters',
    badgeClass: 'bg-[#0E0D0B] text-[#3DFFAE] border-[#0E0D0B]',
  },
  percept_track: {
    accentHex: '#FFF6E5',
    bgHex: '#2E5BFF',
    inkText: false,
    shadowColor: '#FF73E6',
    tiltClass: 'hover:rotate-1',
    plainTitle: 'Ball Track',
    codename: 'TRACK',
    howToPlay: 'Predict comet wall impact behind curtain',
    badgeClass: 'bg-[#FF73E6] text-[#0E0D0B] border-[#0E0D0B]',
  },
  percept_angle: {
    accentHex: '#0E0D0B',
    bgHex: '#FFB800',
    inkText: true,
    shadowColor: '#FF4D2E',
    tiltClass: 'hover:-rotate-1',
    plainTitle: 'Angle Match',
    codename: 'ANGLE',
    howToPlay: 'Spin 360° gyro dial past optical decoys',
    badgeClass: 'bg-[#0E0D0B] text-[#FFB800] border-[#0E0D0B]',
  },
  percept_tempo: {
    accentHex: '#FFF6E5',
    bgHex: '#FF4D2E',
    inkText: false,
    shadowColor: '#D9FF00',
    tiltClass: 'hover:rotate-1',
    plainTitle: 'Beat Tempo',
    codename: 'TEMPO',
    howToPlay: 'Tap blind to lock the exact pulse rhythm',
    badgeClass: 'bg-[#D9FF00] text-[#0E0D0B] border-[#0E0D0B]',
  },
  percept_split: {
    accentHex: '#0E0D0B',
    bgHex: '#FFF6E5',
    inkText: true,
    shadowColor: '#8F4FFF',
    tiltClass: 'hover:-rotate-1',
    plainTitle: 'Line Split',
    codename: 'SPLIT',
    howToPlay: 'Slice ink caliper bar at exact ratio',
    badgeClass: 'bg-[#8F4FFF] text-[#FFF6E5] border-[#0E0D0B]',
  },
};

export const PILLAR_STYLES: Record<Pillar, { label: string; color: string }> = {
  reflex: { label: 'Reflex', color: 'text-[#0E0D0B] bg-[#D9FF00] border-[#0E0D0B]' },
  precision: { label: 'Precision', color: 'text-[#FFF6E5] bg-[#FF4D2E] border-[#0E0D0B]' },
  memory: { label: 'Memory', color: 'text-[#FFF6E5] bg-[#8F4FFF] border-[#0E0D0B]' },
  perception: { label: 'Perception', color: 'text-[#0E0D0B] bg-[#3DFFAE] border-[#0E0D0B]' },
  flow: { label: 'Flow', color: 'text-[#0E0D0B] bg-[#FFB800] border-[#0E0D0B]' },
};

export function getGameIcon(id: GameId) {
  switch (id) {
    case 'reaction_time':
      return Zap;
    case 'aim_trainer':
      return Crosshair;
    case 'sequence_memory':
      return Grid3X3;
    case 'visual_memory':
      return Eye;
    case 'chimp_test':
      return Brain;
    case 'number_memory':
      return Hash;
    case 'verbal_memory':
      return BookOpen;
    case 'typing_speed':
      return Keyboard;
    case 'wordle':
      return Type;
    case 'percept_count':
      return Sparkles;
    case 'percept_track':
      return Navigation;
    case 'percept_angle':
      return Compass;
    case 'percept_tempo':
      return Radio;
    case 'percept_split':
      return Scissors;
    default:
      return Activity;
  }
}

export function displayTitle(game: GameCatalogItem | GameId): string {
  const id = typeof game === 'string' ? game : game.id;
  return DISCIPLINE_META[id]?.plainTitle ?? id;
}
