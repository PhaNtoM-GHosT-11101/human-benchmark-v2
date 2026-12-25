import type { DistributionReport } from '../types/api';

interface BellCurveChartProps {
  distribution: DistributionReport;
  userValue?: number;
  accentColor?: string;
}

export function BellCurveChart({
  distribution,
  userValue,
  accentColor = '#D9FF00',
}: BellCurveChartProps) {
  const bins = distribution.bins;
  if (!bins.length) return null;

  if (distribution.real_runs === 0) {
    return (
      <div className="py-8 text-center text-xs font-mono-tabular text-[#FFF6E5]/60">
        No real runs recorded yet — complete a round to start the distribution.
      </div>
    );
  }

  const domain_min = bins[0]?.start ?? 0;
  const domain_max = bins[bins.length - 1]?.end ?? 100;

  const width = 560;
  const height = 168;
  const padL = 16;
  const padR = 16;
  const padT = 24;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxCount = Math.max(...bins.map((b) => b.count), 1);

  // Lightly smooth the overlay line across neighboring real bins only when we have enough runs.
  const smoothed = bins.map((bin, i) => {
    const prev = bins[i - 1]?.count ?? 0;
    const next = bins[i + 1]?.count ?? 0;
    return (prev + bin.count * 2 + next) / 4;
  });
  const maxSmooth = Math.max(...smoothed, 1);

  const points = bins.map((bin, i) => {
    const x = padL + ((i + 0.5) / bins.length) * plotW;
    const y = padT + plotH - (smoothed[i] / maxSmooth) * plotH;
    return { x, y, bin };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const valueToX = (val: number) => {
    const clamped = Math.max(domain_min, Math.min(domain_max, val));
    const t = (clamped - domain_min) / Math.max(domain_max - domain_min, 1e-6);
    return padL + t * plotW;
  };

  const userX = userValue !== undefined ? valueToX(userValue) : null;
  const medianX = valueToX(distribution.median);
  const showCurve = distribution.real_runs >= 3;

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        <defs>
          <linearGradient id="bellAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.34" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0.04" />
          </linearGradient>
        </defs>

        {/* Baseline */}
        <line
          x1={padL}
          y1={padT + plotH}
          x2={padL + plotW}
          y2={padT + plotH}
          stroke="rgba(255,246,229,0.28)"
          strokeWidth="2"
        />

        {/* Real run count histogram bars */}
        {bins.map((bin, idx) => {
          if (bin.count <= 0) return null;
          const bx = padL + (idx / bins.length) * plotW;
          const bw = Math.max(3, plotW / bins.length - 1);
          const bh = Math.max(4, (bin.count / maxCount) * plotH);
          return (
            <rect
              key={idx}
              x={bx}
              y={padT + plotH - bh}
              width={bw}
              height={bh}
              rx={1.5}
              fill={showCurve ? 'rgba(255,246,229,0.28)' : accentColor}
            >
              <title>{`${bin.start}–${bin.end} ${distribution.unit}: ${bin.count} ${bin.count === 1 ? 'run' : 'runs'}`}</title>
            </rect>
          );
        })}

        {/* Smoothed real-data density curve once at least 3 real runs exist */}
        {showCurve && (
          <>
            <path d={areaPath} fill="url(#bellAreaGrad)" />
            <path d={linePath} fill="none" stroke={accentColor} strokeWidth="2.5" strokeLinecap="round" />
          </>
        )}

        {/* Real median marker */}
        <line
          x1={medianX}
          y1={padT + 4}
          x2={medianX}
          y2={padT + plotH}
          stroke="rgba(255,246,229,0.55)"
          strokeDasharray="4 4"
          strokeWidth="1.5"
        />
        <text
          x={Math.min(Math.max(medianX, padL + 44), width - padR - 44)}
          y={padT + plotH + 17}
          textAnchor="middle"
          className="fill-[#FFF6E5]/75 text-[10px] font-mono-tabular font-bold"
        >
          Median {distribution.median}
        </text>

        {/* User marker */}
        {userX !== null && userValue !== undefined && (
          <g>
            <line
              x1={userX}
              y1={padT - 2}
              x2={userX}
              y2={padT + plotH}
              stroke="#3DFFAE"
              strokeWidth="2.6"
            />
            <circle cx={userX} cy={padT + 4} r="5.5" fill="#3DFFAE" stroke="#0E0D0B" strokeWidth="2.2" />
            <rect
              x={Math.min(Math.max(userX - 30, padL), width - padR - 60)}
              y={1}
              width="60"
              height="18"
              rx="6"
              fill="#3DFFAE"
              stroke="#0E0D0B"
              strokeWidth="1.8"
            />
            <text
              x={Math.min(Math.max(userX, padL + 30), width - padR - 30)}
              y={13.5}
              textAnchor="middle"
              className="fill-[#0E0D0B] text-[10px] font-extrabold font-mono-tabular"
            >
              YOU
            </text>
          </g>
        )}

        {/* Domain bounds */}
        <text x={padL} y={padT + plotH + 17} textAnchor="start" className="fill-[#FFF6E5]/55 text-[10px] font-mono-tabular">
          {domain_min} {distribution.unit}
        </text>
        <text x={padL + plotW} y={padT + plotH + 17} textAnchor="end" className="fill-[#FFF6E5]/55 text-[10px] font-mono-tabular">
          {domain_max} {distribution.unit}
        </text>
      </svg>
    </div>
  );
}
