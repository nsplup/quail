/**
 * Alerts（GitHub / Obsidian callout）语法解析——remark transformer（worker 侧）。
 *
 * 语法（类型大小写不敏感；GitHub 五类 + Obsidian 扩展三类）：
 *   > [!NOTE]            NOTE / TIP / IMPORTANT / WARNING / CAUTION
 *   > [!SUCCESS]         SUCCESS / QUESTION / FAILURE
 *   > 内容（多段落 / 列表 / 代码块均可，与普通引用块一致）
 * 扩展（Obsidian 兼容）：
 *   > [!note] 自定义标题    —— 标题与标记同一行（行内格式保留）
 *   > [!note]+ / [!note]-   —— 可折叠：+ 初始展开 / - 初始收起
 *
 * 实现要点：
 * - 标记 `[!NOTE]` 在 CommonMark 中是 shortcut 链接引用（linkReference，
 *   label "!NOTE"），不是文本节点——识别必须覆盖 linkReference 形态；
 *   另有被反斜杠转义等非常规形态会落成 text，源码以 "\" 开头时不当作标记；
 * - 转换在 mdast 阶段就地改写：剥离标记、以「首个软换行」为界切分标题与正文
 *   （`> [!NOTE]` 后换行书写正文是 GitHub 最常见写法，不能把正文误当标题）；
 *   结果记录在 blockquote.data.alert（类型 / 折叠 / 是否带自定义标题）；
 * - toHast 的 blockquote handler 据 data.alert 产出 md-alert 数据层标记
 *   （见 markdown-core.ts mdastToHastRaw），渲染层 MarkdownNode 分派
 *   MarkdownAlert 组件；sanitize 白名单放行 md-alert；
 * - 未识别的类型（如 [!info]）保持普通引用块语义（标记按既有链接引用回退
 *   规则显示字面量），与 GitHub「未知类型按普通引用块渲染」一致；
 *   Obsidian 的 note/tip/important/warning/caution + success/question/failure
 *   均已覆盖，其余 callout 类型（example/quote/bug 等）按未知类型处理；
 * - 折叠状态（+ / -）只是初始视图状态，交互切换由 MarkdownAlert 组件完成。
 */
import type { Plugin } from "unified";
import type {
  BlockContent,
  Blockquote,
  DefinitionContent,
  PhrasingContent,
  Root,
  RootContent as MdastContent,
} from "mdast";

/**
 * alert 类型（渲染层 / CSS 同款小写键名）。
 * GitHub 五类 + Obsidian 扩展三类（SUCCESS / QUESTION / FAILURE），
 * 均按同一解析规则识别，未知类型保持普通引用块语义。
 */
export type AlertKind =
  | "note"
  | "tip"
  | "important"
  | "warning"
  | "caution"
  | "success"
  | "question"
  | "failure";

/** 折叠形态：none = 不可折叠；open / closed = 可折叠的初始状态 */
export type AlertFold = "none" | "open" | "closed";

/** blockquote.data.alert 的载荷 */
export interface AlertData {
  kind: AlertKind;
  fold: AlertFold;
  /** 首段是否携带自定义标题（true = 转换后首段为标题段） */
  hasTitle: boolean;
}

const ALERT_DATA_KEY = "alert";

const KIND_BY_LABEL: Record<string, AlertKind> = {
  NOTE: "note",
  TIP: "tip",
  IMPORTANT: "important",
  WARNING: "warning",
  CAUTION: "caution",
  SUCCESS: "success",
  QUESTION: "question",
  FAILURE: "failure",
};

/** text 形态标记：`[!TYPE]` + 可选折叠符（紧邻 "]"，无空白） */
const MARKER_TEXT_RE = /^\[!([A-Za-z]+)\]([+-]?)/;

/** 读取 blockquote.data.alert（mdast → hast handler 与测试共用） */
export function readAlertData(
  node: { data?: Record<string, unknown> },
): AlertData | undefined {
  const v = (node.data ?? {})[ALERT_DATA_KEY];
  return v && typeof v === "object" ? (v as AlertData) : undefined;
}

/** 折叠符（+ / -）→ AlertFold */
function foldOf(ch: string): AlertFold {
  return ch === "-" ? "closed" : ch === "+" ? "open" : "none";
}

/** 引用标记 label → 类型；非五类返回 undefined（保持普通引用块） */
function kindOfLabel(label: string): AlertKind | undefined {
  return label.startsWith("!") ? KIND_BY_LABEL[label.slice(1).toUpperCase()] : undefined;
}

/**
 * 标题 / 正文切分：以首个软换行（text 中的 "\n"）或硬换行（break 节点）为界。
 * - 标题 = 标记之后、首个换行之前的全部行内节点；
 * - 正文 = 换行之后的内容（同 text 节点的后半段 + 其余节点）。
 * 「> [!NOTE] 后另起一行写正文」时 title 为空、body 为全部内容。
 */
function splitTitleAndBody(
  rest: PhrasingContent[],
): { title: PhrasingContent[]; body: PhrasingContent[] } {
  const title: PhrasingContent[] = [];
  for (let i = 0; i < rest.length; i++) {
    const n = rest[i];
    if (n.type === "text") {
      const idx = n.value.indexOf("\n");
      if (idx === -1) {
        title.push(n);
        continue;
      }
      const before = n.value.slice(0, idx);
      const after = n.value.slice(idx + 1);
      if (before) title.push({ ...n, value: before });
      const body: PhrasingContent[] = [];
      if (after) body.push({ ...n, value: after });
      body.push(...rest.slice(i + 1));
      return { title, body };
    }
    if (n.type === "break") {
      // 硬换行（行尾两空格 / 反斜杠）：标题到此为止，其后的行内内容进正文
      return { title, body: rest.slice(i + 1) };
    }
    title.push(n);
  }
  return { title, body: [] };
}

/**
 * 去掉标题首尾空白（剥离因此变空的 text 节点）。
 * 标题是行内格式片段（可为空串 / 纯空白），空白标题等价于无自定义标题。
 */
function trimTitle(title: PhrasingContent[]): PhrasingContent[] {
  if (!title.length) return title;
  const head = title[0];
  if (head.type === "text") {
    const v = head.value.replace(/^\s+/, "");
    if (v) title[0] = { ...head, value: v };
    else title.shift();
  }
  if (title.length) {
    const tail = title[title.length - 1];
    if (tail.type === "text") {
      const v = tail.value.replace(/\s+$/, "");
      if (v) title[title.length - 1] = { ...tail, value: v };
      else title.pop();
    }
  }
  return title;
}

/** 单个引用块的 alert 转换（非 alert 引用块原样返回） */
function transformAlert(node: Blockquote, src: string): void {
  const first = node.children[0];
  if (!first || first.type !== "paragraph") return;
  const inline = first.children as PhrasingContent[];
  const head = inline[0];
  if (!head) return;

  let kind: AlertKind;
  let fold: AlertFold = "none";
  let rest: PhrasingContent[];

  if (head.type === "linkReference") {
    // 防御形态：解析器产出 linkReference（label "!NOTE"）时同样识别
    const label = head.label ?? head.identifier ?? "";
    const k = kindOfLabel(label);
    if (!k) return;
    kind = k;
    rest = inline.slice(1);
    // 折叠符必须紧邻标记（"> [!note]- 标题"）；带空格的 "> [!note] - 标题"
    // 是以 "-" 开头的普通标题，不当作折叠
    const t0 = rest[0];
    if (t0 && t0.type === "text" && /^[+-]/.test(t0.value)) {
      fold = foldOf(t0.value[0]);
      rest[0] = { ...t0, value: t0.value.slice(1) };
    }
  } else if (
    head.type === "link" &&
    head.children.length === 1 &&
    head.children[0].type === "text"
  ) {
    // 定义命中形态：文档中存在 `[!NOTE]: url` 时标记被解析为 link，
    // 文本子节点即 "!NOTE"，同样按 alert 处理（与 GitHub 的文本判定一致）
    const k = kindOfLabel(head.children[0].value);
    if (!k) return;
    kind = k;
    rest = inline.slice(1);
    const t0 = rest[0];
    if (t0 && t0.type === "text" && /^[+-]/.test(t0.value)) {
      fold = foldOf(t0.value[0]);
      rest[0] = { ...t0, value: t0.value.slice(1) };
    }
  } else if (head.type === "text") {
    // 非常规形态（转义等）：源码以反斜杠开头 = 用户显式转义，不是标记
    const value = head.value;
    const m = MARKER_TEXT_RE.exec(value);
    if (!m) return;
    const k = kindOfLabel(`!${m[1]}`);
    if (!k) return;
    const st = head.position?.start?.offset;
    if (typeof st === "number" && src[st] === "\\") return;
    kind = k;
    fold = foldOf(m[2]);
    const remainder = value.slice(m[0].length);
    rest = remainder
      ? ([{ ...head, value: remainder }] as PhrasingContent[]).concat(inline.slice(1))
      : inline.slice(1);
  } else {
    return;
  }

  const { title: rawTitle, body } = splitTitleAndBody(rest);
  const title = trimTitle(rawTitle);
  const hasTitle = title.length > 0;

  const out: (BlockContent | DefinitionContent)[] = [];
  if (hasTitle) {
    // 首段保留为标题段（行内格式保留渲染）
    first.children = title as PhrasingContent[];
    out.push(first);
    if (body.length) {
      out.push({ type: "paragraph", children: body } as unknown as BlockContent);
    }
  } else if (body.length) {
    // 无标题：首段直接承载正文（首个换行后的内容）
    first.children = body as PhrasingContent[];
    out.push(first);
  }
  // 既无标题也无正文（纯 `> [!NOTE]`）：空段落丢弃，仅余默认标签
  out.push(...node.children.slice(1));
  node.children = out;

  // mdast 的 BlockquoteData 是封闭接口，alert 载荷不在其声明内 → 经宽类型落回
  (node as unknown as { data?: Record<string, unknown> }).data = {
    ...(node.data ?? {}),
    [ALERT_DATA_KEY]: { kind, fold, hasTitle } satisfies AlertData,
  };
}

/**
 * remark 插件：递归转换全部 blockquote（含列表项 / 嵌套引用内的引用块）。
 * 注册在共享 processor 上——全量 parseMarkdown 与增量 parseRange 同链路覆盖。
 */
export function remarkAlerts(): (tree: Root, file: { value?: unknown }) => void {
  return (tree, file) => {
    const src = typeof file?.value === "string" ? file.value : "";
    const visit = (parent: { children?: MdastContent[] }): void => {
      const kids = parent.children;
      if (!Array.isArray(kids)) return;
      for (const k of kids) {
        if (k.type === "blockquote") transformAlert(k as Blockquote, src);
        visit(k as { children?: MdastContent[] });
      }
    };
    visit(tree);
  };
}

export const remarkAlertsPlugin = remarkAlerts as unknown as Plugin<[]>;
