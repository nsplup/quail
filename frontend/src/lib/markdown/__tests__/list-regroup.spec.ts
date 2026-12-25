/**
 * regroupListItems 单元测试（经 compileMarkdown 公共入口）：列表「标记列 +
 * 内容列」排版的结构前置——li 行内内容包进 .md-li-body、块级子节点保持
 * 原位、任务项 checkbox 提升为 li 首子节点。
 */
import { describe, expect, it } from "vitest";
import type { Element, RootContent } from "hast";
import { compileMarkdown } from "../markdown-core";

type El = Element & { children: El[] };

const el = (n: RootContent | undefined): El => n as El;

function firstTag(root: { children: RootContent[] }, tag: string): El {
  const stack: RootContent[] = [...root.children];
  while (stack.length) {
    const n = stack.shift()!;
    if (n.type === "element") {
      if ((n as Element).tagName === tag) return n as El;
      stack.unshift(...(n as Element).children);
    }
  }
  throw new Error(`未找到 <${tag}>`);
}

/** 子节点形状速记：div.md-li-body → "body"，其它按 tag 名 */
const shape = (li: El): string[] =>
  li.children.map((c) =>
    c.type === "element" &&
    (c as El).tagName === "div" &&
    ((c as El).properties?.className as string[] | undefined)?.includes("md-li-body")
      ? "body"
      : (c as El).tagName ?? c.type,
  );

describe("regroupListItems：li 行内内容包装", () => {
  it("紧凑列表：文本 + 行内元素整体包进一个 .md-li-body", () => {
    const li = firstTag(compileMarkdown("- 甲 **乙** `丙` [丁](https://x.y)"), "li");
    expect(shape(li)).toEqual(["body"]);
    const body = el(li.children[0]);
    expect(body.tagName).toBe("div");
    expect(body.children.map((c) => c.type === "text" ? "text" : (c as El).tagName)).toEqual([
      "text", "strong", "text", "code", "text", "a",
    ]);
  });

  it("宽松列表：li 只含块级 p，不包装", () => {
    const li = firstTag(compileMarkdown("- 一\n\n  二\n\n- 三"), "li");
    expect(shape(li)).toEqual(["p", "p"]);
  });

  it("紧凑项 + 嵌套列表：行内包装在前，嵌套列表保持为 li 直接子节点", () => {
    const li = firstTag(compileMarkdown("- 甲\n  - 子一\n  - 子二\n- 乙"), "li");
    expect(shape(li)).toEqual(["body", "ul"]);
    expect(shape(firstTag(el(li.children[1]), "li"))).toEqual(["body"]);
  });

  /* 【回归背景】mdast-util-to-hast 的 list handler 会在 <ul>/<ol> 子节点间插入
   * 换行 text（children 首位也有一条），因此不能用 ul.children[0] /
   * li.children[1].children[0] 这类裸下标取 li（取到的是 text 节点，
   * shape 读 children 会抛 undefined）；取 li 一律走 firstTag。 */
  it("行内元素之间的纯空白保留（**a** **b** 不被粘连），块级之间无游离空白", () => {
    // 紧凑项：行内流包进 body，两个 strong 之间的空格 text 原样保留
    const tight = firstTag(compileMarkdown("- **a** **b**"), "li");
    expect(shape(tight)).toEqual(["body"]);
    expect(el(tight.children[0]).children.map((c) => c.type)).toEqual([
      "element", "text", "element",
    ]);
    expect((el(tight.children[0]).children[1] as { value?: string }).value).toBe(" ");

    // 宽松项：块级 p 保持原位、不被包装，块之间不出现游离空白节点
    const loose = firstTag(compileMarkdown("- **a** **b**\n\n  第二段"), "li");
    expect(shape(loose)).toEqual(["p", "p"]);
    expect(loose.children.every((c) => c.type === "element")).toBe(true);
  });

  it("行内公式 $x$ 随段落内行内流包装，独立公式 $$…$$ 作为块级子节点", () => {
    // 独立公式必须写成多行 $$ 块：列表项内的单行 $$y$$ 会被 remark-math
    // 解析成段落内的行内公式（p > md-math[data-display="0"]），不是块级节点
    const li = firstTag(compileMarkdown("- 行内 $x$\n\n  $$\n  y\n  $$"), "li");
    expect(shape(li)).toEqual(["p", "md-math"]);
    const p = el(li.children[0]);
    const inline = p.children.find((c) => (c as El).tagName === "md-math") as El;
    expect(inline.properties?.dataDisplay).toBe("0");
    expect(el(li.children[1]).properties?.dataDisplay).toBe("1");
  });

  it("空列表项不产生包装", () => {
    const li = firstTag(compileMarkdown("-\n- 乙"), "li");
    expect(shape(li)).toEqual([]);
  });
});

describe("regroupListItems：任务项 checkbox 提升", () => {
  it("紧凑任务项：input 为 li 首子节点，其后文本包装", () => {
    const li = firstTag(compileMarkdown("- [ ] 待办 **加粗**"), "li");
    expect(shape(li)).toEqual(["input", "body"]);
    const input = el(li.children[0]);
    expect(input.properties?.type).toBe("checkbox");
    expect(input.properties?.checked).not.toBe(true);
  });

  it("宽松任务项：input 从首个 p 内提升到 li 首位，p 保留其余内容", () => {
    const li = firstTag(compileMarkdown("- [x] 待办\n\n  第二段"), "li");
    expect(shape(li)).toEqual(["input", "p", "p"]);
    expect(el(li.children[0]).properties?.checked).toBe(true);
    expect(el(li.children[1]).children.some((c) => (c as El).tagName === "input")).toBe(false);
    expect(JSON.stringify(el(li.children[1]).children)).toContain("待办");
  });

  it("嵌套任务子列表：各自 li 的 checkbox 独立提升，不被父项吸收", () => {
    const ul = firstTag(compileMarkdown("- [ ] 父\n  - [x] 子"), "ul");
    // ul.children[0] 是换行 text，取 li 必须走 firstTag
    const parent = firstTag(ul, "li");
    expect(shape(parent)).toEqual(["input", "body", "ul"]);
    const child = firstTag(el(parent.children[2]), "li");
    expect(shape(child)).toEqual(["input", "body"]);
  });
});

describe("regroupListItems：有序列表 start 属性保留", () => {
  it("非 1 起始的 <ol> 保留 start，供渲染层生成 counter-reset", () => {
    const ol = firstTag(compileMarkdown("3. 三\n4. 四"), "ol");
    expect(Number(ol.properties?.start)).toBe(3);
  });

  it("默认起始的 <ol> 不带 start", () => {
    const ol = firstTag(compileMarkdown("1. 一\n2. 二"), "ol");
    expect(ol.properties?.start).toBeUndefined();
  });
});
