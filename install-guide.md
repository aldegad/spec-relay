# Spec Relay Installation and Judge Testing Guide

Spec Relay (`v3.0.0` package, Forge production `2.1.0`, `nodejs24.x`, eligible for the **Runs on Atlassian** program) checks whether a pull request handoff still matches the latest approved acceptance criteria for a Jira issue. Both the Jira Global Page UI and the external Atlassian Forge MCP tool execute the same deterministic comparison function (`reviewHandoff`) using `api.asUser()` with read-only permissions.

- **App ID:** `ari:cloud:ecosystem::app/3504d2d6-f7bb-4787-ab2c-5eed70fbf9bd`
- **Package / Production Forge Version:** `3.0.0` ([package.json](https://github.com/aldegad/spec-relay/blob/v3.0.1/app/package.json)) / `2.1.0` (Forge `production`, auto-incremented minor version)
- **Permissions (read-only, user-delegated):** `read:jira-work`, `read:page:confluence` (both scopes are always requested in the manifest consent screen; connecting the Confluence product itself is optional via `confluence.required: false`)
- **Personal Data Storage:** None (`Stores personal data: No`, zero external databases, zero external LLM or API calls)
- **Atlassian Forge MCP Endpoint:** `https://mcp.atlassian.com/forge/3504d2d6-f7bb-4787-ab2c-5eed70fbf9bd`
- **Discovered MCP Tool Name:** `check-handoff`
- **Demo:** [Watch Codex check the SHIP-1 handoff](https://youtu.be/3UwncffHC9A).
- **External Agent Skill (MIT License):** [skills/spec-relay-review/SKILL.md](https://github.com/aldegad/spec-relay/blob/v3.0.1/skills/spec-relay-review/SKILL.md)

---

## 1. Install Spec Relay on Your Atlassian Cloud Site

You need **Site Administrator** access on an Atlassian Cloud site (including any free Atlassian Cloud Developer site) to install an externally shared Forge app.

1. Open the production External Sharing installation link:

   [Install Spec Relay](https://developer.atlassian.com/console/install/3504d2d6-f7bb-4787-ab2c-5eed70fbf9bd?signature=AYABeL2rXc8WC2Ec%2BhZmc4gciWIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBTWGd9KVUAEaldDWI8ZHDPwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDES9WWnWhlnKzwgSmQIBEIA7ubj82IFYqSy5%2BuQyomtLQwUD6C6rMlioR1pzE7cVAofhxfx31HLKBxg1tgv4GwlD5RlLRtQMQJEUCAYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFwt%2FNpMiNmcNC1yIUQjwdrAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMbADibEsK9DuxbcZKAgEQgDvbPhJM1JrCiW3VnTzH8b%2F0Xw%2FfjZozZLGon1xX55IlsZy6FXwfjzpmdsNk3YercSwpJnh17FQo07zv5AAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEARweYxqnOaR3YcwbIt2UxqAAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxSiew3CR1WSgFX1AMCARCAOwhTSBjochybBICF1%2FwvYN87UdEiKcP7%2B%2Fxmn9p7u95uXSSMARo4upERW0r3omrK5Ya%2ByKYScc0LUDpeAgAAAAAMAAAQAAAAAAAAAAAAAAAAANOST7M5hBWIXFZME3d6Uer%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKUlWAY%2FtBG%2Ba8%2F6nTEPZHYTHwXpzOD8lf%2BaS5FFHOrjznIfOLl%2BjnnkXeU0HuzDyM%2B4mCmIK1%2By7Hv9Lzen0Bii%2FY%3D&product=jira&product=confluence)

2. Choose your target site and select products:
   - **Jira + Confluence setup (recommended and verified):** Install on both **Jira** (`required: true`) and **Confluence** (`required: false`) on the same site so Spec Relay can verify both Jira-description criteria and linked `source: confluence:<pageId>` specifications.
   - **Jira-only configuration (verified on a standalone Jira-only site):** [manifest.yml](https://github.com/aldegad/spec-relay/blob/v3.0.1/app/manifest.yml) declares Confluence as optional (`confluence.required: false`). Standalone External Sharing installation is verified live on a separate Jira-only Atlassian Cloud site (`kumalab-jira-check.atlassian.net`, no Confluence provisioned): the product chooser accepts Jira alone with Confluence unchecked, the permissions screen lists only the two read-only scopes (`View Jira issue data` / `read:jira-work` and `View pages` / `read:page:confluence`), `Try an example` runs on an empty site with zero issues (`Changed` -> `Aligned (doc version updated)`), and both **Load starter from issue** and **Live Jira -> Check handoff** (`source: jira:KAN-1`, `Changed` -> `Aligned`, absolute `https://kumalab-jira-check.atlassian.net/browse/KAN-1` links) succeed with zero Confluence calls.
3. Review the two read-only manifest scopes (`read:jira-work` and `read:page:confluence` — both are always requested at install time) and complete the installation.
4. In Jira, open **Apps -> Spec Relay** from the left sidebar (or top Apps menu) and grant user access if prompted.

---

## 2. 10-Second Smoke Test (No Issues or Confluence Pages Required)

No existing Jira issues or Confluence pages are required to verify the comparison engine immediately:

1. Open **Apps -> Spec Relay** in Jira.
2. Click **Try an example**.
   - The app runs a built-in synthetic scenario (`SHIP-42`, PR handoff cites `retention-days = 30` from revision `11`, approved spec is `retention-days = 7` at revision `12`).
   - Confirm the amber **Changed** verdict lozenge, the criteria table highlighting `AC-17` (`30` vs `7`) with an amber **Changed** row lozenge, and the **Reviewer handoff** Markdown box with **Copy handoff**.
3. Change **Retention in the PR handoff (days)** from `30` to `7` and click **Check example again**.
   - Confirm the verdict updates to the green **Aligned (doc version updated)** lozenge (`revision 11 -> 12`), showing the value now matches while noting the specification revision moved forward.

---

## 3. Live Jira and Confluence Testing

### Criteria Syntax Scope

Only lines beginning with an `AC-` prefix (`AC-N | field-name | value`) are parsed by Spec Relay. Free-form narrative requirements without an `AC-` prefix are ignored and will not block an `Aligned` verdict. When an `AC-`-prefixed line has broken fields, a vague non-machine value, unsupported inline nodes, or appears inside a code block or unsupported macro, Spec Relay routes it to `Cannot verify` / **Human review** instead of guessing.

### Drafting a Handoff with `Load starter from issue`

To avoid hand-writing PR handoff JSON from scratch:

1. Open **Live Jira**, enter a target Jira issue key (for example `SHIP-1`), and click **Load starter from issue**.
2. Spec Relay reads the issue (and its linked Confluence page, if any) as you without modifying Jira or Confluence, and fills the JSON editor with `issueKey`, `source`, current `revision`, every structured criterion with its current value, and explicit placeholders (`pr`, `commit`, `path/to/file.ts:1`).
3. Clicking **Check handoff** before replacing those placeholders returns **Cannot verify** (`Replace the starter placeholders with the pull request evidence...`) so unedited template data cannot pass as PR evidence.
4. Replace the placeholder PR URL, commit SHA, and file locations with real PR evidence (and adjust any value the PR actually implements), then click **Check handoff**.

### Option A: Jira-Only Live Issue (Including Duration Unit Normalization)

1. Create a Jira issue (for example `SHIP-4`) whose description contains structured criteria lines:
   ```text
   AC-41 | retention-window | 7 days
   AC-42 | request-timeout | 3 s
   ```
2. In Spec Relay -> **Live Jira**, enter `SHIP-4` and click **Load starter from issue** (which fills `source: "jira:SHIP-4"` and the issue's `fields.updated` ISO-8601 timestamp automatically).
3. Replace the placeholders with PR evidence and test deterministic duration unit normalization by setting `AC-41` to `"168 hours"` and `AC-42` to `"3000 ms"`:
   ```json
   {
     "issueKey": "SHIP-4",
     "source": "jira:SHIP-4",
     "revision": "<issue fields.updated timestamp>",
     "pr": "https://bitbucket.org/example/export-service/pull-requests/14",
     "commit": "6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192",
     "criteria": [
       { "id": "AC-41", "field": "retention-window", "value": "168 hours", "location": "src/export/retention.ts:12" },
       { "id": "AC-42", "field": "request-timeout", "value": "3000 ms", "location": "src/export/client.ts:24" }
     ]
   }
   ```
4. Click **Check handoff**. Confirm the green **Aligned** verdict, `168 hours (= 7 days)` and `3000 ms (= 3 s)` in the criteria table, and an absolute `https://<your-site>.atlassian.net/browse/SHIP-4` link in both the UI and copied Markdown.
   - Note: Bare numbers without units (such as `7` vs `7 days`) remain **Changed** because missing units are never guessed, and months/years are never converted.
5. Optional vague-value check: Change `AC-41` to `"about a week"` and click **Check handoff**. Confirm **Cannot verify**, a blue **Human review** row lozenge, and recovery guidance addressed specifically to the **PR author**.

### Option B: Jira Linked to a Confluence Specification Page

1. Create a Confluence page on the same site and note its numeric `<pageId>` from the URL (`/wiki/spaces/<SPACE>/pages/<pageId>/...`).
   - **Version 1:** Publish with `AC-17 | retention-days | 30`.
   - **Version 2:** Edit and publish with:
     - Paragraph: `AC-17 | retention-days | 7`
     - Info panel macro: `AC-18 | export-format | csv`
2. Create a Jira issue (for example `SHIP-1`) with description:
   ```text
   source: confluence:<pageId>
   ```
3. In Spec Relay -> **Live Jira**, test each verdict (each renders its own colored lozenge and table row lozenges, plus absolute `https://<your-site>.atlassian.net/...` links in the UI and copied Markdown):
   - **Drift detected (`Changed`, amber):** `revision: "1"`, `AC-17 = "30"`, `AC-18 = "csv"`. Flags `AC-17` as `Changed` (`30 -> 7`) and `AC-18` as `Aligned`.
   - **Fixed handoff (`Aligned`, green):** Change `revision` to `"2"` and `AC-17` to `"7"`. Returns `Aligned`.
   - **Missing macro criterion (`Missing evidence`, red):** Remove `AC-18` from `criteria`. Parses the Confluence info panel macro and flags `AC-18` as `Missing evidence`. Click **Copy handoff** to verify ready-to-paste Markdown with absolute issue and Confluence URLs.
   - **Prose-only revision bump (`Aligned (doc version updated)`, green):** Edit only explanatory prose on the Confluence page (bumping its version while leaving `AC-17` and `AC-18` unchanged), then submit the handoff with the prior revision. Returns `Aligned (doc version updated)`.
   - **Inaccessible or nonexistent page (`Cannot verify`, neutral):** Create an issue with `source: confluence:999999999` and check a matching handoff. Returns `Cannot verify` with explicit recovery guidance.

### Author-Supplied Boundary

Spec Relay treats the `pr`, `commit`, and criterion `location` fields strictly as **author-supplied** evidence and labels them accordingly in both the UI and MCP responses. It never fetches external repository URLs or claims to have audited source code. Reviewing implementation and tests against the verified criteria remains the human reviewer's decision.

---

## 4. Enable and Call the Atlassian Forge MCP Tool (Bonus Track)

Spec Relay declares a `rovo:mcp` module (`spec-relay-mcp`) exposing the `check-handoff` read-only `GET` action.

### Step 1: Enable External MCP Exposure in Atlassian Admin

Installing a Forge app does not automatically expose its MCP tools to external agents.

1. Open **Atlassian Administration** (`https://admin.atlassian.com`).
2. Go to **Apps -> Sites -> `<your-site>` -> Connected apps -> Spec Relay**.
3. Scroll to **TOOLS -> Expose tools to MCP-compatible apps** and enable it.
4. Make sure the reviewing user has opened Spec Relay in Jira at least once so `asUser()` consent is active on the site.

### Step 2: Connect an External MCP Client via OAuth 2.1

1. Configure your MCP client (Streamable HTTP transport, OAuth 2.1 PKCE `S256`) with Spec Relay's production Forge MCP URL:
   ```text
   https://mcp.atlassian.com/forge/3504d2d6-f7bb-4787-ab2c-5eed70fbf9bd
   ```
   MCP clients send requests by HTTP POST. A browser address-bar visit sends a GET and displays 404 (Not Found).
2. Read the supported OAuth scopes in the RFC 9728 resource metadata:
   ```text
   https://mcp.atlassian.com/.well-known/oauth-protected-resource/forge/3504d2d6-f7bb-4787-ab2c-5eed70fbf9bd
   ```
3. Configure your client to request the 16 advertised scopes that do not start with `write:`. Select your installed site in Atlassian’s consent screen and confirm it says **Read and Search**. Requesting just `read:jira-work` and `read:page:confluence` can fail after consent with `invalid_request`. Omitting the scope can add Write to the prompt. These are gateway permissions. Spec Relay’s Forge manifest declares those two read scopes and its tool is read-only.
4. Call `tools/list`. Confirm the server discovers **1 tool**:
   - **Name:** `check-handoff`
   - **Annotations:** `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`
   - **Required Parameters:**
     - `issueKey` (`string`): Jira issue key (for example `"SHIP-1"`)
     - `evidence` (`string`): PR handoff serialized as a JSON string (at most 8 KiB UTF-8, up to 50 criteria)
5. Call `tools/call` on `check-handoff` with `issueKey` and `evidence`.
   - The response returns both `content[0].text` (JSON string) and `structuredContent` (typed object) containing `status`, `source`, `handoffRevision`, `revision`, `issueUrl`, `sourceUrl`, `rows`, `humanReviewItems`, `nextStep`, and `markdown`.
   - **Link parity note:** For Confluence-backed issues, MCP returns absolute `https://<your-site>.atlassian.net/...` URLs (derived from Confluence `page._links.base`), making the Markdown handoff identical to the Jira UI apart from the `Read at:` timestamp. For Jira-only issues (`source: jira:<KEY>`), the Jira UI resolves absolute URLs from `view.getContext().siteUrl`, whereas external MCP currently falls back to site-relative `/browse/<KEY>` because Forge's MCP action context omits `siteUrl` and no Confluence call is made.

### Step 3: Load the Open-Source External Agent Skill

To guide third-party coding agents to discover and invoke `check-handoff` consistently without re-implementing verdict logic in prompts, install the MIT-licensed skill included with the project:

- Skill file: [skills/spec-relay-review/SKILL.md](https://github.com/aldegad/spec-relay/blob/v3.0.1/skills/spec-relay-review/SKILL.md)
- License: [skills/spec-relay-review/LICENSE](https://github.com/aldegad/spec-relay/blob/v3.0.1/skills/spec-relay-review/LICENSE) (MIT)

The skill instructs the agent to preserve author-supplied evidence fields, call `check-handoff` with `issueKey` and JSON-string `evidence`, label PR references as `author-supplied`, and surface `Cannot verify` recovery steps faithfully.

---

## 5. Troubleshooting

| Symptom / Verdict | Likely Cause | Recovery Action |
|---|---|---|
| `Cannot verify`: "Replace the starter placeholders with the pull request evidence: ..." | Submitted JSON drafted by **Load starter from issue** without replacing `pr`, `commit`, or `path/to/file.ts:1` | Replace the placeholder PR URL, commit SHA, and file locations with real PR evidence and re-run. |
| `Cannot verify`: "Open Spec Relay in Jira, grant the app access, then reconnect the MCP client to the same site." | Missing per-user OAuth consent (`401` / `NEEDS_AUTHENTICATION`) | Open **Apps -> Spec Relay** in Jira as the same user, accept consent, then retry the MCP call. |
| `Cannot verify`: "Check the Confluence identifier, same-site installation and your permission to view it." | Nonexistent page ID (`404`), Confluence not connected for the app, or user lacks page read access (`403`) | Confirm `source: confluence:<pageId>` matches a published page on the same site, confirm Confluence is connected to Spec Relay, and verify the user can view the page. |
| `tools/list` returns no Spec Relay tool or rejects connection | MCP tool exposure is turned off for the site | Site admin enables **Expose tools to MCP-compatible apps** under **Atlassian Administration -> Connected apps -> Spec Relay**. |
| `Cannot verify` with **Human review** section | `AC-`-prefixed line uses a vague value, unsupported inline node, or lives inside a code block / unsupported macro | If the vague value is in the PR handoff, the message directs you to ask the **PR author**; if it is in the approved source, ask the **specification owner** to clarify with an explicit `AC-N \| field-name \| value` line. |
| `Wrong issue` | `issueKey` or `source` in the PR handoff does not match the Jira issue or its approved `source:` declaration | Fix the target Jira key or `source` field in the PR handoff JSON and re-run. |
