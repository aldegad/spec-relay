# Spec Relay

Before approving a pull request, a reviewer can check whether the author's handoff still matches the requirements approved in Jira or Confluence. Spec Relay compares the cited revision, criterion IDs and values with the current source and shows which evidence needs another look.

## Try the example

[Install Spec Relay on a Jira Cloud site](https://github.com/aldegad/spec-relay/blob/v3.0.1/install-guide.md). Open **Apps → Spec Relay → Try an example**. The handoff says exports are retained for 30 days. The current specification says 7. Change the handoff to 7 and run the check again to see how the verdict changes.

For a live review, paste the author's handoff or load a starter from a Jira issue. The Jira page and the external MCP tool both read the approved criteria with the caller's Atlassian permissions. The reviewer still needs to inspect the code at the locations the author supplied.

- [Watch the demo](https://youtu.be/3UwncffHC9A)
- [Set up the external review skill](https://github.com/aldegad/spec-relay/blob/v3.0.1/skills/spec-relay-review/SKILL.md)
- [Read the benchmark measurements and timing boundaries](https://github.com/aldegad/spec-relay/blob/v3.0.1/benchmarks.md)
- [Build and test the Forge app](https://github.com/aldegad/spec-relay/blob/v3.0.1/app/README.md)

Package release **3.0.0** corresponds to Forge production deployment **2.1.0**. [Privacy policy](https://github.com/aldegad/spec-relay/blob/v3.0.1/PRIVACY.md) · [Support](https://github.com/aldegad/spec-relay/issues) · [MIT license](https://github.com/aldegad/spec-relay/blob/v3.0.1/LICENSE)
