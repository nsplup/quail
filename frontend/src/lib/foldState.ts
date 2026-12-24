/**
 * 折叠状态记忆（公共模块）——Accordion（`<details>` 折叠面板）与
 * MarkdownAlert（可折叠提示块）共用的视图状态中心。
 *
 * 设计（沿用 Accordion 既有语义，抽象为通用能力）：
 * - 键为「内容指纹」，值 true = 展开 / false = 折叠。按内容而非位置记忆：
 *   块下标 / 子序号随增量解析漂移，位置键不稳定；
 * - 嵌套容器（面板套面板 / 面板套提示块 / 提示块套面板）经 composeFoldKey
 *   组合父 key 形成路径（外层H/内层H），内外层记录互不干扰；
 * - 仅内存态（会话级，不持久化）：用途是预览虚拟滚动把段卸载、滚回再挂载
 *   时恢复用户上次的折叠状态，而非每次回落源码初始值；
 * - 状态读取永远「store 优先、源码兜底」：resolveFoldState 是两种组件
 *   共用的挂载期 / 指纹迁移判定，避免逻辑在组件内重复。
 */
import { writable, get } from "svelte/store";
import { contentHash } from "./worker/contentHash";

/** key → 展开/折叠（true = 展开） */
const foldState$ = writable<Record<string, boolean>>({});

/** 读取折叠状态；undefined = 无记录（未被用户切换过）→ 调用方回落源码初始值 */
export function getFoldState(key: string): boolean | undefined {
  return get(foldState$)[key];
}

/** 记录用户切换的折叠状态（同值不写，避免无谓的订阅通知） */
export function setFoldState(key: string, open: boolean): void {
  foldState$.update((m) => (m[key] === open ? m : { ...m, [key]: open }));
}

/** 清空全部记录（文档切换 / 全量重置等场景按需调用） */
export function clearFoldStates(): void {
  foldState$.set({});
}

/** 内容指纹键：空白归一后的文本哈希（复用 worker 的 contentHash，纯函数无 DOM 依赖） */
export function foldKeyOf(text: string): string {
  return contentHash(text.replace(/\s+/g, " ").trim());
}

/** 组合父 key（嵌套时形成路径，保证内外层记录独立；无父 key 时原样返回） */
export function composeFoldKey(
  parentKey: string | null | undefined,
  base: string,
): string {
  return parentKey ? `${parentKey}/${base}` : base;
}

/**
 * 折叠状态判定（挂载期 / 指纹变化迁移共用）：
 * - store 有记录 → 用户上次的选择（虚拟滚动重挂载恢复）；
 * - 无记录但旧指纹（prevKey）有记录 → 迁移到新 key 并沿用（标题被改写
 *   但面板身份未变时，折叠意图跟随面板而非 key 字符串）；
 * - 都没有 → 源码初始值（fallback）。
 */
export function resolveFoldState(
  key: string,
  prevKey: string | null,
  fallback: boolean,
): boolean {
  const stored = getFoldState(key);
  if (stored !== undefined) return stored;
  if (prevKey !== null) {
    const prev = getFoldState(prevKey);
    if (prev !== undefined) {
      setFoldState(key, prev);
      return prev;
    }
  }
  return fallback;
}
