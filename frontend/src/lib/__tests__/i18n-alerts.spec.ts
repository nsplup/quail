/**
 * Alert 内置类型标题的 i18n 词条测试：
 * - 八类类型在中 / 英词典均有非空词条（渲染层 MarkdownAlert 用 $t(`alert.${kind}`)）；
 * - 中英词典的 alert 键集合一致（无缺失 / 多余，避免回退链掩盖漏译）。
 */
import { describe, expect, it } from "vitest";
import { zhMessages, enMessages } from "../i18n-messages";

const KINDS = [
  "note",
  "tip",
  "important",
  "warning",
  "caution",
  "success",
  "question",
  "failure",
] as const;

describe("alert 标题 i18n", () => {
  it.each(KINDS)("%s 在中英词典均有非空词条", (kind) => {
    for (const dict of [zhMessages.alert, enMessages.alert]) {
      const v = dict[kind];
      expect(typeof v).toBe("string");
      expect(v.length).toBeGreaterThan(0);
    }
  });

  it("中英词典的 alert 键集合一致", () => {
    expect(Object.keys(zhMessages.alert).sort()).toEqual(
      Object.keys(enMessages.alert).sort(),
    );
    expect(new Set(Object.keys(zhMessages.alert))).toEqual(new Set(KINDS));
  });
});
