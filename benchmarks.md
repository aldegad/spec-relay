# Spec Relay Requirement-Drift Benchmark (`n = 4` Core Scenarios + 3 Additional Live Checks)

This document records a reproducible live evaluation comparing the automated minimum manual multi-tab navigation floor against Spec Relay's production Jira Global Page UI and live external Atlassian Forge MCP tool (`v3.0.0` package, deployed as Forge production `2.1.0`) on `https://kumalab-dev.atlassian.net`.

All timings and verdicts below were measured directly against the live production deployment on **2026-12-09 (UTC)** with `$0` paid services and zero external LLM calls.

---

## 1. Test Environment and Live Fixtures

- **Atlassian Site:** `https://kumalab-dev.atlassian.net` (Cloud Developer Bundle: Jira Software + Confluence)
- **Production Forge App:** `Spec Relay` (`package.json` `v3.0.0`, Forge production `2.1.0`, `ari:cloud:ecosystem::app/3504d2d6-f7bb-4787-ab2c-5eed70fbf9bd`, `nodejs24.x`, eligible for the **Runs on Atlassian** program)
- **Jira Global Page:** `https://kumalab-dev.atlassian.net/jira/apps/3504d2d6-f7bb-4787-ab2c-5eed70fbf9bd/36307262-e3ac-4e52-80a3-54612d5ea9ee`
- **External Forge MCP Endpoint:** `https://mcp.atlassian.com/forge/3504d2d6-f7bb-4787-ab2c-5eed70fbf9bd` (OAuth 2.1 PKCE `S256`, RFC 7591 dynamic client registration, discovered tool `check-handoff`)
- **External MCP Client Skill Loaded:** `skills/spec-relay-review/SKILL.md` (MIT license, loaded directly by our standalone Node `v24.24.0` external MCP client)
- **Synthetic Live Fixtures on `kumalab-dev.atlassian.net`:**
  - `SHIP-1` -> `source: confluence:295129` (`Export Retention Approved Criteria (Synthetic)`): Confluence `v1` had `AC-17 | retention-days | 30`; `v2` changed `AC-17 | retention-days | 7` and added an info panel macro containing `AC-18 | export-format | csv`.
  - `SHIP-2` -> `source: confluence:98325` (`API Client Timeout Approved Criteria (Synthetic)`): Confluence `v1` had `AC-21 | timeout-ms | 3000` and `AC-22 | retry-count | 2`; `v2` added an editorial prose note only while leaving `AC-21` and `AC-22` unchanged.
  - `SHIP-3` -> `source: confluence:999999999`: references a nonexistent/inaccessible Confluence page ID (`404`).
  - `SHIP-4` -> `source: jira:SHIP-4` (`Retention window and request timeout duration units (Synthetic Jira-only)`): Jira description directly defines `AC-41 | retention-window | 7 days` and `AC-42 | request-timeout | 3 s` (no Confluence call).

---

## 2. Benchmark Scenarios (`n = 4` Core Scenarios + 3 Additional Live Checks)

| # | Scenario ID | Issue & Approved Source | PR Handoff Input | Expected Verdict | Failure Mode / Capability Tested |
|---|---|---|---|---|---|
| 1 | `ship1_changed` | `SHIP-1` -> `confluence:295129` (`v2`) | `rev 1`: `AC-17=30`, `AC-18=csv` | `Changed` | Silent requirement drift after implementation started (tests pass for 30 days, approved spec is 7 days) |
| 2 | `ship1_missing_evidence` | `SHIP-1` -> `confluence:295129` (`v2`) | `rev 2`: `AC-17=7` (omits `AC-18`) | `Missing evidence` | Criterion added inside a Confluence info panel macro omitted from PR handoff |
| 3 | `ship2_prose_only_bump` | `SHIP-2` -> `confluence:98325` (`v2`) | `rev 1`: `AC-21=3000`, `AC-22=2` | `Aligned (doc version updated)` | False-alarm trap: Confluence version incremented (`1 -> 2`), but only prose changed |
| 4 | `ship3_cannot_verify` | `SHIP-3` -> `confluence:999999999` | `rev 1`: `AC-31=90` | `Cannot verify` | Broken/inaccessible spec page; tool must refuse false `Aligned` and return recovery guidance |
| +1 | `ship1_aligned` *(re-check)* | `SHIP-1` -> `confluence:295129` (`v2`) | `rev 2`: `AC-17=7`, `AC-18=csv` | `Aligned` | Re-verification after author fixes `retention-days` (`30 -> 7`) and refreshes revision |
| +2 | `ship4_unit_equivalent_jira_only` | `SHIP-4` -> `jira:SHIP-4` | `AC-41=168 hours`, `AC-42=3000 ms` | `Aligned` | Deterministic duration unit normalization (`168 hours = 7 days`, `3000 ms = 3 s`) + Jira-only source |
| +3 | `ship4_vague_pr_author_message` | `SHIP-4` -> `jira:SHIP-4` | `AC-41=about a week`, `AC-42=3000 ms` | `Cannot verify` | Vague PR handoff value routes to **Human review** and directs recovery to the **PR author** |

---

## 3. Measurement Methodology and Timing Boundaries

Timing boundaries are disclosed explicitly because the baseline and tool phases measure different parts of a reviewer's workflow:

1. **Manual Multi-Tab Navigation Floor (Automated Lower Bound):**
   For each of the 4 core scenarios, an authenticated browser session on `kumalab-dev.atlassian.net` executed the minimum page loads required for manual cross-checking:
   - Open Jira `/browse/<ISSUE>` and wait for the `source: confluence:<id>` reference to render.
   - Open the linked Confluence page in a second tab and wait for the target acceptance criterion (or 404 page) to render.
   - For version-mismatch scenarios (`SHIP-1` drift and `SHIP-2` prose-only bump), open Confluence Version History diff (`version1=1&version2=2`).
   - **Boundary:** Counts browser page navigation and DOM render only. It excludes human reading, manual diff comparison, and drafting a review comment.
2. **Spec Relay Live Jira UI — Click-to-Verdict Timing:**
   Measured wall-clock milliseconds from clicking **Check handoff** on the live Jira Global Page until the rendered verdict Markdown appeared on screen (`2026-12-09T14:11Z–14:12Z`).
   - **Boundary:** Measures verification execution only. It excludes opening Jira/Spec Relay and preparing or pasting the handoff JSON.
3. **Spec Relay Live Jira UI — End-to-End Operator Timing:**
   To avoid an asymmetric comparison, we also measured full operator flows in dedicated non-recording runs starting from opening a fresh browser tab to `Apps -> Spec Relay`:
   - **Flow A (Paste existing PR handoff):** open Spec Relay tab -> click **Live Jira** -> enter `SHIP-1` and paste handoff JSON -> click **Check handoff** -> `Changed` verdict rendered.
   - **Flow B (Load starter from issue):** open Spec Relay tab -> click **Live Jira** -> enter `SHIP-1` -> click **Load starter from issue** -> replace starter placeholders -> click **Check handoff** -> `Aligned` verdict rendered.
4. **Spec Relay External Forge MCP (`check-handoff`) — `tools/call` Timing:**
   Measured wall-clock HTTP round-trip milliseconds for each JSON-RPC `tools/call` request executed by our real external Node `v24.24.0` MCP client (after loading `skills/spec-relay-review/SKILL.md`) against `https://mcp.atlassian.com/forge/3504d2d6-f7bb-4787-ab2c-5eed70fbf9bd` (`2026-12-09T14:01Z`).
   - **Boundary:** Measures per-call MCP JSON-RPC round-trip only. One-time session setup (`initialize`: `137.3 ms`, `tools/list`: `549.9 ms`) and OAuth 2.1 consent are reported separately.

---

## 4. Measured Results (`v3.0.0` / Forge Production `2.1.0`)

### Per-Scenario Click-to-Verdict / Tool-Call Latency and Verdict Accuracy

| Scenario | Manual Nav Floor (Lower Bound) | Spec Relay UI (Click-to-Verdict) | Spec Relay MCP (`tools/call`) | UI Verdict | MCP Verdict | UI = MCP Parity |
|---|---:|---:|---:|---|---|---|
| 1. `ship1_changed` (`SHIP-1`, 30 vs 7) | 8,478 ms (2 tabs, 3 loads) | 905 ms | 2,190.8 ms *(first/cold)* | `Changed` | `Changed` | Identical apart from read timestamp (absolute URLs) |
| 2. `ship1_missing_evidence` (`SHIP-1`, omit `AC-18`) | 6,029 ms (2 tabs, 2 loads) | 1,188 ms | 900.2 ms | `Missing evidence` | `Missing evidence` | Identical apart from read timestamp (absolute URLs) |
| 3. `ship2_prose_only_bump` (`SHIP-2`, prose v1->v2) | 8,092 ms (2 tabs, 3 loads) | 982 ms | 915.8 ms | `Aligned (doc version updated)` | `Aligned (doc version updated)` | Identical apart from read timestamp (absolute URLs) |
| 4. `ship3_cannot_verify` (`SHIP-3`, page 404) | 8,348 ms (2 tabs, 2 loads) | 895 ms | 897.8 ms | `Cannot verify` | `Cannot verify` | Identical (recovery guidance) |
| **Core 4-Scenario Median** | **8,220.0 ms** | **943.5 ms** | **908.0 ms** | **4 / 4 (100%)** | **4 / 4 (100%)** | **4 / 4 (100%)** |
| **Core 4-Scenario Mean** | **7,736.8 ms** | **992.5 ms** | **1,226.2 ms** | **4 / 4 (100%)** | **4 / 4 (100%)** | **4 / 4 (100%)** |
| +1. `ship1_aligned` (`SHIP-1`, 7 = 7, rev 2) | *(not timed)* | 1,057 ms | 919.2 ms | `Aligned` | `Aligned` | Identical apart from read timestamp (absolute URLs) |
| +2. `ship4_unit_equivalent_jira_only` (`168 hours = 7 days`, `3000 ms = 3 s`) | *(not timed)* | 895 ms | 1,019.9 ms | `Aligned` | `Aligned` | Verdict & rows identical; UI absolute URL vs MCP `/browse/SHIP-4` |
| +3. `ship4_vague_pr_author_message` (`about a week`) | *(not timed)* | 802 ms | 659.8 ms | `Cannot verify` | `Cannot verify` | Verdict, Human review & PR-author message identical; link origin note above |

### Honest End-to-End Operator Timings (Fresh Tab Open -> Verdict Rendered)

| End-to-End Operator Flow | Open App Tab | Navigate / Load Starter / Edit Input | Click-to-Verdict | Total End-to-End |
|---|---:|---:|---:|---:|
| Flow A: Paste existing `SHIP-1` handoff -> `Changed` *(first/cold UI check)* | 1,707 ms | 2,815 ms | 2,435 ms | **6,958 ms (6.96 s)** |
| Flow B: `Load starter from issue` (`SHIP-1`) -> replace placeholders -> `Aligned` *(warm)* | 1,296 ms | 2,323 ms *(1,122 ms starter + 1,201 ms edits)* | 911 ms | **4,530 ms (4.53 s)** |

### Exact Breakdown of All 7 Live MCP `tools/call` Latencies

- **First / cold invocation (`ship1_changed`):** `2,190.8 ms`
- **All 6 non-first invocations (exact, uncollapsed):** `919.2 ms` (`ship1_aligned`), `900.2 ms` (`ship1_missing_evidence`), `915.8 ms` (`ship2_prose_only_bump`), `897.8 ms` (`ship3_cannot_verify`), `1,019.9 ms` (`ship4_unit_equivalent_jira_only`), `659.8 ms` (`ship4_vague_pr_author_message`) — **min `659.8 ms`, median `908.0 ms`, max `1,019.9 ms`**.
- **One-time MCP session setup:** `initialize` = `137.3 ms`; `tools/list` = `549.9 ms` (discovers 1 tool: `check-handoff`).

### Manual Breakdown by Navigation Step (Lower Bound)

| Scenario | Open Jira Issue | Open Confluence Page | Open Version Diff | Total Nav Floor |
|---|---:|---:|---:|---:|
| `ship1_changed` | 3,090 ms | 3,287 ms | 2,101 ms | **8,478 ms** |
| `ship1_missing_evidence` | 3,185 ms | 2,844 ms | — | **6,029 ms** |
| `ship2_prose_only_bump` | 3,126 ms | 2,869 ms | 2,097 ms | **8,092 ms** |
| `ship3_cannot_verify` | 3,190 ms | 5,158 ms *(404)* | — | **8,348 ms** |

### Additional Verified Measurements

- **Standalone `Try an example` (`SHIP-42`, no Jira/Confluence API calls):** `538 ms` (`30 -> Changed`), `523 ms` (`7 -> Aligned (doc version updated)`).
- **`Load starter from issue` placeholder guard (`SHIP-1`):** `Load starter from issue` fetched live Confluence `v2` criteria in `1,079–1,122 ms`; clicking **Check handoff** without replacing the placeholders (`pr`, `commit`, `path/to/file.ts:1`) returned `Cannot verify` (`Replace the starter placeholders with the pull request evidence: PR URL, commit, AC-17 location, AC-18 location.`).
- **Automated Regression Suite (`node --test`, Node `v24.24.0`):** `70 / 70` tests PASS in `879 ms`, covering ADF and Confluence storage parsers, deterministic duration unit normalization, starter drafting and placeholder guard, absolute `siteUrl` resolution, PR-author vs specification-owner recovery routing, input bounds (`8 KiB` / `50` criteria), and `401`/`403`/`404` consent/permission recovery.
- **Standalone Jira-Only Second-Site External Sharing Verification (`kumalab-jira-check.atlassian.net`, Jira only, no Confluence):** Installed Forge production `2.1.0` directly via the production External Sharing link (installation ID `e3c4becf-744a-4f98-8340-e39dffa78a66`, product chooser accepted Jira alone with Confluence unchecked; permissions screen showed only `read:jira-work` and `read:page:confluence`). Verified on the empty site (0 issues): `Try an example` returned `Changed` (`2,514 ms` cold) and `Aligned (doc version updated)` at `7` (`568 ms`). After creating one synthetic Jira-only issue (`KAN-1`, `AC-17 | retention-days | 7` and `AC-18 | export-format | csv`), **Load starter from issue** loaded `source: jira:KAN-1` (`3,038 ms`), and Live Jira **Check handoff** returned `Changed` (`1,328 ms`, stale `AC-17 = 30`) and `Aligned` (`923 ms`, fixed `AC-17 = 7`) with absolute `https://kumalab-jira-check.atlassian.net/browse/KAN-1` links and zero Confluence calls.

---

## 5. Key Findings

1. **Click-to-verdict vs end-to-end operator speed:** Comparing verification execution alone against the manual multi-tab navigation floor (`8.22 s` median, excluding human reading/diffing), Spec Relay UI ran **8.71x faster** at median (`0.94 s`) and external MCP ran **9.05x faster** at median (`0.91 s`). Even including fresh tab open, navigation, and input entry (`4.53 s` via **Load starter from issue** warm, `6.96 s` via paste on first cold check), total operator time remained below the `8.22 s` manual multi-tab navigation floor alone.
2. **Deterministic detection across tricky document structures and duration units:** Both UI and MCP caught `AC-18` inside a Confluence info panel macro (`Missing evidence`), separated `SHIP-2`'s prose-only Confluence version bump (`Aligned (doc version updated)`) from actual drift (`SHIP-1` `Changed`), refused false alignment on a `404` page (`SHIP-3` `Cannot verify`), and normalized duration units (`168 hours = 7 days` and `3000 ms = 3 s` -> `Aligned`) on `SHIP-4`.
3. **UI and MCP parity with honest link-origin disclosure:** Across all 5 Confluence-backed and 404 scenarios, Jira UI and external MCP produced Markdown handoffs **identical apart from the `Read at:` timestamp**, including absolute `https://kumalab-dev.atlassian.net/...` URLs. On Jira-only `SHIP-4`, verdicts, rows, unit normalization, and recovery guidance were identical; Jira UI emitted an absolute `https://kumalab-dev.atlassian.net/browse/SHIP-4` link from `view.getContext().siteUrl`, whereas external MCP fell back to site-relative `/browse/SHIP-4` because Forge's MCP action context omits `siteUrl` and Jira-only checks do not query Confluence.

---

## 6. Methodological Limitations (Disclosed Explicitly)

- **Only `AC-`-prefixed lines are examined:** Spec Relay's parser inspects only lines beginning with an `AC-` prefix (`AC-N | field-name | value`). Free-form narrative requirements without an `AC-` prefix are ignored and will not prevent an `Aligned` verdict. Only `AC-`-prefixed lines that have malformed fields, vague values, unsupported inline nodes, or sit inside code blocks or unsupported macros are routed to `Cannot verify` / **Human review**.
- **Asymmetric timing boundaries between click-to-verdict and manual navigation:** Click-to-verdict UI times (`0.94 s` median) and MCP `tools/call` times (`0.91 s` median) exclude opening the app, preparing the handoff, and pasting it, whereas the manual baseline (`8.22 s` median) counts browser page loads and excludes human reading, manual diff comparison, and comment drafting. End-to-end operator timings (`4.53 s`–`6.96 s`) are reported alongside click-to-verdict timings so both views are transparent.
- **Small synthetic sample (`n = 4` core + 3 additional checks on primary site + Jira-only second-site install check):** Core benchmark fixtures were authored on `kumalab-dev.atlassian.net` with 1–2 structured criteria per page; standalone External Sharing installation and live Jira-only checks (`KAN-1`) were verified on a separate Jira-only site (`kumalab-jira-check.atlassian.net`, no Confluence) under the same admin account. They are not a statistical sample of enterprise backlogs, and no human cohort error-rate study or multi-user non-admin live consent run on a separate third-party account was conducted (`401`/`403` consent/permission recovery paths are covered by automated tests).
- **Author-supplied PR boundary:** Spec Relay verifies alignment between the PR handoff JSON and the latest approved Jira/Confluence criteria. It does not inspect repository source code or CI logs.
- **Single-run network variance:** Each live measurement reflects a single network run from macOS to Atlassian Cloud on `2026-12-09`; cold Forge invocations (`2,190.8 ms` MCP, `2,435 ms` UI) are noticeably slower than warm invocations (`659.8 ms`–`1,019.9 ms` MCP, `802 ms`–`1,188 ms` UI).
