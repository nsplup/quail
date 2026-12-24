/**
 * Alerts（GitHub / Obsidian callout）语法解析测试：
 *
 * - 语法识别：`> [!NOTE]` 八类（GitHub 五类 + SUCCESS / QUESTION / FAILURE，
 *   大小写不敏感）→ md-alert 数据层标记，未知类型（[!info]）与转义标记
 *   （\[!NOTE]）保持普通引用块语义；
 * - 结构切分：标记后另起一行写正文（GitHub 最常见写法）不产生标题；
 *   同一行书写为自定义标题（行内格式保留）；多段落 / 列表 / 代码块正文
 *   全部落在 md-alert 的 children；
 * - 折叠：`[!type]+` 初始展开 / `[!type]-` 初始收起 / 无符号不可折叠；
 * - 管线不变量：sanitize 后 md-alert 与 data-* 存活、顶层 alert 独立成段
 *   与块（滚动同步 / 增量解析依赖）。
 */
import { describe, expect, it } from "vitest";
import type { Element, ElementContent, RootContent } from "hast";
import {
  parseMarkdown,
  convertRoot,
  splitSegments,
  blocksFromHast,
} from "../markdown-core";
import { readDataAttr } from "../hast-attrs";
import { splitLines } from "../blocks";

/** 收集子树中第一个匹配 tagName 的元素 */
function findEl(nodes: RootContent[], tagName: string): Element | null {
  for (const n of nodes) {
    if (n.type !== "element") continue;
    if (n.tagName === tagName) return n as Element;
    const inner = findEl(n.children as RootContent[], tagName);
    if (inner) return inner;
  }
  return null;
}

/** 收集子树全部文本（与渲染文本同源同序，供结构断言） */
function textOf(nodes: ElementContent[] | RootContent[]): string {
  let out = "";
  const walk = (n: RootContent): void => {
    if (n.type === "text") {
      out += n.value;
      return;
    }
    if (n.type === "element") for (const c of n.children) walk(c as RootContent);
  };
  for (const n of nodes) walk(n as RootContent);
  return out;
}

/** 便捷：源码 → 根下全部顶层节点（去锚 comment 由 findEl 自然跳过） */
function compile(src: string) {
  return convertRoot(parseMarkdown(src)).hast.children as RootContent[];
}

const ALERT_TYPES: Array<[string, string]> = [
  ["[!NOTE]", "note"],
  ["[!tip]", "tip"],
  ["[!IMPORTANT]", "important"],
  ["[!Warning]", "warning"],
  ["[!CAUTION]", "caution"],
  ["[!SUCCESS]", "success"],
  ["[!Question]", "question"],
  ["[!FAILURE]", "failure"],
];

describe("alerts：语法识别", () => {
  it.each(ALERT_TYPES)("八类标记 %s → data-alert-type=%s（大小写不敏感）", (marker, kind) => {
    const alert = findEl(compile(`> ${marker}\n> 正文内容`), "md-alert");
    expect(alert).not.toBeNull();
    expect(readDataAttr(alert!.properties, "data-alert-type")).toBe(kind);
    expect(readDataAttr(alert!.properties, "data-alert-fold")).toBe("none");
    expect(readDataAttr(alert!.properties, "data-alert-title")).toBe("0");
  });

  it("未知类型保持普通引用块（标记按链接引用回退显示字面量）", () => {
    const nodes = compile("> [!info] 不是五类之一");
    expect(findEl(nodes, "md-alert")).toBeNull();
    const quote = findEl(nodes, "blockquote");
    expect(quote).not.toBeNull();
    expect(textOf(quote!.children)).toContain("[!info]");
  });

  it("转义标记（\\[!NOTE]）不当作 alert", () => {
    const nodes = compile("> \\[!NOTE] 被显式转义");
    expect(findEl(nodes, "md-alert")).toBeNull();
    expect(findEl(nodes, "blockquote")).not.toBeNull();
  });

  it("文档中存在同名定义（标记被解析为 link）时仍识别为 alert", () => {
    const nodes = compile("> [!NOTE]\n> 正文\n\n[!NOTE]: https://example.com");
    const alert = findEl(nodes, "md-alert");
    expect(alert).not.toBeNull();
    expect(textOf(alert!.children)).toBe("正文");
  });

  it("标记不在首段开头时不触发", () => {
    const nodes = compile("> 前言 [!NOTE]");
    expect(findEl(nodes, "md-alert")).toBeNull();
  });
});

describe("alerts：标题与正文切分", () => {
  it("换行书写正文：无自定义标题，正文为标记后的内容", () => {
    const alert = findEl(compile("> [!NOTE]\n> 正文第一行\n> 正文第二行"), "md-alert");
    expect(alert).not.toBeNull();
    expect(readDataAttr(alert!.properties, "data-alert-title")).toBe("0");
    const ps = alert!.children.filter(
      (c): c is Element => c.type === "element" && c.tagName === "p",
    );
    expect(ps).toHaveLength(1);
    expect(textOf(ps[0].children)).toBe("正文第一行\n正文第二行");
  });

  it("同一行书写 → 自定义标题（行内格式保留），其后内容为正文", () => {
    const alert = findEl(compile("> [!note] **加粗** 标题\n> 正文"), "md-alert");
    expect(readDataAttr(alert!.properties, "data-alert-title")).toBe("1");
    expect(alert!.children[0].type).toBe("element");
    expect((alert!.children[0] as Element).tagName).toBe("p");
    const title = alert!.children[0] as Element;
    expect(textOf(title.children)).toBe("加粗 标题");
    expect(findEl(title.children as RootContent[], "strong")).not.toBeNull();
    expect(textOf(alert!.children.slice(1))).toBe("正文");
  });

  it("只有标题没有正文：单子节点（标题段）", () => {
    const alert = findEl(compile("> [!TIP] 仅标题"), "md-alert");
    expect(alert!.children).toHaveLength(1);
    expect((alert!.children[0] as Element).tagName).toBe("p");
  });

  it("纯标记（无标题无正文）：零子节点", () => {
    const alert = findEl(compile("> [!NOTE]"), "md-alert");
    expect(alert).not.toBeNull();
    expect(readDataAttr(alert!.properties, "data-alert-title")).toBe("0");
    expect(alert!.children).toHaveLength(0);
  });

  it("多段落 / 列表 / 代码块正文全部落进 md-alert", () => {
    const src = [
      "> [!warning] 标题",
      ">",
      "> 第一段",
      ">",
      "> - 列表项",
      ">",
      "> ```js",
      "> console.log(1)",
      "> ```",
    ].join("\n");
    const alert = findEl(compile(src), "md-alert");
    expect(alert).not.toBeNull();
    expect(findEl(alert!.children as RootContent[], "ul")).not.toBeNull();
    expect(findEl(alert!.children as RootContent[], "pre")).not.toBeNull();
  });

  it("嵌套引用块内层 alert 独立转换", () => {
    const nodes = compile("> > [!note]\n> > 内层正文");
    expect(findEl(nodes, "md-alert")).not.toBeNull();
  });
});

describe("alerts：折叠", () => {
  it("[!type]- 初始收起（data-alert-fold=closed）", () => {
    const alert = findEl(compile("> [!warning]- 收起标题\n> 内容"), "md-alert");
    expect(readDataAttr(alert!.properties, "data-alert-fold")).toBe("closed");
    expect(readDataAttr(alert!.properties, "data-alert-title")).toBe("1");
  });

  it("[!type]+ 初始展开（data-alert-fold=open）", () => {
    const alert = findEl(compile("> [!warning]+ 展开标题\n> 内容"), "md-alert");
    expect(readDataAttr(alert!.properties, "data-alert-fold")).toBe("open");
  });

  it("带空格的 \"- \" 是标题文本，不是折叠符", () => {
    const alert = findEl(compile("> [!warning] - 标题\n> 内容"), "md-alert");
    expect(readDataAttr(alert!.properties, "data-alert-fold")).toBe("none");
    expect(textOf((alert!.children[0] as Element).children)).toBe("- 标题");
  });
});

describe("alerts：管线不变量", () => {
  const SRC = ["# 标题", "", "> [!note] 提示标题", "> 正文内容", "", "尾段"].join("\n");

  it("sanitize 后 md-alert 与 data-* 属性存活", () => {
    const hast = convertRoot(parseMarkdown(SRC)).hast;
    const alert = findEl(hast.children as RootContent[], "md-alert");
    expect(alert).not.toBeNull();
    expect(readDataAttr(alert!.properties, "data-alert-type")).toBe("note");
  });

  it("顶层 alert 独立成段（滚动同步依赖）", () => {
    const hast = convertRoot(parseMarkdown(SRC)).hast;
    const segs = splitSegments(hast);
    expect(segs.map((s) => s.type)).toEqual(["h1", "md-alert", "p"]);
  });

  it("顶层 alert 独立成块且行界覆盖源行", () => {
    const hast = convertRoot(parseMarkdown(SRC)).hast;
    const { blocks, unmapped } = blocksFromHast(hast, splitLines(SRC).length);
    expect(unmapped).toBe(false);
    expect(blocks.map((b) => b.type)).toEqual(["h1", "md-alert", "p"]);
    // alert 块覆盖其源行（第 3-4 行）+ 尾随空行（第 5 行，至下一块起点前）
    expect(blocks[1].startLine).toBe(3);
    expect(blocks[1].endLine).toBe(5);
    expect(blocks[2].startLine).toBe(6);
  });

  it("普通引用块不受影响（结构与类型保持）", () => {
    const nodes = compile("> 普通引用\n> 第二行");
    const quote = findEl(nodes, "blockquote");
    expect(quote).not.toBeNull();
    expect(textOf(quote!.children)).toBe("普通引用\n第二行");
  });
});
