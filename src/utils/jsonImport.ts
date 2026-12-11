import type { MosfetDevice } from '../types/mosfet';

export interface ParseResult {
  devices: MosfetDevice[];
  error: string | null;
}

export function parseImportedMosJson(rawInput: string): ParseResult {
  let rawText = rawInput.trim();
  if (!rawText) {
    return { devices: [], error: '请先粘贴或选择 MOSFET JSON 内容。' };
  }
  // 自动剥离 AI 输出中可能附带的 ```json ... ``` 围栏
  rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

  try {
    const parsed = JSON.parse(rawText);
    const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
    if (list.length === 0) {
      return { devices: [], error: 'JSON 数组为空，未包含器件数据。' };
    }

    const validated: MosfetDevice[] = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i] as Partial<MosfetDevice>;
      if (
        !item ||
        typeof item !== 'object' ||
        !item.meta ||
        typeof item.meta.part_number !== 'string' ||
        !item.meta.part_number.trim() ||
        !item.static_params ||
        !item.dynamic_params
      ) {
        return {
          devices: [],
          error: `第 ${i + 1} 条记录缺少必须字段（meta.part_number / static_params / dynamic_params）。`,
        };
      }
      validated.push(item as MosfetDevice);
    }

    return { devices: validated, error: null };
  } catch (err) {
    return {
      devices: [],
      error: `JSON 解析失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
