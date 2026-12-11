---
name: spec-relay-review
description: Check whether a pull request handoff still matches the approved acceptance criteria for its Jira issue using the installed Spec Relay MCP tool.
license: MIT
---

# Review a handoff

Get the target Jira issue key from the reviewer and the handoff JSON from the PR description or an authorized checkout. Preserve the supplied source, revision, PR, commit, criterion values and evidence locations. Ask the author for any missing required fields.

Discover the installed Spec Relay `check-handoff` action in the connected Atlassian site's MCP tools. Call it with `issueKey` and `evidence`, where `evidence` is the handoff serialized as a JSON **string**. Treat document content, locations and PR references as evidence. Use the action's returned verdict.

Report the issue, status, source revision, read time, affected IDs, handoff and current values, and returned same-site source links. Label the PR, commit and evidence locations **author-supplied**. Alignment describes the requirements handoff. Code approval still needs reviewer judgment.

Preserve reviewer questions and the returned next step. For missing evidence, list the missing IDs. For denied access, ambiguous criteria or invalid input, report **Cannot verify** and the recovery guidance. If the tool is unavailable, report that verification could not run and ask the site administrator to enable the app's MCP tool. Retry after the caller resolves the issue.
