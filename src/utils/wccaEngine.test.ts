import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  DEFAULT_DEVICES,
  makeManualParam,
  makeTolParam,
  normalizeOperatingConfig,
} from '../data/presets';
import {
  calcGateCurrents,
  calcShootThroughWcca,
  evaluateDevice,
  findCrossoverCurrent,
  formatAuditReportText,
  interpRds25mOhm,
  resolveMosParams,
  runDualTempSweepForDevices,
  runSweepForDevices,
  solveSingleChannel,
} from './wccaEngine';
import { parseImportedMosJson } from './jsonImport';
import {
  buildProjectPayload,
  parseProjectJson,
  sanitizeProjectFilename,
  serializeProjectJson,
  upsertSavedConfig,
} from './projectFile';
import {
  buildMultiMosSweepSheets,
  buildWccaReportSheets,
  buildXlsxBytes,
  colName,
} from './xlsxExporter';
import {
  EMBEDDED_STATE_SCRIPT_ID,
  extractEmbeddedProjectFromHtml,
  injectProjectIntoStandaloneHtml,
} from './offlineHtmlExporter';

test('makeTolParam computes exact Min/Typ/Max from precision percentage and clamps properly', () => {
  const p = makeTolParam(40, 10, 0);
  assert.equal(p.min, 36);
  assert.equal(p.typ, 40);
  assert.equal(p.max, 44);
  assert.equal(p.autoFromTol, true);

  const clampedDuty = makeTolParam(98, 10, 0, 100);
  assert.equal(clampedDuty.max, 100);
  assert.equal(clampedDuty.min, 88.2);
});

test('interpRds25mOhm supports min/typ/max modes, respects custom fallback, and warns on low Vgs', () => {
  const table = [
    { vgs_V: 10, typ_mOhm: 2.0, max_mOhm: null },
    { vgs_V: 6, typ_mOhm: 3.0, max_mOhm: 3.6 },
  ];
  const rAt10Max = interpRds25mOhm(table, 10, 'max', 1.4, 0.7);
  assert.equal(Number(rAt10Max.mOhm.toFixed(3)), 2.8);
  assert.equal(rAt10Max.warning, null);

  const rAt10Min = interpRds25mOhm(table, 10, 'min', 1.4, 0.75);
  assert.equal(Number(rAt10Min.mOhm.toFixed(3)), 1.5);

  const rAt5 = interpRds25mOhm(table, 5, 'max', 1.4, 0.7);
  assert.ok(rAt5.mOhm >= 3.6);
  assert.ok(rAt5.warning && rAt5.warning.includes('保守外推'));
});

test('VR mode gate power in MOS uses exact average of on/off resistance fractions', () => {
  const mos = DEFAULT_DEVICES[0];
  const cfg = {
    ...DEFAULT_CONFIG,
    driveMode: 'VR' as const,
    rgOn: makeTolParam(22, 5, 0),
    rgOff: makeTolParam(2.2, 5, 0),
    rDrvOn: makeTolParam(5, 10, 0),
    rDrvOff: makeTolParam(2.5, 10, 0),
  };
  const p = resolveMosParams(mos, cfg);
  const res = solveSingleChannel(mos, p, cfg, 40, 'typ');
  const expectedFraction =
    0.5 * (res.gd.rgIntEff / res.gd.rTotOn + res.gd.rgIntEff / res.gd.rTotOff);
  assert.ok(
    Math.abs(res.parts.pGateMos - res.pGateTotal * expectedFraction) < 1e-9,
  );
});

test('All three Min/Typ/Max channels participate and maintain Min < Typ < Max ordering', () => {
  const mos = DEFAULT_DEVICES[0];
  const cfg = {
    ...DEFAULT_CONFIG,
    vbus: makeManualParam(9.0, 13.5, 16.0),
    iload: makeTolParam(40, 10, 0),
    vgs: makeTolParam(10, 5, 1),
    tj: makeManualParam(-40, 25, 150),
  };
  const res = evaluateDevice(mos, cfg);
  assert.ok(res.min && res.typ && res.max);
  assert.equal(res.min.vbus, 9.0);
  assert.equal(res.typ.vbus, 13.5);
  assert.equal(res.max.vbus, 16.0);
  assert.equal(res.min.iloadInput, 36);
  assert.equal(res.typ.iloadInput, 40);
  assert.equal(res.max.iloadInput, 44);
  assert.equal(res.min.gd.vgsEff, 10.5);
  assert.equal(res.max.gd.vgsEff, 9.5);
  assert.ok(res.min.pPwmTotal < res.typ.pPwmTotal);
  assert.ok(res.typ.pPwmTotal < res.max.pPwmTotal);
});

test('HALF_BRIDGE_SYNC LOW_SIDE inverts duty worst-case (Max channel uses D_min)', () => {
  const mos = DEFAULT_DEVICES[0];
  const cfg = {
    ...DEFAULT_CONFIG,
    topology: 'HALF_BRIDGE_SYNC' as const,
    bridgeSide: 'LOW_SIDE' as const,
    dutyPct: makeManualParam(30, 50, 70),
  };
  const res = evaluateDevice(mos, cfg);
  assert.ok(res.min && res.typ && res.max);
  assert.equal(res.max.dutyUsedPct, 30);
  assert.equal(res.typ.dutyUsedPct, 50);
  assert.equal(res.min.dutyUsedPct, 70);
});

test('Charge-based td_off scales properly when smart gate driver sink current is low', () => {
  const mos = DEFAULT_DEVICES[0];
  const cfgSlow = {
    ...DEFAULT_CONFIG,
    driveMode: 'CC' as const,
    iSinkMa: makeTolParam(100, 15, 5),
  };
  const p = resolveMosParams(mos, cfgSlow);
  const stSlow = calcShootThroughWcca(p, cfgSlow);
  assert.ok(stSlow.tdOffCalcNs > 250, `Expected tdOffCalcNs > 250, got ${stSlow.tdOffCalcNs}`);
  assert.ok(stSlow.tOffMaxNs > stSlow.tdOffCalcNs);
  assert.equal(stSlow.timingStatus, 'FAIL');

  const cfgFast = {
    ...DEFAULT_CONFIG,
    driveMode: 'CC' as const,
    iSinkMa: makeTolParam(800, 10, 5),
    tdeadNs: makeManualParam(500, 550, 600),
  };
  const stFast = calcShootThroughWcca(p, cfgFast);
  assert.ok(stFast.tMarginNs > stSlow.tMarginNs);
});

test('Parallel MOSFETs reduce per-MOS conduction loss and apply imbalance factor in Max channel', () => {
  const mos = DEFAULT_DEVICES[0];
  const cfg1 = { ...DEFAULT_CONFIG, parallelCount: 1, iload: makeTolParam(60, 0, 0) };
  const cfg2 = {
    ...DEFAULT_CONFIG,
    parallelCount: 2,
    parallelImbalance: 1.1,
    iload: makeTolParam(60, 0, 0),
  };
  const r1 = evaluateDevice(mos, cfg1);
  const r2 = evaluateDevice(mos, cfg2);
  assert.ok(r1.typ && r2.typ && r1.max && r2.max);
  assert.ok(Math.abs(r2.typ.parts.pCond - r1.typ.parts.pCond / 4) < 1e-6);
  assert.ok(Math.abs(r2.max.parts.pCond - r1.max.parts.pCond * 0.3025) < 1e-5);
});

test('Automotive 12V steady-state Vds derating flags 40V MOS at 35V Vbus_max while 60V MOS passes', () => {
  const mos40 = DEFAULT_DEVICES[0];
  const mos60 = DEFAULT_DEVICES[4];
  const cfg = {
    ...DEFAULT_CONFIG,
    vbus: makeManualParam(9, 13.5, 35),
    vdsDeratingFactor: 0.8,
  };
  const r40 = evaluateDevice(mos40, cfg);
  const r60 = evaluateDevice(mos60, cfg);
  assert.equal(r40.derating?.vdsStatus, 'WARN');
  assert.equal(r40.derating?.vbusMaxV, 35);
  assert.equal(r60.derating?.vdsStatus, 'PASS');
});

test('Calculation audit steps contain all 10 power steps + 2 shoot-through steps and export cleanly to text', () => {
  const mos = DEFAULT_DEVICES[0];
  const res = evaluateDevice(mos, DEFAULT_CONFIG);
  assert.ok(res.max && res.st);
  assert.equal(res.max.steps.length, 10);
  assert.equal(res.st.steps.length, 2);
  assert.ok(res.max.steps[9].resultText.includes(res.max.pPwmTotal.toFixed(4)));

  const txt = formatAuditReportText(mos, DEFAULT_CONFIG, res, 'max');
  assert.ok(txt.includes('步骤 1'));
  assert.ok(txt.includes('步骤 10'));
  assert.ok(txt.includes('校验 11a'));
  assert.ok(txt.includes('P_cond = I_rms² × Rds(on)'));
});

test('normalizeOperatingConfig cleanly migrates legacy flat v3 config to BoundedParam schema', () => {
  const legacy = {
    topology: 'HALF_BRIDGE_SYNC',
    vbusTyp: 13.5,
    vbusMax: 16,
    vbusPeak: 30,
    iload: 30,
    fswKhz: 25,
    vgs: 10,
    vgsTolPct: 8,
    tdeadTypNs: 450,
    tdeadMaxNs: 550,
    tdeadMinNs: 350,
    tjTyp: 25,
    tjMax: 150,
  };
  const migrated = normalizeOperatingConfig(legacy);
  assert.equal(migrated.topology, 'HALF_BRIDGE_SYNC');
  assert.equal(migrated.fswKhz, 25);
  assert.equal(migrated.vbus.max, 16);
  assert.equal(migrated.vgs.min, 9.2);
  assert.equal(migrated.vgs.max, 10.8);
  assert.equal(migrated.tdeadNs.min, 350);
  assert.equal(migrated.tj.max, 150);
});

test('Project save/open round-trips complete config, devices, and selection and rejects invalid files', () => {
  assert.equal(sanitizeProjectFilename('12V 水泵/BLDC:v1'), '12V_水泵_BLDC_v1');
  const payload = buildProjectPayload({
    name: '12V_尾门H桥_校核方案',
    config: { ...DEFAULT_CONFIG, fswKhz: 24, iload: makeTolParam(28, 8, 0) },
    devices: DEFAULT_DEVICES.slice(0, 3),
    activeIdx: 1,
    compareIndices: [0, 2],
    sweepRange: { start: 4, end: 60, step: 4 },
  });
  const json = serializeProjectJson(payload);
  const parsed = parseProjectJson(json);
  assert.equal(parsed.error, null);
  assert.ok(parsed.project);
  assert.equal(parsed.project.projectMeta.name, '12V_尾门H桥_校核方案');
  assert.equal(parsed.project.config.fswKhz, 24);
  assert.equal(parsed.project.config.iload.max, 30.24);
  assert.equal(parsed.project.devices.length, 3);
  assert.deepEqual(parsed.project.compareIndices, [0, 2]);
  assert.equal(parsed.project.activeIdx, 1);

  const rejected = parseProjectJson(JSON.stringify(DEFAULT_DEVICES[0]));
  assert.ok(rejected.error && rejected.error.includes('mosfet-12v-wcca-project'));
});

test('Missing critical parameters intercept evaluation cleanly', () => {
  const broken = structuredClone(DEFAULT_DEVICES[0]);
  broken.dynamic_params.qgd_nC = { min: null, typ: null, max: null };
  const res = evaluateDevice(broken, DEFAULT_CONFIG);
  assert.ok(res.error && res.error.includes('qgd_nC'));
  assert.equal(res.overallVerdict, 'FAIL');
});

test('findCrossoverCurrent detects tradeoff crossover between low-Qg and low-Rds MOSFETs', () => {
  const cfg = { ...DEFAULT_CONFIG, fswKhz: 20 };
  const { series } = runSweepForDevices(DEFAULT_DEVICES, [0, 1], cfg, 5, 140, 5);
  const cross = findCrossoverCurrent(series[0], series[1]);
  assert.ok(cross !== null && cross > 5 && cross < 140, `Expected crossover in (5, 140), got ${cross}`);
});

test('parseImportedMosJson strips markdown fences and rejects incomplete objects', () => {
  const wrapped = '```json\n' + JSON.stringify(DEFAULT_DEVICES[0]) + '\n```';
  const ok = parseImportedMosJson(wrapped);
  assert.equal(ok.error, null);
  assert.equal(ok.devices.length, 1);
  assert.equal(ok.devices[0].meta.part_number, 'IAUC120N04S6L014');

  const bad = parseImportedMosJson('{"meta":{}}');
  assert.ok(bad.error !== null);
});

test('buildXlsxBytes generates 7 sheets including formula audit and handles NaN values as N/A', () => {
  assert.equal(colName(0), 'A');
  assert.equal(colName(26), 'AA');
  const { currents, series } = runSweepForDevices(DEFAULT_DEVICES, [0, 1], DEFAULT_CONFIG, 10, 40, 10);
  series[0].pts[0].pwmMax = NaN;
  const sheets = buildWccaReportSheets(DEFAULT_DEVICES, 0, DEFAULT_CONFIG, currents, series);
  assert.equal(sheets.length, 7);
  const bytes = buildXlsxBytes(sheets);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('7_功耗公式与分步校核'));
  assert.ok(text.includes('N/A'));
});

test('calcGateCurrents flags Vgs too low for standard-level MOS at 5V drive', () => {
  const stdMos = DEFAULT_DEVICES[1];
  const cfg = { ...DEFAULT_CONFIG, vgs: makeTolParam(5.0, 5, 1) };
  const p = resolveMosParams(stdMos, cfg);
  const gd = calcGateCurrents(p, cfg, 'maxLoss');
  assert.equal(gd.vgsTooLow, true);
});

test('runDualTempSweepForDevices computes 25C and 125C P-I series with 125C loss > 25C loss and Min < Typ < Max', () => {
  const dual = runDualTempSweepForDevices(DEFAULT_DEVICES, [0, 1, 2], DEFAULT_CONFIG, 10, 60, 10);
  assert.deepEqual(dual.currents, [10, 20, 30, 40, 50, 60]);
  assert.equal(dual.series25.length, 3);
  assert.equal(dual.series125.length, 3);

  for (let i = 0; i < 3; i++) {
    const pt25 = dual.series25[i].pts[5];
    const pt125 = dual.series125[i].pts[5];
    assert.ok(pt25.pwmMin < pt25.pwmTyp && pt25.pwmTyp < pt25.pwmMax);
    assert.ok(pt125.pwmMin < pt125.pwmTyp && pt125.pwmTyp < pt125.pwmMax);
    assert.ok(pt125.pwmMax > pt25.pwmMax, '125C PWM Max loss must exceed 25C');
    assert.ok(pt125.bypassMax > pt25.bypassMax, '125C Bypass Max loss must exceed 25C');
  }
});

test('buildMultiMosSweepSheets builds 4 valid XLSX sheets for 25C & 125C multi-MOS P-I comparison', () => {
  const dual = runDualTempSweepForDevices(DEFAULT_DEVICES, [0, 1], DEFAULT_CONFIG, 10, 40, 10);
  const sheets = buildMultiMosSweepSheets('12V_测试工程', DEFAULT_DEVICES, DEFAULT_CONFIG, dual);
  assert.equal(sheets.length, 4);
  const bytes = buildXlsxBytes(sheets);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('1_25C与125C多管汇总'));
  assert.ok(text.includes('2_25C多管PI曲线_三值'));
  assert.ok(text.includes('3_125C多管PI曲线_三值'));
  assert.ok(text.includes('4_25C与125C直通PI曲线'));
});

test('injectProjectIntoStandaloneHtml safely escapes </script> and round-trips full project state', () => {
  const templateHtml = `<!doctype html><html><head><title>MOSFET 车载 12V 选型台</title></head><body><div id="root"></div><script id="${EMBEDDED_STATE_SCRIPT_ID}" type="application/json">null</script><script>console.log('boot');</script></body></html>`;
  const project = buildProjectPayload({
    name: '12V_</script><script>alert(1)</script>_测试',
    config: { ...DEFAULT_CONFIG, fswKhz: 22 },
    devices: DEFAULT_DEVICES.slice(0, 2),
    activeIdx: 1,
    compareIndices: [0, 1],
    sweepRange: { start: 10, end: 90, step: 10 },
  });

  const embeddedHtml = injectProjectIntoStandaloneHtml(templateHtml, project);
  assert.ok(!embeddedHtml.includes('alert(1)</script>'), 'Must escape closing script tag in JSON');
  assert.ok(embeddedHtml.includes(' - MOSFET 车载 12V 稳态 WCCA 选型台</title>'));

  const extracted = extractEmbeddedProjectFromHtml(embeddedHtml);
  assert.ok(extracted);
  assert.equal(extracted.projectMeta.name, project.projectMeta.name);
  assert.equal(extracted.config.fswKhz, 22);
  assert.equal(extracted.devices.length, 2);
  assert.deepEqual(extracted.sweepRange, { start: 10, end: 90, step: 10 });
});

test('CC gate drive accepts arbitrary >=0 mA values without 5mA floor and flags 0mA in PWM mode', () => {
  const mos = DEFAULT_DEVICES[0];
  const cfgSub5 = {
    ...DEFAULT_CONFIG,
    driveMode: 'CC' as const,
    iSourceMa: makeManualParam(0.5, 1.25, 2.5),
    iSinkMa: makeManualParam(0.8, 1.5, 3.0),
  };
  const rSmall = evaluateDevice(mos, cfgSub5);
  assert.ok(rSmall.max && rSmall.typ && rSmall.min);
  assert.ok(Math.abs(rSmall.max.gd.iOnEff * 1000 - 0.5) < 1e-6);
  assert.ok(Math.abs(rSmall.typ.gd.iOnEff * 1000 - 1.25) < 1e-6);
  assert.ok(Math.abs(rSmall.min.gd.iOnEff * 1000 - 2.5) < 1e-6);
  assert.ok(Math.abs(rSmall.max.gd.iOffEff * 1000 - 0.8) < 1e-6);

  const cfgZeroPwm = {
    ...DEFAULT_CONFIG,
    driveMode: 'CC' as const,
    iSourceMa: makeManualParam(0, 0, 0),
    iSinkMa: makeManualParam(10, 10, 10),
  };
  const rZeroPwm = evaluateDevice(mos, cfgZeroPwm);
  assert.ok(rZeroPwm.max && rZeroPwm.derating);
  assert.equal(rZeroPwm.max.gd.zeroDriveCurrent, true);
  assert.equal(rZeroPwm.derating.vgsStatus, 'FAIL');
  assert.ok(Number.isNaN(rZeroPwm.max.parts.pSw));

  const cfgZeroStatic = {
    ...cfgZeroPwm,
    topology: 'STATIC_SWITCH' as const,
    fswKhz: 0,
  };
  const rZeroStatic = evaluateDevice(mos, cfgZeroStatic);
  assert.ok(rZeroStatic.max);
  assert.equal(rZeroStatic.max.parts.pSw, 0);
  assert.ok(rZeroStatic.max.pBypass > 0);
});

test('SINGLE_SWITCH switching loss scales Qgs2 with current, supports resistive (1/6) vs inductive (0.5), and zeros at D=0%/100%', () => {
  const mos = DEFAULT_DEVICES[0];
  const cfgInd = {
    ...DEFAULT_CONFIG,
    topology: 'SINGLE_SWITCH' as const,
    singleSwitchLoadType: 'INDUCTIVE' as const,
    fswKhz: 20,
    iload: makeTolParam(15, 0, 0),
    dutyPct: makeTolParam(50, 0, 0, 100),
  };
  const cfgRes = {
    ...cfgInd,
    singleSwitchLoadType: 'RESISTIVE' as const,
  };
  const rInd = evaluateDevice(mos, cfgInd);
  const rRes = evaluateDevice(mos, cfgRes);
  assert.ok(rInd.typ && rRes.typ && rInd.max && rRes.max);
  // 阻性负载系数 1/6 且仅含米勒电压转换期，损耗应显著小于感性钳位负载的 1/3
  assert.ok(rRes.typ.parts.pSw < rInd.typ.parts.pSw / 3);
  assert.ok(rRes.max.parts.pSw < rInd.max.parts.pSw / 3);

  // D=100% 与 D=0% 无开关沿，开关/电容/栅极损耗必须为 0
  const rFull = evaluateDevice(mos, { ...cfgInd, dutyPct: makeManualParam(100, 100, 100) });
  const rZero = evaluateDevice(mos, { ...cfgInd, dutyPct: makeManualParam(0, 0, 0) });
  assert.ok(rFull.max && rZero.max);
  assert.equal(rFull.max.parts.pSw, 0);
  assert.equal(rFull.max.parts.pOss, 0);
  assert.equal(rFull.max.pGateTotal, 0);
  assert.ok(Math.abs(rFull.max.pPwmTotal - rFull.max.pBypass) < 1e-9);
  assert.equal(rZero.max.pPwmTotal, 0);
});

test('upsertSavedConfig and project JSON preserve saved sidebar configs', () => {
  const customCfg = {
    ...DEFAULT_CONFIG,
    topology: 'SINGLE_SWITCH' as const,
    singleSwitchLoadType: 'RESISTIVE' as const,
    fswKhz: 5,
    iSourceMa: makeManualParam(2, 3.5, 5),
  };
  const { nextList, saved, overwritten } = upsertSavedConfig([], '座椅加热_3.5mA', customCfg);
  assert.equal(overwritten, false);
  assert.equal(nextList.length, 1);
  assert.equal(saved.name, '座椅加热_3.5mA');

  const updated = upsertSavedConfig(nextList, '座椅加热_3.5mA', { ...customCfg, fswKhz: 8 });
  assert.equal(updated.overwritten, true);
  assert.equal(updated.nextList.length, 1);
  assert.equal(updated.nextList[0].config.fswKhz, 8);

  const payload = buildProjectPayload({
    name: '含工况预设工程',
    config: customCfg,
    devices: DEFAULT_DEVICES.slice(0, 2),
    activeIdx: 0,
    compareIndices: [0, 1],
    sweepRange: { start: 5, end: 50, step: 5 },
    savedConfigs: updated.nextList,
  });
  const parsed = parseProjectJson(serializeProjectJson(payload));
  assert.equal(parsed.error, null);
  assert.equal(parsed.project?.savedConfigs?.length, 1);
  assert.equal(parsed.project?.savedConfigs?.[0].name, '座椅加热_3.5mA');
  assert.equal(parsed.project?.savedConfigs?.[0].config.fswKhz, 8);
  assert.equal(parsed.project?.savedConfigs?.[0].config.singleSwitchLoadType, 'RESISTIVE');
});
