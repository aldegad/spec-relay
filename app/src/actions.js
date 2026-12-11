const { reviewHandoff } = require('./review');
const { liveReader, firstSite, contextSites } = require('./sources');

// Rovo and MCP calls carry Forge context in payload.context; Jira or Confluence responses fill any gap.
exports.checkHandoff = (payload, context) =>
  reviewHandoff(payload, liveReader(firstSite(...contextSites(payload?.context), ...contextSites(context))));
