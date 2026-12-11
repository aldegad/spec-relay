# Spec Relay privacy policy

Kuma Lab maintains Spec Relay. This policy covers the Jira app and its Forge MCP tool in release 3.0.0.

## What a check reads

When you request a live check, Spec Relay reads the selected Jira issue through your Atlassian account. If the issue identifies a Confluence page as the source, it also reads the current published page. The app compares those criteria with the handoff you provide, which can contain a pull request URL, commit identifier, file locations and criterion values. The built-in example uses synthetic records.

## Where the information goes

The comparison runs on Atlassian Forge. The app returns the verdict and relevant evidence to the Jira interface or to the MCP client that requested the check. Its code has no persistent data store, analytics or external service calls. It does not log issue content or handoffs. Atlassian operates the underlying services. Your site settings and Atlassian's policies govern the original Jira and Confluence records.

If you use an external MCP client, that client receives the result under its own data policy. If you copy a handoff and paste it elsewhere, the destination receives the text you share.

## Contact

Use [Spec Relay support](https://github.com/aldegad/spec-relay/issues) for questions. Issues are public. Keep private issue text, credentials, personal details and handoff contents out of support requests.
