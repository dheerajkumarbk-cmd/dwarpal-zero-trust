// Scenario lab: launch attacks, control the scenario clock, write rules and playbooks, export a run.
import { el, clear, button, stylesheet, table } from './dom.js';
import { api as mainApi, verdictProblem } from '../../api.js';

/** The three attacks the lab shows, in plain words. The server's own texts stay the reference for the tests. */
const PLAIN = {
  A1: {
    title: 'Stolen password tried from abroad',
    story: 'An attacker bought a leaked password and tries it from a server in Russia, on a computer Dwarpal has never seen.',
    see: 'Dwarpal blocks the login at once and says why: new country, new address, unknown computer. No alert is needed, '
      + 'because nothing got in.',
    act: 'Nothing. This is Zero Trust working on its own: the right password alone is not enough.',
    wait: 'This attack is stopped at the door, so the SOC stays quiet. That is the point.',
  },
  A6: {
    title: 'Stolen laptop',
    story: 'A thief has the laptop and its security key, logs in from a network Dwarpal knows, then runs hidden PowerShell, '
      + 'plugs in a USB drive and copies finance files.',
    see: 'The login looks right, so it is let in (no gate can tell). But the laptop\'s signed sensor reports what happens '
      + 'next, and a critical alert (P1) appears below.',
    act: 'Press "Confirm attack and respond". Dwarpal cuts the laptop off the network and records your signed decision.',
    noLogin: 'The thief\'s login comes first; wait a moment.',
    wait: 'The thief is still working. The alert appears within about 15 minutes of scenario time (a lead can press Fast-forward).',
  },
  A8: {
    title: 'Malware calling home',
    story: 'A program started from a Word document connects to the same outside address every minute, the rhythm of '
      + 'malware waiting for orders.',
    see: 'Two sources agree, the laptop\'s signed sensor and the firewall, so a critical alert (P1) appears. It takes about '
      + 'two hours of scenario time: a lead can press Fast-forward 2 h.',
    act: 'Press "Confirm attack and respond". Dwarpal isolates the laptop.',
    noLogin: 'There is no login in this attack: it all happens on the laptop.',
    wait: 'The malware needs a while to show its rhythm: a lead can press Fast-forward 2 h.',
  },
};

function view(root, shell) {
  stylesheet('/console/modules/lab/lab.css');
  const api = shell.api;
  let timer = null;
  let lastLaunch = null;

  const status = el('div', { class: 'lab-status', role: 'status', 'aria-live': 'polite' });
  const message = el('p', { class: 'lab-message', role: 'status', 'aria-live': 'polite' });
  const scenarios = el('div', { class: 'lab-cards' });
  const result = el('div', { class: 'lab-result' });
  const journal = el('div', { class: 'lab-journal' });
  const sandbox = el('div', { class: 'lab-sandbox' });
  const exportBox = el('div', { class: 'lab-export' });

  function say(text, bad) {
    message.textContent = text;
    message.className = bad ? 'lab-message lab-bad' : 'lab-message';
  }

  async function act(promise, done) {
    try {
      const r = await promise;
      if (done) done(r);
      return r;
    } catch (e) {
      say(e && e.message ? e.message : 'The lab could not do that.', true);
      return null;
    }
  }

  // ---- clock ------------------------------------------------------------------------------------------
  function drawStatus(s) {
    clear(status);
    const open = s.openByPriority;
    status.append(
      el('span', { class: 'lab-stat' }, el('b', {}, 'Scenario time: '), String(s.now).replace('T', ' ').slice(0, 16) + ' UTC'),
      el('span', { class: 'lab-stat' }, el('b', {}, 'Clock: '), s.state === 'RUNNING' ? 'running (' + s.speed + 'x)' : String(s.state).toLowerCase()),
      el('span', { class: 'lab-stat' }, el('b', {}, 'Open critical / high: '), String(open.P1) + ' / ' + String(open.P2)));
    if (s.problem) status.append(el('span', { class: 'lab-bad' }, s.problem));
  }

  async function refreshStatus() {
    await act(api.get('status'), drawStatus);
  }

  function controls() {
    const minutes = el('select', { 'aria-label': 'how far to jump ahead' },
      [30, 60, 120, 360].map((m) => el('option', { value: m }, m >= 60 ? m / 60 + ' h' : m + ' min')));
    minutes.value = '120';
    const roles = shell.me.person.roles;
    if (!roles.includes('LEAD') && !roles.includes('ADMIN')) {
      return el('p', {}, 'The scenario clock runs by itself (a simulated minute every second). Only a SOC lead can pause it or jump ahead.');
    }
    return el('div', { class: 'lab-controls' },
      button('Pause', () => act(api.post('control/pause', {}), drawStatus)),
      button('Resume', () => act(api.post('control/resume', {}), drawStatus)),
      el('span', {}, 'Jump ahead'), minutes,
      button('Fast-forward', async () => {
        say('Fast-forwarding...');
        await act(api.post('control/fastforward', { minutes: Number(minutes.value) }), (s) => {
          drawStatus(s);
          say('Time moved on.');
          if (lastLaunch) showReport(lastLaunch);
        });
      }),
      !roles.includes('ADMIN') ? null : button('Reset to day zero', async () => {
        if (!window.confirm('Reset the lab? All cases, risk and launched scenarios are forgotten.')) return;
        say('Resetting; this takes a few seconds...');
        await act(api.post('control/reset', {}), (s) => {
          drawStatus(s);
          lastLaunch = null;
          clear(result);
          say('The lab is back at day zero.');
          loadJournal();
        });
      }, { class: 'lab-danger' }));
  }

  // ---- scenarios --------------------------------------------------------------------------------------
  function card(s) {
    const p = PLAIN[s.id] || { title: s.title, story: s.attacker, see: s.defender, act: '' };
    return el('article', { class: 'lab-card' },
      el('h3', {}, p.title),
      el('h4', {}, 'What happens'),
      el('p', {}, p.story),
      el('h4', {}, 'What you will see'),
      el('p', {}, p.see),
      p.act ? el('h4', {}, 'What you do') : null,
      p.act ? el('p', {}, p.act) : null,
      button('Start this attack', () => launch(s.id), { class: 'primary' }));
  }

  async function launch(id) {
    say('Starting ' + ((PLAIN[id] || {}).title || id) + '...');
    await act(api.post('launch/' + id, {}), (r) => {
      lastLaunch = r.launch.number;
      say('Started. The results appear below as the attack plays out; this page refreshes by itself.');
      loadJournal();
      showReport(r.launch.number);
    });
  }

  const OUTCOME = {
    DENY: 'Blocked', STEP_UP: 'Asked for a second factor', ALLOW: 'Let in', ALLOW_LIMITED: 'Let in with limits',
  };
  const LEVEL = { P1: 'Critical (P1)', P2: 'High (P2)', P3: 'Medium (P3)', P4: 'Low (P4)' };
  const stamp = (t) => String(t || '').replace('T', ' ').slice(0, 16);

  async function showReport(n) {
    await act(api.get('launches/' + n), (r) => {
      const l = r.launch;
      const p = PLAIN[l.scenario] || { title: l.scenario };
      // keep what the person is reading or typing: only redraw when something new arrived
      const sig = JSON.stringify([n, r.decisions.length, r.alerts.map((a) => a.alertId)]);
      if (result.dataset && result.getAttribute('data-sig') === sig) return;
      clear(result);
      result.setAttribute('data-sig', sig);
      result.append(el('h3', {}, 'Running: ' + p.title),
        el('p', {}, l.person ? 'The target is ' + l.person + (l.devices.length ? ', laptop ' + l.devices.join(', ') : '') + '.'
          : 'About everyone with no earlier suspicion.'));
      result.append(el('h4', {}, '1. What the access gate decided'));
      result.append(r.decisions.length
        ? el('ul', {}, r.decisions.map((d) => el('li', {}, el('b', {}, OUTCOME[d.outcome] || d.outcome),
          ' at ' + stamp(d.at) + '. Chance this is an attack: ' + d.pAttack
          + (d.reasons ? '. Why: ' + d.reasons : d.signals ? '. Signals: ' + d.signals : '') + '.')))
        : el('p', {}, p.noLogin || 'No login in this attack yet.'));
      result.append(el('h4', {}, '2. What the SOC raised'));
      if (!r.alerts.length) {
        result.append(el('p', {}, 'Nothing yet. ' + (p.wait || 'The attack is still playing out.')));
        return;
      }
      for (const a of r.alerts) result.append(alertBox(a, l));
    });
  }

  /** One alert in plain words, with the actions right next to it: no searching. */
  function alertBox(a, l) {
    const out = el('p', { class: 'lab-message', role: 'status' });
    const verdict = async (outcome, label) => {
      out.className = 'lab-message';
      out.textContent = 'Signing...';
      try {
        const r = await mainApi.verdict(a.alertId, outcome);
        const res = r.result || {};
        out.className = r.socStatus === 200 ? 'lab-good' : 'lab-bad';
        out.textContent = r.socStatus === 200
          ? label + '. ' + plainResult(res)
          : 'The SOC refused: ' + (res.message || res.error || r.socStatus);
        if (r.socStatus === 200 && res.status !== 'AWAITING_SECOND_ANALYST') handledOthers(box);
      } catch (e) {
        out.className = e && e.status === 403 ? 'lab-message' : 'lab-bad';
        out.textContent = verdictProblem(e);
      }
    };
    const box = el('div', { class: 'lab-alert' },
      el('p', {}, el('b', {}, LEVEL[a.priority] || a.priority), '  ' + a.rule),
      a.summary ? el('p', {}, a.summary) : null,
      a.reasons.length ? el('p', { class: 'lab-kind' }, 'Why: ' + a.reasons.slice(0, 3).join('; ')) : null,
      el('p', { class: 'lab-kind' }, a.actionable
        ? 'Dwarpal may act on this alert once an analyst confirms it.'
        : 'Watch only: the evidence is not strong enough for Dwarpal to act by itself. A person decides.'),
      el('div', { class: 'lab-row' },
        canSign() ? button(a.actionable ? 'Confirm attack and respond' : 'Confirm attack', () => verdict('TRUE_POSITIVE', 'Confirmed'), { class: 'primary' }) : null,
        canSign() ? button('Not an attack', () => verdict('FALSE_POSITIVE', 'Closed as not an attack')) : null,
        button('Open the case', () => openCase(l))),
      canSign() ? null : el('p', { class: 'lab-kind' }, 'Analysts (ana, ben) sign decisions. Sign in as one of them to respond; as a lead you oversee.'),
      out);
    return box;
  }

  /** One decision closes the whole case, so the other alerts of this attack need nothing more. */
  function handledOthers(done) {
    for (const other of result.querySelectorAll('.lab-alert')) {
      if (other === done) continue;
      const row = other.querySelector('.lab-row');
      if (row) row.querySelectorAll('button.primary, button:not(:last-child)').forEach((b) => b.remove());
      const p = other.querySelector('.lab-message');
      if (p && !p.textContent) p.textContent = 'Handled: your decision above covers this alert too (same case).';
    }
  }

  function canSign() {
    const s = shell.me.signing;
    return !s || s.canSign !== false;
  }

  function plainResult(res) {
    const parts = [];
    if (res.status === 'AWAITING_SECOND_ANALYST') {
      parts.push('This touches a protected person or device, so a second analyst must confirm it. They see it in their Notices.');
    } else if (res.isolated && res.isolated.length) {
      parts.push('Cut off the network: ' + res.isolated.join(', ') + '.');
    }
    if (typeof res.actions === 'number' && res.status !== 'AWAITING_SECOND_ANALYST') {
      parts.push(res.actions + ' action' + (res.actions === 1 ? '' : 's') + ' taken.');
    }
    if (res.message && res.status !== 'AWAITING_SECOND_ANALYST') parts.push('(' + res.message + ')');
    return parts.join(' ');
  }

  /** The case about the launch's laptop or person: open ones first, the most urgent first. */
  async function openCase(l) {
    try {
      const all = (await mainApi.cases()).cases;
      const ids = new Set([l.person, ...(l.devices || [])].filter(Boolean));
      const order = { P1: 1, P2: 2, P3: 3, P4: 4 };
      const hit = all.filter((c) => ids.has(c.key.id)).sort((x, y) => (x.state === y.state ? 0 : x.state === 'OPEN' ? -1 : 1)
        || order[x.priority] - order[y.priority])[0];
      if (hit) shell.navigate('#/case/' + encodeURIComponent(hit.id));
      else say('No case about ' + [...ids].join(', ') + ' yet.', true);
    } catch (e) {
      say(e && e.message ? e.message : 'Could not open the case.', true);
    }
  }

  async function loadJournal() {
    await act(api.get('launches'), (r) => {
      clear(journal);
      if (!r.launches.length) return;
      journal.append(el('h3', {}, 'Started so far'));
      journal.append(table(['#', 'Attack', 'By', 'Target', ''], r.launches.slice().reverse().slice(0, 8).map((l) => [
        String(l.number), (PLAIN[l.scenario] || {}).title || l.scenario, l.by, l.person || '-',
        button('Show results', () => {
          lastLaunch = l.number;
          result.removeAttribute('data-sig');
          showReport(l.number);
        })])));
    });
  }

  // ---- sandbox ----------------------------------------------------------------------------------------
  function drawFindings(box, r) {
    box.append(el('p', { class: r.accepted ? 'lab-good' : 'lab-bad' },
      (r.accepted ? 'Accepted. ' : 'Refused. ') + (r.note || '')));
    if (r.findings.length) {
      box.append(table(['Level', 'Where', 'Message'], r.findings.map((f) => [f.level, f.where, f.message])));
    }
  }

  function sandboxView(examples) {
    const rule = el('textarea', { rows: 14, cols: 80, spellcheck: false, 'aria-label': 'correlation rule (YAML)' });
    const play = el('textarea', { rows: 10, cols: 80, spellcheck: false, 'aria-label': 'playbook (YAML)' });
    const ruleOut = el('div', { class: 'lab-out' });
    const playOut = el('div', { class: 'lab-out' });
    const pick = (kind, area) => {
      const s = el('select', { 'aria-label': 'example ' + kind },
        el('option', { value: '' }, 'Load an example...'),
        examples.filter((x) => x.kind === kind).map((x) => el('option', { value: x.id }, x.title + ' (' + x.expect + ')')));
      s.addEventListener('change', () => {
        const x = examples.find((e) => e.id === s.value);
        if (x) {
          area.value = x.yaml;
          say(x.teaches);
        }
      });
      return s;
    };
    const runRule = (run) => act(api.post('sandbox/rule', { yaml: rule.value, run }), (r) => {
      clear(ruleOut);
      drawFindings(ruleOut, r);
      if (r.ran) {
        ruleOut.append(el('p', {}, 'Read ' + r.eventsRead + ' recorded events; the rule would have raised ' + r.alerts + ' alerts.'));
        ruleOut.append(table(['Rule', 'Matched', 'Fired', 'Suppressed'], r.stats.map((s) => [s.rule, s.matched, s.fired, s.suppressed])));
        if (r.sample.length) {
          ruleOut.append(table(['Rule', 'Severity', 'At', 'About', 'Summary'],
            r.sample.map((s) => [s.rule, s.severity, s.at, s.entities.join(', '), s.summary])));
        }
        if (r.silent.length) ruleOut.append(el('p', {}, 'Matched nothing: ' + r.silent.join(', ')));
      }
    });
    const runPlay = () => act(api.post('sandbox/playbook', { yaml: play.value }), (r) => {
      clear(playOut);
      drawFindings(playOut, r);
      if (r.plans.length) {
        playOut.append(table(['Rule', 'What it would do'], r.plans.map((p) => [p.rule, p.steps.join('; ') || 'nothing (people decide)'])));
      }
    });
    return el('div', {},
      el('p', {}, 'Nothing here touches the live lab. A rule runs on a private copy of the recorded events; a playbook is only checked, never installed.'),
      el('h3', {}, 'Correlation rule'), pick('rule', rule), rule,
      el('div', { class: 'lab-row' }, button('Check', () => runRule(false)), button('Check and run on recorded events', () => runRule(true))), ruleOut,
      el('h3', {}, 'Playbook'), pick('playbook', play), play,
      el('div', { class: 'lab-row' }, button('Check', runPlay)), playOut);
  }

  // ---- export -----------------------------------------------------------------------------------------
  function exportView() {
    return el('div', {}, el('p', {}, 'A sanitised JSON replay of this run: pseudonyms for people, devices and addresses, no keys, no host names.'),
      button('Export this run', async () => {
        const doc = await act(api.get('export'));
        if (doc === null) return;
        const text = JSON.stringify(doc, null, 2);
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        const a = el('a', { href: url, download: 'dwarpal-run.json' }, 'Download dwarpal-run.json');
        clear(exportBox);
        exportBox.append(a);
        say('The export is ready.');
      }), exportBox);
  }

  // ---- page -------------------------------------------------------------------------------------------
  const advanced = el('details', {}, el('summary', {}, 'Advanced: write your own detection rule, or export this run'),
    el('h3', {}, 'Write your own rule or playbook'), sandbox,
    el('h3', {}, 'Export'), exportView());
  root.append(el('h2', {}, 'Scenario lab'),
    el('p', {}, 'Start one of three attacks on a made-up company and watch Dwarpal handle it. Everything is on this page: '
      + 'what the gate decided, what the SOC raised, and the buttons to respond.'),
    status, controls(), message,
    scenarios, result, journal, advanced);

  (async () => {
    await act(api.get('scenarios'), (r) => r.scenarios.forEach((s) => scenarios.append(card(s))));
    await act(api.get('sandbox/examples'), (r) => sandbox.append(sandboxView(r.examples)));
    await refreshStatus();
    await loadJournal();
  })();
  timer = setInterval(() => {
    refreshStatus();
    if (lastLaunch) showReport(lastLaunch);
  }, 5000);
  return () => clearInterval(timer);
}

export default { id: 'lab', title: 'Scenario lab', requires: 'ANALYST', view };
