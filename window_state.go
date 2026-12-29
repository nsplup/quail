package main

// 窗口状态记忆：主窗口尺寸持久化到 $XDG_STATE_HOME/[APP_NAME]/window.json。
//
// - 状态目录遵循 XDG 规范：$XDG_STATE_HOME/quail，未设置时回退
//   ~/.local/state/quail（XDG 默认值）；
// - 与 settings.json（用户偏好，存 os.UserConfigDir）刻意分离：窗口几何
//   属于会话状态，不进配置事实源，也不会触发 config:changed 广播；
// - 持久化防抖 300ms：WindowDidResize 高频触发，合并为最后一次写入；
// - WindowClosing 时同步落盘兜底，避免防抖窗口内退出丢失最终尺寸。

import (
        "encoding/json"
        "os"
        "path/filepath"
        "runtime"
        "sync"
        "time"
)

// windowStateFile 窗口状态文件名。
const windowStateFile = "window.json"

// WindowState 窗口几何快照。
type WindowState struct {
        Width  int `json:"width"`
        Height int `json:"height"`
}

// stateDir 会话状态目录：Windows 回退 %LOCALAPPDATA%/[APP_NAME]/state
// （XDG_STATE_HOME 是 POSIX 惯例，Windows 下写到 ~/.local/state 不合平台
// 习惯）；其余平台遵循 $XDG_STATE_HOME/[APP_NAME]，缺省 ~/.local/state/[APP_NAME]。
func stateDir() string {
        if runtime.GOOS == "windows" {
                if la := os.Getenv("LOCALAPPDATA"); la != "" {
                        return filepath.Join(la, appName, "state")
                }
                if base, err := os.UserConfigDir(); err == nil {
                        return filepath.Join(base, appName, "state")
                }
        }
        if root := os.Getenv("XDG_STATE_HOME"); root != "" {
                return filepath.Join(root, appName)
        }
        home, err := os.UserHomeDir()
        if err != nil {
                return appName // 极端环境（无 HOME）：退化为相对目录，不致崩溃
        }
        return filepath.Join(home, ".local", "state", appName)
}

// windowStateStore 窗口尺寸持久化（300ms 防抖写入）。
type windowStateStore struct {
        mu    sync.Mutex
        timer *time.Timer
}

func newWindowStateStore() *windowStateStore {
        return &windowStateStore{}
}

// Load 读取窗口状态；文件缺失/损坏/字段非法返回零值（调用方回退出厂默认）。
func (s *windowStateStore) Load() WindowState {
        raw, err := os.ReadFile(filepath.Join(stateDir(), windowStateFile))
        if err != nil {
                return WindowState{}
        }
        var st WindowState
        if json.Unmarshal(raw, &st) != nil {
                return WindowState{}
        }
        if st.Width <= 0 || st.Height <= 0 {
                return WindowState{}
        }
        return st
}

// Schedule 300ms 防抖后落盘：resize 连发期间反复重置定时器，静止 300ms
// 后只写一次最终尺寸。
func (s *windowStateStore) Schedule(st WindowState) {
        s.mu.Lock()
        defer s.mu.Unlock()
        if s.timer != nil {
                s.timer.Stop()
        }
        s.timer = time.AfterFunc(300*time.Millisecond, func() {
                s.Flush(st)
        })
}

// Flush 取消挂起的防抖并立即同步落盘（窗口关闭时调用）。落盘全程持锁：
// 防抖定时器回调与 WindowClosing 兜底可能并发到达，若写盘在锁外并发
// 执行，Windows 下对 window.json 的两个并发 rename 会因目标被占用而
// 瞬时失败（进而产生 .quail-tmp-* 残留），故这里将写盘纳入互斥区间串行化。
func (s *windowStateStore) Flush(st WindowState) {
        s.mu.Lock()
        defer s.mu.Unlock()
        if s.timer != nil {
                s.timer.Stop()
                s.timer = nil
        }
        dir := stateDir()
        if err := os.MkdirAll(dir, 0o755); err != nil {
                return
        }
        raw, err := json.MarshalIndent(st, "", "  ")
        if err != nil {
                return
        }
        _ = writeFileAtomic(filepath.Join(dir, windowStateFile), raw, 0o644)
}
