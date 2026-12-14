"use client";

import { useState } from "react";

export interface ChartDatapointItem {
  indexLabel: string;
  primaryValue: number;
  secondaryValue?: number;
  subtitle: string;
  detailLines: string[];
  isRecent: boolean;
}

interface AnalyticsTrendChartProps {
  title: string;
  subtitle: string;
  primaryLabel: string;
  primaryColor: string;
  secondaryLabel?: string;
  secondaryColor?: string;
  averageValue: number;
  averageLabel: string;
  unitSuffix: string;
  minFloor?: number;
  maxCeiling?: number;
  points: ChartDatapointItem[];
  emptyMessage: string;
  testId?: string;
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 230;
const PAD_LEFT = 46;
const PAD_RIGHT = 18;
const PAD_TOP = 20;
const PAD_BOTTOM = 30;

export function AnalyticsTrendChart({
  title,
  subtitle,
  primaryLabel,
  primaryColor,
  secondaryLabel,
  secondaryColor = "#a855f7",
  averageValue,
  averageLabel,
  unitSuffix,
  minFloor = 0,
  maxCeiling,
  points,
  emptyMessage,
  testId,
}: AnalyticsTrendChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <section
        data-testid={testId}
        className="rounded-md border border-border bg-surface p-5"
      >
        <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
          {title}
        </h3>
        <p className="mt-1 text-xs text-text-muted">{subtitle}</p>
        <div className="mt-4 flex h-44 items-center justify-center rounded-sm border border-border/70 bg-surface-raised px-4 text-center font-mono text-xs text-text-muted">
          {emptyMessage}
        </div>
      </section>
    );
  }

  const allValues = points.flatMap((p) =>
    p.secondaryValue !== undefined ? [p.primaryValue, p.secondaryValue] : [p.primaryValue],
  );
  allValues.push(averageValue);

  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);

  let yMin = Math.max(minFloor, Math.floor((rawMin - Math.max(5, (rawMax - rawMin) * 0.15)) / 5) * 5);
  let yMax = Math.ceil((rawMax + Math.max(5, (rawMax - rawMin) * 0.15)) / 5) * 5;
  if (maxCeiling !== undefined) {
    yMax = Math.min(maxCeiling, Math.max(yMax, rawMax));
  }
  if (yMax <= yMin) {
    yMax = yMin + 10;
  }

  const plotW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const xForIndex = (idx: number) => {
    if (points.length === 1) {
      return PAD_LEFT + plotW / 2;
    }
    return PAD_LEFT + (idx / (points.length - 1)) * plotW;
  };

  const yForValue = (val: number) => {
    const ratio = (val - yMin) / (yMax - yMin);
    return PAD_TOP + plotH - Math.min(1, Math.max(0, ratio)) * plotH;
  };

  const primaryCoords = points.map((p, i) => ({
    x: xForIndex(i),
    y: yForValue(p.primaryValue),
  }));

  const primaryPolyline = primaryCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPolygon =
    points.length > 1
      ? `${primaryCoords[0]!.x.toFixed(1)},${(PAD_TOP + plotH).toFixed(1)} ${primaryPolyline} ${primaryCoords[primaryCoords.length - 1]!.x.toFixed(1)},${(PAD_TOP + plotH).toFixed(1)}`
      : null;

  const secondaryCoords =
    secondaryLabel !== undefined
      ? points.map((p, i) => ({
          x: xForIndex(i),
          y: yForValue(p.secondaryValue ?? p.primaryValue),
        }))
      : null;

  const secondaryPolyline = secondaryCoords
    ? secondaryCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ")
    : null;

  const avgY = yForValue(averageValue);
  const firstRecentIdx = points.findIndex((p) => p.isRecent);
  const hasPrior = points.some((p) => !p.isRecent);
  const yTicks = [0, 0.33, 0.66, 1].map((t) => {
    const value = yMin + t * (yMax - yMin);
    return {
      y: yForValue(value),
      label: `${Math.round(value)}`,
    };
  });

  const inspectedPoint =
    activeIndex !== null && points[activeIndex] ? points[activeIndex]! : points[points.length - 1]!;

  return (
    <section
      data-testid={testId}
      className="rounded-md border border-border bg-surface p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
            {title}
          </h3>
          <p className="mt-0.5 text-xs text-text-muted">{subtitle}</p>
        </div>
        <span className="rounded-sm border border-neon-yellow/40 bg-neon-yellow/10 px-2 py-0.5 font-mono text-[11px] text-neon-yellow">
          {averageLabel}
        </span>
      </div>

      {/* Live readout bar for hovered / latest datapoint */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border/80 bg-surface-raised px-3 py-1.5 font-mono text-[11px]">
        <span className="text-text-secondary">
          <strong className="text-text-primary">{inspectedPoint.indexLabel}</strong>{" "}
          {inspectedPoint.subtitle}
        </span>
        <span className="flex flex-wrap items-center gap-3">
          {inspectedPoint.detailLines.map((line, i) => (
            <span key={i} className="text-text-primary">
              {line}
            </span>
          ))}
        </span>
      </div>

      <div className="mt-3 overflow-hidden rounded-sm border border-border/70 bg-bg p-2">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label={title}
        >
          {/* Shaded Recent-10 window when earlier datapoints also exist */}
          {hasPrior && firstRecentIdx > 0 && (
            <rect
              x={xForIndex(firstRecentIdx) - 4}
              y={PAD_TOP}
              width={CHART_WIDTH - PAD_RIGHT - (xForIndex(firstRecentIdx) - 4)}
              height={plotH}
              fill={primaryColor}
              fillOpacity={0.05}
            />
          )}

          {/* Horizontal Y-axis gridlines */}
          {yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={PAD_LEFT}
                x2={CHART_WIDTH - PAD_RIGHT}
                y1={tick.y}
                y2={tick.y}
                stroke="#22222d"
                strokeWidth={1}
              />
              <text
                x={PAD_LEFT - 8}
                y={tick.y + 3.5}
                textAnchor="end"
                fill="#71717a"
                fontSize={10}
                fontFamily="monospace"
              >
                {tick.label}
                {unitSuffix === "%" ? "%" : ""}
              </text>
            </g>
          ))}

          {/* X-axis endpoints */}
          <text
            x={PAD_LEFT}
            y={CHART_HEIGHT - 8}
            textAnchor="start"
            fill="#71717a"
            fontSize={10}
            fontFamily="monospace"
          >
            {points[0]?.indexLabel}
          </text>
          {points.length > 1 && (
            <text
              x={CHART_WIDTH - PAD_RIGHT}
              y={CHART_HEIGHT - 8}
              textAnchor="end"
              fill="#71717a"
              fontSize={10}
              fontFamily="monospace"
            >
              {points[points.length - 1]?.indexLabel}
            </text>
          )}

          {/* Average benchmark line */}
          <line
            x1={PAD_LEFT}
            x2={CHART_WIDTH - PAD_RIGHT}
            y1={avgY}
            y2={avgY}
            stroke="#ffe66d"
            strokeWidth={1.25}
            strokeDasharray="5 4"
            opacity={0.85}
          />

          {/* Subtle gradient fill & secondary/primary lines */}
          {areaPolygon && (
            <polygon points={areaPolygon} fill={primaryColor} fillOpacity={0.1} />
          )}

          {secondaryPolyline && (
            <polyline
              fill="none"
              stroke={secondaryColor}
              strokeWidth={1.6}
              strokeDasharray="4 3"
              strokeOpacity={0.75}
              points={secondaryPolyline}
            />
          )}

          {points.length > 1 && (
            <polyline
              fill="none"
              stroke={primaryColor}
              strokeWidth={2.2}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={primaryPolyline}
            />
          )}

          {/* Datapoint nodes (smaller muted circles for prior runs, highlighted for Recent 10) */}
          {points.map((pt, idx) => {
            const cx = primaryCoords[idx]!.x;
            const cy = primaryCoords[idx]!.y;
            const isHovered = activeIndex === idx;
            const radius = isHovered ? 6 : pt.isRecent ? 4 : 2.6;
            return (
              <g key={idx}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill={pt.isRecent || isHovered ? primaryColor : "#111116"}
                  stroke={primaryColor}
                  strokeWidth={pt.isRecent ? 1.5 : 1.3}
                  opacity={pt.isRecent || isHovered ? 1 : 0.75}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={11}
                  fill="transparent"
                  className="cursor-pointer"
                  tabIndex={0}
                  aria-label={`${pt.indexLabel} ${pt.primaryValue}${unitSuffix}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onFocus={() => setActiveIndex(idx)}
                  onBlur={() => setActiveIndex(null)}
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Legend */}
      <div className="mt-2.5 flex flex-wrap items-center gap-4 font-mono text-[11px] text-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: primaryColor }}
          />
          {primaryLabel}
        </span>
        {secondaryLabel && (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-3 border-t-2 border-dashed"
              style={{ borderColor: secondaryColor }}
            />
            {secondaryLabel}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-3 border-t-2 border-dashed border-neon-yellow" />
          Average Line
        </span>
        {hasPrior && (
          <span className="ml-auto text-[10px] text-text-muted">
            Hollow dots = prior records · Solid dots = recent 10
          </span>
        )}
      </div>
    </section>
  );
}
