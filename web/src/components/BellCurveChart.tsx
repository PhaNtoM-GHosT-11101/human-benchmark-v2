import type { DistributionReport, GlobalLeaderboardEntry } from '../types/api';

interface BellCurveChartProps {
  distribution: DistributionReport;
  players?: GlobalLeaderboardEntry[];
  userValue?: number;
  accentColor?: string;
}

function shortLabel(name: string): string {
  const first = name.trim().split(/\s+/)[0] || name;
  return first.length > 10 ? `${first.slice(0, 9)}…` : first;
}

export function BellCurveChart({
  distribution,
  players = [],
  userValue,
  accentColor = '#D9FF00',
}: BellCurveChartProps) {
  const bins = distribution.bins;
  const hasRealRuns = distribution.real_runs > 0 || players.length > 0;

  if (!hasRealRuns) {
    return (
      <div className="py-8 text-center text-xs font-mono-tabular text-[#FFF6E5]/60">
        No real players yet — your run kicks off this game&apos;s distribution.
      </div>
    );
  }

  // Build axis strictly around actual observed player scores (with breathing room)
  // so small real pools spread out clearly instead of squishing into one tiny spike.
  const observed: number[] = players.map((p) => p.raw_value);
  if (userValue !== undefined && Number.isFinite(userValue)) observed.push(userValue);
  if (distribution.median > 0 && observed.length === 0) observed.push(distribution.median);

  const binMin = bins[0]?.start ?? 0;
  const binMax = bins[bins.length - 1]?.end ?? 100;
  const rawMin = observed.length > 0 ? Math.min(...observed) : binMin;
  const rawMax = observed.length > 0 ? Math.max(...observed) : binMax;
  const rawSpan = rawMax - rawMin;
  const fallbackSpan = Math.max(Math.abs(rawMax) * 0.2, (binMax - binMin) * 0.12, 10);
  const padSpan = rawSpan > 0 ? Math.max(rawSpan * 0.2, fallbackSpan * 0.25) : fallbackSpan * 0.6;

  const axisMin = Math.floor(Math.max(binMin, rawMin - padSpan));
  const axisMax = Math.ceil(Math.min(binMax, rawMax + padSpan));
  const safeMax = axisMax > axisMin ? axisMax : axisMin + 10;

  const width = 560;
  const height = 196;
  const padL = 22;
  const padR = 22;
  const padT = 30;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const baselineY = padT + plotH;

  const valueToX = (val: number) => {
    const clamped = Math.max(axisMin, Math.min(safeMax, val));
    const t = (clamped - axisMin) / Math.max(safeMax - axisMin, 1e-6);
    return padL + t * plotW;
  };

  // Show empirical histogram + curve overlay only once there are enough real runs
  const showDensity = distribution.real_runs >= 15;
  const visibleBins = bins.filter((b) => b.end >= axisMin && b.start <= safeMax && b.count > 0);
  const maxCount = Math.max(...visibleBins.map((b) => b.count), 1);

  const curvePts = showDensity
    ? bins
        .map((b, i) => {
          const mid = (b.start + b.end) * 0.5;
          if (mid < axisMin || mid > safeMax) return null;
          const prev = bins[i - 1]?.count ?? 0;
          const next = bins[i + 1]?.count ?? 0;
          const smooth = (prev + b.count * 2 + next) / 4;
          return { x: valueToX(mid), y: baselineY - (smooth / maxCount) * (plotH * 0.78) };
        })
        .filter((p): p is { x: number; y: number } => p !== null)
    : [];

  const linePath =
    curvePts.length >= 3
      ? curvePts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
      : '';
  const areaPath = linePath
    ? `${linePath} L ${curvePts[curvePts.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${curvePts[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
    : '';

  // Deterministic beeswarm stacking so real player avatar dots never hide behind each other
  const placed: Array<{
    p: GlobalLeaderboardEntry;
    x: number;
    y: number;
    r: number;
  }> = [];
  const r = players.length > 16 ? 7.5 : 10;
  const minDx = r * 2.15;
  const rowStep = r * 2.25;

  const sortedPlayers = [...players].sort((a, b) => a.raw_value - b.raw_value);
  for (const p of sortedPlayers) {
    const x = valueToX(p.raw_value);
    let level = 0;
    while (level < 5) {
      const candidateY = baselineY - 18 - level * rowStep;
      const collides = placed.some(
        (other) => Math.abs(other.x - x) < minDx && Math.abs(other.y - candidateY) < rowStep * 0.9
      );
      if (!collides) break;
      level += 1;
    }
    const y = Math.max(padT + r + 8, baselineY - 18 - level * rowStep);
    placed.push({ p, x, y, r });
  }

  const showDotLabels = placed.length > 0 && placed.length <= 12;
  const userX = userValue !== undefined ? valueToX(userValue) : null;
  const medianX = distribution.median > 0 ? valueToX(distribution.median) : null;

  // Midpoint axis tick for quick reading
  const midTick = Math.round(((axisMin + safeMax) * 0.5) * 10) / 10;

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        <defs>
          <linearGradient id="realDensityGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {/* Subtle horizontal guides */}
        <line
          x1={padL}
          y1={baselineY - plotH * 0.5}
          x2={padL + plotW}
          y2={baselineY - plotH * 0.5}
          stroke="rgba(255,246,229,0.08)"
          strokeDasharray="3 4"
        />

        {/* Baseline */}
        <line
          x1={padL}
          y1={baselineY}
          x2={padL + plotW}
          y2={baselineY}
          stroke="rgba(255,246,229,0.32)"
          strokeWidth="2"
        />

        {/* Real empirical histogram + curve overlay when pool reaches >= 15 real runs */}
        {showDensity &&
          visibleBins.map((bin, idx) => {
            const x1 = valueToX(bin.start);
            const x2 = valueToX(bin.end);
            const bw = Math.max(4, x2 - x1 - 1);
            const bh = Math.max(3, (bin.count / maxCount) * (plotH * 0.78));
            return (
              <rect
                key={idx}
                x={x1}
                y={baselineY - bh}
                width={bw}
                height={bh}
                rx={2}
                fill="rgba(255,246,229,0.12)"
              />
            );
          })}
        {showDensity && linePath && (
          <>
            <path d={areaPath} fill="url(#realDensityGrad)" />
            <path d={linePath} fill="none" stroke={accentColor} strokeWidth="2.2" strokeLinecap="round" />
          </>
        )}

        {/* Real median marker */}
        {medianX !== null && (
          <g>
            <line
              x1={medianX}
              y1={padT + 6}
              x2={medianX}
              y2={baselineY}
              stroke="rgba(255,246,229,0.45)"
              strokeDasharray="4 4"
              strokeWidth="1.5"
            />
            <text
              x={Math.min(Math.max(medianX, padL + 44), width - padR - 44)}
              y={padT + 2}
              textAnchor="middle"
              className="fill-[#FFF6E5]/65 text-[9px] font-mono-tabular font-bold"
            >
              MED {distribution.median}
            </text>
          </g>
        )}

        {/* Real player lollipop dots with names & hover details */}
        {placed.map(({ p, x, y, r: radius }, idx) => (
          <g key={`${p.rank}-${p.display_name}-${idx}`}>
            <line
              x1={x}
              y1={y + radius}
              x2={x}
              y2={baselineY}
              stroke={`hsl(${p.avatar_hue}, 78%, 62%)`}
              strokeOpacity="0.45"
              strokeWidth="1.8"
            />
            <circle
              cx={x}
              cy={y}
              r={radius}
              fill={`hsl(${p.avatar_hue}, 82%, 62%)`}
              stroke="#0E0D0B"
              strokeWidth="2"
            >
              <title>{`#${p.rank} ${p.display_name}${p.age ? ` (${p.age}y)` : ''} — ${p.raw_value} ${distribution.unit} · ${p.runs} ${p.runs === 1 ? 'run' : 'runs'}`}</title>
            </circle>
            <text
              x={x}
              y={y + 3.2}
              textAnchor="middle"
              className="fill-[#0E0D0B] font-extrabold font-mono-tabular pointer-events-none"
              style={{ fontSize: radius >= 10 ? 8.5 : 7 }}
            >
              {p.display_name.trim().charAt(0).toUpperCase() || '?'}
            </text>
            {showDotLabels && (
              <text
                x={Math.min(Math.max(x, padL + 22), width - padR - 22)}
                y={y - radius - 4}
                textAnchor="middle"
                className="fill-[#FFF6E5]/85 text-[8.5px] font-mono-tabular font-semibold pointer-events-none"
              >
                {shortLabel(p.display_name)}
              </text>
            )}
          </g>
        ))}

        {/* Current player marker */}
        {userX !== null && userValue !== undefined && (
          <g>
            <line
              x1={userX}
              y1={padT - 12}
              x2={userX}
              y2={baselineY}
              stroke="#3DFFAE"
              strokeWidth="2.2"
              strokeDasharray="3 2"
            />
            <rect
              x={Math.min(Math.max(userX - 24, padL), width - padR - 48)}
              y={1}
              width="48"
              height="16"
              rx="5"
              fill="#3DFFAE"
              stroke="#0E0D0B"
              strokeWidth="1.6"
            />
            <text
              x={Math.min(Math.max(userX, padL + 24), width - padR - 24)}
              y={12}
              textAnchor="middle"
              className="fill-[#0E0D0B] text-[9px] font-extrabold font-mono-tabular"
            >
              YOU
            </text>
          </g>
        )}

        {/* Real observed axis bounds */}
        <text x={padL} y={baselineY + 18} textAnchor="start" className="fill-[#FFF6E5]/60 text-[10px] font-mono-tabular">
          {axisMin} {distribution.unit}
        </text>
        <text x={padL + plotW * 0.5} y={baselineY + 18} textAnchor="middle" className="fill-[#FFF6E5]/45 text-[9.5px] font-mono-tabular">
          {midTick} {distribution.unit}
        </text>
        <text x={padL + plotW} y={baselineY + 18} textAnchor="end" className="fill-[#FFF6E5]/60 text-[10px] font-mono-tabular">
          {safeMax} {distribution.unit}
        </text>
        <text
          x={padL + plotW * 0.5}
          y={height - 2}
          textAnchor="middle"
          className="fill-[#FFF6E5]/40 text-[9px] font-mono-tabular"
        >
          {distribution.higher_is_better ? 'Higher is better →' : '← Lower is better'}
          {!showDensity ? ' · Each dot is a real player best score (hover for details)' : ' · Real density curve + player bests'}
        </text>
      </svg>
    </div>
  );
}
