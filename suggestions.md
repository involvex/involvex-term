# Involvex-Term Feature Suggestions

Living backlog (refreshed for **v0.11 / post-Store**). Struck items shipped;
keep IDs stable. Grouped release view lives in [`ROADMAP.md`](ROADMAP.md).

## Shipped (do not re-open)

| ID       | Notes                                                         |
| -------- | ------------------------------------------------------------- |
| FEAT-001 | Footer Git fetch / pull / push / stash / stash pop (v0.9.3)   |
| FEAT-002 | Multi-pane search within a tab                                |
| FEAT-003 | Cross-tab pane drag-and-drop                                  |
| FEAT-004 | Lazy pane hydration (xterm/ConPTY on first focus)             |
| FEAT-006 | Import/export profiles independently of full settings (v0.10) |
| FEAT-008 | Recent commands in palette (OSC 633 + app-written; no Ctrl+R) |
| FEAT-009 | Per-profile environment variables (Settings → Shell profiles) |
| FEAT-010 | Read-only Changes list in Git footer (name-status; v0.9.3)    |
| FEAT-011 | Git watcher refresh debounce (250ms in main)                  |
| FEAT-012 | Pane split ratios persisted in session restore                |
| FEAT-014 | Cursor style (block / underline / bar) in Terminal settings   |
| FEAT-015 | Clipboard history ring (Ctrl+Shift+V; persist opt-in; v0.10)  |
| FEAT-024 | Recent directories in new-tab menu + palette (v0.10)          |
| FEAT-025 | Sys stats loop skips when footer sys hidden / window hidden   |
| FEAT-021 | High-contrast theme preset + forced-colors chrome             |
| FEAT-028 | Read-only Changes row diff preview modal (`git:diff`)         |
| FEAT-029 | Changes row Reveal in Explorer + Copy relative path           |

## High Priority (v0.12 candidates)

| ID       | Category      | Description                                                             | Impact | Effort | Why now / seam                                   |
| -------- | ------------- | ----------------------------------------------------------------------- | ------ | ------ | ------------------------------------------------ |
| FEAT-005 | Security      | ~~Plugin trust gate~~ (shipped)                                         | Medium | Low    | Allowlist + Settings confirm/status              |
| FEAT-026 | Plugins       | ~~Complete plugin API: git snapshot + prompt hook; sync SDK~~ (shipped) | Medium | Low    | `api.git.get` + `api.pty.onPrompt`; SDK 0.1.1    |
| FEAT-027 | Accessibility | ~~Focus-trap tests + modal audit~~ (shipped)                            | Medium | Low    | Unit coverage + ProcessManager trap/`aria-modal` |

## Medium Priority (v0.12–v0.13)

| ID       | Category      | Description                                                                 | Impact | Effort | Why now / seam                                       |
| -------- | ------------- | --------------------------------------------------------------------------- | ------ | ------ | ---------------------------------------------------- |
| FEAT-007 | Accessibility | ~~Opt-in spoken readout for background-pane completion~~ (shipped)          | Medium | Low    | `terminal.completionSpeech` + Web Speech API         |
| FEAT-017 | Configuration | ~~Custom notification sound file for background-pane completion~~ (shipped) | Low    | Low    | `terminal.completionSound` + HTMLAudioElement        |
| FEAT-019 | Performance   | ~~Cache git remote URLs per repo root with TTL/invalidation~~ (shipped)     | Low    | Low    | `remoteUrlCache` in `gitEngine.ts`                   |
| FEAT-022 | Configuration | ~~Per-project auto-start profile~~ (shipped)                                | Medium | Medium | `terminal.projectProfiles` + spawn resolver          |
| FEAT-028 | Git workflow  | ~~Read-only inline diff preview modal from Changes row~~ (shipped)          | Medium | Medium | `git:diff` + DiffPreviewModal; size/line caps        |
| FEAT-029 | Git workflow  | ~~Changes row actions: Reveal / Copy path~~ (shipped)                       | Low    | Low    | Row + modal actions via existing shell/clipboard IPC |
| FEAT-016 | Git workflow  | ~~Recent commits list in Git footer (last 5, read-only)~~ **shipped**       | Low    | Medium | Footer menu + `git:commits` IPC; full graph deferred |

## Low Priority (v0.14 / later)

| ID       | Category      | Description                                                                         | Impact | Effort | Why now / seam                                                  |
| -------- | ------------- | ----------------------------------------------------------------------------------- | ------ | ------ | --------------------------------------------------------------- |
| FEAT-018 | Productivity  | ~~Bundled snippet templates~~ (shipped)                                             | Low    | Low    | Palette “Add snippet: …” + `snippetTemplates.ts`                |
| FEAT-020 | UX            | Animated quake dropdown open/close (respect reduced-motion)                         | Low    | Medium | `electron/quake.ts` owns bounds; additive                       |
| FEAT-030 | Productivity  | Named session layouts (save/restore tabs+panes+ratios by name)                      | Medium | Medium | `session.json` already serializes layout                        |
| FEAT-031 | Configuration | Opt-in sync of recent dirs/commands in Gist portable subset (clipboard stays local) | Low    | Medium | `settingsSync.ts` portable subset + `shellMemory.ts` separation |

## Hardening / follow-ups

| ID       | Category     | Description                                                                   | Impact | Effort | Gate / note                                                      |
| -------- | ------------ | ----------------------------------------------------------------------------- | ------ | ------ | ---------------------------------------------------------------- |
| FEAT-032 | Quality      | ~~Raise coverage for `src/lib/panes.ts`; pane regression tests~~ (shipped)    | Medium | Low    | panes.test.ts; swapPanes single-walk fix; focusTrap via FEAT-027 |
| FEAT-033 | CI           | ~~Windows CI job for `bun run build:electron`~~ (shipped)                     | Medium | Low    | `windows-electron-build` CI job                                  |
| FOLLOW-1 | Distribution | Authenticode-sign sparse Explorer MSIX for zero-friction Win11 top-level menu | Medium | Medium | **Blocked on certificate**                                       |
| FOLLOW-2 | Git workflow | Full inline diff viewer polish beyond FEAT-028 (hunks/syntax highlight)       | Low    | High   | Defer until FEAT-028 ships                                       |

## Deferred / high-risk (design first)

| ID       | Category | Description                                                    | Impact | Effort | Why deferred                              |
| -------- | -------- | -------------------------------------------------------------- | ------ | ------ | ----------------------------------------- |
| FEAT-013 | Security | Sandbox plugin filesystem access (restrict to plugin dir only) | Medium | Medium | Security-sensitive; do after FEAT-005     |
| FEAT-023 | Security | Plugin sandboxing via Node.js vm/worker isolation              | Low    | High   | Needs threat model; do after FEAT-005/026 |

## Explicitly out of scope

- In-app git commit/stage UI (use the shell)
- Built-in SSH session manager (use `ssh` in the shell)
- Broadcast input to all panes
- Built-in AI chat that duplicates OpenCode
- Signed / notarized macOS builds until Apple certs exist

## Analysis Notes

### Codebase Strengths

- Clean separation: renderer (`src/`), main process (`electron/`), shared types
- Flat pane rendering with stable keys avoids remounting (`src/components/PaneLayout.tsx`)
- Backward-compatible zod schemas with per-field repair (`electron/settingsStore.ts`)
- Plugin system with isolated loading and error reporting (`electron/pluginManager.ts`)
- Comprehensive OSC 7 / 9;9 / 633 cwd+command tracking with chunk reassembly (`electron/cwdTracker.ts`)
- Git engine with TTL caches and read-only action surface (`electron/gitEngine.ts`)
- Windows Terminal-style copy/paste semantics (Ctrl+C copies only with selection)

### Remaining gaps / risks

- Plugin security is trust-based allowlist (FEAT-005 shipped); no signature/sandbox yet (FEAT-013/023)
- ~~`PluginGitSnapshot` not on plugin API~~ (FEAT-026 shipped)
- ~~`focusTrap.ts` has no unit tests~~ (FEAT-027 shipped); ~~FEAT-032 panes coverage~~ (shipped)
- ~~`getRemoteUrl()` uncached~~ (FEAT-019 shipped)
- FEAT-016 full graph is high effort; scoped recent-commits list is the realistic slice
- Win11 modern Explorer menu still needs Authenticode for zero-friction install (FOLLOW-1, cert-blocked)
