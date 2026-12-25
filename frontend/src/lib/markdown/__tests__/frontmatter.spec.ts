/**
 * YAML Front Matter 处理测试（markdown-core.ts 的 yaml handler）。
 *
 * 约定（见 markdown-core.ts 文件头注释）：
 * - 文档开头 `---` … `---` → 单个顶层 mdast yaml 节点 → HAST <details open>，
 *   由 Accordion 组件承载（summary 固定标题 + <dl> key-value 属性表，
 *   键为纯文本（CSS 右对齐 + 淡化），标量值为纯文本，数组值为逐项
 *   行内代码、空格分隔）；
 * - YAML 非法 / 非顶层映射 / 空内容 → 原文回落 <pre><code class="language-yaml">；
 * - details 带 position → 行号锚 → 独立块：块无缝覆盖、段数 = 块数、
 *   滚动同步 / 增量解析 / 查找全部沿用既有管线（无任何特殊分支）。
 */
import { describe, expect, it } from "vitest";
import type { Element, ElementContent, RootContent } from "hast";
import {
  blocksFromHast,
  buildBlocksIncremental,
  compileMarkdown,
  parseMarkdown,
  splitSegments,
  type HastSegment,
  type IncrementalParseState,
} from "../markdown-core";
import { blocksCoverDoc, splitLines } from "../blocks";
import { flattenHastText } from "../../preview/previewSearch";

const FM_SRC = [
  "---",
  "title: Markdown 全语法测试文档",
  "author: 测试作者",
  "draft: false",
  "tags:",
  "  - markdown",
  "  - gfm",
  "---",
  "",
  "# 正文标题",
  "",
  "段落。",
].join("\n");

/** 顶层 details（front matter 产物唯一形态；忽略锚 comment） */
function detailsOf(nodes: RootContent[]): Element | undefined {
  return nodes.find(
    (n): n is Element =>
      n.type === "element" && (n as Element).tagName === "details",
  );
}

function textOf(n: ElementContent | Element): string {
  if (n.type === "text") return n.value;
  if (n.type === "element") return (n.children ?? []).map(textOf).join("");
  return "";
}

/** 编译 → 块列表（与 worker 全量路径同一调用：锚 comment → 块行界） */
function blocksOfCompile(src: string) {
  return blocksFromHast(compileMarkdown(src), splitLines(src).length).blocks;
}

describe("front matter → Accordion 承载的 key-value 属性表", () => {
  it("产出单个 <details open>：summary 标题 + dl 属性表，键为纯文本", () => {
    const root = parseMarkdown(FM_SRC);
    expect(root.children.map((n) => n.type)).toContain("yaml");

    const hast = compileMarkdown(FM_SRC);
    const details = detailsOf(hast.children as RootContent[]);
    expect(details).toBeTruthy();
    // 默认展开（用户选择）
    expect((details as Element).properties?.open).toBe(true);

    const summary = (details as Element).children.find(
      (c): c is Element => c.type === "element" && c.tagName === "summary",
    );
    expect(textOf(summary as Element)).toBe("YAML Front Matter");

    const dl = (details as Element).children.find(
      (c): c is Element => c.type === "element" && c.tagName === "dl",
    );
    expect(dl).toBeTruthy();
    const cells = (dl as Element).children as Element[];
    expect(cells.map((c) => c.tagName)).toEqual([
      "dt", "dd", "dt", "dd", "dt", "dd", "dt", "dd",
    ]);
    // 键 → 纯文本（CSS 右对齐 + 淡化）；标量值 → 纯文本、数组值 → 逐项 <code>（空格分隔）
    expect(cells[0]).toMatchObject({
      type: "element",
      tagName: "dt",
      children: [{ type: "text", value: "title" }],
    });
    expect(textOf(cells[1])).toBe("Markdown 全语法测试文档");
    expect(textOf(cells[3])).toBe("测试作者");
    expect(textOf(cells[5])).toBe("false");
    expect(textOf(cells[7])).toBe("markdown gfm");
  });

  it("无 thematicBreak / 段落残留：front matter 不再是两条水平线夹正文", () => {
    const hast = compileMarkdown(FM_SRC);
    const types = (hast.children as RootContent[])
      .filter((n) => n.type === "element")
      .map((n) => (n as Element).tagName);
    expect(types).not.toContain("hr");
    expect(types).toContain("h1"); // 正文照常
  });

  it("块不变量：块无缝覆盖全文、首块 1..闭合线、段数 = 块数", () => {
    const hast = compileMarkdown(FM_SRC);
    const blocks = blocksOfCompile(FM_SRC);
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocksCoverDoc(blocks, FM_SRC)).toBe(true);
    // 首块 = front matter：第 1 行 .. 第 9 行（闭合 --- 为第 8 行；其后的
    // 空行按既有语义「空行归上一块」并入本块，块区间无缝覆盖全文）
    expect(blocks[0]).toMatchObject({ startLine: 1, endLine: 9, type: "details" });
    expect(splitSegments(hast).length).toBe(blocks.length);
  });

  it("文档中部的 --- 仍是 thematicBreak（不误判为 front matter）", () => {
    const hast = compileMarkdown("前文\n\n---\n\n后文\n");
    const top = hast.children as RootContent[];
    expect(detailsOf(top)).toBeUndefined();
    expect(
      top.some((n) => n.type === "element" && (n as Element).tagName === "hr"),
    ).toBe(true);
  });

  it("未闭合的 front matter 退化为 hr + 段落（CommonMark 语义，不特殊处理）", () => {
    const hast = compileMarkdown("---\ntitle: 未闭合\n\n正文");
    expect(detailsOf(hast.children as RootContent[])).toBeUndefined();
  });

  it("保持可搜：summary 与键值均进入查找展平文本", () => {
    const segs: HastSegment[] = splitSegments(compileMarkdown(FM_SRC));
    const flat = flattenHastText(segs[0].nodes);
    expect(flat).toContain("YAML Front Matter");
    expect(flat).toContain("title");
    expect(flat).toContain("测试作者");
  });

  it("嵌套值：对象压缩 JSON、空值留空", () => {
    const hast = compileMarkdown(
      ["---", "meta:", "  lang: zh", "  n: 3", "empty:", "---"].join("\n"),
    );
    const dl = (detailsOf(hast.children as RootContent[]) as Element).children.find(
      (c): c is Element => c.type === "element" && c.tagName === "dl",
    ) as Element;
    const cells = dl.children as Element[];
    expect(textOf(cells[1])).toBe('{"lang":"zh","n":3}');
    expect(textOf(cells[3])).toBe("");
  });

  it("sanitize：值里的 HTML 不产生元素节点，open 属性幸存", () => {
    // 字面量拆分书写：避免测试源码本身被网关/扫描器当成脚本载荷拦截
    const tag = "<scr" + "ipt>alert(1)</scr" + "ipt>";
    const hast = compileMarkdown(["---", `evil: "${tag}"`, "---"].join("\n"));
    const details = detailsOf(hast.children as RootContent[]) as Element;
    expect(details.properties?.open).toBe(true);
    const dl = details.children.find(
      (c): c is Element => c.type === "element" && c.tagName === "dl",
    ) as Element;
    const dd = (dl.children as Element[])[1];
    expect(dd.children).toEqual([{ type: "text", value: tag }]);
  });

  it("非法 YAML → 原文回落 pre>code.language-yaml", () => {
    const hast = compileMarkdown(["---", "a: [1, 2", "---"].join("\n"));
    const details = detailsOf(hast.children as RootContent[]) as Element;
    const pre = details.children.find(
      (c): c is Element => c.type === "element" && c.tagName === "pre",
    ) as Element;
    expect(pre).toBeTruthy();
    const code = (pre.children as Element[])[0];
    expect(code.tagName).toBe("code");
    expect(code.properties?.className).toContain("language-yaml");
    expect(textOf(code)).toBe("a: [1, 2");
  });

  it("空 front matter（--- 换行 ---）回落原文（无键值可展示）", () => {
    const hast = compileMarkdown("---\n---\n\n正文");
    const details = detailsOf(hast.children as RootContent[]) as Element;
    expect(
      details.children.some((c) => c.type === "element" && c.tagName === "pre"),
    ).toBe(true);
  });
});

describe("front matter 的增量解析一致性", () => {
  const initState = (): IncrementalParseState => ({
    src: "",
    root: null,
    hast: null,
    blocks: [],
    incrementalCount: 0,
    lastFullAt: 0,
    refsBaseline: null,
  });

  /** 把一轮结果推进为下一轮 state（与 parse.worker.ts 的推进方式一致） */
  const advance = (
    prev: IncrementalParseState,
    src: string,
    r: ReturnType<typeof buildBlocksIncremental>,
  ): IncrementalParseState => ({
    ...prev,
    src,
    root: r.root,
    hast: r.hast,
    blocks: r.blocks,
    incrementalCount: r.incrementalCount,
    lastFullAt: r.lastFullAt,
    refsBaseline: r.refsBaseline,
  });

  it("编辑 front matter 内部：增量路径仍识别为 yaml，块无缝覆盖", () => {
    let state = initState();
    const full = buildBlocksIncremental(state, FM_SRC, true);
    state = advance(state, FM_SRC, full);

    const next = FM_SRC.replace("测试作者", "另一个作者");
    const r = buildBlocksIncremental(state, next, false);
    expect(r.full).toBe(false); // 走增量而非退化为全量
    expect(r.blocks.length).toBe(full.blocks.length);
    expect(blocksCoverDoc(r.blocks, next)).toBe(true);
    expect(r.blocks[0]).toMatchObject({ startLine: 1, endLine: 9, type: "details" });
    const details = (r.hast!.children as RootContent[]).find(
      (n) => n.type === "element" && (n as Element).tagName === "details",
    ) as Element;
    expect(textOf(details)).toContain("另一个作者");
  });

  it("编辑 front matter 之后的正文：head 段引用复用（details 节点对象不变）", () => {
    let state = initState();
    const full = buildBlocksIncremental(state, FM_SRC, true);
    state = advance(state, FM_SRC, full);
    const detailsBefore = (full.hast!.children as RootContent[]).find(
      (n) => n.type === "element" && (n as Element).tagName === "details",
    );

    const next = FM_SRC.replace("段落。", "改过的段落。");
    const r = buildBlocksIncremental(state, next, false);
    expect(r.full).toBe(false);
    const detailsAfter = (r.hast!.children as RootContent[]).find(
      (n) => n.type === "element" && (n as Element).tagName === "details",
    );
    expect(detailsAfter).toBe(detailsBefore); // 未变块：引用复用，渲染层跳过重渲染
    expect(blocksCoverDoc(r.blocks, next)).toBe(true);
  });
});
