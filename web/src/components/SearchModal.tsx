import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Compass, Flame, Search, Shield, Trophy, X, Zap } from 'lucide-react';
import { DISCIPLINE_META, PILLAR_STYLES, getGameIcon } from '../games/registry';
import type { GameCatalogItem } from '../types/api';

interface SearchModalProps {
  open: boolean;
  games: GameCatalogItem[];
  onClose: () => void;
  onNavigate: (path: string) => void;
}

const KEYWORD_SYNONYMS: Record<string, string> = {
  reaction_time: 'reflex speed ms fast click f1 audio reaction benchmark',
  aim_trainer: 'mouse cursor target shooter precision ms click accuracy',
  typing_speed: 'wpm keyboard words speed pace quotes code mechanical',
  wordle: 'wordle 5 letter word puzzle common english dictionary daily guess',
  verbal_memory: 'vocabulary words seen new flashcards recall language',
  chimp_test: 'primate working memory eidetic numbers monkey grid',
  visual_memory: 'squares pattern tiles matrix spatial memory 3d',
  sequence_memory: 'simon lights tones synth pads audio order',
  number_memory: 'digits code recall short term memory',
  percept_count: 'dots cluster swarm count estimate perception',
  percept_track: 'ball trajectory physics bounce motion predict',
  percept_angle: 'degrees orientation angle compass geometry',
  percept_tempo: 'beat rhythm metronome bpm sound timing',
  percept_split: 'line ratio fraction slice proportion ruler',
};

interface QuickDestination {
  id: string;
  title: string;
  subtitle: string;
  path: string;
  keywords: string;
  badge: string;
}

const DESTINATIONS: QuickDestination[] = [
  {
    id: 'daily',
    title: 'Daily 5-Round Brain Challenge',
    subtitle: 'Same deterministic perceptual gauntlet worldwide every UTC day',
    path: '/daily',
    keywords: 'daily challenge perceptle streak today puzzle',
    badge: 'DAILY',
  },
  {
    id: 'combine',
    title: '5-Test Brain Sprint',
    subtitle: 'Continuous 3-minute gauntlet across 5 core cognitive tests',
    path: '/combine',
    keywords: 'sprint combine gauntlet 5 tests neuro index',
    badge: 'SPRINT',
  },
  {
    id: 'leaderboard',
    title: 'Global Leaderboard & Age Brackets',
    subtitle: 'Compare top scores across <18, 18-24, 25-34, 35-44, and 45+',
    path: '/leaderboard',
    keywords: 'ranks rankings top players age bracket scores',
    badge: 'RANKS',
  },
  {
    id: 'archive',
    title: 'Daily Challenge Archive',
    subtitle: 'Replay previous daily brain challenges and compare past dates',
    path: '/archive',
    keywords: 'history past days replay archive',
    badge: 'ARCHIVE',
  },
  {
    id: 'profile',
    title: 'Player Stats, Radar & History',
    subtitle: 'View your 5-pillar Neuro-Index radar, personal bests, and recent runs',
    path: '/profile',
    keywords: 'profile you account radar neuro index personal bests',
    badge: 'PROFILE',
  },
  {
    id: 'advertise',
    title: 'Advertise, AdSense & Sponsorships',
    subtitle: 'Check live ad configuration, /ads.txt, sitemap & sponsorship options',
    path: '/advertise',
    keywords: 'ads adsense sponsor advertise revenue setup monetization',
    badge: 'ADS',
  },
  {
    id: 'privacy',
    title: 'Privacy Policy & Terms',
    subtitle: 'Data storage, Google Sign-In & AdSense disclosures',
    path: '/privacy',
    keywords: 'privacy terms legal google cookies',
    badge: 'LEGAL',
  },
];

export function SearchModal({ open, games, onClose, onNavigate }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const gameMatches = games
      .filter((g) => {
        if (!q) return true;
        const meta = DISCIPLINE_META[g.id];
        const hay = `${meta.plainTitle} ${meta.codename} ${meta.howToPlay} ${g.pillar} ${g.unit} ${g.slug} ${
          KEYWORD_SYNONYMS[g.id] ?? ''
        }`.toLowerCase();
        return hay.includes(q);
      })
      .map((g) => ({
        kind: 'game' as const,
        id: g.id,
        path: `/play/${g.slug}`,
        game: g,
      }));

    const destMatches = DESTINATIONS.filter((d) => {
      if (!q) return true;
      return `${d.title} ${d.subtitle} ${d.keywords} ${d.badge}`.toLowerCase().includes(q);
    }).map((d) => ({
      kind: 'dest' as const,
      id: d.id,
      path: d.path,
      dest: d,
    }));

    return [...gameMatches, ...destMatches].slice(0, 12);
  }, [games, query]);

  if (!open) return null;

  const choose = (path: string) => {
    onNavigate(path);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-14 sm:pt-20 px-4 bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-3xl bg-[#FFF6E5] text-[#0E0D0B] border-[3px] border-[#0E0D0B] shadow-[8px_8px_0px_#D9FF00] overflow-hidden animate-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b-2 border-[#0E0D0B] bg-white">
          <Search className="w-5 h-5 text-[#2E5BFF] shrink-0 stroke-[2.5]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => (results.length ? (c + 1) % results.length : 0));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) => (results.length ? (c - 1 + results.length) % results.length : 0));
              }
              if (e.key === 'Enter' && results[cursor]) {
                e.preventDefault();
                choose(results[cursor].path);
              }
            }}
            placeholder="Search all 14 brain tests, leaderboard, daily, ads..."
            className="w-full bg-transparent text-base sm:text-sm font-semibold text-[#0E0D0B] placeholder:text-[#0E0D0B]/45 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-1.5 rounded-lg bg-[#F3E9D2] border border-[#0E0D0B] hover:bg-[#FF73E6] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-2.5 space-y-1.5">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs font-mono-tabular text-[#0E0D0B]/60">
              No matching benchmark or page found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            results.map((item, idx) => {
              const active = idx === cursor;
              if (item.kind === 'game') {
                const g = item.game;
                const meta = DISCIPLINE_META[g.id];
                const Icon = getGameIcon(g.id);
                const pillar = PILLAR_STYLES[g.pillar];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setCursor(idx)}
                    onClick={() => choose(item.path)}
                    className={`w-full px-3.5 py-2.5 rounded-2xl border-2 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                      active
                        ? 'bg-[#D9FF00] border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B]'
                        : 'bg-white/80 border-transparent hover:border-[#0E0D0B]/30'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        style={{ backgroundColor: meta.bgHex }}
                        className="w-9 h-9 rounded-xl border-2 border-[#0E0D0B] flex items-center justify-center shrink-0"
                      >
                        <Icon className={`w-4 h-4 ${meta.inkText ? 'text-[#0E0D0B]' : 'text-[#FFF6E5]'}`} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display font-extrabold text-sm text-[#0E0D0B] flex items-center gap-2">
                          <span className="truncate">{meta.plainTitle}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono-tabular border ${pillar.color}`}>
                            {pillar.label}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#0E0D0B]/65 truncate">{meta.howToPlay}</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 shrink-0 text-[#0E0D0B]" />
                  </button>
                );
              }

              const d = item.dest;
              const DestIcon =
                d.id === 'daily'
                  ? Flame
                  : d.id === 'combine'
                  ? Zap
                  : d.id === 'leaderboard'
                  ? Trophy
                  : d.id === 'privacy'
                  ? Shield
                  : Compass;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setCursor(idx)}
                  onClick={() => choose(item.path)}
                  className={`w-full px-3.5 py-2.5 rounded-2xl border-2 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                    active
                      ? 'bg-[#D9FF00] border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B]'
                      : 'bg-white/80 border-transparent hover:border-[#0E0D0B]/30'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl border-2 border-[#0E0D0B] bg-[#0E0D0B] text-[#D9FF00] flex items-center justify-center shrink-0">
                      <DestIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display font-extrabold text-sm text-[#0E0D0B] flex items-center gap-2">
                        <span className="truncate">{d.title}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#E9DFC9] border border-[#0E0D0B] text-[9px] font-mono-tabular">
                          {d.badge}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#0E0D0B]/65 truncate">{d.subtitle}</div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 shrink-0 text-[#0E0D0B]" />
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-[#0E0D0B]/15 bg-[#F3E9D2] flex items-center justify-between text-[10px] font-mono-tabular text-[#0E0D0B]/65">
          <span>↑↓ Navigate · Enter Open · Esc Close</span>
          <span>Human Benchmark v2</span>
        </div>
      </div>
    </div>
  );
}
