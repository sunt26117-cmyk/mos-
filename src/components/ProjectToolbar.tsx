import { useRef, useState } from 'react';
import {
  Download,
  FileCode2,
  FolderKanban,
  FolderOpen,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { MosfetWccaProject, SavedLocalProjectEntry } from '../types/mosfet';
import { downloadProjectFile, parseProjectJson } from '../utils/projectFile';

interface ProjectToolbarProps {
  projectName: string;
  lastSavedAt: string | null;
  deviceCount: number;
  savedProjects: SavedLocalProjectEntry[];
  downloadingOfflineHtml?: boolean;
  onChangeProjectName: (name: string) => void;
  onSaveProject: (downloadFile: boolean) => void;
  onDownloadOfflineHtml: () => void;
  onOpenParsedProject: (project: MosfetWccaProject) => void;
  onDeleteLocalProject: (id: string) => void;
  onNewProject: () => void;
}

function fmtShortTime(iso: string | null): string {
  if (!iso) return '未保存快照';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '已保存';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ProjectToolbar({
  projectName,
  lastSavedAt,
  deviceCount,
  savedProjects,
  downloadingOfflineHtml = false,
  onChangeProjectName,
  onSaveProject,
  onDownloadOfflineHtml,
  onOpenParsedProject,
  onDeleteLocalProject,
  onNewProject,
}: ProjectToolbarProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = String(ev.target?.result || '');
      const parsed = parseProjectJson(text);
      if (parsed.error || !parsed.project) {
        setErrorMsg(parsed.error || '打开工程失败');
        setTimeout(() => setErrorMsg(null), 5000);
      } else {
        setErrorMsg(null);
        onOpenParsedProject(parsed.project);
        setModalOpen(false);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <>
      <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 mb-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <label htmlFor="project_name_input" className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
            当前工程：
          </label>
          <input
            id="project_name_input"
            type="text"
            value={projectName}
            onChange={(e) => onChangeProjectName(e.target.value)}
            placeholder="输入车载 12V 选型工程名称..."
            className="flex-1 min-w-0 sm:flex-none sm:w-64 rounded-md border border-slate-300 bg-slate-50/60 focus:bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
          <div className="hidden md:flex items-center gap-2 text-[11.5px] text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
            <span>{fmtShortTime(lastSavedAt)}</span>
            <span aria-hidden="true">·</span>
            <span>{deviceCount} 颗器件</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            id="btn_download_offline_html"
            type="button"
            disabled={downloadingOfflineHtml}
            onClick={onDownloadOfflineHtml}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-blue-700 bg-blue-50/70 hover:bg-blue-100/80 disabled:opacity-60 text-blue-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="将整个 MOSFET 选型工具连同当前工程参数与器件库打包为单个离线 HTML 文件，双击即可离线运行"
          >
            <FileCode2 className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
            <span>{downloadingOfflineHtml ? '打包离线 HTML...' : '下载离线 HTML'}</span>
          </button>

          <button
            type="button"
            onClick={() => onSaveProject(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="保存至浏览器本地工程库，并下载 .mosproj.json 工程文件"
          >
            <Save className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
            <span>保存工程</span>
          </button>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer">
            <FolderOpen className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
            <span>打开工程</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.mosproj.json"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderKanban className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>工程管理 ({savedProjects.length})</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-red-300 bg-red-50 px-3.5 py-2 text-xs text-red-900"
        >
          {errorMsg}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="工程管理与本地工程列表"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">工程管理（保存 / 打开本地工程）</h2>
                <p className="text-[11.5px] text-slate-500 mt-0.5">
                  包含完整三值工况边界、全部器件库、对比勾选与扫描配置，支持离线 .mosproj.json 互通。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="关闭工程管理弹窗"
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onSaveProject(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>保存至列表</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveProject(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>导出工程文件</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>打开工程文件</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNewProject();
                  setModalOpen(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap ml-auto"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>新建工程</span>
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-2">
              {savedProjects.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  暂无本地已保存工程。点击上方“保存当前至列表”或工具栏“保存工程”即可存档。
                </div>
              ) : (
                savedProjects.map((entry) => {
                  const p = entry.project;
                  return (
                    <div
                      key={entry.id}
                      className="rounded-md border border-slate-200 p-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {p.projectMeta.name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 flex flex-wrap gap-x-2">
                          <span>{p.config.topology}</span>
                          <span>·</span>
                          <span>fsw={p.config.fswKhz}kHz</span>
                          <span>·</span>
                          <span>{p.devices.length} 颗器件</span>
                          <span>·</span>
                          <span>{fmtShortTime(p.projectMeta.updatedAt)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenParsedProject(p);
                            setModalOpen(false);
                          }}
                          className="px-2.5 py-1 rounded-md border border-blue-600 bg-blue-50/70 hover:bg-blue-100 text-blue-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          打开
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadProjectFile(p)}
                          aria-label={`导出 ${p.projectMeta.name}`}
                          title="导出为 .mosproj.json 文件"
                          className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteLocalProject(entry.id)}
                          aria-label={`删除 ${p.projectMeta.name}`}
                          title="从本地列表中移除"
                          className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-red-50 text-slate-500 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
