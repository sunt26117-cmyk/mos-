import { useMemo, useState } from 'react';
import { Download, Play } from 'lucide-react';
import type { MosfetDevice, OperatingConfig, SweepSeries } from '../types/mosfet';
import { evaluateDevice, findCrossoverCurrent, runSweepForDevices } from '../utils/wccaEngine';
import { fmtNum } from './StatusText';

interface SweepTabProps {
  devices: MosfetDevice[];
  activeIdx: number;
  draftCompareIndices: number[];
  committedCompareIndices: number[];
  committedCfg: OperatingConfig;
  draftSweepRange: { start: number; end: number; step: number };
  committedSweepRange: { start: number; end: number; step: number };
  isDirty: boolean;
  onChangeDraftSweepRange: (range: { start: number; end: number; step: number }) => void;
  onToggleCompare: (idx: number) => void;
  onRunCompute: () => void;
  onExportExcel: (currents: number[], series: SweepSeries[]) => void;
}

const PALETTE = ['#dc2626', '#1d4ed8', '#15803d', '#9333ea', '#d97706', '#0891b2'];

type ChartMode = 'pwm_only' | 'both' | 'bypass_only';
type SweepChannel = 'min' | 'typ' | 'max';

const CHANNEL_LABELS: Record<SweepChannel, string> = {
  min: 'Min 最小',
  typ: 'Typ 典型',
  max: 'Max 最劣',
};

export function SweepTab({
  devices,
  activeIdx,
  draftCompareIndices,
  committedCompareIndices,
  committedCfg,
  draftSweepRange,
  committedSweepRange,
  isDirty,
  onChangeDraftSweepRange,
  onToggleCompare,
  onRunCompute,
  onExportExcel,
}: SweepTabProps) {
  const [chartMode, setChartMode] = useState<ChartMode>('both');
  const [channel, setChannel] = useState<SweepChannel>('max');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const draftSelectedIndices = useMemo(() => {
    const valid = draftCompareIndices.filter((i) => i >= 0 && i < devices.length);
    return valid.length > 0 ? valid : [activeIdx];
  }, [draftCompareIndices, devices.length, activeIdx]);

  const committedSelectedIndices = useMemo(() => {
    const valid = committedCompareIndices.filter((i) => i >= 0 && i < devices.length);
    return valid.length > 0 ? valid : [activeIdx];
  }, [committedCompareIndices, devices.length, activeIdx]);

  const { currents, series } = useMemo(
    () =>
      runSweepForDevices(
        devices,
        committedSelectedIndices,
        committedCfg,
        committedSweepRange.start,
        committedSweepRange.end,
        committedSweepRange.step,
      ),
    [devices, committedSelectedIndices, committedCfg, committedSweepRange],
  );

  const activeMos = devices[activeIdx] || devices[0];
  const activeRows = useMemo(
    () => currents.map((I) => ({ I, r: evaluateDevice(activeMos, committedCfg, I) })),
    [currents, activeMos, committedCfg],
  );

  const pwmKey: 'pwmMin' | 'pwmTyp' | 'pwmMax' =
    channel === 'min' ? 'pwmMin' : channel === 'typ' ? 'pwmTyp' : 'pwmMax';
  const bypassKey: 'bypassMin' | 'bypassTyp' | 'bypassMax' =
    channel === 'min' ? 'bypassMin' : channel === 'typ' ? 'bypassTyp' : 'bypassMax';

  // 检测相邻选定器件的当前通道 PWM 交叉电流
  const crossovers = useMemo(() => {
    const found: { pair: string; currentA: number }[] = [];
    for (let i = 0; i < series.length; i++) {
      for (let j = i + 1; j < series.length; j++) {
        const c = findCrossoverCurrent(series[i], series[j], pwmKey);
        if (c !== null) {
          found.push({
            pair: `${series[i].part} vs ${series[j].part}`,
            currentA: c,
          });
        }
      }
    }
    return found.slice(0, 4);
  }, [series, pwmKey]);

  // SVG 图表坐标系
  const W = 920;
  const H = 330;
  const padL = 62;
  const padR = 24;
  const padT = 22;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const minX = currents[0] ?? 0;
  const maxX = Math.max(currents[currents.length - 1] ?? 10, minX + 1);

  const maxY = useMemo(() => {
    let m = 1;
    for (const s of series) {
      for (const p of s.pts) {
        const vals =
          chartMode === 'pwm_only'
            ? [p[pwmKey]]
            : chartMode === 'bypass_only'
              ? [p[bypassKey]]
              : [p[pwmKey], p[bypassKey]];
        for (const v of vals) {
          if (Number.isFinite(v) && v > m) m = v;
        }
      }
    }
    return m * 1.12;
  }, [series, chartMode, pwmKey, bypassKey]);

  const sx = (x: number) => padL + ((x - minX) / (maxX - minX)) * plotW;
  const sy = (y: number) => padT + plotH - (Math.min(y, maxY) / maxY) * plotH;

  const pathOf = (
    pts: SweepSeries['pts'],
    key: 'pwmMin' | 'pwmTyp' | 'pwmMax' | 'bypassMin' | 'bypassTyp' | 'bypassMax',
  ) => {
    const segs: string[] = [];
    let needMove = true;
    pts.forEach((p) => {
      const val = p[key];
      if (!Number.isFinite(val)) {
        needMove = true;
        return;
      }
      segs.push(`${needMove ? 'M' : 'L'}${sx(p.I).toFixed(1)},${sy(val).toFixed(1)}`);
      needMove = false;
    });
    return segs.join(' ');
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    if (relX < padL || relX > W - padR) {
      setHoverIdx(null);
      return;
    }
    const targetI = minX + ((relX - padL) / plotW) * (maxX - minX);
    let best = 0;
    let bestDist = Infinity;
    currents.forEach((I, idx) => {
      const d = Math.abs(I - targetI);
      if (d < bestDist) {
        bestDist = d;
        best = idx;
      }
    });
    setHoverIdx(best);
  };

  const hoveredI = hoverIdx !== null && hoverIdx < currents.length ? currents[hoverIdx] : null;

  return (
    <div className="space-y-4 min-w-0">
      {/* 扫描范围与对比器件配置 */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid grid-cols-3 gap-2.5 max-w-md w-full">
            <div className="flex flex-col gap-1">
              <label htmlFor="sw_start" className="text-[11.5px] font-medium text-slate-600">
                最小电流 I_min (A)
              </label>
              <input
                id="sw_start"
                type="number"
                step={1}
                min={0}
                value={draftSweepRange.start}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onChangeDraftSweepRange({ ...draftSweepRange, start: Math.max(0, v) });
                  }
                }}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="sw_end" className="text-[11.5px] font-medium text-slate-600">
                最大电流 I_max (A)
              </label>
              <input
                id="sw_end"
                type="number"
                step={1}
                min={1}
                value={draftSweepRange.end}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onChangeDraftSweepRange({ ...draftSweepRange, end: Math.max(0.5, v) });
                  }
                }}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="sw_step" className="text-[11.5px] font-medium text-slate-600">
                步进 ΔI (A)
              </label>
              <input
                id="sw_step"
                type="number"
                step={0.5}
                min={0.5}
                value={draftSweepRange.step}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onChangeDraftSweepRange({ ...draftSweepRange, step: Math.max(0.5, v) });
                  }
                }}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              id="btn_run_sweep_calc"
              type="button"
              onClick={onRunCompute}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                isDirty
                  ? 'bg-blue-700 hover:bg-blue-800 text-white shadow-xs'
                  : 'bg-slate-800 hover:bg-slate-900 text-white'
              }`}
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isDirty ? '开始计算（已修改）' : '开始计算'}</span>
            </button>

            <div className="flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200">
              {(['min', 'typ', 'max'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannel(ch)}
                  className={`px-2 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                    channel === ch
                      ? ch === 'max'
                        ? 'bg-white text-red-700 shadow-xs font-semibold'
                        : ch === 'min'
                          ? 'bg-white text-emerald-700 shadow-xs font-semibold'
                          : 'bg-white text-blue-700 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {CHANNEL_LABELS[ch]}
                </button>
              ))}
            </div>

            <div className="flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200">
              {(
                [
                  ['both', 'PWM + 直通叠加'],
                  ['pwm_only', '仅 PWM'],
                  ['bypass_only', '仅 100% 直通'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setChartMode(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                    chartMode === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onExportExcel(currents, series)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>导出 7-Sheet Excel</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
          <span className="text-xs font-medium text-slate-600">扫描对比器件：</span>
          {devices.map((d, i) => {
            const checked = draftSelectedIndices.includes(i);
            const colorIdx = committedSelectedIndices.indexOf(i);
            const color =
              colorIdx >= 0
                ? PALETTE[colorIdx % PALETTE.length]
                : PALETTE[draftSelectedIndices.indexOf(i) % PALETTE.length];
            return (
              <label
                key={d.meta.part_number + i}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs cursor-pointer ${
                  checked
                    ? 'border-slate-300 bg-slate-50 text-slate-900 font-medium'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleCompare(i)}
                  className="rounded border-slate-300 text-blue-600"
                />
                {checked && (
                  <span
                    className="w-2.5 h-2.5 rounded-xs inline-block"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                )}
                <span className="font-mono">{d.meta.part_number}</span>
              </label>
            );
          })}
        </div>
      </section>

      {/* 交互式十字光标 SVG 曲线图 */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            工作结温下电流 - 单管功耗扫描曲线（{CHANNEL_LABELS[channel]} · 实线：PWM 稳态 · 虚线：100% 直通 · Tj={committedCfg.tj.min}/{committedCfg.tj.typ}/{committedCfg.tj.max}°C）
          </h2>
          {hoveredI !== null ? (
            <div className="text-xs font-mono tabular-nums text-blue-800">
              光标读数 I = {hoveredI} A
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              移动鼠标至曲线区可读取精确电流点各器件功耗
            </div>
          )}
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full max-w-[960px] h-auto block cursor-crosshair select-none"
            onMouseMove={handleSvgMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            role="img"
            aria-label="MOSFET 电流步进功耗扫描对比曲线"
          >
            {/* 网格线 */}
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const yv = (maxY * i) / 5;
              const yp = sy(yv);
              const xv = minX + ((maxX - minX) * i) / 5;
              const xp = sx(xv);
              return (
                <g key={i}>
                  <line x1={padL} y1={yp} x2={W - padR} y2={yp} stroke="#e2e8f0" strokeWidth={1} />
                  <text
                    x={padL - 8}
                    y={yp + 4}
                    textAnchor="end"
                    fontSize={11}
                    fill="#64748b"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {yv.toFixed(1)}W
                  </text>
                  <line x1={xp} y1={padT} x2={xp} y2={H - padB} stroke="#f1f5f9" strokeWidth={1} />
                  <text
                    x={xp}
                    y={H - padB + 16}
                    textAnchor="middle"
                    fontSize={11}
                    fill="#64748b"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {xv.toFixed(0)}A
                  </text>
                </g>
              );
            })}

            {/* 当前设定工作电流参考竖线 */}
            {committedCfg.iload.typ >= minX && committedCfg.iload.typ <= maxX && (
              <g>
                <line
                  x1={sx(committedCfg.iload.typ)}
                  y1={padT}
                  x2={sx(committedCfg.iload.typ)}
                  y2={H - padB}
                  stroke="#94a3b8"
                  strokeWidth={1.2}
                  strokeDasharray="3,3"
                />
                <text
                  x={sx(committedCfg.iload.typ) + 4}
                  y={padT + 12}
                  fontSize={10.5}
                  fill="#475569"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  当前工况 {committedCfg.iload.typ}A
                </text>
              </g>
            )}

            <rect
              x={padL}
              y={padT}
              width={plotW}
              height={plotH}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth={1}
            />

            {/* 曲线 */}
            {series.map((s, idx) => {
              const col = PALETTE[idx % PALETTE.length];
              return (
                <g key={s.part + idx}>
                  {chartMode !== 'bypass_only' && (
                    <path d={pathOf(s.pts, pwmKey)} fill="none" stroke={col} strokeWidth={2.2} />
                  )}
                  {chartMode !== 'pwm_only' && (
                    <path
                      d={pathOf(s.pts, bypassKey)}
                      fill="none"
                      stroke={col}
                      strokeWidth={1.6}
                      strokeDasharray="6,4"
                      opacity={0.72}
                    />
                  )}
                </g>
              );
            })}

            {/* 交互十字光标 */}
            {hoverIdx !== null && hoveredI !== null && (
              <g>
                <line
                  x1={sx(hoveredI)}
                  y1={padT}
                  x2={sx(hoveredI)}
                  y2={H - padB}
                  stroke="#1d4ed8"
                  strokeWidth={1.2}
                />
                {series.map((s, idx) => {
                  const pt = s.pts[hoverIdx];
                  if (!pt) return null;
                  const yVal = chartMode === 'bypass_only' ? pt[bypassKey] : pt[pwmKey];
                  if (!Number.isFinite(yVal)) return null;
                  const col = PALETTE[idx % PALETTE.length];
                  return (
                    <circle
                      key={s.part + idx}
                      cx={sx(hoveredI)}
                      cy={sy(yVal)}
                      r={4}
                      fill={col}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  );
                })}
              </g>
            )}

            <text x={padL + plotW / 2} y={H - 8} textAnchor="middle" fontSize={12} fill="#334155">
              扫描总负载电流 (A)
            </text>
          </svg>
        </div>

        {/* 光标读数条或交叉点说明 */}
        {hoverIdx !== null && hoveredI !== null ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-3 py-2 rounded-md bg-slate-50 border border-slate-200 text-xs font-mono tabular-nums">
            <span className="font-semibold text-slate-900">
              I = {hoveredI} A ({CHANNEL_LABELS[channel]})
            </span>
            {series.map((s, idx) => {
              const pt = s.pts[hoverIdx];
              const col = PALETTE[idx % PALETTE.length];
              return (
                <span key={s.part + idx} className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: col }} />
                  <span className="font-semibold text-slate-800">{s.part}:</span>
                  <span className="text-red-700">PWM {fmtNum(pt?.[pwmKey], 2)}W</span>
                  <span className="text-slate-400">/</span>
                  <span className="text-slate-600">直通 {fmtNum(pt?.[bypassKey], 2)}W</span>
                </span>
              );
            })}
          </div>
        ) : crossovers.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-1">
            <span className="font-medium text-slate-800">
              PWM ({CHANNEL_LABELS[channel]}) 曲线交叉电流：
            </span>
            {crossovers.map((c, i) => (
              <span key={i} className="font-mono tabular-nums">
                {c.pair} ≈ <strong className="text-slate-900">{c.currentA.toFixed(1)} A</strong>
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {/* 主评估器件电流步进明细表 */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            电流步进扫描明细（主评估器件：<span className="font-mono">{activeMos.meta.part_number}</span>）
          </h2>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            共 {currents.length} 个扫描点
          </span>
        </div>
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 text-left font-semibold">电流 (A)</th>
                <th className="py-2 px-2.5 text-right font-semibold">PWM Min (W)</th>
                <th className="py-2 px-2.5 text-right font-semibold">PWM Typ (W)</th>
                <th className="py-2 px-2.5 text-right font-semibold">PWM Max (W)</th>
                <th className="py-2 px-2.5 text-right font-semibold">直通 Typ (W)</th>
                <th className="py-2 px-2.5 text-right font-semibold">直通 Max (W)</th>
                <th className="py-2 px-2.5 text-right font-semibold">P_cond Max</th>
                <th className="py-2 px-2.5 text-right font-semibold">P_sw Max</th>
                <th className="py-2 px-2.5 text-right font-semibold">P_dead Max</th>
                <th className="py-2 px-2.5 text-right font-semibold">P_rr+oss+g Max</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
              {activeRows.map(({ I, r }) => {
                if (r.error || !r.min || !r.typ || !r.max) {
                  return (
                    <tr key={I}>
                      <td className="py-2 px-3 font-semibold">{I}</td>
                      <td colSpan={9} className="py-2 px-3 text-red-700 font-sans">
                        {r.error}
                      </td>
                    </tr>
                  );
                }
                const mp = r.max.parts;
                return (
                  <tr key={I} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-semibold text-slate-900">{I}</td>
                    <td className="py-2 px-2.5 text-right text-emerald-700">{fmtNum(r.min.pPwmTotal, 3)}</td>
                    <td className="py-2 px-2.5 text-right">{fmtNum(r.typ.pPwmTotal, 3)}</td>
                    <td className="py-2 px-2.5 text-right font-semibold text-red-700">
                      {fmtNum(r.max.pPwmTotal, 3)}
                    </td>
                    <td className="py-2 px-2.5 text-right">{fmtNum(r.typ.pBypass, 3)}</td>
                    <td className="py-2 px-2.5 text-right font-semibold text-amber-800">
                      {fmtNum(r.max.pBypass, 3)}
                    </td>
                    <td className="py-2 px-2.5 text-right">{fmtNum(mp.pCond, 3)}</td>
                    <td className="py-2 px-2.5 text-right">{fmtNum(mp.pSw, 3)}</td>
                    <td className="py-2 px-2.5 text-right">{fmtNum(mp.pDead, 3)}</td>
                    <td className="py-2 px-2.5 text-right">
                      {fmtNum(mp.pRr + mp.pOss + mp.pGateMos, 3)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
