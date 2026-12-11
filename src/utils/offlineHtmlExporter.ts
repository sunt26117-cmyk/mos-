import type { MosfetWccaProject } from '../types/mosfet';
import { parseProjectJson, sanitizeProjectFilename } from './projectFile';

export const EMBEDDED_STATE_SCRIPT_ID = '__MOSFET_EMBEDDED_PROJECT_STATE__';
export const OFFLINE_BUNDLE_URL = './offline-workbench.html';

declare global {
  interface Window {
    __MOSFET_OFFLINE_STANDALONE__?: boolean;
  }
}

const OPEN_SCRIPT = '\x3cscript';
const CLOSE_SCRIPT = '\x3c/script';

function escapeHtmlScriptPayload(jsonText: string): string {
  return jsonText
    .replace(new RegExp(CLOSE_SCRIPT, 'gi'), '\\u003c/script')
    .replace(new RegExp('\x3c!--', 'g'), '\\u003c!--');
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * 将当前完整工程 JSON 注入单文件离线 HTML 模板（保留整套应用代码与样式）
 */
export function injectProjectIntoStandaloneHtml(
  templateHtml: string,
  project: MosfetWccaProject,
): string {
  const safeJson = escapeHtmlScriptPayload(JSON.stringify(project));
  const stateTag = `${OPEN_SCRIPT} id="${EMBEDDED_STATE_SCRIPT_ID}" type="application/json">${safeJson}${CLOSE_SCRIPT}>`;
  const statePattern = new RegExp(
    `${OPEN_SCRIPT}\\s+id=["']${EMBEDDED_STATE_SCRIPT_ID}["'][^>]*>[\\s\\S]*?${CLOSE_SCRIPT}>`,
    'i',
  );

  let out = templateHtml;
  if (statePattern.test(out)) {
    out = out.replace(statePattern, () => stateTag);
  } else if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, () => `  ${stateTag}\n</head>`);
  } else {
    out = `${stateTag}\n${out}`;
  }

  const titleText = `${project.projectMeta.name || 'MOSFET 车载 12V 选型台'} - MOSFET 车载 12V 稳态 WCCA 选型台`;
  if (/<title>[\s\S]*?<\/title>/i.test(out)) {
    out = out.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtmlText(titleText)}</title>`);
  }

  return out;
}

/**
 * 从单文件 HTML 字符串中解析内嵌的工程状态（供校验与测试使用）
 */
export function extractEmbeddedProjectFromHtml(html: string): MosfetWccaProject | null {
  const match = html.match(
    new RegExp(
      `${OPEN_SCRIPT}\\s+id=["']${EMBEDDED_STATE_SCRIPT_ID}["'][^>]*>([\\s\\S]*?)${CLOSE_SCRIPT}>`,
      'i',
    ),
  );
  if (!match) return null;
  const raw = match[1].trim();
  if (!raw || raw === 'null') return null;
  const parsed = parseProjectJson(raw);
  return parsed.project;
}

/**
 * 浏览器启动时检查当前 HTML 是否内嵌了离线工程状态
 */
export function readEmbeddedProjectFromDom(): MosfetWccaProject | null {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById(EMBEDDED_STATE_SCRIPT_ID);
  if (!el) return null;
  const raw = (el.textContent || '').trim();
  if (!raw || raw === 'null') return null;
  const parsed = parseProjectJson(raw);
  return parsed.project;
}

/**
 * 在已离线运行的单文件 HTML 内部，直接序列化自身并写入最新工程状态（无需联网）
 */
function buildOfflineHtmlFromCurrentDocument(project: MosfetWccaProject): string {
  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  const rootEl = clone.querySelector('#root');
  if (rootEl) {
    rootEl.innerHTML = '';
  }
  const existingState = clone.querySelector(`#${EMBEDDED_STATE_SCRIPT_ID}`);
  if (existingState) {
    existingState.textContent = escapeHtmlScriptPayload(JSON.stringify(project));
  } else {
    const script = document.createElement('script');
    script.id = EMBEDDED_STATE_SCRIPT_ID;
    script.type = 'application/json';
    script.textContent = escapeHtmlScriptPayload(JSON.stringify(project));
    const head = clone.querySelector('head');
    if (head) head.appendChild(script);
    else clone.insertBefore(script, clone.firstChild);
  }
  const titleEl = clone.querySelector('title');
  if (titleEl) {
    titleEl.textContent = `${project.projectMeta.name || 'MOSFET 车载 12V 选型台'} - MOSFET 车载 12V 稳态 WCCA 选型台`;
  }
  return `<!doctype html>\n${clone.outerHTML}`;
}

/**
 * 下载整套离线单文件 HTML 工具（含当前全部工程参数、器件库、对比勾选与扫描配置）
 */
export async function downloadStandaloneOfflineHtml(
  project: MosfetWccaProject,
): Promise<{ filename: string; mode: 'self' | 'bundle' }> {
  let finalHtml = '';
  let mode: 'self' | 'bundle' = 'bundle';

  if (typeof window !== 'undefined' && window.__MOSFET_OFFLINE_STANDALONE__) {
    finalHtml = buildOfflineHtmlFromCurrentDocument(project);
    mode = 'self';
  } else {
    const resp = await fetch(OFFLINE_BUNDLE_URL, { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`无法获取离线整包模板（HTTP ${resp.status}）`);
    }
    const templateHtml = await resp.text();
    if (!templateHtml.includes('__MOSFET_OFFLINE_STANDALONE__')) {
      throw new Error('离线整包模板尚未生成或内容不完整');
    }
    finalHtml = injectProjectIntoStandaloneHtml(templateHtml, project);
    mode = 'bundle';
  }

  const blob = new Blob([finalHtml], { type: 'text/html;charset=utf-8' });
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const base = sanitizeProjectFilename(project.projectMeta.name || 'MOSFET_12V_WCCA');
  const filename = `${base}_离线选型工具_${stamp}.html`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { filename, mode };
}
