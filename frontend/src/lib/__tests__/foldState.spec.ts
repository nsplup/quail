/**
 * 折叠状态记忆公共模块（foldState.ts）测试：Accordion 与 MarkdownAlert
 * 共用的行为契约。
 *
 * - 记录读写：set / get 往返、同值不写、clear 清空；
 * - 内容指纹：空白归一后同文本同键、不同文本不同键；
 * - 嵌套路径：父 key 组合（无父时原样返回）；
 * - 挂载判定：store 优先 > 旧指纹迁移（并写入新 key）> 源码兜底。
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearFoldStates,
  composeFoldKey,
  foldKeyOf,
  getFoldState,
  resolveFoldState,
  setFoldState,
} from "../foldState";

describe("foldState：记录读写", () => {
  beforeEach(() => clearFoldStates());

  it("set / get 往返", () => {
    expect(getFoldState("k")).toBeUndefined();
    setFoldState("k", true);
    expect(getFoldState("k")).toBe(true);
    setFoldState("k", false);
    expect(getFoldState("k")).toBe(false);
  });

  it("clear 清空全部记录", () => {
    setFoldState("a", true);
    setFoldState("b", false);
    clearFoldStates();
    expect(getFoldState("a")).toBeUndefined();
    expect(getFoldState("b")).toBeUndefined();
  });
});

describe("foldState：内容指纹与嵌套路径", () => {
  it("空白归一：空白差异的同内容文本同键", () => {
    expect(foldKeyOf("  标题   文本\n")).toBe(foldKeyOf("标题 文本"));
  });

  it("不同文本不同键", () => {
    expect(foldKeyOf("标题 A")).not.toBe(foldKeyOf("标题 B"));
  });

  it("父 key 组合：无父时原样返回", () => {
    const base = foldKeyOf("x");
    expect(composeFoldKey(null, base)).toBe(base);
    expect(composeFoldKey(undefined, base)).toBe(base);
    expect(composeFoldKey("parent", base)).toBe(`parent/${base}`);
  });
});

describe("foldState：挂载判定", () => {
  beforeEach(() => clearFoldStates());

  it("store 有记录时优先于源码兜底值", () => {
    setFoldState("k", true);
    expect(resolveFoldState("k", null, false)).toBe(true);
  });

  it("无记录时回落源码兜底值", () => {
    expect(resolveFoldState("k", null, true)).toBe(true);
    expect(resolveFoldState("k", null, false)).toBe(false);
  });

  it("旧指纹有记录 → 迁移到新 key 并沿用", () => {
    setFoldState("old", false);
    expect(resolveFoldState("new", "old", true)).toBe(false);
    // 迁移写入新 key（重挂载 / 下次回流直接命中）
    expect(getFoldState("new")).toBe(false);
  });

  it("新 key 已有记录时不被旧指纹覆盖", () => {
    setFoldState("old", false);
    setFoldState("new", true);
    expect(resolveFoldState("new", "old", false)).toBe(true);
  });
});
