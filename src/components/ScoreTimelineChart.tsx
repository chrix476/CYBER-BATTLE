import { useMemo, useState, type MouseEvent } from 'react';
import { TrendingUp } from 'lucide-react';
import type { ScoreTimelineSeries } from '@/types/database';

const SERIES_COLORS = [
  '#3de5cf', // electric cyan
  '#b47aff', // cyber purple
  '#4ade80', // emerald
  '#fbbf24', // amber
  '#fb7185', // rose
  '#38bdf8', // sky
  '#fb923c', // orange
  '#a3e635', // lime
  '#2dd4bf', // teal
  '#818cf8', // indigo
];

const VIEW_W = 920;
const VIEW_H = 310;
const PAD = { top: 22, right: 24, bottom: 42, left: 60 };
const PLOT_W = VIEW_W - PAD.left - PAD.right;
const PLOT_H = VIEW_H - PAD.top - PAD.bottom;

function formatTimeTick(ts: number, spanMs: number): string {
  const d = new Date(ts);
  if (spanMs > 36 * 3600 * 1000) {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function scoreAtTime(series: ScoreTimelineSeries, ts: number): number {
  let score = 0;
  for (const pt of series.points) {
    if (pt.timestamp <= ts) {
      score = pt.points;
    } else {
      break;
    }
  }
  return score;
}

export function ScoreTimelineChart({
  series,
  highlightUserId,
}: {
  series: ScoreTimelineSeries[];
  highlightUserId?: string;
}) {
  const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});
  const [hoverX, setHoverX] = useState<number | null>(null);

  const visibleSeries = useMemo(
    () => series.filter((s) => !hiddenIds[s.user_id]),
    [series, hiddenIds]
  );

  const bounds = useMemo(() => {
    const allPts = series.flatMap((s) => s.points);
    if (allPts.length === 0) return null;

    let minTs = Infinity;
    let maxTs = -Infinity;
    let maxPts = 0;
    for (const pt of allPts) {
      if (pt.timestamp < minTs) minTs = pt.timestamp;
      if (pt.timestamp > maxTs) maxTs = pt.timestamp;
      if (pt.points > maxPts) maxPts = pt.points;
    }

    // Add a clean left margin before the very first solve so lines start at 0 cleanly
    const rawSpan = maxTs - minTs;
    const leadPad = rawSpan > 0 ? Math.max(60_000, rawSpan * 0.06) : 5 * 60_000;
    const tailPad = rawSpan > 0 ? Math.max(30_000, rawSpan * 0.03) : 5 * 60_000;
    const startTs = minTs - leadPad;
    const endTs = maxTs + tailPad;
    const spanTs = Math.max(1, endTs - startTs);

    const niceMaxPts = Math.max(100, Math.ceil((maxPts * 1.12) / 50) * 50);

    return { startTs, endTs, spanTs, maxPts: niceMaxPts };
  }, [series]);

  if (!bounds || series.length === 0) return null;

  const xOf = (ts: number) => PAD.left + ((ts - bounds.startTs) / bounds.spanTs) * PLOT_W;
  const yOf = (pts: number) => PAD.top + PLOT_H - (pts / bounds.maxPts) * PLOT_H;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => Math.round(bounds.maxPts * frac));
  const xTickCount = 5;
  const xTicks = Array.from({ length: xTickCount }, (_, i) => {
    const frac = i / (xTickCount - 1);
    return bounds.startTs + bounds.spanTs * frac;
  });

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * VIEW_W;
    if (svgX < PAD.left || svgX > PAD.left + PLOT_W) {
      setHoverX(null);
      return;
    }
    setHoverX(svgX);
  };

  const hoverTs =
    hoverX !== null ? bounds.startTs + ((hoverX - PAD.left) / PLOT_W) * bounds.spanTs : null;

  const hoverSnapshot =
    hoverTs !== null
      ? visibleSeries
          .map((s) => {
            const idx = series.findIndex((orig) => orig.user_id === s.user_id);
            return {
              user_id: s.user_id,
              username: s.username,
              color: SERIES_COLORS[idx % SERIES_COLORS.length],
              points: scoreAtTime(s, hoverTs),
            };
          })
          .sort((a, b) => b.points - a.points)
      : [];

  const toggleSeries = (userId: string) => {
    setHiddenIds((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  return (
    <div className="panel" style={{ marginBottom: 24 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 14,
        }}
      >
        <div>
          <div className="eyebrow">
            <TrendingUp size={13} /> SCORE PROGRESSION
          </div>
          <h3 style={{ marginTop: 6 }}>Top {series.length} operators over time</h3>
        </div>
        <span className="mono text-muted" style={{ fontSize: 10.5 }}>
          Click a player to toggle · Live updates
        </span>
      </div>

      <div style={{ position: 'relative', width: '100%', overflowX: 'auto' }}>
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          style={{ width: '100%', minWidth: 540, height: 'auto', display: 'block' }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverX(null)}
          role="img"
          aria-label="Score progression over time chart"
        >
          {/* Horizontal grid lines & Y-axis labels */}
          {yTicks.map((tick) => {
            const y = yOf(tick);
            return (
              <g key={tick}>
                <line
                  x1={PAD.left}
                  y1={y}
                  x2={PAD.left + PLOT_W}
                  y2={y}
                  stroke="rgba(148,163,184,0.14)"
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                />
                <text
                  x={PAD.left - 10}
                  y={y + 4}
                  textAnchor="end"
                  fill="#8b95a7"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* X-axis ticks */}
          {xTicks.map((ts, i) => {
            const x = xOf(ts);
            return (
              <g key={i}>
                <line
                  x1={x}
                  y1={PAD.top + PLOT_H}
                  x2={x}
                  y2={PAD.top + PLOT_H + 5}
                  stroke="rgba(148,163,184,0.28)"
                />
                <text
                  x={x}
                  y={PAD.top + PLOT_H + 20}
                  textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
                  fill="#8b95a7"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {formatTimeTick(ts, bounds.spanTs)}
                </text>
              </g>
            );
          })}

          {/* Axis border */}
          <line
            x1={PAD.left}
            y1={PAD.top}
            x2={PAD.left}
            y2={PAD.top + PLOT_H}
            stroke="rgba(148,163,184,0.28)"
          />

          {/* Player progression lines */}
          {series.map((s, idx) => {
            if (hiddenIds[s.user_id]) return null;
            const color = SERIES_COLORS[idx % SERIES_COLORS.length];
            const isMe = s.user_id === highlightUserId;

            const coords = [
              { x: xOf(bounds.startTs), y: yOf(0) },
              ...s.points.map((pt) => ({ x: xOf(pt.timestamp), y: yOf(pt.points) })),
              { x: xOf(bounds.endTs), y: yOf(s.final_points) },
            ];

            const polyPoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

            return (
              <g key={s.user_id}>
                <polyline
                  fill="none"
                  stroke={color}
                  strokeWidth={isMe ? 3 : 2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polyPoints}
                  style={{ opacity: isMe ? 1 : 0.9 }}
                />
                {s.points.map((pt, pIdx) => (
                  <circle
                    key={pIdx}
                    cx={xOf(pt.timestamp)}
                    cy={yOf(pt.points)}
                    r={isMe ? 4 : 3}
                    fill="#141821"
                    stroke={color}
                    strokeWidth={2}
                  />
                ))}
              </g>
            );
          })}

          {/* Hover crosshair */}
          {hoverX !== null && (
            <line
              x1={hoverX}
              y1={PAD.top}
              x2={hoverX}
              y2={PAD.top + PLOT_H}
              stroke="rgba(61,229,207,0.45)"
              strokeDasharray="3 3"
            />
          )}
        </svg>

        {/* Interactive tooltip */}
        {hoverX !== null && hoverTs !== null && hoverSnapshot.length > 0 && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              top: 14,
              left: hoverX > VIEW_W * 0.62 ? 'auto' : `calc(${(hoverX / VIEW_W) * 100}% + 14px)`,
              right: hoverX > VIEW_W * 0.62 ? `calc(${((VIEW_W - hoverX) / VIEW_W) * 100}% + 14px)` : 'auto',
              pointerEvents: 'none',
              background: 'oklch(12% 0.015 260 / 0.96)',
              border: '1px solid var(--border)',
              borderRadius: 6,
              padding: '10px 12px',
              minWidth: 165,
              fontSize: 11,
              boxShadow: '0 10px 28px rgba(0,0,0,0.45)',
              zIndex: 5,
            }}
          >
            <div className="text-muted" style={{ fontSize: 9.5, marginBottom: 6 }}>
              {new Date(hoverTs).toLocaleString()}
            </div>
            {hoverSnapshot.slice(0, 6).map((item) => (
              <div
                key={item.user_id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '2px 0',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: item.color,
                      display: 'inline-block',
                    }}
                  />
                  {item.username}
                </span>
                <strong style={{ color: item.color }}>{item.points}</strong>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Clickable Legend */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          marginTop: 14,
          paddingTop: 12,
          borderTop: '1px solid var(--border)',
        }}
      >
        {series.map((s, idx) => {
          const color = SERIES_COLORS[idx % SERIES_COLORS.length];
          const hidden = Boolean(hiddenIds[s.user_id]);
          const isMe = s.user_id === highlightUserId;
          return (
            <button
              key={s.user_id}
              type="button"
              onClick={() => toggleSeries(s.user_id)}
              className="mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                padding: '5px 10px',
                borderRadius: 5,
                fontSize: 11,
                background: hidden ? 'transparent' : 'var(--background)',
                border: `1px solid ${isMe && !hidden ? color : 'var(--border)'}`,
                color: hidden ? 'var(--muted-foreground)' : 'var(--foreground)',
                opacity: hidden ? 0.45 : 1,
                textDecoration: hidden ? 'line-through' : 'none',
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: color,
                  display: 'inline-block',
                }}
              />
              <span>{s.username}</span>
              <span className="text-muted">{s.final_points}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
