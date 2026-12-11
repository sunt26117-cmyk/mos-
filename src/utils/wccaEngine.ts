import type {
  AutomotiveDeratingCheck,
  CalculationStep,
  ChannelResult,
  DualTempSweepResult,
  EvalChannel,
  EvaluationResult,
  GateDriveResult,
  MosfetDevice,
  OperatingConfig,
  RdsOnPoint,
  RdsTempPoint,
  ResolvedMosParams,
  ResolvedTriplet,
  ShootThroughResult,
  SweepSeries,
  SweepSeriesPoint,
  TripletValue,
  VerdictStatus,
} from '../types/mosfet';

export function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function f(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return 'N/A';
  return v.toFixed(digits);
}

export function resolveTriplet(
  obj: TripletValue | undefined | null,
  maxFallback: number,
  minFallback: number,
  defaultTyp: number | null = null,
): ResolvedTriplet {
  const rawMin = obj && isNum(obj.min) ? obj.min : null;
  const rawTyp = obj && isNum(obj.typ) ? obj.typ : null;
  const rawMax = obj && isNum(obj.max) ? obj.max : null;

  const typ =
    rawTyp !== null
      ? rawTyp
      : rawMax !== null
        ? rawMax / maxFallback
        : defaultTyp;
  const max =
    rawMax !== null ? rawMax : typ !== null ? typ * maxFallback : null;
  const min =
    rawMin !== null ? rawMin : typ !== null ? typ * minFallback : null;

  return {
    min,
    typ,
    max,
    srcMin: rawMin !== null ? 'orig' : min !== null ? 'derived' : 'missing',
    srcTyp: rawTyp !== null ? 'orig' : typ !== null ? 'derived' : 'missing',
    srcMax: rawMax !== null ? 'orig' : max !== null ? 'derived' : 'missing',
  };
}

export function resolveMosParams(
  mos: MosfetDevice,
  cfg: OperatingConfig,
): ResolvedMosParams {
  const s = mos.static_params || { rds_on_table: [] };
  const d = mos.dynamic_params || {};
  const b = mos.body_diode || {};
  const fMax = Math.max(1, cfg.maxFallback);
  const fMin = Math.min(1, Math.max(0.1, cfg.minFallback));

  const vth = resolveTriplet(s.vgs_th_V, 1.25, 0.75, 2.0);
  const vplRawTyp =
    s.vgs_plateau_V && isNum(s.vgs_plateau_V.typ) ? s.vgs_plateau_V.typ : null;
  const vplFallbackTyp = vth.typ !== null ? vth.typ + 1.2 : 3.2;
  const vpl = resolveTriplet(s.vgs_plateau_V, 1.2, 0.85, vplFallbackTyp);
  if (vplRawTyp === null) vpl.srcTyp = 'derived';

  const rgInt = resolveTriplet(s.rg_int_Ohm, fMax, fMin, 1.5);
  const qg = resolveTriplet(d.qg_total_nC, fMax, fMin, null);
  const qgs = resolveTriplet(
    d.qgs_nC,
    fMax,
    fMin,
    qg.typ !== null ? qg.typ * 0.25 : null,
  );

  // Qgs2 兜底推算：Qgs * (Vpl - Vth) / Vpl
  let qgs2DerivedTyp: number | null = null;
  if (qgs.typ !== null) {
    if (vpl.typ !== null && vth.typ !== null && vpl.typ > vth.typ) {
      qgs2DerivedTyp = (qgs.typ * (vpl.typ - vth.typ)) / vpl.typ;
    } else {
      qgs2DerivedTyp = qgs.typ * 0.45;
    }
  }
  const qgs2 = resolveTriplet(d.qgs2_nC, fMax, fMin, qgs2DerivedTyp);
  const qgd = resolveTriplet(d.qgd_nC, fMax, fMin, null);
  const qoss = resolveTriplet(d.qoss_nC, fMax, fMin, 0);
  const ciss = resolveTriplet(d.ciss_pF, fMax, fMin, null);
  const coss = resolveTriplet(d.coss_pF, fMax, fMin, 0);
  const crss = resolveTriplet(d.crss_pF, fMax, fMin, null);
  const tdOn = resolveTriplet(d.td_on_ns, fMax, 0.5, 10);
  const tdOff = resolveTriplet(d.td_off_ns, fMax, fMin, 30);

  const vsd = resolveTriplet(b.vsd_V, 1.25, 0.8, 0.9);
  const qrr = resolveTriplet(b.qrr_nC, fMax, fMin, 0);
  const trr = resolveTriplet(b.trr_ns, fMax, fMin, 0);

  const vthTc = isNum(s.vgs_th_temp_coeff_mV_C) ? s.vgs_th_temp_coeff_mV_C : -4.5;
  const vsdTc = isNum(b.vsd_temp_coeff_mV_C) ? b.vsd_temp_coeff_mV_C : -1.8;

  const missingCritical: string[] = [];
  if (!Array.isArray(s.rds_on_table) || s.rds_on_table.length === 0) {
    missingCritical.push('static_params.rds_on_table');
  }
  if (qgd.typ === null) missingCritical.push('dynamic_params.qgd_nC');
  if (qg.typ === null) missingCritical.push('dynamic_params.qg_total_nC');

  return {
    vth,
    vpl,
    rgInt,
    qg,
    qgs,
    qgs2,
    qgd,
    qoss,
    ciss,
    coss,
    crss,
    tdOn,
    tdOff,
    vsd,
    qrr,
    trr,
    vthTc,
    vsdTc,
    vthTcSrc: isNum(s.vgs_th_temp_coeff_mV_C) ? 'orig' : 'derived',
    vsdTcSrc: isNum(b.vsd_temp_coeff_mV_C) ? 'orig' : 'derived',
    hasTempCurve: Array.isArray(s.rds_temp_curve) && s.rds_temp_curve.length >= 2,
    testCondDyn: {
      vds_V: d.test_cond && isNum(d.test_cond.vds_V) && d.test_cond.vds_V > 0 ? d.test_cond.vds_V : 20,
      id_A: d.test_cond && isNum(d.test_cond.id_A) && d.test_cond.id_A > 0 ? d.test_cond.id_A : 50,
      vgs_V: d.test_cond && isNum(d.test_cond.vgs_V) && d.test_cond.vgs_V > 0 ? d.test_cond.vgs_V : 10,
    },
    testCondDiode: {
      if_A: b.test_cond && isNum(b.test_cond.if_A) && b.test_cond.if_A > 0 ? b.test_cond.if_A : 50,
    },
    missingCritical,
  };
}

export function interpRds25mOhm(
  rdsTable: RdsOnPoint[] | undefined,
  vgs: number,
  mode: EvalChannel,
  maxFallback = 1.3,
  minFallback = 0.7,
): { mOhm: number; warning: string | null; methodDesc: string } {
  const rows = (rdsTable || [])
    .filter((r) => isNum(r.vgs_V) && (isNum(r.typ_mOhm) || isNum(r.max_mOhm) || isNum(r.min_mOhm)))
    .map((r) => {
      const typBase = isNum(r.typ_mOhm)
        ? r.typ_mOhm
        : isNum(r.max_mOhm)
          ? r.max_mOhm / maxFallback
          : (r.min_mOhm as number) / minFallback;
      const val =
        mode === 'max'
          ? isNum(r.max_mOhm)
            ? r.max_mOhm
            : typBase * maxFallback
          : mode === 'min'
            ? isNum(r.min_mOhm)
              ? r.min_mOhm
              : typBase * minFallback
            : typBase;
      return { vgs: r.vgs_V, val };
    })
    .sort((a, b) => a.vgs - b.vgs);

  if (rows.length === 0) {
    return { mOhm: NaN, warning: '缺少 Rds(on) 数据表', methodDesc: '缺少 Rds(on) 表' };
  }

  if (rows.length === 1) {
    const warn =
      vgs < rows[0].vgs - 0.5
        ? `当前 Vgs=${vgs.toFixed(2)}V 低于规格书唯一测试点 ${rows[0].vgs}V，Rds(on) 存在低估风险`
        : null;
    return {
      mOhm: rows[0].val,
      warning: warn,
      methodDesc: `单档位取值 @Vgs=${rows[0].vgs}V → ${f(rows[0].val, 3)} mΩ`,
    };
  }

  if (vgs >= rows[rows.length - 1].vgs) {
    const last = rows[rows.length - 1];
    return {
      mOhm: last.val,
      warning: null,
      methodDesc: `饱和档位取值 (Vgs=${f(vgs, 2)}V ≥ ${last.vgs}V) → ${f(last.val, 3)} mΩ`,
    };
  }

  if (vgs <= rows[0].vgs) {
    const dv = rows[1].vgs - rows[0].vgs;
    const slope = dv > 0.05 ? (rows[1].val - rows[0].val) / dv : 0;
    const extrap = Math.max(rows[0].val, rows[0].val + slope * (vgs - rows[0].vgs));
    return {
      mOhm: extrap,
      warning: `Vgs=${vgs.toFixed(2)}V 低于规格书最低表征电压 ${rows[0].vgs}V，已按线性保守外推（实测可能急剧抬升）`,
      methodDesc: `低于最低档位线性外推 (${rows[0].vgs}V=${f(rows[0].val, 3)}mΩ) → ${f(extrap, 3)} mΩ`,
    };
  }

  for (let i = 0; i < rows.length - 1; i++) {
    if (vgs >= rows[i].vgs && vgs <= rows[i + 1].vgs) {
      const span = rows[i + 1].vgs - rows[i].vgs;
      const t = span > 1e-6 ? (vgs - rows[i].vgs) / span : 0;
      const val = rows[i].val + t * (rows[i + 1].val - rows[i].val);
      return {
        mOhm: val,
        warning: null,
        methodDesc: `线性插值 [${rows[i].vgs}V:${f(rows[i].val, 3)}, ${rows[i + 1].vgs}V:${f(rows[i + 1].val, 3)}] @ ${f(vgs, 2)}V → ${f(val, 3)} mΩ`,
      };
    }
  }
  return { mOhm: rows[0].val, warning: null, methodDesc: `${f(rows[0].val, 3)} mΩ` };
}

export function interpTempFactor(
  curve: RdsTempPoint[] | undefined,
  tj: number,
): { k: number; derived: boolean; methodDesc: string } {
  if (!Array.isArray(curve) || curve.length < 2) {
    const k = Math.pow(1.0045, tj - 25);
    return {
      k,
      derived: true,
      methodDesc: `经验兜底公式 1.0045^(${f(tj, 1)} - 25) = ${f(k, 4)}`,
    };
  }
  const pts = curve
    .filter((p) => isNum(p.tj_C) && isNum(p.k_norm))
    .sort((a, b) => a.tj_C - b.tj_C);
  if (pts.length < 2) {
    const k = Math.pow(1.0045, tj - 25);
    return {
      k,
      derived: true,
      methodDesc: `经验兜底公式 1.0045^(${f(tj, 1)} - 25) = ${f(k, 4)}`,
    };
  }
  if (tj <= pts[0].tj_C) {
    const dt = pts[1].tj_C - pts[0].tj_C;
    const s = dt > 1e-6 ? (pts[1].k_norm - pts[0].k_norm) / dt : 0;
    const k = Math.max(0.5, pts[0].k_norm + s * (tj - pts[0].tj_C));
    return {
      k,
      derived: false,
      methodDesc: `曲线低温外推 (${pts[0].tj_C}°C:${pts[0].k_norm}, 斜率 ${f(s, 4)}/°C) @ ${f(tj, 1)}°C = ${f(k, 4)}`,
    };
  }
  if (tj >= pts[pts.length - 1].tj_C) {
    const n = pts.length;
    const dt = pts[n - 1].tj_C - pts[n - 2].tj_C;
    const s = dt > 1e-6 ? (pts[n - 1].k_norm - pts[n - 2].k_norm) / dt : 0;
    const k = pts[n - 1].k_norm + s * (tj - pts[n - 1].tj_C);
    return {
      k,
      derived: false,
      methodDesc: `曲线高温外推 (${pts[n - 1].tj_C}°C:${pts[n - 1].k_norm}) @ ${f(tj, 1)}°C = ${f(k, 4)}`,
    };
  }
  for (let i = 0; i < pts.length - 1; i++) {
    if (tj >= pts[i].tj_C && tj <= pts[i + 1].tj_C) {
      const dt = pts[i + 1].tj_C - pts[i].tj_C;
      const t = dt > 1e-6 ? (tj - pts[i].tj_C) / dt : 0;
      const k = pts[i].k_norm + t * (pts[i + 1].k_norm - pts[i].k_norm);
      return {
        k,
        derived: false,
        methodDesc: `曲线插值 [${pts[i].tj_C}°C:${pts[i].k_norm}, ${pts[i + 1].tj_C}°C:${pts[i + 1].k_norm}] @ ${f(tj, 1)}°C = ${f(k, 4)}`,
      };
    }
  }
  return { k: 1.0, derived: false, methodDesc: '1.0000' };
}

/**
 * 计算栅极等效驱动电流：
 * - 'typ': 全部取典型值
 * - 'maxLoss': 最劣损耗/最慢开关（低 Vgs_min、高 Vpl_max、高 Rg_max、低 Idrive_min）
 * - 'fastTurnOn' / 'minLoss': 最快开通/最低损耗（高 Vgs_max、低 Vpl_min、低 Rg_min、高 Idrive_max）
 */
export function calcGateCurrents(
  p: ResolvedMosParams,
  cfg: OperatingConfig,
  mode: 'typ' | 'maxLoss' | 'fastTurnOn',
): GateDriveResult {
  const isSlow = mode === 'maxLoss';
  const isFast = mode === 'fastTurnOn';

  const vgsEff = isSlow ? cfg.vgs.min : isFast ? cfg.vgs.max : cfg.vgs.typ;
  const vthEff =
    (isSlow ? p.vth.max : isFast ? p.vth.min : p.vth.typ) ?? 2.0;
  const vplEff =
    (isSlow ? p.vpl.max : isFast ? p.vpl.min : p.vpl.typ) ?? 3.0;
  const rgIntEff =
    (isSlow ? p.rgInt.max : isFast ? p.rgInt.min : p.rgInt.typ) ?? 1.5;

  // 电流上升/下降阶段 (Vth <-> Vpl, Qgs2) 的平均栅极电压
  const vgsMidEff = Math.min(vplEff, Math.max(0.2, 0.5 * (vthEff + vplEff)));

  let iOnEff = 0;
  let iOffEff = 0;
  let iOnRiEff = 0;
  let iOffFiEff = 0;
  let zeroDriveCurrent = false;
  let clampedOn = false;
  let clampedOff = false;
  let rTotOn = 1;
  let rTotOff = 1;
  let usedParamsDesc = '';

  const dvOn = vgsEff - vplEff;
  const vgsTooLow = dvOn <= 0.1;
  const vgsLowOverdrive = !vgsTooLow && dvOn < 1.2;

  if (cfg.driveMode === 'CC') {
    const rgExt = isSlow ? cfg.rgExtCC.max : isFast ? cfg.rgExtCC.min : cfg.rgExtCC.typ;
    rTotOn = Math.max(0.1, rgIntEff + rgExt);
    rTotOff = Math.max(0.1, rgIntEff + rgExt);

    const iSrcMa = Math.max(0, isSlow ? cfg.iSourceMa.min : isFast ? cfg.iSourceMa.max : cfg.iSourceMa.typ);
    const iSnkMa = Math.max(0, isSlow ? cfg.iSinkMa.min : isFast ? cfg.iSinkMa.max : cfg.iSinkMa.typ);

    const iSrcSet = iSrcMa / 1000;
    const iSnkSet = iSnkMa / 1000;
    zeroDriveCurrent = iSrcSet <= 0 || iSnkSet <= 0;

    const iOnPhys = Math.max(0.1, dvOn) / rTotOn;
    const iOffPhys = Math.max(0.1, vplEff) / rTotOff;
    const iOnRiPhys = Math.max(0.1, vgsEff - vgsMidEff) / rTotOn;
    const iOffFiPhys = Math.max(0.1, vgsMidEff) / rTotOff;

    clampedOn = iSrcSet > iOnPhys;
    clampedOff = iSnkSet > iOffPhys;
    iOnEff = Math.min(iSrcSet, iOnPhys);
    iOffEff = Math.min(iSnkSet, iOffPhys);
    iOnRiEff = Math.min(iSrcSet, iOnRiPhys);
    iOffFiEff = Math.min(iSnkSet, iOffFiPhys);

    usedParamsDesc = `CC模式: Vgs=${f(vgsEff, 2)}V, Vth=${f(vthEff, 2)}V, Vpl=${f(vplEff, 2)}V, Isource=${f(iSrcMa, 2)}mA, Isink=${f(iSnkMa, 2)}mA, Rg_ext=${f(rgExt, 2)}Ω, Rg_int=${f(rgIntEff, 2)}Ω`;
  } else {
    const rgOnVal = isSlow ? cfg.rgOn.max : isFast ? cfg.rgOn.min : cfg.rgOn.typ;
    const rgOffVal = isSlow ? cfg.rgOff.max : isFast ? cfg.rgOff.min : cfg.rgOff.typ;
    const rDrvOnVal = isSlow ? cfg.rDrvOn.max : isFast ? cfg.rDrvOn.min : cfg.rDrvOn.typ;
    const rDrvOffVal = isSlow ? cfg.rDrvOff.max : isFast ? cfg.rDrvOff.min : cfg.rDrvOff.typ;

    rTotOn = Math.max(0.1, rgIntEff + rgOnVal + rDrvOnVal);
    rTotOff = Math.max(0.1, rgIntEff + rgOffVal + rDrvOffVal);
    iOnEff = Math.max(0.1, dvOn) / rTotOn;
    iOffEff = Math.max(0.1, vplEff) / rTotOff;
    iOnRiEff = Math.max(0.1, vgsEff - vgsMidEff) / rTotOn;
    iOffFiEff = Math.max(0.1, vgsMidEff) / rTotOff;

    usedParamsDesc = `VR模式: Vgs=${f(vgsEff, 2)}V, Vth=${f(vthEff, 2)}V, Vpl=${f(vplEff, 2)}V, Rtot_on=${f(rgIntEff, 2)}+${f(rgOnVal, 2)}+${f(rDrvOnVal, 2)}=${f(rTotOn, 2)}Ω, Rtot_off=${f(rgIntEff, 2)}+${f(rgOffVal, 2)}+${f(rDrvOffVal, 2)}=${f(rTotOff, 2)}Ω`;
  }

  return {
    vgsEff,
    vthEff,
    vplEff,
    rgIntEff,
    iOnEff,
    iOffEff,
    iOnRiEff,
    iOffFiEff,
    zeroDriveCurrent,
    clampedOn,
    clampedOff,
    rTotOn,
    rTotOff,
    vgsTooLow,
    vgsLowOverdrive,
    usedParamsDesc,
  };
}

export function solveSingleChannel(
  mos: MosfetDevice,
  p: ResolvedMosParams,
  cfg: OperatingConfig,
  iloadOverride: number | null,
  channel: EvalChannel,
): ChannelResult {
  const isMax = channel === 'max';
  const isMin = channel === 'min';

  const tj = isMax ? cfg.tj.max : isMin ? cfg.tj.min : cfg.tj.typ;
  const vbus = isMax ? cfg.vbus.max : isMin ? cfg.vbus.min : cfg.vbus.typ;
  const iloadInput =
    iloadOverride !== null
      ? Math.max(0, iloadOverride)
      : Math.max(0, isMax ? cfg.iload.max : isMin ? cfg.iload.min : cfg.iload.typ);

  const fswHz = cfg.topology === 'STATIC_SWITCH' ? 0 : Math.max(0, cfg.fswKhz) * 1000;
  const fswKhzEff = fswHz / 1000;

  // 低边同步管导通占空比为 (1 - D - 2*tdead*fsw)，因此最劣 Max 通道应取 D_min，Min 通道取 D_max
  const invertDutyForLs = cfg.topology === 'HALF_BRIDGE_SYNC' && cfg.bridgeSide === 'LOW_SIDE';
  const dutyUsedPct = invertDutyForLs
    ? isMax
      ? cfg.dutyPct.min
      : isMin
        ? cfg.dutyPct.max
        : cfg.dutyPct.typ
    : isMax
      ? cfg.dutyPct.max
      : isMin
        ? cfg.dutyPct.min
        : cfg.dutyPct.typ;
  const duty = Math.min(1, Math.max(0, dutyUsedPct / 100));

  const tdeadUsedNs = Math.max(
    0,
    isMax ? cfg.tdeadNs.max : isMin ? cfg.tdeadNs.min : cfg.tdeadNs.typ,
  );
  const tdeadS = tdeadUsedNs * 1e-9;

  const nPar = Math.max(1, Math.round(cfg.parallelCount || 1));
  const imbalance = nPar > 1 && isMax ? Math.max(1, cfg.parallelImbalance || 1.1) : 1;
  const iPerMosLoad = (iloadInput / nPar) * imbalance;
  const iNominalPerMos = iloadInput / nPar;

  const gd = calcGateCurrents(
    p,
    cfg,
    isMax ? 'maxLoss' : isMin ? 'fastTurnOn' : 'typ',
  );

  // 1. Rds(on) 经 Vgs 插值与温度系数修正
  const rds25 = interpRds25mOhm(
    mos.static_params.rds_on_table,
    gd.vgsEff,
    channel,
    cfg.maxFallback,
    cfg.minFallback,
  );
  const kTempObj = interpTempFactor(mos.static_params.rds_temp_curve, tj);
  const rdsOhm = rds25.mOhm * 1e-3 * kTempObj.k;

  // 2. 100% 直通模式 (D=100%, fsw=0)
  const pBypass = iPerMosLoad * iPerMosLoad * rdsOhm;
  const pBypassCluster = nPar * (iNominalPerMos * iNominalPerMos * rdsOhm);

  // 3. PWM 稳态模式：按拓扑分配电流与换流系数
  // 当单管/半桥占空比为 0% 或 100% 时无实际 PWM 开关沿，有效开关频率为 0
  const hasPwmEdges =
    fswHz > 0 &&
    (cfg.topology === 'THREE_PHASE_SVPWM' ||
      ((cfg.topology === 'SINGLE_SWITCH' || cfg.topology === 'HALF_BRIDGE_SYNC') &&
        duty > 1e-6 &&
        duty < 1 - 1e-6));
  const fswActiveHz = hasPwmEdges ? fswHz : 0;
  const fswActiveKhz = fswActiveHz / 1000;
  const isSingleResistive =
    cfg.topology === 'SINGLE_SWITCH' && cfg.singleSwitchLoadType === 'RESISTIVE';

  const deadDuty = fswActiveHz > 0 ? Math.min(0.95, 2 * tdeadS * fswActiveHz) : 0;
  let iRms = 0;
  let iSwAvg = 0;
  let iDeadAvg = 0;
  let kComm = 0;
  let kDead = 0;
  let kRr = 0;
  let kOss = 0;
  let topoCurrentFormula = '';
  let topoCurrentSubst = '';

  if (cfg.topology === 'STATIC_SWITCH') {
    iRms = iPerMosLoad;
    iSwAvg = 0;
    iDeadAvg = 0;
    kComm = 0;
    kDead = 0;
    kRr = 0;
    kOss = 0;
    topoCurrentFormula = 'I_mos = (I_load / N_par) × k_imb; I_rms = I_mos; f_sw = 0';
    topoCurrentSubst = `I_mos = (${f(iloadInput, 2)} / ${nPar}) × ${f(imbalance, 2)} = ${f(iPerMosLoad, 3)} A; I_rms = ${f(iRms, 3)} A`;
  } else if (cfg.topology === 'SINGLE_SWITCH') {
    iRms = iPerMosLoad * Math.sqrt(duty);
    iSwAvg = hasPwmEdges ? iPerMosLoad : 0;
    kComm = hasPwmEdges ? 1 : 0;
    kDead = 0;
    kRr = hasPwmEdges && !isSingleResistive && cfg.singleSwitchHasQrr ? 1 : 0;
    kOss = hasPwmEdges ? 1 : 0;
    topoCurrentFormula = isSingleResistive
      ? '单管阻性PWM: I_mos = (I_load / N_par) × k_imb; I_rms = I_mos × √D; 阻性交叠系数 1/6 (仅米勒平台)'
      : '单管感性PWM: I_mos = (I_load / N_par) × k_imb; I_rms = I_mos × √D; I_sw_avg = I_mos (钳位交叠系数 0.5)';
    topoCurrentSubst = `I_mos = ${f(iPerMosLoad, 3)} A; D = ${f(dutyUsedPct, 2)}% → I_rms = ${f(iPerMosLoad, 3)} × √${f(duty, 4)} = ${f(iRms, 3)} A${hasPwmEdges ? `; I_sw_avg = ${f(iSwAvg, 3)} A` : '（D=0%或100%，无开关沿，开关损耗为0）'}`;
  } else if (cfg.topology === 'HALF_BRIDGE_SYNC') {
    if (cfg.bridgeSide === 'HIGH_SIDE') {
      iRms = iPerMosLoad * Math.sqrt(duty);
      iSwAvg = hasPwmEdges ? iPerMosLoad : 0;
      kComm = hasPwmEdges ? 1 : 0;
      kDead = 0;
      kRr = hasPwmEdges ? 1 : 0;
      kOss = hasPwmEdges ? 2 : 0;
      topoCurrentFormula = '高边管: I_rms = I_mos × √D; I_sw_avg = I_mos; k_comm=1, k_dead=0, k_rr=1, k_oss=2';
      topoCurrentSubst = `I_mos = (${f(iloadInput, 2)}/${nPar})×${f(imbalance, 2)} = ${f(iPerMosLoad, 3)} A; D = ${f(dutyUsedPct, 2)}% → I_rms = ${f(iRms, 3)} A`;
    } else {
      const dEff = Math.max(0, 1 - duty - deadDuty);
      iRms = iPerMosLoad * Math.sqrt(dEff);
      iDeadAvg = hasPwmEdges ? iPerMosLoad : 0;
      kComm = 0;
      kDead = hasPwmEdges ? 1 : 0;
      kRr = 0;
      kOss = 0;
      topoCurrentFormula = '低边同步管: D_eff = max(0, 1 - D - 2·t_dead·f_sw); I_rms = I_mos × √D_eff; I_dead_avg = I_mos';
      topoCurrentSubst = `D_used=${f(dutyUsedPct, 2)}%${isMax ? ' [D_min最劣]' : isMin ? ' [D_max最优]' : ''}, 2·t_dead·f_sw=${f(deadDuty * 100, 2)}% → D_eff=${f(dEff * 100, 2)}%; I_rms=${f(iRms, 3)} A`;
    }
  } else {
    iRms = (iPerMosLoad / Math.SQRT2) * Math.sqrt(Math.max(0, 1 - deadDuty));
    const iHalfAvg = (Math.SQRT2 / Math.PI) * iPerMosLoad;
    iSwAvg = iHalfAvg;
    iDeadAvg = iHalfAvg;
    kComm = fswActiveHz > 0 ? 1 : 0;
    kDead = fswActiveHz > 0 ? 1 : 0;
    kRr = fswActiveHz > 0 ? 0.5 : 0;
    kOss = fswActiveHz > 0 ? 1.0 : 0;
    topoCurrentFormula = '三相SVPWM: I_rms = (I_mos / √2) × √(1 - 2·t_dead·f_sw); I_sw_avg = I_dead_avg = (√2 / π) × I_mos';
    topoCurrentSubst = `I_mos = (${f(iloadInput, 2)}/${nPar})×${f(imbalance, 2)} = ${f(iPerMosLoad, 3)} A; 2·t_dead·f_sw=${f(deadDuty * 100, 2)}% → I_rms=${f(iRms, 3)} A; I_sw_avg=${f(iSwAvg, 3)} A`;
  }

  const pCond = iRms * iRms * rdsOhm;

  // 开关交叠损耗 (两段电荷法：Qgs2 按 √(I_sw/Id_test) 折算，VR 模式电流沿使用中点电压 (Vth+Vpl)/2)
  const vRatio = Math.sqrt(Math.max(0.05, vbus / p.testCondDyn.vds_V));
  const iRatioQgs2 =
    iSwAvg > 0 ? Math.min(2.5, Math.sqrt(iSwAvg / Math.max(1, p.testCondDyn.id_A))) : 0;
  const qgdRawNc = (isMax ? p.qgd.max : isMin ? p.qgd.min : p.qgd.typ) ?? 0;
  const qgdEffNc = qgdRawNc * vRatio;
  const qgs2RawNc = (isMax ? p.qgs2.max : isMin ? p.qgs2.min : p.qgs2.typ) ?? 0;
  const qgs2EffNc = qgs2RawNc * iRatioQgs2;

  let tRiNs = 0;
  let tFvNs = 0;
  let tRvNs = 0;
  let tFiNs = 0;
  let tOnNs = 0;
  let tOffNs = 0;
  let pSw = 0;

  if (fswActiveHz === 0 || kComm === 0) {
    tOnNs = 0;
    tOffNs = 0;
    pSw = 0;
  } else if (gd.zeroDriveCurrent) {
    tRiNs = gd.iOnRiEff > 0 ? qgs2EffNc / gd.iOnRiEff : NaN;
    tFvNs = gd.iOnEff > 0 ? qgdEffNc / gd.iOnEff : NaN;
    tRvNs = gd.iOffEff > 0 ? qgdEffNc / gd.iOffEff : NaN;
    tFiNs = gd.iOffFiEff > 0 ? qgs2EffNc / gd.iOffFiEff : NaN;
    tOnNs = isSingleResistive ? tFvNs : tRiNs + tFvNs;
    tOffNs = isSingleResistive ? tRvNs : tRvNs + tFiNs;
    pSw = NaN;
  } else {
    tRiNs = qgs2EffNc / gd.iOnRiEff;
    tFvNs = qgdEffNc / gd.iOnEff;
    tRvNs = qgdEffNc / gd.iOffEff;
    tFiNs = qgs2EffNc / gd.iOffFiEff;
    if (isSingleResistive) {
      // 阻性负载 Vds 与 Id 同步线性交叉，交叠系数 1/6，仅米勒电压转换期存在大交叠
      tOnNs = tFvNs;
      tOffNs = tRvNs;
      pSw = (1 / 6) * vbus * iSwAvg * (tFvNs + tRvNs) * 1e-9 * fswActiveHz * kComm;
    } else {
      tOnNs = tRiNs + tFvNs;
      tOffNs = tRvNs + tFiNs;
      pSw = 0.5 * vbus * iSwAvg * (tOnNs + tOffNs) * 1e-9 * fswActiveHz * kComm;
    }
  }

  // 死区体二极管损耗
  const vsd25 = (isMax ? p.vsd.max : isMin ? p.vsd.min : p.vsd.typ) ?? 0.9;
  const vsdTj = Math.max(0.25, vsd25 + (p.vsdTc / 1000) * (tj - 25));
  const pDead = vsdTj * iDeadAvg * (2 * tdeadS) * fswActiveHz * kDead;

  // 反向恢复损耗
  const qrrBaseNc = (isMax ? p.qrr.max : isMin ? p.qrr.min : p.qrr.typ) ?? 0;
  const iRefRr =
    cfg.topology === 'THREE_PHASE_SVPWM'
      ? ((2 * Math.SQRT2) / Math.PI) * iPerMosLoad
      : iPerMosLoad;
  const iScaleRr =
    iRefRr > 0 ? Math.sqrt(iRefRr / Math.max(1, p.testCondDiode.if_A)) : 0;
  const hotFactorUsed = isMax && tj > 50 ? Math.max(1, cfg.qrrHotFactor) : 1.0;
  const qrrEffNc = qrrBaseNc * iScaleRr * hotFactorUsed;
  const qrrEffC = qrrEffNc * 1e-9;
  const pRr = qrrEffC * vbus * fswActiveHz * kRr;

  // 输出电容损耗
  const qossBaseNc = (isMax ? p.qoss.max : isMin ? p.qoss.min : p.qoss.typ) ?? 0;
  const qossEffNc = qossBaseNc * vRatio;
  const qossEffC = qossEffNc * 1e-9;
  const pOss = 0.5 * qossEffC * vbus * fswActiveHz * kOss;

  // 栅极驱动损耗（拆分预驱总计 vs MOS 管内 Rg_int 发热）
  const qgBaseNc = (isMax ? p.qg.max : isMin ? p.qg.min : p.qg.typ) ?? 0;
  const qgEffNc = qgBaseNc * (gd.vgsEff / p.testCondDyn.vgs_V);
  const qgEffC = qgEffNc * 1e-9;
  const pGateTotal = qgEffC * gd.vgsEff * fswActiveHz;
  let pGateMos = 0;
  let gateMosFormula = '';
  let gateMosSubst = '';
  if (cfg.driveMode === 'CC') {
    const eIntCc = qgEffC * gd.rgIntEff * (gd.iOnEff + gd.iOffEff);
    const eIntVrCap =
      0.5 * qgEffC * gd.vgsEff * (gd.rgIntEff / gd.rTotOn + gd.rgIntEff / gd.rTotOff);
    pGateMos = Math.min(eIntCc, eIntVrCap) * fswActiveHz;
    gateMosFormula = 'P_gate_total = Qg_eff·Vgs·f_sw; P_gate_mos = min(Qg_eff·Rg_int·(Ig_on+Ig_off), 0.5·Qg_eff·Vgs·(Rg_int/Rtot_on+Rg_int/Rtot_off)) · f_sw';
    gateMosSubst = `Qg_eff=${f(qgBaseNc, 1)}×(${f(gd.vgsEff, 2)}/${p.testCondDyn.vgs_V})=${f(qgEffNc, 2)} nC → P_gate_total=${f(pGateTotal, 4)} W; P_gate_mos=${f(pGateMos, 4)} W`;
  } else {
    const frac =
      0.5 * (gd.rgIntEff / Math.max(0.1, gd.rTotOn) + gd.rgIntEff / Math.max(0.1, gd.rTotOff));
    pGateMos = pGateTotal * frac;
    gateMosFormula = 'P_gate_total = Qg_eff·Vgs·f_sw; P_gate_mos = 0.5·P_gate_total·(Rg_int/Rtot_on + Rg_int/Rtot_off)';
    gateMosSubst = `Qg_eff=${f(qgEffNc, 2)} nC → P_gate_total=${f(pGateTotal, 4)} W; 管内分压比=${f(frac * 100, 1)}% → P_gate_mos=${f(pGateMos, 4)} W`;
  }

  const pPwmTotal = pCond + pSw + pDead + pRr + pOss + pGateMos;
  const scaleNom = iPerMosLoad > 1e-9 ? iNominalPerMos / iPerMosLoad : 1;
  const pPwmCluster =
    nPar *
    (pCond * scaleNom * scaleNom +
      pSw * scaleNom +
      pDead * scaleNom +
      pRr * Math.sqrt(scaleNom) +
      pOss +
      pGateMos);
  const pGateCluster = nPar * pGateTotal;

  // 构建 10 步完整校核追踪（与实际计算完全同源）
  const chTag = isMax ? 'Max 最劣 WCCA' : isMin ? 'Min 最小功耗' : 'Typ 典型值';
  const step5Note =
    fswActiveHz === 0
      ? '当前工况无 PWM 开关沿（直通或 D=0%/100%），开关损耗为 0 W。'
      : gd.zeroDriveCurrent
        ? '拉电流或灌电流为 0 mA，PWM 模式下无法完成开关切换，开关损耗计为 N/A。'
        : gd.vgsTooLow
          ? `欠驱告警：Vgs_eff (${f(gd.vgsEff, 2)}V) ≤ 米勒平台 Vpl (${f(gd.vplEff, 2)}V)，器件进入线性区导致 t_on 急剧拉长、P_sw 异常偏大，请提高驱动电压或更换逻辑电平管。`
          : isMax
            ? 'Max 通道采用 WCCA 极端最劣全因子同步叠加（Vbus_max × Id_max × Qgd_max × 最低 Ig_min），工程裕量显著高于 Typ 典型值。'
            : undefined;

  const steps: CalculationStep[] = [
    {
      stepNo: '步骤 1',
      category: 'current',
      title: `拓扑电流与等效均流折算 (${chTag})`,
      formula: topoCurrentFormula,
      substitution: topoCurrentSubst,
      resultText: `I_rms = ${f(iRms, 3)} A`,
      note:
        nPar > 1
          ? `共 ${nPar} 颗并联；单管最劣按 ×${f(imbalance, 2)} 均流不平衡折算，整路总功耗按标称均流计算。`
          : undefined,
    },
    {
      stepNo: '步骤 2',
      category: 'gate',
      title: '栅极等效驱动电流与环路阻值',
      formula:
        cfg.driveMode === 'CC'
          ? 'Ig_on = min(I_source, (Vgs - Vpl) / (Rg_int + Rg_ext)); Ig_off = min(I_sink, Vpl / (Rg_int + Rg_ext))'
          : 'Rtot_on = Rg_int + Rg_on + Rdrv_on; Ig_on(米勒) = (Vgs - Vpl) / Rtot_on; Ig_ri(电流沿) = (Vgs - (Vth+Vpl)/2) / Rtot_on',
      substitution: `${gd.usedParamsDesc} → Ig_on=${f(gd.iOnEff * 1000, 2)}mA${gd.clampedOn ? '[Rg钳位]' : ''} (电流沿 ${f(gd.iOnRiEff * 1000, 2)}mA), Ig_off=${f(gd.iOffEff * 1000, 2)}mA${gd.clampedOff ? '[Rg钳位]' : ''} (电流沿 ${f(gd.iOffFiEff * 1000, 2)}mA)`,
      resultText: `${f(gd.iOnEff * 1000, 2)} / ${f(gd.iOffEff * 1000, 2)} mA`,
    },
    {
      stepNo: '步骤 3',
      category: 'rds',
      title: '等效导通电阻 Rds(on)(Vgs, Tj) 与 100% 直通功耗',
      formula: 'Rds(on) = Rds25(Vgs_eff) × k(Tj); P_bypass = I_mos² × Rds(on)',
      substitution: `Rds25: ${rds25.methodDesc}; k(Tj): ${kTempObj.methodDesc} → Rds(on) = ${f(rds25.mOhm, 3)} × ${f(kTempObj.k, 4)} = ${f(rdsOhm * 1000, 3)} mΩ; P_bypass = ${f(iPerMosLoad, 3)}² × ${f(rdsOhm, 6)}`,
      resultText: `Rds=${f(rdsOhm * 1000, 3)} mΩ · P_bypass=${f(pBypass, 3)} W`,
      note: rds25.warning || undefined,
    },
    {
      stepNo: '步骤 4',
      category: 'loss',
      title: 'PWM 稳态导通损耗 P_cond',
      formula: 'P_cond = I_rms² × Rds(on)',
      substitution: `P_cond = ${f(iRms, 3)}² × ${f(rdsOhm, 6)} Ω`,
      resultText: `${f(pCond, 4)} W`,
    },
    {
      stepNo: '步骤 5',
      category: 'loss',
      title: isSingleResistive
        ? '阻性负载米勒换流时间 t_fv / t_rv 与开关损耗 P_sw'
        : '两段开关交叠时间 t_on(t_ri+t_fv) / t_off(t_rv+t_fi) 与开关损耗 P_sw',
      formula: isSingleResistive
        ? 'k_v = √(Vbus / Vds_test); Qgd_eff = Qgd × k_v; t_fv = Qgd_eff / Ig_on; t_rv = Qgd_eff / Ig_off; P_sw = (1/6) × Vbus × I_sw_avg × (t_fv + t_rv) × f_sw'
        : 'k_v = √(Vbus / Vds_test); Qgd_eff = Qgd × k_v; k_I = √(I_sw_avg / Id_test); Qgs2_eff = Qgs2 × k_I; t_on = Qgs2_eff/Ig_ri + Qgd_eff/Ig_on; t_off = Qgd_eff/Ig_off + Qgs2_eff/Ig_fi; P_sw = 0.5 × Vbus × I_sw_avg × (t_on + t_off) × f_sw × k_comm',
      substitution: isSingleResistive
        ? `k_v = √(${f(vbus, 2)}/${p.testCondDyn.vds_V}) = ${f(vRatio, 3)}; Qgd_eff = ${f(qgdRawNc, 2)}×${f(vRatio, 3)} = ${f(qgdEffNc, 2)} nC → t_fv = ${f(tFvNs, 2)} ns, t_rv = ${f(tRvNs, 2)} ns; P_sw = (1/6) × ${f(vbus, 2)} × ${f(iSwAvg, 3)} × ${f(tFvNs + tRvNs, 2)}e-9 × ${f(fswActiveKhz, 2)}kHz`
        : `k_v = √(${f(vbus, 2)}/${p.testCondDyn.vds_V})=${f(vRatio, 3)}, Qgd_eff=${f(qgdEffNc, 2)}nC; k_I = √(${f(iSwAvg, 2)}/${p.testCondDyn.id_A})=${f(iRatioQgs2, 3)}, Qgs2_eff=${f(qgs2RawNc, 2)}×${f(iRatioQgs2, 3)}=${f(qgs2EffNc, 2)}nC → t_on=${f(tRiNs, 1)}+${f(tFvNs, 1)}=${f(tOnNs, 2)}ns, t_off=${f(tRvNs, 1)}+${f(tFiNs, 1)}=${f(tOffNs, 2)}ns; P_sw = 0.5 × ${f(vbus, 2)} × ${f(iSwAvg, 3)} × ${f(tOnNs + tOffNs, 2)}e-9 × ${f(fswActiveKhz, 2)}kHz × ${kComm}`,
      resultText: `${f(pSw, 4)} W`,
      note: step5Note,
    },
    {
      stepNo: '步骤 6',
      category: 'loss',
      title: '死区体二极管续流损耗 P_dead',
      formula: 'Vsd(Tj) = Vsd_25 + TC_vsd × (Tj - 25); P_dead = Vsd(Tj) × I_dead_avg × (2 × t_dead) × f_sw × k_dead',
      substitution: `Vsd(${f(tj, 0)}°C) = ${f(vsd25, 3)} + (${p.vsdTc}e-3)×(${f(tj - 25, 1)}) = ${f(vsdTj, 3)} V; P_dead = ${f(vsdTj, 3)} × ${f(iDeadAvg, 3)} × (2 × ${f(tdeadUsedNs, 1)}e-9) × ${f(fswActiveKhz, 2)}kHz × ${kDead}`,
      resultText: `${f(pDead, 4)} W`,
    },
    {
      stepNo: '步骤 7',
      category: 'loss',
      title: '体二极管反向恢复损耗 P_rr',
      formula: 'Qrr_eff = Qrr × √(I_ref_rr / If_test) × k_hot; P_rr = Qrr_eff × Vbus × f_sw × k_rr',
      substitution: `I_ref_rr = ${f(iRefRr, 2)} A, If_test = ${p.testCondDiode.if_A} A → k_I = ${f(iScaleRr, 3)}, k_hot = ${f(hotFactorUsed, 2)}; Qrr_eff = ${f(qrrBaseNc, 2)} × ${f(iScaleRr, 3)} × ${f(hotFactorUsed, 2)} = ${f(qrrEffNc, 2)} nC; P_rr = ${f(qrrEffNc, 2)}e-9 × ${f(vbus, 2)} × ${f(fswActiveKhz, 2)}kHz × ${kRr}`,
      resultText: `${f(pRr, 4)} W`,
    },
    {
      stepNo: '步骤 8',
      category: 'loss',
      title: '输出电容充放电损耗 P_oss',
      formula: 'Qoss_eff = Qoss × √(Vbus / Vds_test); P_oss = 0.5 × Qoss_eff × Vbus × f_sw × k_oss',
      substitution: `Qoss_eff = ${f(qossBaseNc, 2)} × ${f(vRatio, 3)} = ${f(qossEffNc, 2)} nC; P_oss = 0.5 × ${f(qossEffNc, 2)}e-9 × ${f(vbus, 2)} × ${f(fswActiveKhz, 2)}kHz × ${kOss}`,
      resultText: `${f(pOss, 4)} W`,
    },
    {
      stepNo: '步骤 9',
      category: 'loss',
      title: '栅极驱动总功耗 P_gate_total 与 MOS 管内功耗 P_gate_mos',
      formula: gateMosFormula,
      substitution: gateMosSubst,
      resultText: `管内 ${f(pGateMos, 4)} W (预驱 ${f(pGateTotal, 4)} W)`,
    },
    {
      stepNo: '步骤 10',
      category: 'summary',
      title: `单管 PWM 稳态总功耗 P_total (${chTag})`,
      formula: 'P_total = P_cond + P_sw + P_dead + P_rr + P_oss + P_gate_mos',
      substitution: `${f(pCond, 4)} + ${f(pSw, 4)} + ${f(pDead, 4)} + ${f(pRr, 4)} + ${f(pOss, 4)} + ${f(pGateMos, 4)}`,
      resultText: `${f(pPwmTotal, 4)} W`,
      note:
        nPar > 1
          ? `并联 ${nPar} 颗整路 PWM 总功耗 ≈ ${f(pPwmCluster, 3)} W；整路预驱总功耗 = ${f(pGateCluster, 4)} W`
          : undefined,
    },
  ];

  return {
    channel,
    tj,
    vbus,
    iloadInput,
    dutyUsedPct,
    tdeadUsedNs,
    rds25mOhm: rds25.mOhm,
    rdsOhm,
    kTemp: kTempObj.k,
    rdsWarn: rds25.warning,
    kTempDerived: kTempObj.derived,
    gd,
    iPerMosLoad,
    tOnNs,
    tOffNs,
    vsdTj,
    pBypass,
    pBypassCluster,
    pPwmTotal,
    pPwmCluster,
    pGateTotal,
    pGateCluster,
    parts: { pCond, pSw, pDead, pRr, pOss, pGateMos },
    steps,
  };
}

export function calcShootThroughWcca(
  p: ResolvedMosParams,
  cfg: OperatingConfig,
): ShootThroughResult {
  if (cfg.topology === 'SINGLE_SWITCH' || cfg.topology === 'STATIC_SWITCH') {
    return {
      applicable: false,
      overall: 'N/A',
      note:
        cfg.topology === 'STATIC_SWITCH'
          ? '常通/防反接开关无互补上下桥臂，不适用桥臂直通校验。'
          : '单管硬开关拓扑无互补上下管桥臂，不适用桥臂直通校验。',
      timingStatus: 'N/A',
      tdOffCalcNs: 0,
      tdOffUsedNs: 0,
      tOffMaxNs: 0,
      tdOnCalcNs: 0,
      tOnMinNs: 0,
      tDeadMinNs: cfg.tdeadNs.min,
      tMarginNs: 0,
      millerStatus: 'N/A',
      tVfMinNs: 0,
      dvdtMaxVns: 0,
      rPullMax: 0,
      vMiller: NaN,
      vThWorst: NaN,
      vMargin: NaN,
      millerCapRatio: null,
      millerNote: '',
      steps: [],
    };
  }

  // 1) 时序硬直通校验（最慢关断 vs 最快开通 vs 最小死区 t_dead_min）
  const gdSlow = calcGateCurrents(p, cfg, 'maxLoss');
  const gdFast = calcGateCurrents(p, cfg, 'fastTurnOn');

  const vRatioMax = Math.sqrt(Math.max(0.05, cfg.vbus.max / p.testCondDyn.vds_V));
  const qgdMaxEffNc = (p.qgd.max ?? 0) * vRatioMax;
  const qgsMaxNc = p.qgs.max ?? 0;
  const qgs2MaxNc = p.qgs2.max ?? 0;
  const qgMaxEffNc = (p.qg.max ?? 0) * (gdSlow.vgsEff / p.testCondDyn.vgs_V);

  const qOverMaxNc = Math.max(0, qgMaxEffNc - qgsMaxNc - qgdMaxEffNc);
  let iOffDelayA = gdSlow.iOffEff;
  if (cfg.driveMode === 'CC') {
    const iSinkMin = Math.max(0, cfg.iSinkMa.min / 1000);
    const vAvgDelay = 0.5 * (gdSlow.vgsEff + gdSlow.vplEff);
    const iPhysDelay = Math.max(0.1, vAvgDelay) / gdSlow.rTotOff;
    iOffDelayA = Math.min(iSinkMin, iPhysDelay);
  } else {
    const vAvgDelay = 0.5 * (gdSlow.vgsEff + gdSlow.vplEff);
    iOffDelayA = Math.max(0.1, vAvgDelay) / gdSlow.rTotOff;
  }
  const tdOffCalcNs = iOffDelayA > 0 ? qOverMaxNc / iOffDelayA : Infinity;
  const tdOffUsedNs = Math.max(tdOffCalcNs, p.tdOff.max ?? 0);
  const tFallMaxNs =
    gdSlow.iOffEff > 0 && gdSlow.iOffFiEff > 0
      ? qgdMaxEffNc / gdSlow.iOffEff + qgs2MaxNc / gdSlow.iOffFiEff
      : Infinity;
  const tOffMaxNs = tdOffUsedNs + tFallMaxNs;

  const qgs1MinNc = Math.max(0, (p.qgs.min ?? 0) - (p.qgs2.min ?? 0));
  let iOnDelayFastA = gdFast.iOnEff;
  if (cfg.driveMode === 'CC') {
    const iSrcMax = Math.max(0, cfg.iSourceMa.max / 1000);
    const vAvgOn = Math.max(0.2, gdFast.vgsEff - 0.5 * (p.vth.min ?? 1.2));
    iOnDelayFastA = Math.min(iSrcMax, vAvgOn / gdFast.rTotOn);
  } else {
    const vAvgOn = Math.max(0.2, gdFast.vgsEff - 0.5 * (p.vth.min ?? 1.2));
    iOnDelayFastA = vAvgOn / gdFast.rTotOn;
  }
  const tdOnCalcNs = iOnDelayFastA > 0 ? qgs1MinNc / iOnDelayFastA : Infinity;
  const tOnMinNs = Math.min(
    Number.isFinite(tdOnCalcNs) && tdOnCalcNs > 0 ? tdOnCalcNs : p.tdOn.min ?? 5,
    p.tdOn.min ?? (Number.isFinite(tdOnCalcNs) ? tdOnCalcNs : 5),
  );

  const tDeadMinNs = Math.max(0, cfg.tdeadNs.min);
  const tMarginNs = Number.isFinite(tOffMaxNs) ? tDeadMinNs - (tOffMaxNs - tOnMinNs) : -Infinity;
  const timingStatus: VerdictStatus =
    !Number.isFinite(tMarginNs) || tMarginNs <= 0 ? 'FAIL' : tMarginNs < 50 ? 'WARN' : 'PASS';

  // 2) 米勒 dv/dt 寄生直通校验：对管最快开通 (Vgs_max, Rg_min, Isrc_max) vs 关断管最劣高温阈值 & 最大下拉阻抗 (Rg_max, Rpd_max)
  const qgdMinEffNc = (p.qgd.min ?? 0) * vRatioMax;
  const tVfMinNs = gdFast.iOnEff > 0 ? Math.max(1.0, qgdMinEffNc / gdFast.iOnEff) : Infinity;
  const dvdtMaxVns = Number.isFinite(tVfMinNs) ? cfg.vbus.max / tVfMinNs : 0;

  const rPullMax =
    cfg.driveMode === 'CC'
      ? (p.rgInt.max ?? 1.5) + cfg.rgExtCC.max + cfg.rPdCC.max
      : (p.rgInt.max ?? 1.5) + cfg.rgOff.max + cfg.rDrvOff.max;

  let millerStatus: VerdictStatus = 'N/A';
  let vMiller = NaN;
  let vThWorst = NaN;
  let vMargin = NaN;
  let millerCapRatio: number | null = null;
  let millerNote = '';
  let tauNs = NaN;
  let vSs = NaN;

  if (p.crss.max !== null && p.ciss.min !== null && p.ciss.min > 0) {
    tauNs = Math.max(0.01, rPullMax * p.ciss.min * 1e-3);
    vSs = rPullMax * p.crss.max * 1e-3 * dvdtMaxVns;
    vMiller = vSs * (1 - Math.exp(-tVfMinNs / tauNs));
    vThWorst = Math.max(0.2, (p.vth.min ?? 1.0) + (p.vthTc / 1000) * (cfg.tj.max - 25));
    vMargin = vThWorst - vMiller;
    millerCapRatio = p.crss.max / p.ciss.min;
    millerStatus = vMargin <= 0 ? 'FAIL' : vMargin < 0.3 ? 'WARN' : 'PASS';
  } else {
    millerStatus = 'WARN';
    millerNote = '缺少 Crss 或 Ciss 参数，无法完成米勒 dv/dt 校验';
  }

  let overall: VerdictStatus = 'PASS';
  if (timingStatus === 'FAIL' || millerStatus === 'FAIL') overall = 'FAIL';
  else if (timingStatus === 'WARN' || millerStatus === 'WARN') overall = 'WARN';

  const steps: CalculationStep[] = [
    {
      stepNo: '校验 11a',
      category: 'safety',
      title: '桥臂时序硬直通校验（最慢关断 vs 最快开通 vs t_dead_min）',
      formula:
        'Q_over = max(0, Qg_max - Qgs_max - Qgd_max); td_off = max(Q_over / I_off_delay, td_off_ds_max); t_off_max = td_off + (Qgd_max + Qgs2_max) / Ig_off_min; t_margin = t_dead_min - (t_off_max - t_on_min)',
      substitution: `Q_over=${f(qOverMaxNc, 2)} nC, I_off_delay=${f(iOffDelayA * 1000, 1)} mA → td_off_calc=${f(tdOffCalcNs, 1)} ns (取max后 ${f(tdOffUsedNs, 1)} ns); t_off_max = ${f(tdOffUsedNs, 1)} + ${f(tFallMaxNs, 1)} = ${f(tOffMaxNs, 1)} ns; t_on_min = ${f(tOnMinNs, 1)} ns; t_margin = ${f(tDeadMinNs, 1)} - (${f(tOffMaxNs, 1)} - ${f(tOnMinNs, 1)})`,
      resultText: `${f(tMarginNs, 1)} ns (${timingStatus})`,
    },
    {
      stepNo: '校验 11b',
      category: 'safety',
      title: '米勒 dv/dt 寄生直通校验（对管最快开通 vs 关断管高温 Vth_min）',
      formula:
        'dv/dt_max = Vbus_max / max(1, Qgd_min_eff / Ig_on_max); τ = R_pull_max·Ciss_min; V_miller = R_pull_max·Crss_max·(dv/dt_max)·(1 - e^(-t_vf/τ)); V_margin = Vth(Tj_max) - V_miller',
      substitution:
        Number.isFinite(vMiller)
          ? `t_vf_min=${f(tVfMinNs, 2)} ns → dv/dt_max=${f(dvdtMaxVns, 2)} V/ns; R_pull_max=${f(rPullMax, 2)} Ω, τ=${f(tauNs, 2)} ns; V_miller=${f(vSs, 3)}×(1-e^(-${f(tVfMinNs / tauNs, 2)}))=${f(vMiller, 3)} V; Vth(${cfg.tj.max}°C)=${f(vThWorst, 3)} V`
          : millerNote,
      resultText: Number.isFinite(vMargin) ? `${f(vMargin, 3)} V (${millerStatus})` : millerStatus,
    },
  ];

  return {
    applicable: true,
    overall,
    timingStatus,
    tdOffCalcNs,
    tdOffUsedNs,
    tOffMaxNs,
    tdOnCalcNs,
    tOnMinNs,
    tDeadMinNs,
    tMarginNs,
    millerStatus,
    tVfMinNs,
    dvdtMaxVns,
    rPullMax,
    vMiller,
    vThWorst,
    vMargin,
    millerCapRatio,
    millerNote,
    steps,
  };
}

export function calcAutomotiveDerating(
  mos: MosfetDevice,
  cfg: OperatingConfig,
  maxCh: ChannelResult,
): AutomotiveDeratingCheck {
  const vdsMaxV = mos.meta.vds_max_V || 0;
  const derating = Math.min(1, Math.max(0.5, cfg.vdsDeratingFactor || 0.8));
  const vdsAllowedV = vdsMaxV * derating;
  const vbusMaxV = cfg.vbus.max;
  const vbusMaxRatioPct = vdsMaxV > 0 ? (vbusMaxV / vdsMaxV) * 100 : 999;

  let vdsStatus: VerdictStatus = 'PASS';
  let vdsMessage = `稳态母线 Vbus_max ${vbusMaxV.toFixed(1)}V ≤ ${(derating * 100).toFixed(0)}% 降额限值 ${vdsAllowedV.toFixed(1)}V`;

  if (vbusMaxV > vdsMaxV) {
    vdsStatus = 'FAIL';
    vdsMessage = `电压超限：稳态 Vbus_max (${vbusMaxV.toFixed(1)}V) 超出额定 Vds_max (${vdsMaxV}V)`;
  } else if (vbusMaxV > vdsAllowedV) {
    vdsStatus = 'WARN';
    vdsMessage = `降额不足：稳态 Vbus_max ${vbusMaxV.toFixed(1)}V 占 Vds_max 的 ${vbusMaxRatioPct.toFixed(0)}%，超过 ${(derating * 100).toFixed(0)}% 降额红线 (${vdsAllowedV.toFixed(1)}V)`;
  }

  let vgsStatus: VerdictStatus = 'PASS';
  let vgsMessage = `Vgs_min ${maxCh.gd.vgsEff.toFixed(2)}V 充分高于米勒平台 ${maxCh.gd.vplEff.toFixed(2)}V`;

  if (maxCh.gd.zeroDriveCurrent && cfg.topology !== 'STATIC_SWITCH' && cfg.fswKhz > 0) {
    vgsStatus = 'FAIL';
    vgsMessage = '驱动电流为 0 mA：拉电流或灌电流为 0，PWM 模式下无法正常驱动 MOSFET 开关';
  } else if (maxCh.gd.vgsTooLow) {
    vgsStatus = 'FAIL';
    vgsMessage = `欠驱失效：Vgs_min (${maxCh.gd.vgsEff.toFixed(2)}V) ≤ 米勒平台 (${maxCh.gd.vplEff.toFixed(2)}V)，无法可靠导通`;
  } else if (maxCh.gd.vgsLowOverdrive || maxCh.rdsWarn) {
    vgsStatus = 'WARN';
    vgsMessage =
      maxCh.rdsWarn ||
      `过驱裕量偏窄：Vgs_min (${maxCh.gd.vgsEff.toFixed(2)}V) 仅高出米勒平台 ${(maxCh.gd.vgsEff - maxCh.gd.vplEff).toFixed(2)}V`;
  }

  let overallStatus: VerdictStatus = 'PASS';
  if (vdsStatus === 'FAIL' || vgsStatus === 'FAIL') overallStatus = 'FAIL';
  else if (vdsStatus === 'WARN' || vgsStatus === 'WARN') overallStatus = 'WARN';

  return {
    vdsMaxV,
    vdsAllowedV,
    vbusMaxV,
    vbusMaxRatioPct,
    vdsStatus,
    vdsMessage,
    vgsStatus,
    vgsMessage,
    overallStatus,
  };
}

export function evaluateDevice(
  mos: MosfetDevice,
  cfg: OperatingConfig,
  iloadOverride: number | null = null,
): EvaluationResult {
  const p = resolveMosParams(mos, cfg);

  if (p.missingCritical.length > 0) {
    return {
      error: `关键参数缺失，已拦截计算：${p.missingCritical.join(', ')}`,
      p,
      fomQg: null,
      fomQgd: null,
      overallVerdict: 'FAIL',
    };
  }

  const min = solveSingleChannel(mos, p, cfg, iloadOverride, 'min');
  const typ = solveSingleChannel(mos, p, cfg, iloadOverride, 'typ');
  const max = solveSingleChannel(mos, p, cfg, iloadOverride, 'max');
  const st = calcShootThroughWcca(p, cfg);
  const derating = calcAutomotiveDerating(mos, cfg, max);

  const fomQg =
    Number.isFinite(max.rds25mOhm) && p.qg.typ !== null
      ? max.rds25mOhm * p.qg.typ
      : null;
  const fomQgd =
    Number.isFinite(max.rds25mOhm) && p.qgd.typ !== null
      ? max.rds25mOhm * p.qgd.typ
      : null;

  let overallVerdict: VerdictStatus = 'PASS';
  if (derating.overallStatus === 'FAIL' || st.overall === 'FAIL') {
    overallVerdict = 'FAIL';
  } else if (derating.overallStatus === 'WARN' || st.overall === 'WARN') {
    overallVerdict = 'WARN';
  }

  return {
    error: null,
    p,
    min,
    typ,
    max,
    st,
    derating,
    fomQg,
    fomQgd,
    overallVerdict,
  };
}

export function runSweepForDevices(
  devices: MosfetDevice[],
  indices: number[],
  cfg: OperatingConfig,
  iStart: number,
  iEnd: number,
  iStep: number,
): { currents: number[]; series: SweepSeries[] } {
  const start = Math.max(0, iStart);
  const end = Math.max(start, iEnd);
  const step = Math.max(0.1, iStep);

  const currents: number[] = [];
  for (let cur = start; cur <= end + 1e-9 && currents.length < 400; cur += step) {
    currents.push(Math.round(cur * 1000) / 1000);
  }
  if (currents.length === 0) currents.push(start);

  const series: SweepSeries[] = indices
    .filter((i) => i >= 0 && i < devices.length)
    .map((idx) => {
      const m = devices[idx];
      const pts = currents.map((I) => {
        const r = evaluateDevice(m, cfg, I);
        return {
          I,
          pwmMin: r.error || !r.min ? NaN : r.min.pPwmTotal,
          pwmTyp: r.error || !r.typ ? NaN : r.typ.pPwmTotal,
          pwmMax: r.error || !r.max ? NaN : r.max.pPwmTotal,
          bypassMin: r.error || !r.min ? NaN : r.min.pBypass,
          bypassTyp: r.error || !r.typ ? NaN : r.typ.pBypass,
          bypassMax: r.error || !r.max ? NaN : r.max.pBypass,
          pwmClusterMax: r.error || !r.max ? NaN : r.max.pPwmCluster,
          bypassClusterMax: r.error || !r.max ? NaN : r.max.pBypassCluster,
        };
      });
      return { idx, part: m.meta.part_number, pts };
    });

  return { currents, series };
}

/** 多管 25°C 与 125°C 双结温稳态电流-功耗扫描（保留全部其他三值容差边界） */
export function runDualTempSweepForDevices(
  devices: MosfetDevice[],
  indices: number[],
  cfg: OperatingConfig,
  iStart: number,
  iEnd: number,
  iStep: number,
): DualTempSweepResult {
  const cfg25: OperatingConfig = {
    ...cfg,
    tj: { min: 25, typ: 25, max: 25, tolPct: 0, autoFromTol: false },
  };
  const cfg125: OperatingConfig = {
    ...cfg,
    tj: { min: 125, typ: 125, max: 125, tolPct: 0, autoFromTol: false },
  };
  const r25 = runSweepForDevices(devices, indices, cfg25, iStart, iEnd, iStep);
  const r125 = runSweepForDevices(devices, indices, cfg125, iStart, iEnd, iStep);
  return {
    currents: r25.currents,
    series25: r25.series,
    series125: r125.series,
  };
}

/** 查找两个器件指定通道损耗曲线的交叉电流点 */
export function findCrossoverCurrent(
  seriesA: SweepSeries,
  seriesB: SweepSeries,
  metric: keyof Omit<SweepSeriesPoint, 'I'> = 'pwmMax',
): number | null {
  const n = Math.min(seriesA.pts.length, seriesB.pts.length);
  for (let i = 0; i < n - 1; i++) {
    const d1 = seriesA.pts[i][metric] - seriesB.pts[i][metric];
    const d2 = seriesA.pts[i + 1][metric] - seriesB.pts[i + 1][metric];
    if (!Number.isFinite(d1) || !Number.isFinite(d2)) continue;
    if (d1 === 0) return seriesA.pts[i].I;
    if ((d1 < 0 && d2 > 0) || (d1 > 0 && d2 < 0)) {
      const t = Math.abs(d1) / (Math.abs(d1) + Math.abs(d2));
      return seriesA.pts[i].I + t * (seriesA.pts[i + 1].I - seriesA.pts[i].I);
    }
  }
  return null;
}

/** 生成可直接复制到 WCCA 评审文档的纯文本校核步骤 */
export function formatAuditReportText(
  mos: MosfetDevice,
  cfg: OperatingConfig,
  res: EvaluationResult,
  channel: EvalChannel,
): string {
  const ch = channel === 'max' ? res.max : channel === 'min' ? res.min : res.typ;
  if (!ch) return '计算未完成或缺少必要参数。';

  const chName =
    channel === 'max'
      ? 'Max 最劣 WCCA 通道'
      : channel === 'min'
        ? 'Min 最小功耗通道'
        : 'Typ 典型通道';

  const lines: string[] = [
    `=== MOSFET 功耗 WCCA 计算校核清单 ===`,
    `器件型号: ${mos.meta.part_number} (${mos.meta.manufacturer || '-'} · ${mos.meta.package || '-'} · ${mos.meta.vds_max_V}V)`,
    `校核通道: ${chName}`,
    `拓扑与频率: ${cfg.topology}${cfg.topology === 'HALF_BRIDGE_SYNC' ? ` (${cfg.bridgeSide})` : ''} · f_sw = ${cfg.topology === 'STATIC_SWITCH' ? 0 : cfg.fswKhz} kHz`,
    `工况输入: Vbus=${ch.vbus}V · I_load=${ch.iloadInput}A · Tj=${ch.tj}°C · Vgs_eff=${ch.gd.vgsEff.toFixed(2)}V · t_dead=${ch.tdeadUsedNs}ns`,
    '',
  ];

  const allSteps = [...ch.steps, ...(res.st && res.st.applicable ? res.st.steps : [])];
  for (const s of allSteps) {
    lines.push(`[${s.stepNo}] ${s.title}`);
    lines.push(`  公式: ${s.formula}`);
    lines.push(`  代入: ${s.substitution}`);
    lines.push(`  结果: ${s.resultText}`);
    if (s.note) lines.push(`  备注: ${s.note}`);
    lines.push('');
  }
  return lines.join('\n');
}
