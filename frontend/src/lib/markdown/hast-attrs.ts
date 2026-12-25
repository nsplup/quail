/**
 * HAST properties → Svelte/DOM 属性映射（指南第 5 节属性映射）：
 * - className → class（hast 数组值 join）；
 * - htmlFor → for；
 * - 布尔 true → 空字符串（属性存在），false → 移除属性；
 * - style 对象 → 序列化为字符串（防御分支；parse5 产物恒为字符串）。
 * data-* 键：经 rehype-raw（property-information 规范化）后可能为 dataSrc
 * 或保留 data-src，消费方（MarkdownNode）对两种键都做兼容读取。
 * <a> 的 title 按链接目标地址补齐（见 applyLinkTitle）。
 */
import type { Element } from "hast";

const RENAMES: Record<string, string> = {
  className: "class",
  htmlFor: "for",
  httpEquiv: "http-equiv",
  acceptCharset: "accept-charset",
};

export function hastAttrs(el: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(el.properties ?? {})) {
    if (value == null) continue;
    const name = RENAMES[key] ?? key;
    let str: string;
    if (Array.isArray(value)) {
      str = value.join(" ");
    } else if (typeof value === "object") {
      str = Object.entries(value as Record<string, unknown>)
        .map(([k, v]) => `${k}: ${String(v)}`)
        .join("; ");
    } else if (value === true) {
      str = "";
    } else if (value === false) {
      continue;
    } else {
      str = String(value);
    }
    out[name] = str;
  }
  if (el.tagName === "a") applyLinkTitle(out);
  return out;
}

/**
 * 预览区链接的 title：悬停可见目标地址（桌面 WebView 无状态栏）。
 * - 页内锚点（href 以 # 开头）不加；
 * - 无显式 title → title = href；
 * - 有显式 title →「显式 title + 换行 + href」（声明在第一行）。
 * 就地修改并返回 attrs。
 */
export function applyLinkTitle(attrs: Record<string, string>): Record<string, string> {
  const href = attrs.href;
  if (!href || href.startsWith("#")) return attrs;
  attrs.title = attrs.title ? `${attrs.title}\n${href}` : href;
  return attrs;
}

/** 引用式链接等组件侧 <a> 的 title 计算（规则同 applyLinkTitle） */
export function linkTitle(href: string | null | undefined, title: string | null | undefined): string | undefined {
  if (!href || href.startsWith("#")) return title ?? undefined;
  return title ? `${title}\n${href}` : href;
}

/**
 * 读取数值属性（colspan / rowspan）：兼容 kebab-case 与 property-information
 * 规范化后的 camelCase 键名、number 与 string 值类型；缺失 / 非法 / < 1 一律
 * 回落为 1（无合并）。只认「数值且 ≥ 2」为真实合并。
 */
export function readNumberAttr(
  props: Record<string, unknown> | undefined,
  name: "colspan" | "rowspan",
): number {
  const p = props ?? {};
  const camel = name === "colspan" ? "colSpan" : "rowSpan";
  const v = p[name] ?? p[camel];
  const n = typeof v === "number" ? v : Number(String(v ?? ""));
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

/**
 * 读取 data-* 属性（kebab-case 名义键）：兼容 kebab-case（data-display，
 * toHast handler 直写且未经 rehype-raw 的产物）与 property-information
 * 规范化后的 camelCase 键（dataDisplay，rehype-raw 融合路径产物）。
 * 历史约定与 readRefProp / readNumberAttr 同款双形态防御。
 */
export function readDataAttr(
  props: Record<string, unknown> | undefined,
  name: string,
): string | undefined {
  const p = props ?? {};
  const camel = name.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
  const v = p[name] ?? p[camel];
  return v == null ? undefined : String(v);
}
