package main

// writeFileAtomic 原子写失败路径回归测试：rename 失败时必须回收
// .quail-tmp-* 临时文件（窗口尺寸持久化等高频落盘场景下，Windows 的
// MoveFileEx 会因目标被占用瞬时失败，不清理则残留反复积累）。
//
// 不依赖 Wails 环境，go test 可独立运行。

import (
	"os"
	"path/filepath"
	"testing"
)

// hasTempResidue 检查目录内是否存在 .quail-tmp-* 残留。
func hasTempResidue(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var residue []string
	for _, e := range entries {
		if len(e.Name()) >= len(".quail-tmp-") && e.Name()[:len(".quail-tmp-")] == ".quail-tmp-" {
			residue = append(residue, e.Name())
		}
	}
	return residue
}

// TestWriteFileAtomicRenameFailureCleansTemp rename 失败必须清理临时文件。
// 让 rename 必然失败的手段：目标是同名目录（文件无法 rename 成目录，
// Linux/Windows 下均报错），此时临时文件已创建完毕、卡在最后一步。
func TestWriteFileAtomicRenameFailureCleansTemp(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "blocked-target")
	if err := os.Mkdir(target, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := writeFileAtomic(target, []byte("payload"), 0o644); err == nil {
		t.Fatal("期望 rename 失败返回错误，实际写入成功")
	}
	if residue := hasTempResidue(t, dir); len(residue) > 0 {
		t.Fatalf("rename 失败后残留临时文件: %v", residue)
	}
}

// TestWriteFileAtomicSuccessNoResidue 正常写入路径：内容正确、无临时残留。
func TestWriteFileAtomicSuccessNoResidue(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "window.json")
	payload := []byte("{\"width\":1280,\"height\":800}")
	if err := writeFileAtomic(target, payload, 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(payload) {
		t.Fatalf("内容不一致: got %q want %q", got, payload)
	}
	if residue := hasTempResidue(t, dir); len(residue) > 0 {
		t.Fatalf("写入成功后残留临时文件: %v", residue)
	}
}
