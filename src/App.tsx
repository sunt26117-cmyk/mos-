import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type {
  AutomotivePreset,
  MosfetDevice,
  MosfetWccaProject,
  OperatingConfig,
  SavedConfigPreset,
  SavedLocalProjectEntry,
  SweepSeries,
} from './types/mosfet';
import {
  AUTOMOTIVE_PRESETS,
  DEFAULT_CONFIG,
  DEFAULT_DEVICES,
  normalizeOperatingConfig,
} from './data/presets';
import { runDualTempSweepForDevices, runSweepForDevices } from './utils/wccaEngine';
import { exportMultiMosSweepToXlsx, exportWccaReportToXlsx } from './utils/xlsxExporter';
import {
  buildProjectPayload,
  downloadProjectFile,
  loadLocalProjects,
  loadSavedConfigs,
  saveLocalProjects,
  saveSavedConfigs,
  upsertLocalProject,
  upsertSavedConfig,
} from './utils/projectFile';
import {
  downloadStandaloneOfflineHtml,
  readEmbeddedProjectFromDom,
} from './utils/offlineHtmlExporter';
import { ConfigSidebar } from './components/ConfigSidebar';
import { ProjectToolbar } from './components/ProjectToolbar';
import { CompareTab } from './components/CompareTab';
import { WccaDetailTab } from './components/WccaDetailTab';
import { SweepTab } from './components/SweepTab';
import { LibraryTab } from './components/LibraryTab';

const DEVICES_STORAGE_KEY = 'mosfet_wcca_devices_v2';
const CONFIG_STORAGE_KEY = 'mosfet_wcca_config_v4';
const LEGACY_CONFIG_STORAGE_KEY = 'mosfet_wcca_config_v3';
const PROJECT_META_STORAGE_KEY = 'mosfet_wcca_active_project_meta_v1';

type ActiveTab = 'compare' | 'wcca' | 'sweep' | 'library';

interface SweepRange {
  start: number;
  end: number;
  step: number;
}

// 若是从离线单文件 HTML 打开，优先使用该文件内嵌的工程状态
const EMBEDDED_PROJECT: MosfetWccaProject | null =
  typeof document !== 'undefined' ? readEmbeddedProjectFromDom() : null;

function sanitizeSweepRange(range: SweepRange): SweepRange {
  const start = Number.isFinite(range.start) ? Math.max(0, range.start) : 5;
  const step = Number.isFinite(range.step) ? Math.max(0.5, range.step) : 5;
  const rawEnd = Number.isFinite(range.end) ? range.end : start + step;
  const end = Math.max(start + step, rawEnd);
  return { start, end, step };
}

function loadInitialDevices(): MosfetDevice[] {
  if (EMBEDDED_PROJECT && EMBEDDED_PROJECT.devices.length > 0) {
    return structuredClone(EMBEDDED_PROJECT.devices);
  }
  try {
    const raw = localStorage.getItem(DEVICES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return structuredClone(DEFAULT_DEVICES);
}

function loadInitialConfig(): OperatingConfig {
  if (EMBEDDED_PROJECT) {
    return normalizeOperatingConfig(EMBEDDED_PROJECT.config);
  }
  try {
    const raw =
      localStorage.getItem(CONFIG_STORAGE_KEY) ||
      localStorage.getItem(LEGACY_CONFIG_STORAGE_KEY);
    if (raw) {
      return normalizeOperatingConfig(JSON.parse(raw));
    }
  } catch {
    // ignore storage errors
  }
  return structuredClone(DEFAULT_CONFIG);
}

function loadInitialSweepRange(): SweepRange {
  if (EMBEDDED_PROJECT?.sweepRange) {
    return sanitizeSweepRange(EMBEDDED_PROJECT.sweepRange);
  }
  return { start: 5, end: 80, step: 5 };
}

function loadInitialProjectMeta(): { name: string; updatedAt: string | null } {
  if (EMBEDDED_PROJECT) {
    return {
      name: EMBEDDED_PROJECT.projectMeta.name || '12V_BLDC_选型工程',
      updatedAt: EMBEDDED_PROJECT.projectMeta.updatedAt || null,
    };
  }
  try {
    const raw = localStorage.getItem(PROJECT_META_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.name === 'string') {
        return {
          name: parsed.name || '12V_BLDC_选型工程',
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
        };
      }
    }
  } catch {
    // ignore
  }
  return { name: '12V_BLDC_选型工程', updatedAt: null };
}

function findMatchingPresetId(cfg: OperatingConfig): string | null {
  for (const preset of AUTOMOTIVE_PRESETS) {
    const c = preset.config;
    if (
      c.topology === cfg.topology &&
      c.driveMode === cfg.driveMode &&
      c.iload?.typ === cfg.iload.typ &&
      c.fswKhz === cfg.fswKhz &&
      c.vgs?.typ === cfg.vgs.typ
    ) {
      return preset.id;
    }
  }
  return null;
}

export default function App() {
  const [devices, setDevices] = useState<MosfetDevice[]>(loadInitialDevices);
  const [cfg, setCfg] = useState<OperatingConfig>(loadInitialConfig);
  const [committedCfg, setCommittedCfg] = useState<OperatingConfig>(() =>
    structuredClone(loadInitialConfig()),
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(() =>
    findMatchingPresetId(loadInitialConfig()),
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('compare');
  const [activeIdx, setActiveIdx] = useState<number>(() =>
    EMBEDDED_PROJECT ? EMBEDDED_PROJECT.activeIdx : 0,
  );
  const [compareIndices, setCompareIndices] = useState<number[]>(() => {
    if (EMBEDDED_PROJECT && EMBEDDED_PROJECT.compareIndices.length > 0) {
      return [...EMBEDDED_PROJECT.compareIndices];
    }
    return loadInitialDevices().map((_, i) => i);
  });
  const [committedCompareIndices, setCommittedCompareIndices] = useState<number[]>(() => {
    if (EMBEDDED_PROJECT && EMBEDDED_PROJECT.compareIndices.length > 0) {
      return [...EMBEDDED_PROJECT.compareIndices];
    }
    return loadInitialDevices().map((_, i) => i);
  });
  const [sweepRange, setSweepRange] = useState<SweepRange>(loadInitialSweepRange);
  const [committedSweepRange, setCommittedSweepRange] = useState<SweepRange>(loadInitialSweepRange);

  const initialMeta = loadInitialProjectMeta();
  const [projectName, setProjectName] = useState<string>(initialMeta.name);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(initialMeta.updatedAt);
  const [savedProjects, setSavedProjects] = useState<SavedLocalProjectEntry[]>(loadLocalProjects);
  const [savedConfigs, setSavedConfigs] = useState<SavedConfigPreset[]>(() => {
    const local = loadSavedConfigs();
    if (EMBEDDED_PROJECT?.savedConfigs && EMBEDDED_PROJECT.savedConfigs.length > 0) {
      const merged = [...structuredClone(EMBEDDED_PROJECT.savedConfigs)];
      for (const item of local) {
        if (!merged.some((m) => m.name === item.name)) merged.push(item);
      }
      return merged.slice(0, 50);
    }
    return local;
  });
  const [activeSavedConfigId, setActiveSavedConfigId] = useState<string | null>(null);

  const [downloadingOfflineHtml, setDownloadingOfflineHtml] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  useEffect(() => {
    try {
      localStorage.setItem(DEVICES_STORAGE_KEY, JSON.stringify(devices));
    } catch {
      // ignore quota errors
    }
  }, [devices]);

  useEffect(() => {
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      // ignore quota errors
    }
  }, [cfg]);

  useEffect(() => {
    try {
      localStorage.setItem(
        PROJECT_META_STORAGE_KEY,
        JSON.stringify({ name: projectName, updatedAt: lastSavedAt }),
      );
    } catch {
      // ignore
    }
  }, [projectName, lastSavedAt]);

  useEffect(() => {
    saveLocalProjects(savedProjects);
  }, [savedProjects]);

  useEffect(() => {
    saveSavedConfigs(savedConfigs);
  }, [savedConfigs]);

  const safeActiveIdx = Math.min(activeIdx, Math.max(0, devices.length - 1));

  // 判断草稿工况/电流扫描范围/选中对比管是否与当前已计算结果不一致
  const isDirty = useMemo(() => {
    if (JSON.stringify(cfg) !== JSON.stringify(committedCfg)) return true;
    if (
      sweepRange.start !== committedSweepRange.start ||
      sweepRange.end !== committedSweepRange.end ||
      sweepRange.step !== committedSweepRange.step
    ) {
      return true;
    }
    if (compareIndices.length !== committedCompareIndices.length) return true;
    for (let i = 0; i < compareIndices.length; i++) {
      if (compareIndices[i] !== committedCompareIndices[i]) return true;
    }
    return false;
  }, [cfg, committedCfg, sweepRange, committedSweepRange, compareIndices, committedCompareIndices]);

  // 25°C / 125°C 双结温多管电流-功率扫描结果（基于已提交的工况与器件勾选）
  const dualSweep = useMemo(() => {
    const valid = committedCompareIndices.filter((i) => i >= 0 && i < devices.length);
    const targetIndices = valid.length > 0 ? valid : [safeActiveIdx];
    return runDualTempSweepForDevices(
      devices,
      targetIndices,
      committedCfg,
      committedSweepRange.start,
      committedSweepRange.end,
      committedSweepRange.step,
    );
  }, [devices, committedCompareIndices, safeActiveIdx, committedCfg, committedSweepRange]);

  const handleRunCompute = () => {
    const sanitizedRange = sanitizeSweepRange(sweepRange);
    const validCompare = compareIndices.filter((i) => i >= 0 && i < devices.length);
    const nextCompare = validCompare.length > 0 ? validCompare : [safeActiveIdx];
    const nextCfg = structuredClone(cfg);

    setSweepRange(sanitizedRange);
    setCommittedSweepRange(sanitizedRange);
    setCommittedCfg(nextCfg);
    setCompareIndices(nextCompare);
    setCommittedCompareIndices([...nextCompare]);
    showNotice(
      `已完成 WCCA 与 25°C/125°C 多管 P-I 计算（${nextCompare.length} 颗器件，${sanitizedRange.start}A ~ ${sanitizedRange.end}A，步进 ${sanitizedRange.step}A）`,
    );
  };

  const handleConfigChange = (patch: Partial<OperatingConfig>) => {
    setCfg((prev) => ({ ...prev, ...patch }));
    setActivePresetId(null);
    setActiveSavedConfigId(null);
  };

  const handleApplyPreset = (preset: AutomotivePreset) => {
    const nextCfg = { ...cfg, ...structuredClone(preset.config) };
    const nextSweep = sanitizeSweepRange(preset.sweep);
    setCfg(nextCfg);
    setCommittedCfg(structuredClone(nextCfg));
    setSweepRange(nextSweep);
    setCommittedSweepRange(nextSweep);
    setActivePresetId(preset.id);
    setActiveSavedConfigId(null);
  };

  const handleSaveSidebarConfig = (name: string) => {
    const { nextList, saved, overwritten } = upsertSavedConfig(savedConfigs, name, cfg);
    setSavedConfigs(nextList);
    setActiveSavedConfigId(saved.id);
    setActivePresetId(null);
    showNotice(
      overwritten
        ? `已更新左侧已保存工况「${saved.name}」`
        : `已保存左侧工况「${saved.name}」，可随时在左侧菜单切换`,
    );
  };

  const handleSelectSavedConfig = (id: string) => {
    const found = savedConfigs.find((c) => c.id === id);
    if (!found) return;
    const restored = normalizeOperatingConfig(found.config);
    setCfg(restored);
    setCommittedCfg(structuredClone(restored));
    setActiveSavedConfigId(found.id);
    setActivePresetId(null);
    showNotice(`已切换左侧工况「${found.name}」并完成计算`);
  };

  const handleDeleteSavedConfig = (id: string) => {
    const found = savedConfigs.find((c) => c.id === id);
    setSavedConfigs((prev) => prev.filter((c) => c.id !== id));
    if (activeSavedConfigId === id) setActiveSavedConfigId(null);
    if (found) showNotice(`已删除已保存工况「${found.name}」`);
  };

  const handleResetConfig = () => {
    const freshCfg = structuredClone(DEFAULT_CONFIG);
    const freshRange = { start: 5, end: 80, step: 5 };
    setCfg(freshCfg);
    setCommittedCfg(structuredClone(freshCfg));
    setSweepRange(freshRange);
    setCommittedSweepRange(freshRange);
    setActivePresetId(AUTOMOTIVE_PRESETS[0].id);
    setActiveSavedConfigId(null);
  };

  const handleToggleCompare = (idx: number) => {
    setCompareIndices((prev) => {
      if (prev.includes(idx)) {
        if (prev.length <= 1) return prev;
        return prev.filter((x) => x !== idx);
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const handleInspectDevice = (idx: number) => {
    setActiveIdx(idx);
    setActiveTab('wcca');
  };

  const handleUpdateDevice = (idx: number, updated: MosfetDevice) => {
    setDevices((prev) => prev.map((d, i) => (i === idx ? updated : d)));
  };

  const handleImportDevices = (imported: MosfetDevice[]) => {
    setDevices((prev) => {
      const next = [...prev];
      const touchedIndices: number[] = [];
      let latestIdx = safeActiveIdx;

      for (const item of imported) {
        const existIdx = next.findIndex((d) => d.meta.part_number === item.meta.part_number);
        if (existIdx >= 0) {
          next[existIdx] = item;
          latestIdx = existIdx;
          touchedIndices.push(existIdx);
        } else {
          next.push(item);
          latestIdx = next.length - 1;
          touchedIndices.push(latestIdx);
        }
      }

      setActiveIdx(latestIdx);
      setCompareIndices((cur) => {
        const merged = Array.from(new Set([...cur, ...touchedIndices])).sort((a, b) => a - b);
        setCommittedCompareIndices(merged);
        return merged;
      });
      return next;
    });
  };

  const handleAddDevice = (device: MosfetDevice) => {
    setDevices((prev) => {
      const next = [...prev, device];
      const newIdx = next.length - 1;
      setActiveIdx(newIdx);
      setCompareIndices((cur) => {
        const merged = Array.from(new Set([...cur, newIdx])).sort((a, b) => a - b);
        setCommittedCompareIndices(merged);
        return merged;
      });
      return next;
    });
  };

  const handleDeleteDevice = (idx: number) => {
    if (devices.length <= 1) return;
    setDevices((prev) => prev.filter((_, i) => i !== idx));
    setActiveIdx((cur) => (cur >= idx ? Math.max(0, cur - 1) : cur));
    const remap = (prev: number[]) => {
      const remapped = prev
        .filter((x) => x !== idx)
        .map((x) => (x > idx ? x - 1 : x));
      return remapped.length > 0 ? remapped : [0];
    };
    setCompareIndices(remap);
    setCommittedCompareIndices(remap);
  };

  const handleResetLibrary = () => {
    const fresh = structuredClone(DEFAULT_DEVICES);
    const allIdx = fresh.map((_, i) => i);
    setDevices(fresh);
    setActiveIdx(0);
    setCompareIndices(allIdx);
    setCommittedCompareIndices(allIdx);
  };

  // 工程保存与打开处理
  const handleSaveProject = (downloadFile: boolean) => {
    const payload = buildProjectPayload({
      name: projectName,
      config: cfg,
      devices,
      activeIdx: safeActiveIdx,
      compareIndices,
      sweepRange: sanitizeSweepRange(sweepRange),
      savedConfigs,
    });
    setProjectName(payload.projectMeta.name);
    setLastSavedAt(payload.projectMeta.updatedAt);
    setSavedProjects((prev) => upsertLocalProject(prev, payload));

    if (downloadFile) {
      const fname = downloadProjectFile(payload);
      showNotice(`已保存工程并下载 ${fname}`);
    } else {
      showNotice(`已保存工程「${payload.projectMeta.name}」到本地列表`);
    }
  };

  // 下载整个离线单文件 HTML 工程（包含完整可运行的选型台应用 + 当前工程状态）
  const handleDownloadOfflineHtml = async () => {
    if (downloadingOfflineHtml) return;
    setDownloadingOfflineHtml(true);
    try {
      const payload = buildProjectPayload({
        name: projectName,
        config: cfg,
        devices,
        activeIdx: safeActiveIdx,
        compareIndices,
        sweepRange: sanitizeSweepRange(sweepRange),
        savedConfigs,
      });
      setProjectName(payload.projectMeta.name);
      setLastSavedAt(payload.projectMeta.updatedAt);
      setSavedProjects((prev) => upsertLocalProject(prev, payload));
      const { filename } = await downloadStandaloneOfflineHtml(payload);
      showNotice(`已打包下载离线整包工程 ${filename}（本地双击浏览器即可离线打开完整工具）`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '未知错误';
      showNotice(`离线 HTML 打包失败：${msg}`);
    } finally {
      setDownloadingOfflineHtml(false);
    }
  };

  const handleOpenParsedProject = (project: MosfetWccaProject) => {
    const clonedDevices = structuredClone(project.devices);
    const normalizedCfg = normalizeOperatingConfig(project.config);
    const sanitizedRange = sanitizeSweepRange(project.sweepRange);
    setDevices(clonedDevices);
    setCfg(normalizedCfg);
    setCommittedCfg(structuredClone(normalizedCfg));
    setActivePresetId(findMatchingPresetId(normalizedCfg));
    setActiveSavedConfigId(null);
    setActiveIdx(project.activeIdx);
    setCompareIndices([...project.compareIndices]);
    setCommittedCompareIndices([...project.compareIndices]);
    setSweepRange(sanitizedRange);
    setCommittedSweepRange(sanitizedRange);
    setProjectName(project.projectMeta.name);
    setLastSavedAt(project.projectMeta.updatedAt);
    if (project.savedConfigs && project.savedConfigs.length > 0) {
      setSavedConfigs((prev) => {
        const merged = [...structuredClone(project.savedConfigs!)];
        for (const item of prev) {
          if (!merged.some((m) => m.name === item.name)) merged.push(item);
        }
        return merged.slice(0, 50);
      });
    }
    showNotice(`已打开工程「${project.projectMeta.name}」（${clonedDevices.length} 颗器件）`);
  };

  const handleDeleteLocalProject = (id: string) => {
    setSavedProjects((prev) => prev.filter((e) => e.id !== id));
  };

  const handleNewProject = () => {
    const freshDevices = structuredClone(DEFAULT_DEVICES);
    const freshCfg = structuredClone(DEFAULT_CONFIG);
    const freshRange = { start: 5, end: 80, step: 5 };
    const allIdx = freshDevices.map((_, i) => i);
    setDevices(freshDevices);
    setCfg(freshCfg);
    setCommittedCfg(structuredClone(freshCfg));
    setActivePresetId(AUTOMOTIVE_PRESETS[0].id);
    setActiveIdx(0);
    setCompareIndices(allIdx);
    setCommittedCompareIndices(allIdx);
    setSweepRange(freshRange);
    setCommittedSweepRange(freshRange);
    setProjectName(`12V_选型工程_${new Date().toISOString().slice(5, 10)}`);
    setLastSavedAt(null);
    showNotice('已新建默认车载 12V 选型工程');
  };

  const handleExportMultiPiExcel = () => {
    const fname = exportMultiMosSweepToXlsx(projectName, devices, committedCfg, dualSweep);
    showNotice(`已导出多管 25°C/125°C P-I 对比 Excel：${fname}`);
  };

  const handleExportExcel = (currentsOverride?: number[], seriesOverride?: SweepSeries[]) => {
    const validCompare = committedCompareIndices.filter((i) => i >= 0 && i < devices.length);
    const targetIndices = validCompare.length > 0 ? validCompare : [safeActiveIdx];
    const sweepData =
      currentsOverride && seriesOverride
        ? { currents: currentsOverride, series: seriesOverride }
        : runSweepForDevices(
            devices,
            targetIndices,
            committedCfg,
            committedSweepRange.start,
            committedSweepRange.end,
            committedSweepRange.step,
          );
    const fname = exportWccaReportToXlsx(
      devices,
      safeActiveIdx,
      committedCfg,
      sweepData.currents,
      sweepData.series,
    );
    showNotice(`已导出 ${fname}`);
  };

  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'compare', label: '多管对比选型' },
    { id: 'wcca', label: '单管 WCCA 详评' },
    { id: 'sweep', label: '电流扫描曲线' },
    { id: 'library', label: '器件库与导入' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 严格遵循 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 h-13 lg:h-14 flex items-center justify-between gap-4 lg:gap-8">
          <div className="text-sm lg:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            MOSFET 车载 12V 选型台
          </div>

          <nav aria-label="主功能视图导航" className="hidden md:flex items-center gap-6">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`py-4 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-700 text-blue-700 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => handleExportExcel()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">导出 7-Sheet Excel</span>
              <span className="sm:hidden">导出 Excel</span>
            </button>
          </div>
        </div>
      </header>

      {/* 移动端专属非吸顶 Tab 栏 */}
      <nav
        aria-label="移动端视图切换"
        className="md:hidden bg-white border-b border-slate-200 px-3 py-1.5 grid grid-cols-4 gap-1"
      >
        {[
          { id: 'compare' as const, label: '多管对比' },
          { id: 'wcca' as const, label: '单管详评' },
          { id: 'sweep' as const, label: '电流扫描' },
          { id: 'library' as const, label: '器件库' },
        ].map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(item.id)}
              className={`py-2 px-1 rounded-md text-xs font-medium whitespace-nowrap text-center transition-colors cursor-pointer ${
                active
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {notice && (
        <div
          role="status"
          className="bg-emerald-50 border-b border-emerald-200 text-emerald-900 text-xs text-center py-1.5 px-4 font-mono"
        >
          {notice}
        </div>
      )}

      <main className="max-w-[1440px] w-full mx-auto px-4 lg:px-6 py-4 flex-1">
        {/* 工程保存、打开与整包离线 HTML 下载工作条 */}
        <ProjectToolbar
          projectName={projectName}
          lastSavedAt={lastSavedAt}
          deviceCount={devices.length}
          savedProjects={savedProjects}
          downloadingOfflineHtml={downloadingOfflineHtml}
          onChangeProjectName={setProjectName}
          onSaveProject={handleSaveProject}
          onDownloadOfflineHtml={handleDownloadOfflineHtml}
          onOpenParsedProject={handleOpenParsedProject}
          onDeleteLocalProject={handleDeleteLocalProject}
          onNewProject={handleNewProject}
        />

        {activeTab === 'library' ? (
          <LibraryTab
            devices={devices}
            activeIdx={safeActiveIdx}
            cfg={committedCfg}
            onSelectActive={(idx) => setActiveIdx(idx)}
            onUpdateDevice={handleUpdateDevice}
            onImportDevices={handleImportDevices}
            onAddDevice={handleAddDevice}
            onDeleteDevice={handleDeleteDevice}
            onResetLibrary={handleResetLibrary}
          />
        ) : (
          <div className="flex flex-col lg:flex-row gap-4 items-start">
            <ConfigSidebar
              cfg={cfg}
              activePresetId={activePresetId}
              savedConfigs={savedConfigs}
              activeSavedConfigId={activeSavedConfigId}
              isDirty={isDirty}
              onChange={handleConfigChange}
              onApplyPreset={handleApplyPreset}
              onSaveSidebarConfig={handleSaveSidebarConfig}
              onSelectSavedConfig={handleSelectSavedConfig}
              onDeleteSavedConfig={handleDeleteSavedConfig}
              onResetConfig={handleResetConfig}
              onRunCompute={handleRunCompute}
            />

            <div className="flex-1 min-w-0 w-full">
              {activeTab === 'compare' && (
                <CompareTab
                  devices={devices}
                  activeIdx={safeActiveIdx}
                  draftCompareIndices={compareIndices}
                  committedCompareIndices={committedCompareIndices}
                  committedCfg={committedCfg}
                  draftSweepRange={sweepRange}
                  dualSweep={dualSweep}
                  isDirty={isDirty}
                  onToggleCompare={handleToggleCompare}
                  onChangeDraftSweepRange={setSweepRange}
                  onRunCompute={handleRunCompute}
                  onInspectDevice={handleInspectDevice}
                  onExportMultiPiExcel={handleExportMultiPiExcel}
                />
              )}

              {activeTab === 'wcca' && (
                <WccaDetailTab
                  devices={devices}
                  activeIdx={safeActiveIdx}
                  cfg={committedCfg}
                  isDirty={isDirty}
                  onRunCompute={handleRunCompute}
                  onSelectActive={(idx) => setActiveIdx(idx)}
                />
              )}

              {activeTab === 'sweep' && (
                <SweepTab
                  devices={devices}
                  activeIdx={safeActiveIdx}
                  draftCompareIndices={compareIndices}
                  committedCompareIndices={committedCompareIndices}
                  committedCfg={committedCfg}
                  draftSweepRange={sweepRange}
                  committedSweepRange={committedSweepRange}
                  isDirty={isDirty}
                  onChangeDraftSweepRange={setSweepRange}
                  onToggleCompare={handleToggleCompare}
                  onRunCompute={handleRunCompute}
                  onExportExcel={handleExportExcel}
                />
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
