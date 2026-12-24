<script lang="ts">
  /**
   * 预览段渲染器：VirtualList 的单个虚拟项（一个 HAST 段）。
   *
   * - 段容器按索引复用：worker 增量只重发被替换区间，未变段对象引用不变 →
   *   MarkdownNode 递归组件按 props 引用相等跳过子树——文本变化只更新
   *   文本节点，md-image 组件实例不重建、图片不重新请求；
   * - 滚动离开视口的段被虚拟化卸载、滚回时重新挂载：Svelte 组件状态
   *   重建，但节点引用复用使重建仅限当前段子树（overscan 进一步摊薄频率）。
   */
  import type { HastSegment } from "./markdown-core";
  import { segmentIsInvisible } from "./blocks";
  import MarkdownNode from "./MarkdownNode.svelte";
  import {
    previewSearchState$ as previewSearchState,
    decorateSegmentNodes,
  } from "../preview/previewSearch";

  let { seg, index }: { seg: HastSegment; index: number } = $props();

  /**
   * 查找高亮装饰（previewSearch.ts）：查找面板打开且预览区有匹配时，
   * 把命中区间在 HAST 子树内切分成 mark 包裹节点后渲染（不依赖当前项
   * 来源，来源只决定 current 高亮位置）；面板关闭 / 无匹配 / 正则被
   * 安全校验拦截时原样返回（引用不变 → MarkdownNode 跳过子树更新）。
   */
  const renderNodes = $derived(decorateSegmentNodes(seg, index, $previewSearchState));

  /** 段内只有注释节点（用户 HTML 注释 / doctype）：渲染层不渲染 comment，
   *  但 .md-item 容器仍有 padding-bottom → 表现为「注释占一行空白行」。
   *  这类段打 .md-item-empty（零高度 + 去 padding，见 themes.css）——保留
   *  DOM 节点与 data-index（滚动定位 / 虚拟项测量依赖它），段列表与块的
   *  一一对应不变量不受影响。判定与 PreviewPane 的虚拟列表估高共用
   *  segmentIsInvisible（blocks.ts）：未挂载段也按 0 估高，不留估高空隙。 */
  const invisible = $derived(segmentIsInvisible(seg.nodes));
</script>

<!-- index===0 首块顶间距：虚拟化后 .md-item 不再是滚动容器的直接子元素，
     原 `.preview-scroll > .md-item:first-child` 选择器失效，改为类标记
     （规则见 themes.css） -->
<div
  class="md-item"
  class:md-first={index === 0}
  class:md-item-empty={invisible}
  data-btype={seg.type}
  data-index={index}
>
  <article class="md-block">
    {#each renderNodes as node}
      <!-- index 即块下标（segments 与 blocks 一一对应），透传给可编辑表格
           等需要源码定位的组件 -->
      <MarkdownNode {node} blockIndex={index} />
    {/each}
  </article>
</div>
