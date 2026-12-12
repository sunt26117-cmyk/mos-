import { useMemo, useState } from 'react';
import { Copy, Check, Download, Plus, Trash2, Upload, CopyPlus, RotateCcw } from 'lucide-react';
import type { MosfetDevice, OperatingConfig, RdsOnPoint, RdsTempPoint } from '../types/mosfet';
import { AI_EXTRACTION_PROMPT, DEFAULT_DEVICES } from '../data/presets';
import { isNum, resolveMosParams } from '../utils/wccaEngine';
import { collectMissingDeviceFields, parseImportedMosJson } from '../utils/jsonImport';
import { SourceText } from './StatusText';

interface LibraryTabProps {
  devices: MosfetDevice[];
  activeIdx: number;
  cfg: OperatingConfig;
  onSelectActive: (idx: number) => void;
  onUpdateDevice: (idx: number, updated: MosfetDevice) => void;
  onImportDevices: (imported: MosfetDevice[]) => void;
  onAddDevice: (device: MosfetDevice) => void;
  onDeleteDevice: (idx: number) => void;
  onResetLibrary: () => void;
}

type TripletPath =
  | { sec: 'static_params'; key: 'vgs_th_V' | 'vgs_plateau_V' | 'rg_int_Ohm' }
  | {
      sec: 'dynamic_params';
      key:
        | 'qg_total_nC'
        | 'qgs_nC'
        | 'qgs2_nC'
        | 'qgd_nC'
        | 'qoss_nC'
        | 'ciss_pF'
        | 'coss_pF'
        | 'crss_pF'
        | 'td_on_ns'
        | 'td_off_ns';
    }
  | { sec: 'body_diode'; key: 'vsd_V' | 'trr_ns' | 'qrr_nC' };

export function LibraryTab({
  devices,
  activeIdx,
  cfg,
  onSelectActive,
  onUpdateDevice,
  onImportDevices,
  onAddDevice,
  onDeleteDevice,
  onResetLibrary,
}: LibraryTabProps) {
  const [jsonInput, setJsonInput] = useState('');
  const [importFeedback, setImportFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    warnings?: string[];
  } | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedDeviceJson, setCopiedDeviceJson] = useState(false);

  const mos = devices[activeIdx] || devices[0];
  const resolved = useMemo(() => resolveMosParams(mos, cfg), [mos, cfg]);
  const liveMissingFields = useMemo(() => collectMissingDeviceFields(mos), [mos]);

  const copyTextToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
  };

  const handleCopyPrompt = async () => {
    await copyTextToClipboard(AI_EXTRACTION_PROMPT);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2200);
  };

  const handleCopyDeviceJson = async () => {
    await copyTextToClipboard(JSON.stringify(mos, null, 2));
    setCopiedDeviceJson(true);
    setTimeout(() => setCopiedDeviceJson(false), 2200);
  };

  const handleImportSubmit = () => {
    const res = parseImportedMosJson(jsonInput);
    if (res.error) {
      setImportFeedback({ type: 'err', text: res.error });
      return;
    }
    onImportDevices(res.devices);
    setImportFeedback({
      type: 'ok',
      text: `成功导入/更新 ${res.devices.length} 颗器件（${res.devices.map((d) => d.meta.part_number).join(', ')}），已在右侧展示全部参数与置信状态。`,
      warnings: res.warnings,
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = typeof ev.target?.result === 'string' ? ev.target.result : '';
      setJsonInput(text);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleExportLibrary = () => {
    const blob = new Blob([JSON.stringify(devices, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MOSFET_12V_Library_${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCloneActive = () => {
    const cloned = structuredClone(mos);
    cloned.meta.part_number = `${mos.meta.part_number}_Copy`;
    onAddDevice(cloned);
  };

  const handleAddBlank = () => {
    const blank: MosfetDevice = {
      schema_version: '2.0.0',
      meta: {
        part_number: `NEW_MOS_${devices.length + 1}`,
        manufacturer: 'Custom',
        package: 'TDSON-8',
        channel_type: 'N-Channel',
        vds_max_V: 40,
        id_max_25C_A: 100,
        aec_q101: true,
      },
      static_params: {
        rds_on_table: [
          { vgs_V: 10, id_test_A: 50, tj_test_C: 25, min_mOhm: null, typ_mOhm: 2.0, max_mOhm: 2.5 },
          { vgs_V: 4.5, id_test_A: 50, tj_test_C: 25, min_mOhm: null, typ_mOhm: 2.8, max_mOhm: 3.5 },
        ],
        rds_temp_curve: [
          { tj_C: 25, k_norm: 1.0 },
          { tj_C: 85, k_norm: 1.26 },
          { tj_C: 125, k_norm: 1.48 },
          { tj_C: 150, k_norm: 1.63 },
          { tj_C: 175, k_norm: 1.8 },
        ],
        vgs_th_V: { min: 1.2, typ: 1.7, max: 2.2 },
        vgs_th_temp_coeff_mV_C: -4.5,
        vgs_plateau_V: { min: null, typ: 3.0, max: null },
        rg_int_Ohm: { min: null, typ: 1.5, max: 2.3 },
      },
      dynamic_params: {
        test_cond: { vds_V: 20, id_A: 50, vgs_V: 10 },
        qg_total_nC: { min: null, typ: 50, max: 68 },
        qgs_nC: { min: null, typ: 14, max: null },
        qgs2_nC: { min: null, typ: 6, max: null },
        qgd_nC: { min: null, typ: 10, max: 16 },
        qoss_nC: { min: null, typ: 40, max: null },
        ciss_pF: { min: null, typ: 3500, max: 4600 },
        coss_pF: { min: null, typ: 950, max: 1300 },
        crss_pF: { min: null, typ: 70, max: 110 },
        td_on_ns: { min: null, typ: 12, max: 20 },
        td_off_ns: { min: null, typ: 32, max: 50 },
      },
      body_diode: {
        test_cond: { if_A: 50, didt_A_us: 100, vr_V: 20 },
        vsd_V: { min: null, typ: 0.85, max: 1.1 },
        vsd_temp_coeff_mV_C: -1.8,
        trr_ns: { min: null, typ: 40, max: null },
        qrr_nC: { min: null, typ: 42, max: null },
      },
      extraction_audit: {
        source_pdf_name: '',
        missing_fields: [],
        notes: '手动新建器件，请在右侧表格对照规格书逐项核对参数',
      },
    };
    onAddDevice(blank);
  };

  const updateMeta = (patch: Partial<MosfetDevice['meta']>) => {
    const next = structuredClone(mos);
    next.meta = { ...next.meta, ...patch };
    onUpdateDevice(activeIdx, next);
  };

  const updateTriplet = (path: TripletPath, field: 'min' | 'typ' | 'max', rawVal: string) => {
    const next = structuredClone(mos);
    const parsed = rawVal.trim() === '' ? null : parseFloat(rawVal);
    const val = parsed !== null && Number.isFinite(parsed) ? parsed : null;

    if (path.sec === 'static_params') {
      if (!next.static_params[path.key]) next.static_params[path.key] = {};
      next.static_params[path.key]![field] = val;
    } else if (path.sec === 'dynamic_params') {
      if (!next.dynamic_params[path.key]) next.dynamic_params[path.key] = {};
      next.dynamic_params[path.key]![field] = val;
    } else {
      if (!next.body_diode) next.body_diode = {};
      if (!next.body_diode[path.key]) next.body_diode[path.key] = {};
      next.body_diode[path.key]![field] = val;
    }
    onUpdateDevice(activeIdx, next);
  };

  const updateRdsRow = (rowIdx: number, field: keyof RdsOnPoint, rawVal: string) => {
    const next = structuredClone(mos);
    const parsed = rawVal.trim() === '' ? null : parseFloat(rawVal);
    const val = parsed !== null && Number.isFinite(parsed) ? parsed : null;
    if (field === 'vgs_V') {
      if (val !== null) next.static_params.rds_on_table[rowIdx].vgs_V = val;
    } else {
      next.static_params.rds_on_table[rowIdx][field] = val;
    }
    onUpdateDevice(activeIdx, next);
  };

  const addRdsRow = () => {
    const next = structuredClone(mos);
    next.static_params.rds_on_table.push({
      vgs_V: 4.5,
      id_test_A: 50,
      tj_test_C: 25,
      min_mOhm: null,
      typ_mOhm: 2.0,
      max_mOhm: 2.6,
    });
    onUpdateDevice(activeIdx, next);
  };

  const removeRdsRow = (rowIdx: number) => {
    const next = structuredClone(mos);
    if (next.static_params.rds_on_table.length <= 1) return;
    next.static_params.rds_on_table.splice(rowIdx, 1);
    onUpdateDevice(activeIdx, next);
  };

  const updateTempRow = (rowIdx: number, field: keyof RdsTempPoint, rawVal: string) => {
    const next = structuredClone(mos);
    const parsed = parseFloat(rawVal);
    if (!Number.isFinite(parsed)) return;
    if (!next.static_params.rds_temp_curve) next.static_params.rds_temp_curve = [];
    next.static_params.rds_temp_curve[rowIdx][field] = parsed;
    onUpdateDevice(activeIdx, next);
  };

  const addTempRow = () => {
    const next = structuredClone(mos);
    if (!next.static_params.rds_temp_curve) next.static_params.rds_temp_curve = [];
    next.static_params.rds_temp_curve.push({ tj_C: 150, k_norm: 1.65 });
    onUpdateDevice(activeIdx, next);
  };

  const removeTempRow = (rowIdx: number) => {
    const next = structuredClone(mos);
    if (!next.static_params.rds_temp_curve) return;
    next.static_params.rds_temp_curve.splice(rowIdx, 1);
    onUpdateDevice(activeIdx, next);
  };

  const parseNullableNumber = (rawVal: string): number | null => {
    if (rawVal.trim() === '') return null;
    const n = parseFloat(rawVal);
    return Number.isFinite(n) ? n : null;
  };

  const updateDynTestCond = (field: 'vds_V' | 'id_A' | 'vgs_V', rawVal: string) => {
    const next = structuredClone(mos);
    if (!next.dynamic_params.test_cond) next.dynamic_params.test_cond = {};
    next.dynamic_params.test_cond[field] = parseNullableNumber(rawVal);
    onUpdateDevice(activeIdx, next);
  };

  const updateDiodeTestCond = (field: 'if_A' | 'didt_A_us' | 'vr_V', rawVal: string) => {
    const next = structuredClone(mos);
    if (!next.body_diode) next.body_diode = {};
    if (!next.body_diode.test_cond) next.body_diode.test_cond = {};
    next.body_diode.test_cond[field] = parseNullableNumber(rawVal);
    onUpdateDevice(activeIdx, next);
  };

  const updateTempCoeff = (kind: 'vth' | 'vsd', rawVal: string) => {
    const next = structuredClone(mos);
    const val = parseNullableNumber(rawVal);
    if (kind === 'vth') {
      next.static_params.vgs_th_temp_coeff_mV_C = val;
    } else {
      if (!next.body_diode) next.body_diode = {};
      next.body_diode.vsd_temp_coeff_mV_C = val;
    }
    onUpdateDevice(activeIdx, next);
  };

  const updateAudit = (patch: Partial<NonNullable<MosfetDevice['extraction_audit']>>) => {
    const next = structuredClone(mos);
    next.extraction_audit = { ...(next.extraction_audit || {}), ...patch };
    onUpdateDevice(activeIdx, next);
  };

  const tripletRows: { label: string; obj: typeof resolved.vth; path: TripletPath }[] = [
    { label: 'Vgs(th) 阈值电压 (V)', obj: resolved.vth, path: { sec: 'static_params', key: 'vgs_th_V' } },
    { label: 'Vgs_plateau 米勒平台 (V)', obj: resolved.vpl, path: { sec: 'static_params', key: 'vgs_plateau_V' } },
    { label: 'Rg_int 内部栅极电阻 (Ω)', obj: resolved.rgInt, path: { sec: 'static_params', key: 'rg_int_Ohm' } },
    { label: 'Qg_total 总栅极电荷 (nC)', obj: resolved.qg, path: { sec: 'dynamic_params', key: 'qg_total_nC' } },
    { label: 'Qgs 栅源电荷 (nC)', obj: resolved.qgs, path: { sec: 'dynamic_params', key: 'qgs_nC' } },
    { label: 'Qgs2 阈值到平台电荷 (nC)', obj: resolved.qgs2, path: { sec: 'dynamic_params', key: 'qgs2_nC' } },
    { label: 'Qgd 米勒电荷 (nC)', obj: resolved.qgd, path: { sec: 'dynamic_params', key: 'qgd_nC' } },
    { label: 'Qoss 输出电容电荷 (nC)', obj: resolved.qoss, path: { sec: 'dynamic_params', key: 'qoss_nC' } },
    { label: 'Ciss 输入电容 (pF)', obj: resolved.ciss, path: { sec: 'dynamic_params', key: 'ciss_pF' } },
    { label: 'Coss 输出电容 (pF)', obj: resolved.coss, path: { sec: 'dynamic_params', key: 'coss_pF' } },
    { label: 'Crss 反向传输电容 (pF)', obj: resolved.crss, path: { sec: 'dynamic_params', key: 'crss_pF' } },
    { label: 'td(on) 开通延迟 (ns)', obj: resolved.tdOn, path: { sec: 'dynamic_params', key: 'td_on_ns' } },
    { label: 'td(off) 关断延迟 (ns)', obj: resolved.tdOff, path: { sec: 'dynamic_params', key: 'td_off_ns' } },
    { label: 'Vsd 体二极管压降 (V)', obj: resolved.vsd, path: { sec: 'body_diode', key: 'vsd_V' } },
    { label: 'trr 反向恢复时间 (ns)', obj: resolved.trr, path: { sec: 'body_diode', key: 'trr_ns' } },
    { label: 'Qrr 反向恢复电荷 (nC)', obj: resolved.qrr, path: { sec: 'body_diode', key: 'qrr_nC' } },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-4 items-start">
      {/* 左列：器件库列表 + AI 规格书 Prompt + JSON 导入 */}
      <div className="space-y-4">
        <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">
              本地 MOS 器件库 ({devices.length})
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleAddBlank}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                title="新建空白 40V MOS"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>新建</span>
              </button>
              <button
                type="button"
                onClick={handleCloneActive}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                title="复制当前选中器件"
              >
                <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>复制</span>
              </button>
              <button
                type="button"
                onClick={handleExportLibrary}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                title="导出整库 JSON 备份"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>导出</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5 max-h-[290px] overflow-y-auto pr-0.5">
            {devices.map((d, i) => {
              const selected = i === activeIdx;
              return (
                <div
                  key={d.meta.part_number + i}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-md border transition-colors ${
                    selected
                      ? 'border-blue-600 bg-blue-50/60'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectActive(i)}
                    className="text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                      {d.meta.part_number}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono truncate">
                      {d.meta.manufacturer || '—'} · {d.meta.package || '—'} · {d.meta.vds_max_V}V / {d.meta.id_max_25C_A ?? '?'}A
                    </div>
                  </button>
                  {devices.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteDevice(i)}
                      aria-label={`删除器件 ${d.meta.part_number}`}
                      className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={onResetLibrary}
              className="inline-flex items-center gap-1 text-[11.5px] text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>恢复默认 5 颗车规示例管</span>
            </button>
          </div>
        </section>

        {/* AI 规格书防幻觉 Prompt */}
        <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
          <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-2">
            第一步：复制 AI 规格书提取 Prompt
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            将 MOSFET PDF 规格书与下方防幻觉 Prompt 发给任意 AI，即可输出完全兼容本工具 v2.0.0 Schema 的 JSON（缺失项自动填 null）。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium cursor-pointer"
            >
              {copiedPrompt ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>已复制 Prompt</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>一键复制 Prompt</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setJsonInput(JSON.stringify(DEFAULT_DEVICES[0], null, 2))}
              className="px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              填入示例 JSON
            </button>
          </div>
          <textarea
            aria-label="AI 规格书提取 Prompt 预览"
            readOnly
            rows={5}
            value={AI_EXTRACTION_PROMPT}
            className="w-full rounded-md border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-700 resize-y"
          />
        </section>

        {/* JSON 粘贴 / 文件导入 */}
        <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <h2 className="text-sm font-semibold text-slate-900 whitespace-nowrap">
              第二步：导入 JSON
            </h2>
            <label className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>选择 JSON 文件</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>

          <textarea
            id="json_import_textarea"
            aria-label="粘贴 AI 提取的 MOSFET JSON"
            rows={7}
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            placeholder="在此粘贴 AI 提取的 MOSFET JSON（支持自动剥离 ```json 代码块）..."
            className="w-full rounded-md border border-slate-300 bg-white p-2.5 font-mono text-[11.5px] text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 resize-y"
          />

          {importFeedback && (
            <div
              role="status"
              className={`rounded-md border px-3 py-2 text-xs space-y-1 ${
                importFeedback.type === 'ok'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-red-300 bg-red-50 text-red-900'
              }`}
            >
              <div>{importFeedback.text}</div>
              {importFeedback.warnings && importFeedback.warnings.length > 0 && (
                <div className="pt-1 border-t border-emerald-200 text-[11px] text-amber-800 space-y-0.5">
                  {importFeedback.warnings.map((w, idx) => (
                    <div key={idx}>⚠ {w}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleImportSubmit}
            className="w-full py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors cursor-pointer"
          >
            校验并导入到器件库
          </button>
        </section>
      </div>

      {/* 右列：完整参数审查与全量在线编辑 */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              器件参数审查与在线微调 · <span className="font-mono text-blue-800">{mos.meta.part_number}</span>
            </h2>
            <div className="text-[11.5px] text-slate-500 mt-0.5">
              绿色 = 规格书原值 · 浅黄底 = 缺失自动推算（修改后即变为原值，清空恢复兜底） · 浅红底 = 关键缺失
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyDeviceJson}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer shrink-0"
          >
            {copiedDeviceJson ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span>已复制当前 JSON</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>复制当前 JSON</span>
              </>
            )}
          </button>
        </div>

        {/* 基础 Meta 编辑（全量字段） */}
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2.5 items-end">
          <div className="flex flex-col gap-1 md:col-span-2">
            <label htmlFor="edit_part_number" className="text-[11px] font-medium text-slate-600">
              型号 Part Number
            </label>
            <input
              id="edit_part_number"
              type="text"
              value={mos.meta.part_number}
              onChange={(e) => updateMeta({ part_number: e.target.value })}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="edit_manufacturer" className="text-[11px] font-medium text-slate-600">
              厂商
            </label>
            <input
              id="edit_manufacturer"
              type="text"
              value={mos.meta.manufacturer || ''}
              onChange={(e) => updateMeta({ manufacturer: e.target.value })}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="edit_package" className="text-[11px] font-medium text-slate-600">
              封装 Package
            </label>
            <input
              id="edit_package"
              type="text"
              value={mos.meta.package || ''}
              onChange={(e) => updateMeta({ package: e.target.value })}
              placeholder="如 TDSON-8"
              className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="edit_channel_type" className="text-[11px] font-medium text-slate-600">
              沟道类型
            </label>
            <input
              id="edit_channel_type"
              type="text"
              value={mos.meta.channel_type || ''}
              onChange={(e) => updateMeta({ channel_type: e.target.value })}
              placeholder="N-Channel"
              className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="edit_vds_max" className="text-[11px] font-medium text-slate-600">
              Vds_max (V)
            </label>
            <input
              id="edit_vds_max"
              type="number"
              value={mos.meta.vds_max_V}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v)) updateMeta({ vds_max_V: v });
              }}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="edit_id_max" className="text-[11px] font-medium text-slate-600">
              Id_25°C (A)
            </label>
            <input
              id="edit_id_max"
              type="number"
              value={mos.meta.id_max_25C_A ?? ''}
              placeholder="null"
              onChange={(e) => {
                const v = parseNullableNumber(e.target.value);
                updateMeta({ id_max_25C_A: v ?? undefined });
              }}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none">
            <input
              id="edit_aec_q101"
              type="checkbox"
              checked={Boolean(mos.meta.aec_q101)}
              onChange={(e) => updateMeta({ aec_q101: e.target.checked })}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>AEC-Q101 车规认证</span>
          </label>
          {liveMissingFields.length > 0 ? (
            <div className="text-[11.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1">
              当前器件尚缺 <span className="font-mono font-semibold">{liveMissingFields.length}</span> 项参数（已在下方高亮并列于审计区）
            </div>
          ) : (
            <div className="text-[11.5px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1">
              全部核心与扩展 JSON 参数均已录齐
            </div>
          )}
        </div>

        {/* 电性三元组表 */}
        <div className="overflow-x-auto border border-slate-200 rounded-md">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 text-left font-semibold">电性参数项</th>
                <th className="py-2 px-2 text-right font-semibold">Min</th>
                <th className="py-2 px-2 text-right font-semibold">Typ</th>
                <th className="py-2 px-2 text-right font-semibold">Max</th>
                <th className="py-2 px-3 text-center font-semibold">置信状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {tripletRows.map((row) => {
                const worstSrc =
                  row.obj.srcTyp === 'missing' || row.obj.srcMax === 'missing'
                    ? 'missing'
                    : row.obj.srcTyp === 'derived' || row.obj.srcMax === 'derived'
                      ? 'derived'
                      : 'orig';

                return (
                  <tr key={row.label} className="hover:bg-slate-50/70">
                    <td className="py-1.5 px-3 text-slate-800">{row.label}</td>
                    {(['min', 'typ', 'max'] as const).map((k) => {
                      const val = row.obj[k];
                      const src =
                        k === 'min' ? row.obj.srcMin : k === 'typ' ? row.obj.srcTyp : row.obj.srcMax;
                      const cellBg =
                        src === 'orig'
                          ? 'bg-white'
                          : src === 'derived'
                            ? 'bg-amber-50/80'
                            : 'bg-red-50';
                      return (
                        <td key={k} className={`py-1 px-2 text-right ${cellBg}`}>
                          <input
                            aria-label={`${row.label} ${k}`}
                            type="number"
                            step="any"
                            value={isNum(val) ? Number(val.toFixed(3)) : ''}
                            placeholder="null"
                            onChange={(e) => updateTriplet(row.path, k, e.target.value)}
                            className="w-20 rounded-sm border border-slate-300 bg-white/90 px-1.5 py-0.5 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
                          />
                        </td>
                      );
                    })}
                    <td className="py-1.5 px-3 text-center">
                      <SourceText src={worstSrc} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 测试条件与温漂系数（直接参与 Qgd/Qgs2/Qg/Qrr 折算与高温 Vth/Vsd 计算） */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
          <div className="rounded-md border border-slate-200 bg-slate-50/50 p-3 space-y-2">
            <div className="text-xs font-semibold text-slate-800">
              动态参数测试条件 (dynamic_params.test_cond)
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="edit_dyn_vds" className="text-[11px] text-slate-600">
                  Vds_test (V)
                </label>
                <input
                  id="edit_dyn_vds"
                  type="number"
                  step="any"
                  value={mos.dynamic_params?.test_cond?.vds_V ?? ''}
                  placeholder="20"
                  onChange={(e) => updateDynTestCond('vds_V', e.target.value)}
                  className={`rounded-sm border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none ${
                    isNum(mos.dynamic_params?.test_cond?.vds_V) ? 'bg-white' : 'bg-amber-50'
                  }`}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="edit_dyn_id" className="text-[11px] text-slate-600">
                  Id_test (A)
                </label>
                <input
                  id="edit_dyn_id"
                  type="number"
                  step="any"
                  value={mos.dynamic_params?.test_cond?.id_A ?? ''}
                  placeholder="50"
                  onChange={(e) => updateDynTestCond('id_A', e.target.value)}
                  className={`rounded-sm border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none ${
                    isNum(mos.dynamic_params?.test_cond?.id_A) ? 'bg-white' : 'bg-amber-50'
                  }`}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="edit_dyn_vgs" className="text-[11px] text-slate-600">
                  Vgs_test (V)
                </label>
                <input
                  id="edit_dyn_vgs"
                  type="number"
                  step="any"
                  value={mos.dynamic_params?.test_cond?.vgs_V ?? ''}
                  placeholder="10"
                  onChange={(e) => updateDynTestCond('vgs_V', e.target.value)}
                  className={`rounded-sm border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none ${
                    isNum(mos.dynamic_params?.test_cond?.vgs_V) ? 'bg-white' : 'bg-amber-50'
                  }`}
                />
              </div>
            </div>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50/50 p-3 space-y-2">
            <div className="text-xs font-semibold text-slate-800">
              体二极管测试条件 (body_diode.test_cond)
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="edit_diode_if" className="text-[11px] text-slate-600">
                  If_test (A)
                </label>
                <input
                  id="edit_diode_if"
                  type="number"
                  step="any"
                  value={mos.body_diode?.test_cond?.if_A ?? ''}
                  placeholder="50"
                  onChange={(e) => updateDiodeTestCond('if_A', e.target.value)}
                  className={`rounded-sm border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none ${
                    isNum(mos.body_diode?.test_cond?.if_A) ? 'bg-white' : 'bg-amber-50'
                  }`}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="edit_diode_didt" className="text-[11px] text-slate-600">
                  di/dt (A/µs)
                </label>
                <input
                  id="edit_diode_didt"
                  type="number"
                  step="any"
                  value={mos.body_diode?.test_cond?.didt_A_us ?? ''}
                  placeholder="100"
                  onChange={(e) => updateDiodeTestCond('didt_A_us', e.target.value)}
                  className={`rounded-sm border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none ${
                    isNum(mos.body_diode?.test_cond?.didt_A_us) ? 'bg-white' : 'bg-amber-50'
                  }`}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="edit_diode_vr" className="text-[11px] text-slate-600">
                  Vr_test (V)
                </label>
                <input
                  id="edit_diode_vr"
                  type="number"
                  step="any"
                  value={mos.body_diode?.test_cond?.vr_V ?? ''}
                  placeholder="20"
                  onChange={(e) => updateDiodeTestCond('vr_V', e.target.value)}
                  className={`rounded-sm border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none ${
                    isNum(mos.body_diode?.test_cond?.vr_V) ? 'bg-white' : 'bg-amber-50'
                  }`}
                />
              </div>
            </div>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50/50 p-3 space-y-2">
            <div className="text-xs font-semibold text-slate-800">
              结温漂移系数 (mV/°C)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="edit_vth_tc" className="text-[11px] text-slate-600 flex items-center justify-between gap-1">
                  <span>Vgs(th) 温漂</span>
                  <SourceText src={resolved.vthTcSrc} />
                </label>
                <input
                  id="edit_vth_tc"
                  type="number"
                  step="0.1"
                  value={mos.static_params.vgs_th_temp_coeff_mV_C ?? ''}
                  placeholder="-4.5"
                  onChange={(e) => updateTempCoeff('vth', e.target.value)}
                  className={`rounded-sm border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none ${
                    resolved.vthTcSrc === 'orig' ? 'bg-white' : 'bg-amber-50'
                  }`}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="edit_vsd_tc" className="text-[11px] text-slate-600 flex items-center justify-between gap-1">
                  <span>Vsd 温漂</span>
                  <SourceText src={resolved.vsdTcSrc} />
                </label>
                <input
                  id="edit_vsd_tc"
                  type="number"
                  step="0.1"
                  value={mos.body_diode?.vsd_temp_coeff_mV_C ?? ''}
                  placeholder="-1.8"
                  onChange={(e) => updateTempCoeff('vsd', e.target.value)}
                  className={`rounded-sm border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none ${
                    resolved.vsdTcSrc === 'orig' ? 'bg-white' : 'bg-amber-50'
                  }`}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Rds(on) 离散表与温度曲线（可增删改） */}
        <div className="grid grid-cols-1 xl:grid-cols-[1.55fr_1fr] gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">
                Rds(on) 离散点位表（支持任意 Tj_test 自动归算）
              </h3>
              <button
                type="button"
                onClick={addRdsRow}
                className="inline-flex items-center gap-1 text-xs text-blue-700 hover:text-blue-900 font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>添加档位</span>
              </button>
            </div>
            <div className="border border-slate-200 rounded-md overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-1.5 px-2 text-left font-semibold whitespace-nowrap">Vgs (V)</th>
                    <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">Id_test (A)</th>
                    <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">Tj_test (°C)</th>
                    <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">Min (mΩ)</th>
                    <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">Typ (mΩ)</th>
                    <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">Max (mΩ)</th>
                    <th className="py-1.5 px-2 text-center font-semibold whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {(mos.static_params.rds_on_table || []).map((r, i) => (
                    <tr key={i}>
                      <td className="py-1 px-1.5">
                        <input
                          aria-label={`Rds点${i + 1} Vgs`}
                          type="number"
                          step="0.5"
                          value={r.vgs_V}
                          onChange={(e) => updateRdsRow(i, 'vgs_V', e.target.value)}
                          className="w-14 rounded-sm border border-slate-300 px-1.5 py-0.5 text-xs"
                        />
                      </td>
                      <td className="py-1 px-1.5 text-right">
                        <input
                          aria-label={`Rds点${i + 1} Id_test`}
                          type="number"
                          step="1"
                          value={r.id_test_A ?? ''}
                          placeholder="—"
                          onChange={(e) => updateRdsRow(i, 'id_test_A', e.target.value)}
                          className="w-14 rounded-sm border border-slate-300 px-1.5 py-0.5 text-right text-xs"
                        />
                      </td>
                      <td className="py-1 px-1.5 text-right">
                        <input
                          aria-label={`Rds点${i + 1} Tj_test`}
                          type="number"
                          step="5"
                          value={r.tj_test_C ?? 25}
                          onChange={(e) => updateRdsRow(i, 'tj_test_C', e.target.value)}
                          className="w-14 rounded-sm border border-slate-300 px-1.5 py-0.5 text-right text-xs"
                        />
                      </td>
                      <td className="py-1 px-1.5 text-right">
                        <input
                          aria-label={`Rds点${i + 1} Min`}
                          type="number"
                          step="0.05"
                          value={r.min_mOhm ?? ''}
                          placeholder="null"
                          onChange={(e) => updateRdsRow(i, 'min_mOhm', e.target.value)}
                          className="w-14 rounded-sm border border-slate-300 px-1.5 py-0.5 text-right text-xs"
                        />
                      </td>
                      <td className="py-1 px-1.5 text-right">
                        <input
                          aria-label={`Rds点${i + 1} Typ`}
                          type="number"
                          step="0.05"
                          value={r.typ_mOhm ?? ''}
                          placeholder="null"
                          onChange={(e) => updateRdsRow(i, 'typ_mOhm', e.target.value)}
                          className="w-14 rounded-sm border border-slate-300 px-1.5 py-0.5 text-right text-xs"
                        />
                      </td>
                      <td className="py-1 px-1.5 text-right">
                        <input
                          aria-label={`Rds点${i + 1} Max`}
                          type="number"
                          step="0.05"
                          value={r.max_mOhm ?? ''}
                          placeholder="null"
                          onChange={(e) => updateRdsRow(i, 'max_mOhm', e.target.value)}
                          className="w-14 rounded-sm border border-slate-300 px-1.5 py-0.5 text-right text-xs"
                        />
                      </td>
                      <td className="py-1 px-1.5 text-center">
                        {mos.static_params.rds_on_table.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeRdsRow(i)}
                            aria-label={`删除 Rds 档位 ${r.vgs_V}V`}
                            className="text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">Rds(on) 温度归一化曲线 k(Tj)</h3>
              <button
                type="button"
                onClick={addTempRow}
                className="inline-flex items-center gap-1 text-xs text-blue-700 hover:text-blue-900 font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>添加温点</span>
              </button>
            </div>
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-1.5 px-2 text-left font-semibold">Tj (°C)</th>
                    <th className="py-1.5 px-2 text-right font-semibold">归一化系数 k_norm</th>
                    <th className="py-1.5 px-2 text-center font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {(mos.static_params.rds_temp_curve || []).length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-3 px-2 text-center font-sans text-amber-800 bg-amber-50/70">
                        暂无曲线，当前按经验公式 1.0045^(Tj-25) 兜底
                      </td>
                    </tr>
                  ) : (
                    (mos.static_params.rds_temp_curve || []).map((c, i) => (
                      <tr key={i}>
                        <td className="py-1 px-2">
                          <input
                            aria-label={`温点${i + 1} Tj`}
                            type="number"
                            step="5"
                            value={c.tj_C}
                            onChange={(e) => updateTempRow(i, 'tj_C', e.target.value)}
                            className="w-16 rounded-sm border border-slate-300 px-1.5 py-0.5 text-xs"
                          />
                        </td>
                        <td className="py-1 px-2 text-right">
                          <input
                            aria-label={`温点${i + 1} k_norm`}
                            type="number"
                            step="0.01"
                            value={c.k_norm}
                            onChange={(e) => updateTempRow(i, 'k_norm', e.target.value)}
                            className="w-20 rounded-sm border border-slate-300 px-1.5 py-0.5 text-right text-xs"
                          />
                        </td>
                        <td className="py-1 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeTempRow(i)}
                            aria-label={`删除温点 ${c.tj_C}°C`}
                            className="text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* 提取审计与缺失字段详情 */}
        <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
          <div className="text-xs font-semibold text-slate-800">
            规格书审计信息 (extraction_audit)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label htmlFor="edit_source_pdf" className="text-[11px] font-medium text-slate-600">
                来源规格书 PDF
              </label>
              <input
                id="edit_source_pdf"
                type="text"
                value={mos.extraction_audit?.source_pdf_name || ''}
                onChange={(e) => updateAudit({ source_pdf_name: e.target.value })}
                placeholder="如 IAUC120N04S6L014-Datasheet.pdf"
                className="rounded-sm border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="edit_audit_notes" className="text-[11px] font-medium text-slate-600">
                器件备注 (notes)
              </label>
              <input
                id="edit_audit_notes"
                type="text"
                value={mos.extraction_audit?.notes || ''}
                onChange={(e) => updateAudit({ notes: e.target.value })}
                placeholder="规格书核对备注..."
                className="rounded-sm border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>
          {liveMissingFields.length > 0 && (
            <div className="text-[11px] text-amber-900">
              <span className="font-semibold">实时检出空缺参数：</span>
              <span className="font-mono">{liveMissingFields.join(', ')}</span>
            </div>
          )}
          {mos.extraction_audit?.missing_fields && mos.extraction_audit.missing_fields.length > 0 && (
            <div className="text-[11px] text-slate-600">
              <span className="font-semibold">JSON 声明缺失项 (missing_fields)：</span>
              <span className="font-mono">{mos.extraction_audit.missing_fields.join(', ')}</span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
