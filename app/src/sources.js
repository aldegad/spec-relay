const { parseAdf, parseStorage, requireValid, ReviewError, ISSUE } = require('./documents');

async function readJson(product, request) {
  const consent = 'Open Spec Relay in Jira, grant the app access, then reconnect the MCP client to the same site.';
  try {
    const response = await request();
    if (response.status === 401) throw new ReviewError(consent);
    if (response.status === 403) throw new ReviewError('Ask the ' + product + ' owner for read access and confirm the app is installed for that product.');
    if (response.status === 404) throw new ReviewError('Check the ' + product + ' identifier, same-site installation and your permission to view it.');
    requireValid(response.ok, product + ' could not serve the request. Retry the review.');
    return await response.json();
  } catch (error) {
    if (error instanceof ReviewError) throw error;
    if (/consent|authentication_required|authentication required|auth_required|credentials|NEEDS_AUTHENTICATION/i.test(
      [error?.name, error?.code, error?.message].join(' '))) throw new ReviewError(consent);
    throw new ReviewError('Open ' + product + ' on this site, confirm app access and retry.');
  }
}

// Only an Atlassian Cloud site origin can prefix a link. The API gateway (api.atlassian.com) never matches.
const SITE_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.(?:atlassian\.net|jira\.com|jira-dev\.com)$/;
function siteOrigin(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return '';
  const url = new URL(value);
  return url.protocol === 'https:' && SITE_HOST.test(url.hostname) &&
    !url.port && !url.username && !url.password ? url.origin : '';
}
function firstSite(...candidates) {
  for (const candidate of candidates) {
    const origin = siteOrigin(candidate);
    if (origin) return origin;
  }
  return '';
}
// Forge supplies these values. installContext is an ARI with a cloud ID, so it cannot name a site URL.
function contextSites(context) {
  return [context?.siteUrl, context?.extension?.siteUrl, context?.jira?.url, context?.confluence?.url];
}

function createReader(api, route, clock = () => new Date().toISOString(), site = '') {
  return async function readSource(key) {
    requireValid(typeof key === 'string' && ISSUE.test(key), 'Enter a valid Jira issue key.');
    const issue = await readJson('Jira', () => api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary,description,updated`));
    requireValid(issue?.key === key, 'Jira returned a different issue. Check its current key.');
    const parsed = parseAdf(issue.fields?.description);
    const source = parsed.source ?? 'jira:' + key;
    // Jira's self is an api.atlassian.com URL in production, so the Forge context comes first.
    const origin = firstSite(site, issue.self);
    const issueUrl = origin + '/browse/' + key;
    if (source.startsWith('jira:')) {
      requireValid(source === 'jira:' + key, 'Correct the approved source reference in the Jira issue.');
      return { ...parsed, source, revision: issue.fields.updated, sourceUrl: issueUrl, issueUrl, checkedAt: clock() };
    }
    const id = source.slice('confluence:'.length);
    const page = await readJson('Confluence', () => api.asUser().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage`));
    requireValid(page?.id === id && page.status === 'current' && Number.isSafeInteger(page.version?.number),
      'Check the linked page ID and publish the current Confluence version.');
    const approved = parseStorage(page.body?.storage?.value);
    requireValid(!approved.source || approved.source === source, 'Resolve the conflicting source reference on the approved page.');
    const pageOrigin = origin || firstSite(page._links?.base);
    return { ...approved, source, revision: String(page.version.number),
      issueUrl: pageOrigin + '/browse/' + key,
      sourceUrl: pageOrigin + '/wiki/pages/viewpage.action?pageId=' + id, checkedAt: clock() };
  };
}

function liveReader(site = '') {
  const { default: api, route } = require('@forge/api');
  return createReader(api, route, undefined, site);
}
module.exports = { createReader, liveReader, siteOrigin, firstSite, contextSites };
