import { useMemo } from 'react';
import { Calculator, Play } from 'lucide-react';
import type { MosfetDevice, OperatingConfig } from '../types/mosfet';
import { evaluateDevice } from '../utils/wccaEngine';
import { fmtNum, VerdictText } from './StatusText';
import { FormulaAuditSection } from './FormulaAuditSection';

interface WccaDetailTabProps {
  devices: MosfetDevice[];
  activeIdx: number;
  cfg: OperatingConfig;
  isDirty: boolean;
  onRunCompute: () => void;
  onSelectActive: (idx: number) => void;
}

const SEGMENTS = [
  { key: 'pCond', label: '导通 P_cond', color: '#2563eb' },
  { key: 'pSw', label: '开关 P_sw', color: '#ea580c' },
  { key: 'pDead', label: '死区体二极管 P_dead', color: '#9333ea' },
  { key: 'pRr', label: '反向恢复 P_rr', color: '#dc2626' },
  { key: 'pOss', label: '输出电容 P_oss', color: '#0891b2' },
  { key: 'pGateMos', label: '管内栅极 P_gate_mos', color: '#64748b' },
] as const;

export function WccaDetailTab({
  devices,
  activeIdx,
  cfg,
  isDirty,
  onRunCompute,
  onSelectActive,
}: WccaDetailTabProps) {
  const mos = devices[activeIdx] || devices[0];
  const res = useMemo(() => evaluateDevice(mos, cfg), [mos, cfg]);

  const warnings: { level: 'err' | 'warn'; text: string }[] = [];
  if (res.error) {
    warnings.push({ level: 'err', text: res.error });
  } else if (res.max && res.derating) {
    if (res.derating.vdsStatus === 'FAIL') {
      warnings.push({ level: 'err', text: res.derating.vdsMessage });
    } else if (res.derating.vdsStatus === 'WARN') {
      warnings.push({ level: 'warn', text: res.derating.vdsMessage });
    }
    if (res.derating.vgsStatus === 'FAIL') {
      warnings.push({ level: 'err', text: res.derating.vgsMessage });
    } else if (res.derating.vgsStatus === 'WARN') {
      warnings.push({ level: 'warn', text: res.derating.vgsMessage });
    }
    if (res.derating.pwmTimingStatus === 'FAIL') {
      warnings.push({ level: 'err', text: res.derating.pwmTimingMessage });
    } else if (res.derating.pwmTimingStatus === 'WARN') {
      warnings.push({ level: 'warn', text: res.derating.pwmTimingMessage });
    }
    if (res.max.feasibleMaxNote) {
      warnings.push({ level: 'warn', text: res.max.feasibleMaxNote });
    }
    if (res.hasIncompleteLossData) {
      warnings.push({
        level: 'warn',
        text: `数据不完整：当前工况适用的 ${res.missingAppliedParams.join(' / ')} 在器件规格书中缺失（已按 0 W 计入，区别于已知为 0），总功耗可能低估。`,
      });
    }
    if (res.max.kTempDerived) {
      warnings.push({
        level: 'warn',
        text: '规格书未提供 Rds(on) 温度归一化曲线，当前按经验兜底公式 (1.0045^(Tj-25)) 推算，建议在器件库补录。',
      });
    }
  }

  const maxTotalValid = Boolean(res.max && Number.isFinite(res.max.pPwmTotal) && res.max.pPwmTotal > 1e-9);

  return (
    <div className="space-y-4 min-w-0">
      {isDirty && (
        <div
          role="status"
          className="rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900"
        >
          <span>左侧工况参数已修改，当前详评与公式步骤仍为上次计算结果。</span>
          <button
            type="button"
            onClick={onRunCompute}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3 h-3 fill-current" aria-hidden="true" />
            <span>开始计算并刷新</span>
          </button>
        </div>
      )}

      {/* 器件切换与基础规格行 */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="detail_mos_select" className="text-xs font-semibold text-slate-700 whitespace-nowrap">
            当前评估 MOSFET：
          </label>
          <select
            id="detail_mos_select"
            value={activeIdx}
            onChange={(e) => onSelectActive(parseInt(e.target.value, 10) || 0)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          >
            {devices.map((d, i) => (
              <option key={d.meta.part_number + i} value={i}>
                {d.meta.part_number} ({d.meta.manufacturer || '—'} · {d.meta.vds_max_V}V)
              </option>
            ))}
          </select>

          <a
            href="#formula_audit_section"
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap"
          >
            <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
            <span>查看计算公式与分步校核</span>
          </a>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
          <span>封装 {mos.meta.package || '—'}</span>
          <span aria-hidden="true">·</span>
          <span>Vds_max {mos.meta.vds_max_V}V</span>
          <span aria-hidden="true">·</span>
          <span>Id_25°C {mos.meta.id_max_25C_A ?? '—'}A</span>
          <span aria-hidden="true">·</span>
          <span>综合判定 <VerdictText status={res.overallVerdict} compact /></span>
        </div>
      </section>

      {/* WCCA 告警条 */}
      {warnings.length > 0 && (
        <div className="space-y-2" role="status">
          {warnings.map((w, idx) => (
            <div
              key={idx}
              className={`rounded-md border px-3.5 py-2.5 text-xs leading-relaxed ${
                w.level === 'err'
                  ? 'border-red-300 bg-red-50 text-red-900'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              <span className="font-semibold mr-1.5">
                {w.level === 'err' ? '✕ 严重越界：' : '▲ 工程预警：'}
              </span>
              {w.text}
            </div>
          ))}
        </div>
      )}

      {res.error || !res.min || !res.typ || !res.max || !res.st || !res.derating ? null : (
        <>
          {/* 3 核心功耗 KPI 卡片（Min / Typ / Max 全三值展示） */}
          <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
              <h2 className="text-sm font-semibold text-slate-900">
                核心功耗三值边界：Min / Typ / Max（单管{cfg.parallelCount > 1 ? ` · 共 ${cfg.parallelCount} 颗并联` : ''}）
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                FOM(Rds×Qg) = {fmtNum(res.fomQg, 1)} mΩ·nC
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-[11.5px] text-slate-500">单管 PWM 稳态总功耗 (Min / Typ / Max)</div>
                <div className="mt-1 font-mono text-base xl:text-lg font-bold tabular-nums text-slate-900">
                  <span className="text-emerald-700">{fmtNum(res.min.pPwmTotal, 2)}</span>
                  <span className="text-slate-400 mx-1">/</span>
                  <span>{fmtNum(res.typ.pPwmTotal, 2)}</span>
                  <span className="text-slate-400 mx-1">/</span>
                  <span className="text-red-700">{fmtNum(res.max.pPwmTotal, 2)}</span>
                  <span className="text-xs font-normal text-slate-500 ml-1">W</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                  {res.max.feasibleMaxPowerW !== null && !Number.isFinite(res.max.pPwmTotal)
                    ? `可行工况最大 ${fmtNum(res.max.feasibleMaxPowerW, 3)} W (@D=${fmtNum(res.max.feasibleMaxDutyPct, 1)}%)`
                    : cfg.parallelCount > 1
                      ? `并联标称整路 Max ${fmtNum(res.max.pPwmCluster, 2)} W（单管含 ×${cfg.parallelImbalance} 偏流）`
                      : `Tj ${cfg.tj.min}/${cfg.tj.typ}/${cfg.tj.max}°C · I ${cfg.iload.min}/${cfg.iload.typ}/${cfg.iload.max}A`}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-[11.5px] text-slate-500">单管 100% 直通/常通功耗 (Min / Typ / Max)</div>
                <div className="mt-1 font-mono text-base xl:text-lg font-bold tabular-nums text-slate-900">
                  <span className="text-emerald-700">{fmtNum(res.min.pBypass, 2)}</span>
                  <span className="text-slate-400 mx-1">/</span>
                  <span>{fmtNum(res.typ.pBypass, 2)}</span>
                  <span className="text-slate-400 mx-1">/</span>
                  <span className="text-red-700">{fmtNum(res.max.pBypass, 2)}</span>
                  <span className="text-xs font-normal text-slate-500 ml-1">W</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                  {cfg.parallelCount > 1
                    ? `并联标称整路直通 Max ${fmtNum(res.max.pBypassCluster, 2)} W · D=100%, fsw=0`
                    : 'D=100%, fsw=0, 纯 I²·Rds(on) 导通发热'}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-[11.5px] text-slate-500">预驱总栅极驱动功耗 (Min / Typ / Max)</div>
                <div className="mt-1 font-mono text-base xl:text-lg font-bold tabular-nums text-slate-900">
                  <span className="text-slate-600">{fmtNum(res.min.pGateCluster, 3)}</span>
                  <span className="text-slate-400 mx-1">/</span>
                  <span>{fmtNum(res.typ.pGateCluster, 3)}</span>
                  <span className="text-slate-400 mx-1">/</span>
                  <span>{fmtNum(res.max.pGateCluster, 3)}</span>
                  <span className="text-xs font-normal text-slate-500 ml-1">W</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  用于评估预驱 IC 供电与温升（非 MOS 结内全额）
                </div>
              </div>
            </div>

            {/* 堆叠占比条 */}
            <div>
              <div className="text-xs font-medium text-slate-700 mb-1.5">
                PWM 稳态 Max 损耗分项占比
              </div>
              {maxTotalValid ? (
                <>
                  <div className="flex h-5 rounded-xs overflow-hidden bg-slate-200">
                    {SEGMENTS.map((seg) => {
                      const val = res.max!.parts[seg.key];
                      const pct = Number.isFinite(val)
                        ? (val / Math.max(1e-9, res.max!.pPwmTotal)) * 100
                        : 0;
                      if (pct <= 0.1) return null;
                      return (
                        <div
                          key={seg.key}
                          style={{ width: `${pct.toFixed(2)}%`, backgroundColor: seg.color }}
                          title={`${seg.label}: ${fmtNum(val, 3)} W (${pct.toFixed(1)}%)`}
                          className="h-full"
                        />
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11.5px] text-slate-600">
                    {SEGMENTS.map((seg) => {
                      const val = res.max!.parts[seg.key];
                      const pct = Number.isFinite(val)
                        ? (val / Math.max(1e-9, res.max!.pPwmTotal)) * 100
                        : 0;
                      return (
                        <span key={seg.key} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                          <span
                            className="w-2.5 h-2.5 rounded-xs inline-block"
                            style={{ backgroundColor: seg.color }}
                            aria-hidden="true"
                          />
                          <span className="font-sans">{seg.label}</span>
                          <span className="text-slate-400">{pct.toFixed(1)}%</span>
                        </span>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="rounded-md border border-red-200 bg-red-50/70 px-3 py-2 text-xs text-red-800">
                  Max 通道 PWM 总功耗无效（N/A）：{res.max.pwmTimingMessage}
                </div>
              )}
            </div>
          </section>

          {/* 功耗分项明细表（含 Min / Typ / Max 三通道与 P_sw 电压沿/电流沿拆项） */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                功耗分项与关键中间量明细（单管基准 · Min / Typ / Max）
              </h2>
              <span className="text-[11px] text-slate-500">
                P_sw 已拆分米勒电压沿与电流沿及对应切换时间，便于与手算 tr / tf 逐项对照
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">损耗分量 / 关键中间量</th>
                    <th className="py-2 px-2.5 text-right font-semibold whitespace-nowrap">PWM Min</th>
                    <th className="py-2 px-2.5 text-right font-semibold whitespace-nowrap">PWM Typ</th>
                    <th className="py-2 px-2.5 text-right font-semibold whitespace-nowrap">PWM Max (WCCA)</th>
                    <th className="py-2 px-2.5 text-right font-semibold whitespace-nowrap">Max 占比</th>
                    <th className="py-2 px-2.5 text-right font-semibold whitespace-nowrap">对应时间 / 直通参考</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {(
                    [
                      {
                        label: '导通损耗 P_cond (W)',
                        vMin: res.min.parts.pCond,
                        vTyp: res.typ.parts.pCond,
                        vMax: res.max.parts.pCond,
                        vRef: `直通 ${fmtNum(res.min.pBypass, 2)} / ${fmtNum(res.typ.pBypass, 2)} / ${fmtNum(res.max.pBypass, 2)}`,
                      },
                      {
                        label: '开关交叠损耗合计 P_sw (W)',
                        vMin: res.min.parts.pSw,
                        vTyp: res.typ.parts.pSw,
                        vMax: res.max.parts.pSw,
                        vRef: `t_on/t_off ${fmtNum(res.max.tOnNs, 1)}/${fmtNum(res.max.tOffNs, 1)} ns`,
                      },
                      {
                        label: '├─ 米勒电压沿损耗 P_sw,V (W)',
                        vMin: res.min.parts.pSwVoltage,
                        vTyp: res.typ.parts.pSwVoltage,
                        vMax: res.max.parts.pSwVoltage,
                        vRef: `t_fv/t_rv ${fmtNum(res.max.tFvNs, 1)}/${fmtNum(res.max.tRvNs, 1)} ns`,
                        isSub: true,
                      },
                      {
                        label: '└─ 电流切换沿损耗 P_sw,I (W)',
                        vMin: res.min.parts.pSwCurrent,
                        vTyp: res.typ.parts.pSwCurrent,
                        vMax: res.max.parts.pSwCurrent,
                        vRef: `t_ri/t_fi ${fmtNum(res.max.tRiNs, 1)}/${fmtNum(res.max.tFiNs, 1)} ns`,
                        isSub: true,
                      },
                      {
                        label: '死区体二极管损耗 P_dead (W)',
                        vMin: res.min.parts.pDead,
                        vTyp: res.typ.parts.pDead,
                        vMax: res.max.parts.pDead,
                        vRef: `D_dead(Max) ${fmtNum(res.max.deadDutyPct, 2)}%`,
                      },
                      {
                        label: '反向恢复损耗 P_rr (W)',
                        vMin: res.min.parts.pRr,
                        vTyp: res.typ.parts.pRr,
                        vMax: res.max.parts.pRr,
                        vRef: res.max.missingAppliedParams.includes('Qrr') ? '缺失未计入' : '0 (直通)',
                        warnBadge: res.max.missingAppliedParams.includes('Qrr') ? 'Qrr 缺失未计入' : undefined,
                      },
                      {
                        label: '输出电容损耗 P_oss (W)',
                        vMin: res.min.parts.pOss,
                        vTyp: res.typ.parts.pOss,
                        vMax: res.max.parts.pOss,
                        vRef: res.max.missingAppliedParams.includes('Qoss') ? '缺失未计入' : '0 (直通)',
                        warnBadge: res.max.missingAppliedParams.includes('Qoss') ? 'Qoss 缺失未计入' : undefined,
                      },
                      {
                        label: '管内栅极损耗 P_gate_mos (W)',
                        vMin: res.min.parts.pGateMos,
                        vTyp: res.typ.parts.pGateMos,
                        vMax: res.max.parts.pGateMos,
                        vRef: '0 (直通)',
                      },
                      {
                        label: '单管总发热功耗 P_total (W)',
                        vMin: res.min.pPwmTotal,
                        vTyp: res.typ.pPwmTotal,
                        vMax: res.max.pPwmTotal,
                        vRef: `直通 ${fmtNum(res.min.pBypass, 2)} / ${fmtNum(res.typ.pBypass, 2)} / ${fmtNum(res.max.pBypass, 2)}`,
                        isTotal: true,
                      },
                      {
                        label: '等效 Rds(on)(Vgs,Tj) (mΩ)',
                        vMin: res.min.rdsOhm * 1000,
                        vTyp: res.typ.rdsOhm * 1000,
                        vMax: res.max.rdsOhm * 1000,
                        vRef: `25°C归算 ${fmtNum(res.max.rds25mOhm, 2)} mΩ`,
                        isMeta: true,
                      },
                      {
                        label: '四段切换时间 t_ri / t_fv / t_rv / t_fi (ns)',
                        vMin: `${fmtNum(res.min.tRiNs, 1)} / ${fmtNum(res.min.tFvNs, 1)} / ${fmtNum(res.min.tRvNs, 1)} / ${fmtNum(res.min.tFiNs, 1)}`,
                        vTyp: `${fmtNum(res.typ.tRiNs, 1)} / ${fmtNum(res.typ.tFvNs, 1)} / ${fmtNum(res.typ.tRvNs, 1)} / ${fmtNum(res.typ.tFiNs, 1)}`,
                        vMax: `${fmtNum(res.max.tRiNs, 1)} / ${fmtNum(res.max.tFvNs, 1)} / ${fmtNum(res.max.tRvNs, 1)} / ${fmtNum(res.max.tFiNs, 1)}`,
                        vRef: '对照手算 tr / tf',
                        isMeta: true,
                      },
                      {
                        label: '栅极延时 td_on / td_off (ns)',
                        vMin: `${fmtNum(res.min.tDelayOnNs, 1)} / ${fmtNum(res.min.tDelayOffNs, 1)}`,
                        vTyp: `${fmtNum(res.typ.tDelayOnNs, 1)} / ${fmtNum(res.typ.tDelayOffNs, 1)}`,
                        vMax: `${fmtNum(res.max.tDelayOnNs, 1)} / ${fmtNum(res.max.tDelayOffNs, 1)}`,
                        vRef: '计入脉宽时间预算',
                        isMeta: true,
                      },
                      {
                        label: '有效驱动电流 Ig_on / Ig_off (mA)',
                        vMin: `${(res.min.gd.iOnEff * 1000).toFixed(2)} / ${(res.min.gd.iOffEff * 1000).toFixed(2)}`,
                        vTyp: `${(res.typ.gd.iOnEff * 1000).toFixed(2)} / ${(res.typ.gd.iOffEff * 1000).toFixed(2)}`,
                        vMax: `${(res.max.gd.iOnEff * 1000).toFixed(2)} / ${(res.max.gd.iOffEff * 1000).toFixed(2)}`,
                        vRef: '米勒平台有效电流',
                        isMeta: true,
                      },
                    ] as {
                      label: string;
                      vMin: number | string;
                      vTyp: number | string;
                      vMax: number | string;
                      vRef: string;
                      isTotal?: boolean;
                      isMeta?: boolean;
                      isSub?: boolean;
                      warnBadge?: string;
                    }[]
                  ).map((row, idx) => {
                    const tot = res.max!.pPwmTotal;
                    const pct =
                      !row.isMeta &&
                      typeof row.vMax === 'number' &&
                      Number.isFinite(row.vMax) &&
                      Number.isFinite(tot) &&
                      tot > 1e-9
                        ? `${((row.vMax / tot) * 100).toFixed(1)}%`
                        : '—';
                    return (
                      <tr
                        key={idx}
                        className={
                          row.isTotal
                            ? 'bg-slate-50 font-semibold text-slate-900'
                            : row.isSub
                              ? 'bg-orange-50/35 text-slate-700'
                              : row.warnBadge
                                ? 'bg-amber-50/50 text-slate-800'
                                : 'text-slate-800'
                        }
                      >
                        <td className={`py-2 px-3 text-left font-sans ${row.isSub ? 'pl-6 text-[11.5px] text-slate-600' : ''}`}>
                          <span>{row.label}</span>
                          {row.warnBadge && (
                            <span className="ml-1.5 text-[10.5px] font-medium text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded-xs">
                              {row.warnBadge}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-right text-emerald-800">
                          {typeof row.vMin === 'number' ? fmtNum(row.vMin, 3) : row.vMin}
                        </td>
                        <td className="py-2 px-2.5 text-right">
                          {typeof row.vTyp === 'number' ? fmtNum(row.vTyp, 3) : row.vTyp}
                        </td>
                        <td className={`py-2 px-2.5 text-right ${row.isTotal ? 'text-red-700' : ''}`}>
                          {typeof row.vMax === 'number' ? fmtNum(row.vMax, 3) : row.vMax}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-500">{pct}</td>
                        <td className="py-2 px-2.5 text-right text-slate-600 text-[11px]">{row.vRef}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 bg-slate-50/60 border-t border-slate-200 text-xs text-slate-600 font-mono">
              {cfg.driveMode === 'CC'
                ? `恒流驱动有效电流 (Max通道)：Ig_on_eff = ${(res.max.gd.iOnEff * 1000).toFixed(2)} mA${res.max.gd.clampedOn ? ' [受Rg物理钳位]' : ''} · Ig_off_eff = ${(res.max.gd.iOffEff * 1000).toFixed(2)} mA${res.max.gd.clampedOff ? ' [受Rg物理钳位]' : ''}`
                : `电阻驱动总环路阻值 (Max通道)：Rtot_on = ${res.max.gd.rTotOn.toFixed(2)} Ω · Rtot_off = ${res.max.gd.rTotOff.toFixed(2)} Ω`}
            </div>
          </section>

          {/* 桥臂直通 WCCA 安全校验 + 车规耐压降额校验 + PWM 脉宽可行性校验 */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                桥臂上下管直通 WCCA、PWM 脉宽时序与车规 12V 安全边界校验
              </h2>
              <VerdictText status={res.overallVerdict} />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3 text-left font-semibold">校验项目</th>
                    <th className="py-2 px-3 text-right font-semibold">最劣计算值</th>
                    <th className="py-2 px-3 text-right font-semibold">安全边界 / 阈值</th>
                    <th className="py-2 px-3 text-right font-semibold">裕量 Margin</th>
                    <th className="py-2 px-3 text-center font-semibold">结论</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">1. 车规 12V 稳态耐压降额校验</div>
                      <div className="text-[11px] text-slate-500">
                        稳态 Vbus_max ({cfg.vbus.max}V) 对比 {(cfg.vdsDeratingFactor * 100).toFixed(0)}% × Vds_max ({mos.meta.vds_max_V}V)
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{cfg.vbus.max.toFixed(1)} V</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      ≤ {res.derating.vdsAllowedV.toFixed(1)} V
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                      {(res.derating.vdsAllowedV - cfg.vbus.max).toFixed(1)} V
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <VerdictText status={res.derating.vdsStatus} compact />
                    </td>
                  </tr>

                  <tr>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">2. 栅极驱动过驱裕量校验</div>
                      <div className="text-[11px] text-slate-500">
                        WCCA 最低 Vgs_min ({cfg.vgs.min}V) 对比最劣米勒平台 Vpl_max（防欠驱进入线性区）
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      Vgs_min = {res.max.gd.vgsEff.toFixed(2)} V
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      Vpl_max = {res.max.gd.vplEff.toFixed(2)} V
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                      {(res.max.gd.vgsEff - res.max.gd.vplEff).toFixed(2)} V
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <VerdictText status={res.derating.vgsStatus} compact />
                    </td>
                  </tr>

                  <tr>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">3. PWM 有效脉宽与开关时序可行性校验</div>
                      <div className="text-[11px] text-slate-500">
                        {res.derating.pwmTimingMessage}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {res.max.hasPwmEdges
                        ? `${fmtNum(res.max.tOnBudgetNs / 1000, 2)} / ${fmtNum(res.max.tOffBudgetNs / 1000, 2)} µs`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {res.max.hasPwmEdges
                        ? `窗 ${fmtNum(res.max.onWindowNs / 1000, 2)} / ${fmtNum(res.max.offWindowNs / 1000, 2)} µs`
                        : '静态/无开关沿'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                      {res.max.hasPwmEdges && Number.isFinite(res.max.tOnBudgetNs) && Number.isFinite(res.max.tOffBudgetNs)
                        ? (() => {
                            const mNs = Math.min(
                              res.max.onWindowNs - res.max.tOnBudgetNs,
                              res.max.offWindowNs - res.max.tOffBudgetNs,
                            );
                            if (res.derating.pwmTimingStatus === 'FAIL' && mNs >= 0) {
                              const isShootThroughFail = res.derating.pwmTimingMessage.includes('硬直通');
                              return (
                                <span className="text-red-700">
                                  {isShootThroughFail ? '< 0 µs (硬直通)' : '< 0 µs (含窄脉宽)'}
                                </span>
                              );
                            }
                            return (
                              <span className={mNs < 0 ? 'text-red-700' : ''}>
                                {fmtNum(mNs / 1000, 2)} µs
                              </span>
                            );
                          })()
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <VerdictText status={res.derating.pwmTimingStatus} compact />
                    </td>
                  </tr>

                  {res.st.applicable ? (
                    <>
                      <tr>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">4. 时序硬直通校验（电荷法修正 td_off）</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            td_off_calc={fmtNum(res.st.tdOffCalcNs, 1)}ns → t_off_max={fmtNum(res.st.tOffMaxNs, 1)}ns, t_on_min={fmtNum(res.st.tOnMinNs, 1)}ns
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {fmtNum(res.st.tOffMaxNs - res.st.tOnMinNs, 1)} ns
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          t_dead_min = {fmtNum(res.st.tDeadMinNs, 1)} ns
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                          {fmtNum(res.st.tMarginNs, 1)} ns
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <VerdictText status={res.st.timingStatus} compact />
                        </td>
                      </tr>

                      <tr>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">5. 米勒 dv/dt 寄生直通校验</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            dv/dt_max={fmtNum(res.st.dvdtMaxVns, 2)} V/ns · R_pull_max={fmtNum(res.st.rPullMax, 2)} Ω
                            {res.st.millerCapRatio !== null ? ` · Crss/Ciss=${(res.st.millerCapRatio * 100).toFixed(1)}%` : ''}
                            {res.st.millerNote ? ` · ${res.st.millerNote}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          V_miller = {fmtNum(res.st.vMiller, 3)} V
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          V_th({cfg.tj.max}°C) = {fmtNum(res.st.vThWorst, 3)} V
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                          {fmtNum(res.st.vMargin, 3)} V
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <VerdictText status={res.st.millerStatus} compact />
                        </td>
                      </tr>
                    </>
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-3 px-3 text-slate-500">
                        {res.st.note}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* 完整公式与分步代入校核区 */}
          <FormulaAuditSection mos={mos} cfg={cfg} res={res} />
        </>
      )}
    </div>
  );
}
