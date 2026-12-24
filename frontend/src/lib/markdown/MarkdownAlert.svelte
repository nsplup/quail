<script module lang="ts">
  /** 模块级实例计数器：contentId 唯一性的兜底（嵌套/兄弟标题相同也不撞 id） */
  let nextAlertUid = 0;
</script>

<script lang="ts">
  /**
   * Alerts（GitHub / Obsidian callout）组件：md-alert 数据层标记的渲染分派
   * （MarkdownNode 对 md-alert 的分派产物）。
   *
   * 数据层约定（alerts.ts transformer + markdown-core.ts blockquote handler）：
   * - data-alert-type：类型（GitHub 五类 + SUCCESS / QUESTION / FAILURE），
   *   决定图标与色板（themes.css .md-alert-<type>）；
   * - data-alert-fold：none = 不可折叠；open / closed = 可折叠的初始状态
   *   （`> [!note]+` / `> [!note]-`）；
   * - data-alert-title：1 = 首个子节点是标题段（`> [!note] 自定义标题`，
   *   行内格式保留渲染）；0 = 无自定义标题 → 显示内置类型标签
   *   （经 i18n：中/英两套词条 `alert.<type>`），正文为全部子节点。
   *
   * 【折叠状态记忆（公共模块 foldState.ts，与 Accordion 共用）】
   * - 挂载时优先读公共记忆（按内容指纹键），无记录再回落源码初始值
   *   （`+` 展开 / `-` 收起）——预览虚拟滚动卸载重挂载后，用户上次的折叠
   *   选择不再丢失（此前仅存本地 $state，重挂载即重置）；
   * - 指纹 = 类型 + 标题文本（无自定义标题时以正文文本兜底，空白归一哈希）：
   *   块下标随增量解析漂移不能用位置键；正文编辑不改标题 → 折叠状态保留；
   * - 嵌套时经 composeFoldKey 组合父 key（提示块在面板内 / 面板在提示块内
   *   均独立记录），父 key 由 MarkdownNode 的 accordionParentKey 传入，
   *   本组件再把自己的 key 向下传递给子树中的 details；
   * - 用户点击后写入记忆；折叠标记本身不写回源码（视图状态，不属于文档）。
   *
   * 正文恒渲染（含折叠态，仅 CSS 隐藏）：预览查找的展平文本与装饰器
   * （previewSearch.ts）按 HAST 计算，DOM 不渲染会让命中区间无处落点；
   * 与 Accordion 的 display 切换同一口径。
   */
  import type { Element, ElementContent } from "hast";
  import { untrack } from "svelte";
  import MarkdownNode from "./MarkdownNode.svelte";
  import Icon from "../../components/Icon.svelte";
  import { readDataAttr } from "./hast-attrs";
  import { t } from "../i18n.svelte";
  import {
    getFoldState,
    setFoldState,
    foldKeyOf,
    composeFoldKey,
    resolveFoldState,
  } from "../foldState";

  type Kind =
    | "note"
    | "tip"
    | "important"
    | "warning"
    | "caution"
    | "success"
    | "question"
    | "failure";

  let {
    node,
    blockIndex = null,
    accordionParentKey = null,
  }: {
    node: Element;
    blockIndex?: number | null;
    /** 父折叠容器的 key（嵌套在 <details> 内时由 MarkdownNode 传入） */
    accordionParentKey?: string | null;
  } = $props();

  const kind = $derived(
    readDataAttr(node.properties, "data-alert-type") ?? "note",
  ) as Kind;
  const fold = $derived(readDataAttr(node.properties, "data-alert-fold") ?? "none");
  const foldable = $derived(fold === "open" || fold === "closed");
  /** 源码初始展开态：`+` 与无符号 = 展开，`-` = 收起 */
  const openFromSource = $derived(fold !== "closed");

  /** 首个子节点是否标题段（transformer 保证：带标题时标题段恒为首子节点） */
  const titleP = $derived(
    readDataAttr(node.properties, "data-alert-title") === "1" &&
      node.children[0]?.type === "element" &&
      (node.children[0] as Element).tagName === "p"
      ? (node.children[0] as Element)
      : null,
  );
  const titleChildren = $derived(titleP?.children ?? []);
  const bodyChildren = $derived(titleP ? node.children.slice(1) : node.children);

  /** 提取 HAST 子树的纯文本（inline 标记展平；指纹与文本统计用） */
  function textOf(n: ElementContent | Element): string {
    if (n.type === "text") return n.value;
    if (n.type === "element") return n.children.map(textOf).join("");
    return "";
  }

  /** 内容指纹键：标题文本优先，无标题时以正文文本兜底（空白归一哈希） */
  const key = $derived(
    composeFoldKey(
      accordionParentKey,
      foldKeyOf(
        `${kind}|${titleP ? textOf(titleP) : bodyChildren.map(textOf).join("")}`,
      ),
    ),
  );

  /* 折叠状态：首帧即最终值（无「先展开后收起」闪变）；指纹变化走迁移判定
     （标题被改写但提示块身份未变时沿用旧记录），同指纹 HAST 回流时仅
     在无记忆的情况下跟随源码初始值 */
  let open = $state(untrack(() => resolveFoldState(key, null, openFromSource)));
  let initedKey = untrack(() => key);

  $effect(() => {
    if (initedKey !== key) {
      const prevKey = initedKey;
      initedKey = key;
      open = resolveFoldState(key, prevKey, openFromSource);
      return;
    }
    if (getFoldState(key) === undefined) open = openFromSource;
  });

  /** 切换折叠：本地翻转即时反馈，同时上报公共记忆（重挂载恢复） */
  function toggle(): void {
    open = !open;
    setFoldState(key, open);
  }

  const classes = $derived(
    `md-alert md-alert-${kind}` +
      (foldable ? " md-alert-foldable" : "") +
      (open ? "" : " md-alert-closed"),
  );

  /** 正文容器 id（aria-controls 关联）：实例级自增，嵌套 / 兄弟不撞 id */
  const contentId = `md-alert-${++nextAlertUid}`;
</script>

<div class={classes} data-alert-type={kind}>
  {#snippet titleContent()}
    <span class="md-alert-icon"><Icon name={`alert-${kind}`} size={16} /></span>
    {#if titleP}
      <!-- 自定义标题：标题段行内内容（链接 / 强调等格式保留） -->
      {#each titleChildren as child, i (`at-${i}`)}<MarkdownNode
          node={child}
          {blockIndex}
          accordionParentKey={key}
        />{/each}
    {:else}
      <!-- 内置类型标签经 i18n 本地化（自定义标题不经此分支） -->
      <span class="md-alert-label">{$t(`alert.${kind}`)}</span>
    {/if}
  {/snippet}
  {#if foldable}
    <button
      type="button"
      class="md-alert-title"
      aria-expanded={open}
      aria-controls={contentId}
      onclick={toggle}
    >
      {@render titleContent()}
      <!-- 折叠箭头：标题行最右（margin-left: auto），尺寸与 Accordion 的
           chevron 一致（1em，见 themes.css） -->
      <svg
        class="md-alert-chevron"
        viewBox="0 0 12 12"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M4.5 2.5 8 6l-3.5 3.5"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
  {:else}
    <div class="md-alert-title">{@render titleContent()}</div>
  {/if}
  {#if bodyChildren.length}
    <div class="md-alert-body" id={contentId}>
      {#each bodyChildren as child, i (`ab-${i}`)}<MarkdownNode
          node={child}
          {blockIndex}
          accordionParentKey={key}
        />{/each}
    </div>
  {/if}
</div>
