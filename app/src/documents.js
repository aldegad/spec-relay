const { SaxesParser } = require('saxes');
const { decodeHTMLStrict } = require('entities');

const MAX_CRITERIA = 50;
const ISSUE = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/;
const ID = /^AC-[1-9]\d*$/;
const FIELD = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SOURCE = /^(?:confluence:[1-9]\d*|jira:[A-Z][A-Z0-9_]*-[1-9]\d*)$/;
const safeText = value => typeof value === 'string' && value.trim().length > 0 &&
  !/[<>\u0000-\u001f\u007f`]/u.test(value);

class ReviewError extends Error {}
function requireValid(condition, message) {
  if (!condition) throw new ReviewError(message);
}

const NON_TEXT = '\uFFFC';

function plainText(line) {
  return line.replace(/<[^<>]*>/g, ' ').replace(/[<>\x60\u0000-\u001f\u007f]/gu, ' ')
    .replaceAll(NON_TEXT, '[non-text content]').replace(/\s+/g, ' ').trim();
}

function documentCriteria(product) {
  const criteria = [];
  const humanReviewItems = [];
  const ids = new Set();
  let source;
  let count = 0;
  function nextLocation() {
    count++;
    requireValid(count <= MAX_CRITERIA, 'Limit the approved source to 50 criteria.');
    return product + ' criterion ' + count;
  }
  function opaque(text, kind) {
    const before = humanReviewItems.length;
    for (const line of text.split(/\r\n?|\n/)) {
      let excerpt;
      for (const match of line.matchAll(/\bAC-\d+\b/gi)) {
        excerpt ??= plainText(line).slice(0, 256);
        humanReviewItems.push({
          id: match[0].toUpperCase(), location: nextLocation() + ' (' + kind + ')',
          text: excerpt || match[0],
          reason: 'Criterion-like text inside an unsupported or code block requires human review.'
        });
      }
    }
    return humanReviewItems.length > before;
  }
  function accept(raw) {
    const line = raw.trim();
    if (/^source\s*:/i.test(line)) {
      const ref = line.slice(line.indexOf(':') + 1).trim();
      requireValid(!source && SOURCE.test(ref), 'Set exactly one valid source reference in the issue.');
      source = ref;
      return;
    }
    const candidate = line.replace(/^[\s\uFFFC]+/u, '');
    if (!/^AC-/i.test(candidate)) return;
    const location = nextLocation();
    const parts = candidate.split('|').map(part => part.trim());
    const [identifier, field, value] = parts;
    const id = /^AC-[1-9]\d*\b/i.exec(candidate)?.[0].toUpperCase();
    if (id) {
      requireValid(!ids.has(id), 'Resolve duplicate criterion ID ' + id + ' in the approved source.');
      ids.add(id);
    }
    let reason;
    if (line.includes(NON_TEXT)) reason = 'Replace inline non-text content with an explicit criterion.';
    else if (parts.length !== 3 || !ID.test(identifier) || !FIELD.test(field) || !safeText(value)) {
      reason = 'Use the format AC-17 | field-name | value with plain text in each field.';
    }
    if (reason) {
      humanReviewItems.push({ id, location, text: plainText(line).slice(0, 256), reason });
    } else {
      criteria.push({ id, field, value, location });
    }
  }
  function result() { return { criteria, source, humanReviewItems, humanReview: humanReviewItems.length > 0 }; }
  return { accept, opaque, result };
}

// Tables can hold either an ID/field/value row or ordinary blocks within cells.
function emitTableRow(cells, emit) {
  const lines = cells.flat();
  if (lines.some(line => /^AC-[^|]*\|/i.test(line))) lines.forEach(emit);
  else emit(cells.map(cell => cell.join(NON_TEXT)).join(' | '));
}

const ADF_CONTAINERS = new Set(['doc', 'bulletList', 'orderedList', 'listItem', 'table', 'blockquote', 'panel',
  'expand', 'nestedExpand', 'layoutSection', 'layoutColumn', 'taskList', 'decisionList', 'tableHeader', 'tableCell']);

function parameterText(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  return Object.values(value).map(parameterText).join('\n');
}

const EXTENSIONS = new Set(['extension', 'inlineExtension', 'bodiedExtension']);
// Text marks may split an ID across adjacent text nodes. Keep block boundaries in opaque bodies.
function adfBodyText(node) {
  const text = typeof node.text === 'string' ? node.text : '';
  if (node.type === 'text') return text;
  const body = (node.content ?? []).map(adfBodyText).join('');
  const parameters = EXTENSIONS.has(node.type) ? parameterText(node.attrs?.parameters) : '';
  return '\n' + text + body + '\n' + parameters + '\n';
}

// Keep cell boundaries, inline formatting and hard breaks distinct.
function parseAdf(doc) {
  requireValid(doc?.type === 'doc' && doc.version === 1 && Array.isArray(doc.content),
    'Add a valid Jira description with approved criteria or a source reference.');
  const criteria = documentCriteria('Jira');
  function inline(node) {
    if (node.type === 'text') {
      requireValid(typeof node.text === 'string', 'Correct the Jira text node.');
      return node.text;
    }
    if (node.type === 'hardBreak') return '\n';
    inspectOpaque(node);
    return NON_TEXT;
  }
  function inspectOpaque(node) {
    const kind = node.type === 'codeBlock' || EXTENSIONS.has(node.type)
      ? node.type : 'unsupported node';
    criteria.opaque(adfBodyText(node), kind);
  }
  function visit(node, emit) {
    requireValid(node && typeof node.type === 'string', 'Correct the Jira document structure.');
    const content = node.content ?? [];
    if (node.type === 'paragraph' || node.type === 'heading') {
      content.map(inline).join('').split('\n').forEach(emit);
    } else if (node.type === 'taskItem' || node.type === 'decisionItem') {
      let text = '';
      for (const child of content) {
        if (ADF_CONTAINERS.has(child.type) || ['paragraph', 'heading', 'taskItem', 'decisionItem'].includes(child.type)) {
          text.split('\n').forEach(emit);
          text = '';
          visit(child, emit);
        } else {
          text += inline(child);
        }
      }
      text.split('\n').forEach(emit);
    } else if (node.type === 'tableRow') {
      const cells = content.map(cell => {
        requireValid(['tableCell', 'tableHeader'].includes(cell.type) && Array.isArray(cell.content ?? []),
          'Correct the Jira table cells.');
        const lines = [];
        visit(cell, line => { if (line.trim()) lines.push(line.trim()); });
        return lines;
      });
      emitTableRow(cells, emit);
    } else if (ADF_CONTAINERS.has(node.type)) {
      content.forEach(child => visit(child, emit));
    } else {
      inspectOpaque(node);
      emit(NON_TEXT);
    }
  }
  visit(doc, criteria.accept);
  return criteria.result();
}

const STORAGE_BLOCK = /^(?:p|li|br|div|h[1-6]|ac:layout(?:-section|-cell)?|ac:rich-text-body|ac:task(?:-list|-body)?)$/;
const STORAGE_INLINE = /^(?:a|strong|b|em|i|u|s|del|ins|sub|sup|span|small|mark)$/;
const STORAGE_CONTAINER = /^(?:ul|ol|table|thead|tbody|tfoot|blockquote|section|body|html|colgroup|col|tr|td|th)$/;
const RICH_MACROS = new Set(['info', 'note', 'warning', 'tip', 'panel', 'expand']);

function parseStorage(storage) {
  requireValid(typeof storage === 'string' && storage.trim(), 'Add criteria to the published Confluence page.');
  const criteria = documentCriteria('Confluence');
  let buffer = '';
  let row;
  let cell;
  // Each element inherits its parent's body, opaque body, or metadata scope.
  const scopes = [];
  const metadata = Symbol('metadata');
  const macro = Symbol('macro');
  const flush = () => {
    if (cell) {
      if (buffer.trim()) cell.push(buffer.trim());
    } else criteria.accept(buffer);
    buffer = '';
  };
  const parser = new SaxesParser({ fragment: true });
  // Extend XML's built-in entities with recognized HTML names, without enabling a DTD.
  for (const [entity, name] of storage.matchAll(/&([A-Za-z][A-Za-z0-9]*);/g)) {
    const decoded = decodeHTMLStrict(entity);
    if (decoded !== entity) parser.ENTITIES[name] = decoded;
  }
  parser.on('error', () => { throw new ReviewError('Repair the Confluence storage markup and publish again.'); });
  parser.on('doctype', () => { throw new ReviewError('Use ordinary Confluence paragraphs, lists or tables.'); });
  parser.on('opentag', ({ name, attributes }) => {
    const parent = scopes.at(-1);
    if (parent === metadata || /^(?:ac:parameter|ac:default-parameter|ac:task-id|ac:task-status|ac:task-uuid)$/.test(name)) {
      scopes.push(metadata);
      return;
    }
    if (parent?.chunks) {
      if (!STORAGE_INLINE.test(name)) parent.chunks.push('\n');
      scopes.push(parent);
      return;
    }
    if (name === 'ac:structured-macro' && RICH_MACROS.has(attributes['ac:name']) && parent !== macro) {
      flush();
      scopes.push(macro);
      return;
    }
    if ((parent === macro && name !== 'ac:rich-text-body') ||
        !(STORAGE_BLOCK.test(name) || STORAGE_INLINE.test(name) || STORAGE_CONTAINER.test(name))) {
      // Inline code may format a machine value, while an ID in code still needs review.
      const inlineValue = name === 'code' && parent !== macro && (Boolean(cell) || /^\s*AC-/i.test(buffer));
      if (!inlineValue) buffer += NON_TEXT;
      const kind = ['ac:structured-macro', 'ac:plain-text-body', 'pre', 'code'].includes(name)
        ? name : 'unsupported element';
      scopes.push({ kind, chunks: [], inlineValue });
      return;
    }
    scopes.push(null);
    if (name === 'tr') {
      requireValid(!row, 'Flatten nested criterion tables.');
      flush();
      row = [];
    } else if (name === 'td' || name === 'th') {
      requireValid(row && !cell, 'Correct the criterion table cells.');
      cell = [];
      buffer = '';
    } else if (STORAGE_BLOCK.test(name)) flush();
  });
  function readText(text, cdata) {
    const scope = scopes.at(-1);
    if (scope?.chunks) scope.chunks.push(text);
    else if (!scope && cdata) {
      criteria.opaque(text, 'CDATA');
      buffer += NON_TEXT;
    } else if (!scope) buffer += text;
  }
  parser.on('text', text => readText(text, false));
  parser.on('cdata', text => readText(text, true));
  parser.on('closetag', ({ name }) => {
    const scope = scopes.pop();
    if (scope === metadata) return;
    if (scope?.chunks) {
      if (scope === scopes.at(-1)) {
        if (!STORAGE_INLINE.test(name)) scope.chunks.push('\n');
      } else {
        const text = scope.chunks.join('');
        const flagged = criteria.opaque(text, scope.kind);
        if (scope.inlineValue) buffer += flagged ? NON_TEXT : text;
      }
      return;
    }
    if (scope === macro) { flush(); return; }
    if (name === 'td' || name === 'th') {
      flush();
      row.push(cell);
      cell = undefined;
    } else if (name === 'tr') {
      emitTableRow(row, criteria.accept);
      row = undefined;
    } else if (STORAGE_BLOCK.test(name)) flush();
  });
  parser.write(storage).close();
  flush();
  return criteria.result();
}

module.exports = { ISSUE, ID, FIELD, SOURCE, MAX_CRITERIA, safeText, ReviewError, requireValid, parseAdf, parseStorage };
