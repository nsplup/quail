/**
 * hastAttrs 的 <a> title 规则（预览区链接悬停显示目标地址）：
 * - 无显式 title → title = href；
 * - 有显式 title →「显式 title + \n + href」；
 * - 页内锚点（# 开头）/ 无 href / 非 <a> 元素 → 不改动；
 * - linkTitle（组件侧 <a>）：同规则；锚点保留原 title。
 */
import { describe, expect, it } from "vitest";
import type { Element, ElementContent, Properties } from "hast";
import { hastAttrs, linkTitle } from "../hast-attrs";

function a(properties: Properties): Element {
  return { type: "element", tagName: "a", properties, children: [] as ElementContent[] };
}

describe("hastAttrs：<a> 的 title 按目标地址补齐", () => {
  it("无显式 title → title = href", () => {
    const attrs = hastAttrs(a({ href: "https://example.com/a" }));
    expect(attrs.href).toBe("https://example.com/a");
    expect(attrs.title).toBe("https://example.com/a");
  });

  it("有显式 title → title + 换行 + href（声明在第一行）", () => {
    const attrs = hastAttrs(a({ href: "https://example.com/a", title: "说明" }));
    expect(attrs.title).toBe("说明\nhttps://example.com/a");
  });

  it("页内锚点（# 开头）不加 title", () => {
    expect(hastAttrs(a({ href: "#fn:1" })).title).toBeUndefined();
    expect(hastAttrs(a({ href: "#top", title: "回顶" })).title).toBe("回顶");
  });

  it("无 href 的 <a> 不加 title", () => {
    expect(hastAttrs(a({})).title).toBeUndefined();
  });

  it("非 <a> 元素不受影响", () => {
    const el: Element = { type: "element", tagName: "span", properties: { href: "https://x" }, children: [] };
    expect(hastAttrs(el).title).toBeUndefined();
  });
});

describe("linkTitle：组件侧 <a> 的 title", () => {
  it("无显式 title → href；有则拼接", () => {
    expect(linkTitle("https://example.com", undefined)).toBe("https://example.com");
    expect(linkTitle("https://example.com", "")).toBe("https://example.com");
    expect(linkTitle("https://example.com", "说明")).toBe("说明\nhttps://example.com");
  });

  it("锚点 / 无 href → 保留原 title", () => {
    expect(linkTitle("#fn:1", undefined)).toBeUndefined();
    expect(linkTitle("#fn:1", "说明")).toBe("说明");
    expect(linkTitle(null, "说明")).toBe("说明");
  });
});
