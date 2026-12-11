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
    if (res.max.kTempDerived) {
      warnings.push({
        level: 'warn',
        text: '规格书未提供 Rds(on) 温度归一化曲线，当前按经验兜底公式 (1.0045^(Tj-25)) 推算，建议在器件库补录。',
      });
    }
  }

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
                  {cfg.parallelCount > 1
                    ? `并联整路 Max 总计 ${fmtNum(res.max.pPwmCluster, 2)} W（单管含 ×${cfg.parallelImbalance} 均流系数）`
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
                    ? `并联整路直通 Max ${fmtNum(res.max.pBypassCluster, 2)} W · D=100%, fsw=0`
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
              <div className="flex h-5 rounded-xs overflow-hidden bg-slate-200">
                {SEGMENTS.map((seg) => {
                  const val = res.max!.parts[seg.key];
                  const pct = (val / Math.max(1e-9, res.max!.pPwmTotal)) * 100;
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
                  const pct = (val / Math.max(1e-9, res.max!.pPwmTotal)) * 100;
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
            </div>
          </section>

          {/* 功耗分项明细表（含 Min / Typ / Max 三通道） */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                功耗分项与关键中间量明细（单管基准 · Min / Typ / Max）
              </h2>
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
                    <th className="py-2 px-2.5 text-right font-semibold whitespace-nowrap">直通 Min / Typ / Max</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {[
                    [
                      '导通损耗 P_cond (W)',
                      res.min.parts.pCond,
                      res.typ.parts.pCond,
                      res.max.parts.pCond,
                      `${fmtNum(res.min.pBypass, 2)} / ${fmtNum(res.typ.pBypass, 2)} / ${fmtNum(res.max.pBypass, 2)}`,
                      false,
                      false,
                    ],
                    ['开关交叠损耗 P_sw (W)', res.min.parts.pSw, res.typ.parts.pSw, res.max.parts.pSw, '0', false, false],
                    ['死区体二极管损耗 P_dead (W)', res.min.parts.pDead, res.typ.parts.pDead, res.max.parts.pDead, '0', false, false],
                    ['反向恢复损耗 P_rr (W)', res.min.parts.pRr, res.typ.parts.pRr, res.max.parts.pRr, '0', false, false],
                    ['输出电容损耗 P_oss (W)', res.min.parts.pOss, res.typ.parts.pOss, res.max.parts.pOss, '0', false, false],
                    ['管内栅极损耗 P_gate_mos (W)', res.min.parts.pGateMos, res.typ.parts.pGateMos, res.max.parts.pGateMos, '0', false, false],
                    [
                      '单管总发热功耗 P_total (W)',
                      res.min.pPwmTotal,
                      res.typ.pPwmTotal,
                      res.max.pPwmTotal,
                      `${fmtNum(res.min.pBypass, 2)} / ${fmtNum(res.typ.pBypass, 2)} / ${fmtNum(res.max.pBypass, 2)}`,
                      true,
                      false,
                    ],
                    [
                      '等效 Rds(on)(Vgs,Tj) (mΩ)',
                      res.min.rdsOhm * 1000,
                      res.typ.rdsOhm * 1000,
                      res.max.rdsOhm * 1000,
                      '同左',
                      false,
                      true,
                    ],
                    [
                      '开关时间 t_on / t_off (ns)',
                      `${fmtNum(res.min.tOnNs, 1)} / ${fmtNum(res.min.tOffNs, 1)}`,
                      `${fmtNum(res.typ.tOnNs, 1)} / ${fmtNum(res.typ.tOffNs, 1)}`,
                      `${fmtNum(res.max.tOnNs, 1)} / ${fmtNum(res.max.tOffNs, 1)}`,
                      '—',
                      false,
                      true,
                    ],
                    [
                      '有效驱动电流 Ig_on / Ig_off (mA)',
                      `${(res.min.gd.iOnEff * 1000).toFixed(2)} / ${(res.min.gd.iOffEff * 1000).toFixed(2)}`,
                      `${(res.typ.gd.iOnEff * 1000).toFixed(2)} / ${(res.typ.gd.iOffEff * 1000).toFixed(2)}`,
                      `${(res.max.gd.iOnEff * 1000).toFixed(2)} / ${(res.max.gd.iOffEff * 1000).toFixed(2)}`,
                      '—',
                      false,
                      true,
                    ],
                  ].map((row, idx) => {
                    const [label, vMin, vTyp, vMax, vBypass, isTotal, isMeta] = row as [
                      string,
                      number | string,
                      number | string,
                      number | string,
                      string,
                      boolean,
                      boolean,
                    ];
                    const tot = Math.max(1e-9, res.max!.pPwmTotal);
                    const pct = !isMeta && typeof vMax === 'number' ? `${((vMax / tot) * 100).toFixed(1)}%` : '—';
                    return (
                      <tr key={idx} className={isTotal ? 'bg-slate-50 font-semibold text-slate-900' : 'text-slate-800'}>
                        <td className="py-2 px-3 text-left font-sans">{label}</td>
                        <td className="py-2 px-2.5 text-right text-emerald-800">
                          {typeof vMin === 'number' ? fmtNum(vMin, 3) : vMin}
                        </td>
                        <td className="py-2 px-2.5 text-right">
                          {typeof vTyp === 'number' ? fmtNum(vTyp, 3) : vTyp}
                        </td>
                        <td className={`py-2 px-2.5 text-right ${isTotal ? 'text-red-700' : ''}`}>
                          {typeof vMax === 'number' ? fmtNum(vMax, 3) : vMax}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-500">{pct}</td>
                        <td className="py-2 px-2.5 text-right text-slate-700">{vBypass}</td>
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

          {/* 桥臂直通 WCCA 安全校验 + 车规耐压降额校验 */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                桥臂上下管直通 WCCA 与车规 12V 安全边界校验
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
                        WCCA 最低 Vgs_min ({cfg.vgs.min}V) 对比最劣米勒平台 Vpl_max（防冷启动低压欠驱）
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

                  {res.st.applicable ? (
                    <>
                      <tr>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">3. 时序硬直通校验（电荷法修正 td_off）</div>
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
                          <div className="font-semibold text-slate-900">4. 米勒 dv/dt 寄生直通校验</div>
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
