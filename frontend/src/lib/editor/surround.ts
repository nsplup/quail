/**
 * 选区包裹补充处理（VSCode Markdown surroundingPairs 中 closeBrackets 未覆盖的部分）。
 *
 * `@codemirror/autocomplete` 的 `closeBrackets()` 已覆盖 `( )`、`[ ]`、`{ }`、
 * `' '`、`" "` 的「有选区 → 头尾插入并保持选区」。本扩展补齐 VSCode Markdown
 * 语言配置里其余的包裹对：
 *   `` ` ``、`*`、`_`、`~`（删除线）、`$`（行内公式）、`< >`（autolink/HTML）。
 *
 * 行为边界（对齐 VSCode）：
 *  - 只在「存在非空选区且输入正好替换选区」时生效，头尾插入成对符号并保持选区
 *    （锚点/头平移，保留选区方向）；
 *  - 仅以「开口符号」为触发键——输入闭符号不包裹（直接替换选区）；
 *  - 选区为纯空白时不包裹；输入引号且选区恰好只是一个引号时不包裹；
 *  - 跨行选区不包裹（见下方 canSurround 内注释）；
 *  - 无选区时不介入：不自动补全这些符号（VSCode Markdown 对它们也不自动闭合，
 *    比如 `*` 若自动补成 `**` 会破坏列表标记输入）；
 *  - 输入法组合期间不介入（`*`、`$` 等在中文输入法下不会误触发）。
 */
import { EditorSelection, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** 补充包裹对：键 = 触发键（开口符号），值 = 尾部符号 */
const SURROUND_PAIRS: Record<string, string> = {
  "`": "`",
  "*": "*",
  "_": "_",
  "~": "~",
  "$": "$",
  "<": ">",
};

const QUOTE_CHARS = new Set(["'", "\"", "`"]);

function isQuote(ch: string): boolean {
  return QUOTE_CHARS.has(ch);
}

function canSurround(
  view: EditorView,
  from: number,
  to: number,
  insert: string
): { sel: { from: number; to: number; anchor: number; head: number }; close: string } | null {
  // IME 组合期间不处理（组合文本不是单键输入）
  if (view.composing || view.compositionStarted) return null;
  if (view.state.readOnly || !view.state.facet(EditorView.editable)) return null;
  // 只处理单字符输入（多字符来自粘贴/程序插入，另有通道）
  if (insert.length !== 1) return null;
  const close = SURROUND_PAIRS[insert];
  if (!close) return null;

  const sel = view.state.selection.main;
  // 必须正好替换整个选区，且选区非空
  if (sel.empty || from !== sel.from || to !== sel.to) return null;
  // 跨行选区不包裹：
  //  - 行内语义符号（`` ` ``、`$`、`~`、`< >`、引号）跨行包裹在 CommonMark/GFM 下
  //    要么不渲染，要么语义完全失效；
  //  - 强调符号（`*`、`_`）跨行时行首触发键会被解析为列表标记，
  //    容易生成 `*a\nb*` 这类「列表项 + 未闭合斜体」的语法错误；
  //  - 跨段落（含空行）更无意义。
  // 用 lineAt 判断：to 恰好落在下一行行首（选区含换行符）也会命中，符合预期。
  if (view.state.doc.lineAt(sel.from).number !== view.state.doc.lineAt(sel.to).number) {
    return null;
  }
  // 选区为纯空白时不包裹（VSCode 行为：包裹纯空白没有意义）
  if (/^[ \t]*$/.test(view.state.sliceDoc(sel.from, sel.to))) return null;
  // 引号叠引号：选区恰好只是一个引号字符时，不包裹
  if (isQuote(insert) && sel.to - sel.from === 1 && isQuote(view.state.sliceDoc(sel.from, sel.to))) {
    return null;
  }
  return { sel, close };
}

/** 注册补充的选区包裹输入处理器 */
export function surroundWithMarkdownPairs(): Extension {
  return EditorView.inputHandler.of((view, from, to, insert) => {
    const hit = canSurround(view, from, to, insert);
    if (!hit) return false;
    const { sel, close } = hit;
    view.dispatch({
      changes: [
        { from: sel.from, insert },
        { from: sel.to, insert: close },
      ],
      selection: EditorSelection.range(sel.anchor + insert.length, sel.head + insert.length),
      scrollIntoView: true,
      // 非 input.type/delete：不并入相邻打字组，独立成一个撤销单元
      // （对齐 VSCode 包裹前后各压撤销停止点）
      userEvent: "input.surround",
    });
    return true;
  });
}