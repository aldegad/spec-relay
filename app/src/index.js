const Resolver = require('@forge/resolver').default;
const { reviewHandoff, handoffStarter } = require('./review');
const { liveReader, firstSite, contextSites } = require('./sources');
const { exampleKey, exampleHandoff, readExample } = require('./examples');

// Forge context first. The page's own view context (payload.siteUrl) covers resolvers that omit siteUrl.
function readerFor({ payload, context }) {
  return liveReader(firstSite(...contextSites(context), payload?.siteUrl));
}
function reviewUi(request) {
  return reviewHandoff(request.payload, readerFor(request));
}
function loadHandoffStarter(request) {
  return handoffStarter(request.payload, readerFor(request));
}
function reviewExample({ payload }) {
  return reviewHandoff({ issueKey: exampleKey, evidence: JSON.stringify(exampleHandoff(payload?.value)) }, readExample);
}
const resolver = new Resolver();
resolver.define('review', reviewUi);
resolver.define('loadHandoffStarter', loadHandoffStarter);
resolver.define('example', reviewExample);
exports.handler = resolver.getDefinitions();
