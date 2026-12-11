# Spec Relay

Version 3.0.0.

Before approving a pull request, check whether its author worked from the current requirements. Open **Jira → Apps → Spec Relay → Try an example**. For SHIP-42 the author recorded 30 days of export retention at revision 11. Revision 12 says 7. Edit the PR value to 7 and check again to see **Aligned (doc version updated)**. All records and the read time in this example are synthetic.

## Review a live handoff

1. In the Jira description, write each criterion as `AC-17 | retention-days | 7`. Jira is the default source. To use a published Confluence page on the same site, add a paragraph such as `source: confluence:12345` to the issue and put the criteria on that page.
2. Use paragraphs, list items or a three-column table (ID, field, value). Criteria can also appear inside panels, expandable sections, layouts and tasks. Use stable AC IDs, lowercase field names, and explicit numbers, units or single-token enum values. Values are compared literally, with one exception: when both values carry an explicit time unit (`ms`, `s`/`sec`/`seconds`, `m`/`min`/`minutes`, `h`/`hr`/`hours`, `d`/`day`/`days`, `w`/`week`/`weeks`), they are converted exactly to milliseconds. `168 hours` matches `7 days` and `3000 ms` matches `3 s`. The row keeps both original strings and is marked unit-normalized. `48 hours` against `7 days` is Changed, and a bare number such as `7` against `7 days` is Changed because the missing unit is never guessed. Months and years are not converted. You can include descriptions, section titles, a table of contents and mentions around the criteria. If an `AC-` line has broken fields, an ambiguous value or inline content the app cannot read, **Human review** lists its source position, plain-text excerpt and reason. An ID such as `AC-19` inside a code block or unsupported macro also requires human review. The MCP result and copied handoff include the same items.
3. Open **Live Jira** and enter the target issue key. To draft a handoff, select **Load starter from issue**. Spec Relay reads the issue and its linked page as you and fills the JSON field with the issue key, source, current revision and every structured criterion with its current value. It never writes to Jira or Confluence. Replace the placeholder PR URL, commit and each `path/to/file.ts:1` location, and change any value the code implements differently. A handoff that still contains a placeholder returns **Cannot verify**. To review an existing handoff, paste the author's JSON instead, up to 8 KiB and 50 criteria. Use the page version as a string or, for `jira:SHIP-42`, the issue's `fields.updated` timestamp. The PR URL, commit and location are author-supplied.

```json
{
  "issueKey": "SHIP-42",
  "source": "confluence:12345",
  "revision": "11",
  "pr": "https://bitbucket.org/example/demo/pull-requests/8",
  "commit": "0123456789abcdef0123456789abcdef01234567",
  "criteria": [
    {"id": "AC-17", "field": "retention-days", "value": "30", "location": "export/config.ts:18"}
  ]
}
```

4. Select **Check handoff**. Each verdict has its own colour, and each criterion row shows a coloured result: Aligned, Changed, Missing evidence, Retired or Human review. Review the current source and PR evidence locations, then use **Copy handoff** to share the Markdown. If clipboard access is restricted, select and copy the text field. Issue and source links are absolute `https://<site>.atlassian.net/...` URLs taken from the Forge context, so they work when pasted into a pull request. The MCP result carries the same links when its Forge context or the Confluence response names the site; otherwise it falls back to a site-relative path. A vague value in the PR handoff asks the PR author to clarify it; a vague approved value asks the specification owner. Recheck after an edit to either document. An aligned handoff still needs implementation and test review.

| Result | Reviewer action |
|---|---|
| Aligned | Review the implementation against the matched criteria. |
| Aligned (doc version updated) | Refresh the cited revision. The criterion values match. |
| Changed | Inspect the changed field, value or retired criterion. |
| Missing evidence | Add the omitted ID, its value and its evidence location. |
| Wrong issue | Correct the selected issue or the cited source. |
| Cannot verify | Follow the returned access, input or human-review guidance. |

## Local development and installation

The manifest targets Forge CLI 16.1.0 and the Node 24 Forge runtime. Use a supported local Node version (24.22.1+ on the 24.x line). From this directory, check every pinned dependency with `safedeps check npm <package>@<version>` before installing the lockfile with `npm ci --ignore-scripts`. Run `npm test` for the parser, permission, entry-point and manifest checks. The lockfile includes patched transitive resolutions for the Forge SDK.

The manifest holds the registered Forge app ID. To run your own copy, register it with `forge register` so the manifest gets your app ID. Run `forge lint`, deploy to the intended environment and install on a Jira site as site administrator. Connect Confluence on that same site for page-backed criteria. For external installation, deploy the production environment, turn on **Sharing** in the app's developer-console Distribution controls and give the generated installation link to the site administrator. The built-in example needs no Jira or Confluence content.

Open the installed app as the reviewer and grant its requested read access. A 401 calls for user consent or reconnection. For a 403, check the caller's issue/page permission and product installation. For a 404, check the identifier, site and visibility with the source owner.

## External MCP client

In Atlassian Administration, open **Apps → Sites → target site → Connected apps → Spec Relay** and enable its tools. Connect the client to `https://mcp.atlassian.com/forge/<registered-app-UUID>`, choose the same site and complete OAuth consent. Add the [MIT review skill](../skills/spec-relay-review/SKILL.md) to the client's skills directory together with its LICENSE. Discover **check-handoff** and supply the same issue key and serialized evidence used in Live Jira. Compare the returned revision, status and criterion rows.

Both surfaces call the same read-only review function. Live reads use the caller's Forge identity and fixed Jira/Confluence REST routes. The PR and commit stay caller-supplied. The app has no storage, background polling or external fetch permissions.
