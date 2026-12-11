import React, { useRef, useState } from 'react';
import ForgeReconciler, {
  Button, ButtonGroup, DynamicTable, Heading, Inline, Label, Link, Lozenge,
  SectionMessage, Stack, Text, TextArea, Textfield
} from '@forge/react';
import { invoke, view } from '@forge/bridge';

// Each verdict and row result has its own colour, so outcomes differ before the label is read.
export const STATUS_APPEARANCE = Object.freeze({
  'Aligned': 'success', 'Aligned (doc version updated)': 'success', 'Changed': 'moved',
  'Missing evidence': 'removed', 'Wrong issue': 'removed', 'Cannot verify': 'default'
});
export const RESULT_APPEARANCE = Object.freeze({
  'Aligned': 'success', 'Changed': 'moved', 'Missing evidence': 'removed', 'Retired': 'removed', 'Human review': 'inprogress'
});

async function siteUrl() {
  try { return (await view.getContext())?.siteUrl; } catch { return undefined; }
}

const head = { cells: ['Criterion', 'PR handoff', 'Approved now', 'PR location', 'Result'].map(content => ({ key: content, content })) };
function Result({ report }) {
  const [copyState, setCopyState] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(report.markdown);
      setCopyState('Copied to clipboard.');
    } catch {
      setCopyState('Select the handoff text below and use your system copy command.');
    }
  }
  const rows = report.rows.map(row => ({
    key: row.id,
    cells: [row.id, row.handoffField && row.handoffField + ' = ' + row.supplied + (row.normalized ? ' (= ' + row.current + ')' : ''),
      row.field && row.field + ' = ' + row.current, row.location].map((value, index) => ({ key: head.cells[index].key, content: value || '—' }))
      .concat({ key: 'Result', content: <Lozenge appearance={RESULT_APPEARANCE[row.result] ?? 'default'}>{row.result}</Lozenge> })
  }));
  return <Stack space="space.150">
    <Inline space="space.150" alignBlock="center">
      <Heading as="h2" size="medium">Review result</Heading>
      <Lozenge appearance={STATUS_APPEARANCE[report.status] ?? 'default'}>{report.status}</Lozenge>
    </Inline>
    <Text>{report.nextStep}</Text>
    {report.source && <Text>{report.source} · revision {report.handoffRevision} → {report.revision} · read {report.checkedAt}</Text>}
    {report.issueUrl && <Inline space="space.200">
      <Link href={report.issueUrl} openNewTab>Open Jira issue</Link>
      {report.sourceUrl !== report.issueUrl && <Link href={report.sourceUrl} openNewTab>Open approved page</Link>}
    </Inline>}
    {report.authorEvidence && <Text>Author-supplied PR · {report.authorEvidence.pr} · commit {report.authorEvidence.commit}</Text>}
    {rows.length > 0 && <DynamicTable caption="Acceptance criteria" head={head} rows={rows} />}
    {report.humanReviewItems.length > 0 && <SectionMessage appearance="warning" title="Human review">
      <Stack space="space.150">{report.humanReviewItems.map(item =>
        <Stack key={item.location + ':' + (item.id || '')} space="space.050">
          <Text>{[item.id, item.location].filter(Boolean).join(' · ')}</Text>
          <Text>{item.text}</Text>
          <Text>{item.reason + ' Ask the ' + item.owner + '.'}</Text>
        </Stack>
      )}</Stack>
    </SectionMessage>}
    <Label labelFor="handoff-output">Reviewer handoff</Label>
    <TextArea id="handoff-output" value={report.markdown} isReadOnly minimumRows={5} />
    <Inline><Button onClick={copy}>Copy handoff</Button></Inline>
    {copyState && <Text>{copyState}</Text>}
  </Stack>;
}

function Starter({ starter }) {
  if (starter.status !== 'Starter ready') {
    return <SectionMessage appearance="warning" title="Starter unavailable">
      <Stack space="space.100">
        <Lozenge appearance={STATUS_APPEARANCE[starter.status] ?? 'default'}>{starter.status}</Lozenge>
        <Text>{starter.nextStep}</Text>
      </Stack>
    </SectionMessage>;
  }
  return <SectionMessage appearance="information" title="Starter loaded">
    <Stack space="space.100">
      <Text>{starter.issueKey} · {starter.source} · revision {starter.revision} · {starter.criteriaCount} criteria · read {starter.checkedAt}</Text>
      <Text>{starter.nextStep}</Text>
      {starter.issueUrl && <Inline space="space.200">
        <Link href={starter.issueUrl} openNewTab>Open Jira issue</Link>
        {starter.sourceUrl !== starter.issueUrl && <Link href={starter.sourceUrl} openNewTab>Open approved page</Link>}
      </Inline>}
    </Stack>
  </SectionMessage>;
}

function App() {
  const [mode, setMode] = useState('');
  const [days, setDays] = useState('30');
  const [issueKey, setKey] = useState('');
  const [evidence, setEvidence] = useState('');
  const [report, setReport] = useState(null);
  const [starter, setStarter] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  function clear() { setReport(null); setStarter(null); setError(''); }
  async function call(selected, work) {
    if (pending.current) return;
    pending.current = true;
    setMode(selected);
    setReport(null);
    setError('');
    setBusy(true);
    try {
      await work();
    } catch {
      setError('Open the app on your Jira site, confirm your consent and try again.');
    } finally { pending.current = false; setBusy(false); }
  }
  const run = selected => call(selected, async () => {
    setReport(selected === 'example' ? await invoke('example', { value: days }) :
      await invoke('review', { issueKey: issueKey.trim(), evidence, siteUrl: await siteUrl() }));
  });
  // The starter guidance stays visible while the author edits and checks the draft.
  const loadStarter = () => call('live', async () => {
    setStarter(null);
    const result = await invoke('loadHandoffStarter', { issueKey: issueKey.trim(), siteUrl: await siteUrl() });
    if (result.status === 'Starter ready') {
      setKey(result.issueKey);
      setEvidence(result.evidence);
    }
    setStarter(result);
  });
  return <Stack space="space.250">
    <Text>Check a pull request handoff against the approved requirements for its Jira issue.</Text>
    <ButtonGroup>
      <Button appearance={mode === 'live' ? 'default' : 'primary'} isDisabled={busy} onClick={() => run('example')}>Try an example</Button>
      <Button appearance={mode === 'live' ? 'primary' : 'default'} isDisabled={busy} onClick={() => { clear(); setMode('live'); }}>Live Jira</Button>
    </ButtonGroup>
    {mode === 'example' && <Stack space="space.100">
      <Heading as="h2" size="medium">SHIP-42 · Export retention</Heading>
      <Text>Synthetic example. The PR cites 30 days. The approved page now says 7 days.</Text>
      <Label labelFor="days">Retention in the PR handoff (days)</Label>
      <Textfield id="days" value={days} isDisabled={busy} onChange={e => { clear(); setDays(e.target.value); }} />
      <Inline><Button isDisabled={busy} onClick={() => run('example')}>Check example again</Button></Inline>
    </Stack>}
    {mode === 'live' && <Stack space="space.100">
      <Label labelFor="issue">Jira issue key</Label>
      <Textfield id="issue" placeholder="SHIP-42" value={issueKey} isDisabled={busy} onChange={e => { clear(); setKey(e.target.value); }} />
      <Label labelFor="evidence">PR handoff JSON</Label>
      <TextArea id="evidence" minimumRows={7} value={evidence} isDisabled={busy} onChange={e => { setReport(null); setError(''); setEvidence(e.target.value); }} />
      <Text>Include issueKey, source, revision, pr, commit and criteria. Each criterion needs an id, field, value and location. Load starter from issue drafts this JSON from the approved criteria without changing Jira or Confluence.</Text>
      <Text>Spec Relay reads as you. A linked Confluence page requires a same-site installation and page access.</Text>
      <Inline space="space.100">
        <Button appearance="primary" isDisabled={busy || !issueKey.trim() || !evidence.trim()} onClick={() => run('live')}>Check handoff</Button>
        <Button isDisabled={busy || !issueKey.trim()} onClick={loadStarter}>Load starter from issue</Button>
      </Inline>
      {starter && <Starter starter={starter} />}
    </Stack>}
    {busy && <Text>Reading criteria…</Text>}
    {error && <SectionMessage appearance="warning" title="Review unavailable"><Text>{error}</Text></SectionMessage>}
    {report && <Result report={report} />}
  </Stack>;
}
ForgeReconciler.render(<App />);
