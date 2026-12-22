{
const sb = window.supabase.createClient(window.APP_CONFIG.supabaseUrl, window.APP_CONFIG.supabaseAnonKey);
const FN = window.APP_CONFIG.supabaseUrl + '/functions/v1';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $('#view');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '–');
const when = (t) => t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const yesv = (v) => /^(yes|true|1)$/i.test(String(v || ''));

// Plain-language status names
const PERSON = { queued: ['Waiting', 'wait'], in_sequence: ['In progress', 'go'], finished: ['Finished, no reply', 'muted'], replied: ['Replied', 'hot'], booked: ['Booked a call', 'hot'], not_interested: ['Not interested', 'muted'], unsubscribed: ['Unsubscribed', 'bad'], bounced: ['Bounced', 'bad'], stopped: ['Test sent', 'muted'] };
const CAMP = { draft: ['Draft', 'muted'], active: ['Sending', 'go'], paused: ['Paused', 'wait'], finished: ['Finished', 'muted'] };
const EVENT = { open: ['Opened', 'muted'], click: ['Clicked', 'go'], reply: ['Replied', 'hot'], not_interested: ['Not interested', 'muted'], booked: ['Booked a call', 'hot'], bounce: ['Bounced', 'bad'], unsubscribe: ['Unsubscribed', 'bad'] };
const pill = (map, s) => { const [l, c] = map[s] || [String(s), 'muted']; return `<span class="badge b-${c}">${esc(l)}</span>`; };

function toast(msg, isErr) {
  const t = document.createElement('div'); t.className = 'toast' + (isErr ? ' bad' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), isErr ? 7000 : 4000);
}
async function q(p) { const { data, error } = await p; if (error) { toast(error.message, true); throw error; } return data; }
async function getSettings() { return Object.fromEntries((await q(sb.from('settings').select('key,value'))).map((r) => [r.key, r.value])); }

// ---------- auth ----------
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  const { data: admin } = await sb.rpc('is_admin');
  if (!admin) { await sb.auth.signOut(); return showLogin('This account does not have access to this platform.'); }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#who').textContent = session.user.email; $('#who').title = session.user.email; $('#av').textContent = (session.user.email[0] || '?').toUpperCase();
  route();
}
function showLogin(msg) { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); if (msg) $('#loginMsg').textContent = msg; }
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#loginMsg').textContent = 'Signing in...';
  const { error } = await sb.auth.signInWithPassword({ email: $('#em').value.trim(), password: $('#pw').value });
  if (error) { $('#loginMsg').textContent = error.message; return; }
  $('#loginMsg').textContent = ''; boot();
});
$('#signupBtn').addEventListener('click', async () => {
  const email = $('#em').value.trim(), password = $('#pw').value;
  if (!email || password.length < 8) { $('#loginMsg').textContent = 'Enter your email and a password of at least 8 characters.'; return; }
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) { $('#loginMsg').textContent = error.message; return; }
  $('#loginMsg').textContent = data.session ? '' : 'Account created. Check your email to confirm it, then sign in.';
  if (data.session) boot();
});
$('#logout').addEventListener('click', async () => { await sb.auth.signOut(); showLogin(); });

// ---------- routing ----------
const routes = { home, outreach, campaigns, campaign, new: newCampaign, contacts, settings };
function route() {
  const [name, ...args] = (location.hash.slice(1) || 'home').split('/');
  const nav = { campaign: 'campaigns', new: 'campaigns' }[name] || name;
  $$('nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + nav));
  view.innerHTML = '<p class="note">Loading...</p>';
  window.scrollTo(0, 0);
  (routes[name] || home)(...args).catch((e) => { console.error(e); view.innerHTML = `<p class="err">Something went wrong: ${esc(e.message || e)}</p>`; });
}
window.addEventListener('hashchange', () => { if (!$('#app').classList.contains('hidden')) route(); });
view.addEventListener('click', (e) => { const tr = e.target.closest('[data-href]'); if (tr && !e.target.closest('button,a,input,select,label')) location.hash = tr.dataset.href; });

// ---------- shared bits ----------
const tip = $('#tip');
function barChart(rows, key, label, alt) {
  const max = Math.max(1, ...rows.map((r) => Number(r[key])));
  const d = (x) => new Date(x + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const bars = rows.map((r) => { const v = Number(r[key]); return `<i class="${v ? '' : 'zero'}" style="height:${Math.max(1, (100 * v) / max)}%" data-t="${esc(d(r.day))}: ${fmt(v)} ${esc(label)}"></i>`; }).join('');
  return `<div class="chart${alt ? ' alt' : ''}" role="img" aria-label="${esc(label)} per day"><span class="max">${fmt(max)}</span>${bars}</div><div class="axis"><span>${d(rows[0].day)}</span><span>${d(rows[rows.length - 1].day)}</span></div>`;
}
document.addEventListener('mousemove', (e) => {
  const t = e.target.closest && e.target.closest('.chart i');
  if (!t) { tip.style.display = 'none'; return; }
  tip.textContent = t.dataset.t; tip.style.display = 'block';
  tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + 'px'; tip.style.top = (e.clientY - 34) + 'px';
});
function capFor(i, ramp) {
  const r = String(ramp || '5,10,15,20').split(',').map(Number);
  const week = Math.max(0, Math.floor((Date.now() - Date.parse(i.start_date)) / (7 * 864e5)));
  return Math.min(i.max_daily, r[Math.min(week, r.length - 1)] ?? i.max_daily);
}
const hourLabel = (h) => (Number(h) === 24 ? 'midnight' : String(h).padStart(2, '0') + ':00');
const DAYNAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function scheduleText(S) {
  const days = String(S.send_days || '').split(',').map(Number).filter(Boolean);
  const dtxt = days.join(',') === '1,2,3,4,5' ? 'Mon–Fri' : days.length === 7 ? 'every day' : days.map((x) => DAYNAMES[x]).join(', ');
  return `${hourLabel(S.send_window_start)}–${hourLabel(S.send_window_end)} in each person's time zone, ${dtxt}`;
}
function renderEmail(text, vars, S) {
  return esc(String(text || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, k) => (k === 'booking_link' ? (S.booking_link || '[booking link]') : (vars[k] ?? '')))).replace(/(https?:\/\/[^\s<]+)/g, '<a>$1</a>').replace(/\n/g, '<br>');
}
function previewBox(step, vars, S, fromName) {
  return `<div class="mail"><div class="mh"><div><b>${esc(fromName || 'You')}</b> <span class="note">to ${esc(vars.email || 'contact')}</span></div><div class="ms">${renderEmail(step.subject, vars, S) || '<span class="note">(no subject)</span>'}</div></div>
    <div class="mb2">${renderEmail(step.body, vars, S)}<div class="mf">--<br>${esc(S.sender_footer || '')}<br>Not useful? <a>Unsubscribe</a> and I won't email you again.</div></div></div>`;
}
const sampleVars = (c) => ({ first_name: 'Sarah', last_name: 'Miller', company: 'Bright Smile Dental', niche: 'dental clinic', city: 'Austin', country: 'United States', website: 'brightsmile.com', personal_line: 'I saw you just opened a second location.', email: 'sarah@brightsmile.com', ...(c?.custom || {}), ...Object.fromEntries(Object.entries(c || {}).filter(([k, v]) => v && typeof v !== 'object')) });

// ---------- home ----------
let RANGE = 30;
async function home() {
  const [days, camps, inb, events, S, lists] = await Promise.all([
    q(sb.from('daily_stats').select('*').order('day')),
    q(sb.from('campaign_stats').select('*').order('created_at', { ascending: false })),
    q(sb.from('inbox_today').select('*')),
    q(sb.from('events').select('type,created_at,contacts(email,first_name,company)').order('created_at', { ascending: false }).limit(10)),
    getSettings(),
    sb.from('lists').select('id', { count: 'exact', head: true }),
  ]);
  const sc = await scoreboard();
  const accounts = inb.filter((i) => i.active && i.email_address);
  const checks = [
    ['Add a Gmail account to send from', accounts.length > 0, '#settings/accounts'],
    ['Add your business address to the email footer', S.sender_footer && !/\[your business address\]/i.test(S.sender_footer), '#settings'],
    ['Say where reply alerts should go', !!S.notify_email, '#settings'],
    ['Launch your first campaign', camps.some((c) => c.status !== 'draft'), '#new'],
  ];
  const todo = checks.filter((c) => !c[1]).length;
  const paused = yesv(S.sending_paused);
  const top = `<div class="head"><div><h1 class="d">Home</h1><p class="sub">${paused ? '<span class="badge b-wait">Sending paused</span>' : '<span class="badge b-go">Sending on</span>'} &nbsp;${fmt(accounts.length)} sending ${accounts.length === 1 ? 'account' : 'accounts'} · ${fmt(camps.filter((c) => c.status === 'active').length)} campaigns sending</p></div>
    <a class="btn primary big" href="#new">+ New campaign</a></div>
    ${todo ? `<div class="card setup"><div class="row"><h3>Get set up</h3><span class="note">${checks.length - todo} of ${checks.length} done</span></div>
      <ol>${checks.map(([t, ok, href]) => `<li class="${ok ? 'done' : ''}"><span class="ck">${ok ? '✓' : ''}</span>${ok ? esc(t) : `<a href="${href}">${esc(t)}</a>`}</li>`).join('')}</ol></div>` : ''}
    <div class="card weekcard"><div class="ch"><h3>This week</h3><a href="#outreach">Log outreach →</a></div>${scoreTiles(sc, true)}${Number(sc.follow_ups_due) ? `<p class="warnrow" style="margin:10px 0 0">⚠ ${fmt(sc.follow_ups_due)} follow-ups due. <a href="#outreach">Open Outreach</a></p>` : ''}</div>`;
  if (!camps.length) {
    view.innerHTML = top + `<div class="empty card"><h2 class="d">Send your first campaign</h2><p>Upload a CSV, write your emails (we've drafted them for you), and launch. Replies, clicks and booked calls show up here.</p><a class="btn primary big" href="#new">+ New campaign</a></div>`;
    return;
  }
  const cur = days.slice(-RANGE), prev = days.slice(-2 * RANGE, -RANGE);
  const sum = (rows, k) => rows.reduce((a, r) => a + Number(r[k]), 0);
  const v = (k) => sum(cur, k), pv = (k) => sum(prev, k);
  const sent = v('sent'), psent = pv('sent');
  const rate = (a, b) => (b ? (100 * a) / b : 0);
  const delta = (now, before, isRate) => {
    if (prev.length !== RANGE || (!now && !before)) return '';
    const dd = now - before; if (Math.abs(dd) < (isRate ? 0.05 : 0.5)) return '<em class="flat">same as before</em>';
    return `<em class="${dd > 0 ? 'up' : 'down'}">${dd > 0 ? '▲' : '▼'} ${isRate ? Math.abs(dd).toFixed(1) + ' pts' : fmt(Math.abs(dd))}</em> <small>vs previous ${RANGE} days</small>`;
  };
  const tile = (label, value, sub, d, hot) => `<div class="tile${hot ? ' hot' : ''}"><span class="tl">${label}</span><b>${value}</b><span>${sub}</span>${d ? `<span class="dl">${d}</span>` : ''}</div>`;
  const funnel = [['Sent', sent], ['Opened', v('opened')], ['Clicked', v('clicked')], ['Replied', v('replied')], ['Booked', v('booked')]];
  view.innerHTML = top + `
    <div class="row" style="margin-bottom:10px"><div class="seg" role="group" aria-label="Date range">${[7, 30, 90].map((n) => `<button data-r="${n}" class="${n === RANGE ? 'on' : ''}">Last ${n} days</button>`).join('')}</div></div>
    <div class="tiles">
      ${tile('Emails sent', fmt(sent), `${fmt(v('bounced'))} bounced`, delta(sent, psent))}
      ${tile('Replies', fmt(v('replied')), sent ? rate(v('replied'), sent).toFixed(1) + '% of emails sent' : 'none yet', delta(v('replied'), pv('replied')), true)}
      ${tile('Calls booked', fmt(v('booked')), 'from your campaigns', delta(v('booked'), pv('booked')), true)}
      ${tile('Clicks', fmt(v('clicked')), sent ? rate(v('clicked'), sent).toFixed(1) + '% clicked a link' : '–', delta(v('clicked'), pv('clicked')))}
      ${tile('Opens', fmt(v('opened')), sent ? rate(v('opened'), sent).toFixed(1) + '% (approximate)' : '–', '')}
    </div>
    <div class="grid3">
      <div class="card span2"><div class="ch"><h3>Emails sent per day</h3></div>${barChart(cur, 'sent', 'sent')}</div>
      <div class="card"><h3>From email to booked call</h3>
        <div class="funnel">${funnel.map(([l, n], i) => `<div class="fr"><span>${l}</span><div class="fb"><i style="width:${sent ? Math.max(n ? 2 : 0, (100 * n) / sent) : 0}%" class="${i >= 3 ? 'hot' : ''}"></i></div><b>${fmt(n)}</b></div>`).join('')}</div>
        <p class="note" style="margin-top:12px">Opens are rough (some apps load images automatically). Trust replies and clicks.</p></div>
    </div>
    <div class="grid3">
      <div class="card span2"><div class="ch"><h3>Campaigns</h3><a href="#campaigns">See all →</a></div>${campaignList(camps.slice(0, 5))}</div>
      <div class="card"><div class="ch"><h3>Latest activity</h3></div><ul class="feed">
        ${events.map((e) => `<li>${pill(EVENT, e.type)}<span class="who">${esc(e.contacts?.first_name || e.contacts?.email || '')}${e.contacts?.company ? ` <span class="note">${esc(e.contacts.company)}</span>` : ''}</span><time>${when(e.created_at)}</time></li>`).join('') || '<li class="note">Nothing yet.</li>'}
      </ul></div>
    </div>`;
  $$('.seg button').forEach((b) => b.onclick = () => { RANGE = Number(b.dataset.r); home(); });
}

function campaignList(camps) {
  if (!camps.length) return '<p class="note">No campaigns yet.</p>';
  return `<div class="clist">${camps.map((c) => `<div class="citem" data-href="#campaign/${c.id}">
    <div class="cname"><b>${esc(c.name)}</b>${pill(CAMP, c.status)}</div>
    <div class="cnums"><span><b>${fmt(c.enrolled)}</b> people</span><span><b>${fmt(c.sent)}</b> sent</span><span><b>${fmt(c.replied)}</b> replied</span><span><b>${fmt(c.booked)}</b> booked</span></div>
    <div class="cbar" title="${fmt(c.enrolled - c.active_contacts)} of ${fmt(c.enrolled)} finished"><i style="width:${c.enrolled ? (100 * (c.enrolled - c.active_contacts)) / c.enrolled : 0}%"></i></div></div>`).join('')}</div>`;
}

// ---------- campaigns ----------
const DEFAULT_STEPS = [
  { subject: '{{first_name}}: quick idea for {{company}}', body: "Hi {{first_name}},\n\n{{personal_line}}\n\nI build AI automations for {{niche}} businesses: missed-call text-back, instant replies to new leads, and booking reminders that run day and night.\n\nWould it be useful if I sent you a 2-minute video showing how this would work for {{company}}?\n\nAftab" },
  { subject: 'Re: {{first_name}}: quick idea for {{company}}', body: "Hi {{first_name}},\n\nJust following up. Every new enquiry gets a reply in under a minute, day or night, and the call goes straight into your calendar.\n\nWant me to show you what that would look like for {{company}}?\n\nAftab" },
  { subject: 'Re: {{first_name}}: quick idea for {{company}}', body: "Hi {{first_name}},\n\nIf this isn't a priority right now, no problem. If it is, you can pick a time here: {{booking_link}}\n\nAftab" },
  { subject: 'Closing the loop', body: "Hi {{first_name}},\n\nI won't keep filling your inbox. If you ever want help automating follow-ups or bookings at {{company}}, just reply and I'll take it from there.\n\nAll the best,\nAftab" },
];
async function campaigns() {
  const camps = await q(sb.from('campaign_stats').select('*').order('created_at', { ascending: false }));
  view.innerHTML = `<div class="head"><div><h1 class="d">Campaigns</h1><p class="sub">Each campaign sends a short series of emails to the people you choose, and stops for anyone who replies.</p></div><a class="btn primary big" href="#new">+ New campaign</a></div>
    ${camps.length ? `<div class="card">${campaignList(camps)}</div>` : `<div class="empty card"><h2 class="d">No campaigns yet</h2><p>Create one in three steps: who, what, launch.</p><a class="btn primary big" href="#new">+ New campaign</a></div>`}`;
}

// ---------- upload helper (used by the wizard and Contacts) ----------
const FIELDS = { email: ['email', 'e-mail', 'email address', 'emailaddress', 'mail', 'work email'], first_name: ['first name', 'firstname', 'first', 'given name'], last_name: ['last name', 'lastname', 'last', 'surname', 'family name'], full_name: ['name', 'full name', 'fullname', 'contact name', 'contact'], company: ['company', 'company name', 'business', 'business name', 'organization', 'organisation', 'account name'], website: ['website', 'url', 'web', 'site', 'domain', 'company website'], niche: ['niche', 'industry', 'category', 'sector', 'business type'], city: ['city', 'town', 'location'], country: ['country', 'country name'], timezone: ['timezone', 'time zone', 'tz'], personal_line: ['personal line', 'icebreaker', 'first line', 'personalization', 'personalisation', 'opener'], consent_date: ['consent date', 'opt-in date', 'optin date', 'subscribed', 'signup date'] };
const FIELD_LABEL = { email: 'Email', first_name: 'First name', last_name: 'Last name', full_name: 'Full name', company: 'Company', website: 'Website', niche: 'Industry', city: 'City', country: 'Country', timezone: 'Time zone', personal_line: 'Personal line', consent_date: 'Consent date' };
const norm = (s) => String(s || '').trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
function guessMap(cols) {
  const m = {};
  for (const [f, al] of Object.entries(FIELDS)) m[f] = cols.find((c) => norm(c) === norm(f) || al.includes(norm(c))) || '';
  return m;
}
function mapRows(rows, map) {
  const used = new Set(Object.values(map).filter(Boolean));
  return rows.map((r) => {
    const o = {};
    for (const f of Object.keys(FIELDS)) if (map[f]) o[f] = String(r[map[f]] ?? '').trim();
    if (!o.first_name && o.full_name) { const p = o.full_name.split(/\s+/); o.first_name = p.shift(); o.last_name = o.last_name || p.join(' '); }
    delete o.full_name;
    const custom = {};
    for (const c of Object.keys(r)) if (!used.has(c) && c) custom[c.trim().toLowerCase().replace(/\W+/g, '_')] = String(r[c] ?? '').trim();
    o.custom = custom; return o;
  });
}
async function importRows(listName, mapped, source, onProgress) {
  const tot = { added: 0, already_in_database: 0, invalid: 0, duplicates_in_file: 0, blocked_country: 0, unsubscribed: 0 };
  let listId = null;
  for (let i = 0; i < mapped.length; i += 500) {
    onProgress && onProgress(Math.min(i + 500, mapped.length), mapped.length);
    const r = await q(sb.rpc('import_contacts', { p_list_name: listName, p_rows: mapped.slice(i, i + 500), p_source: source, p_list_id: listId }));
    listId = r.list_id; for (const k of Object.keys(tot)) tot[k] += r[k] || 0;
  }
  return { listId, ...tot };
}
// Renders a drop zone into el; calls onParsed({rows, cols, map, fileName})
function dropZone(el, onParsed) {
  el.innerHTML = `<label class="drop"><input type="file" accept=".csv,text/csv"><b>Choose a CSV file</b><span>or drag it here. It needs an email column; names, company and so on are picked up automatically.</span></label>`;
  const inp = $('input', el), lab = $('.drop', el);
  const take = (f) => f && Papa.parse(f, { header: true, skipEmptyLines: true, complete: (r) => {
    const cols = r.meta.fields || []; const map = guessMap(cols);
    if (!r.data.length) { toast('That file has no rows.', true); return; }
    onParsed({ rows: r.data, cols, map, fileName: f.name });
  } });
  inp.onchange = () => take(inp.files[0]);
  lab.ondragover = (e) => { e.preventDefault(); lab.classList.add('over'); };
  lab.ondragleave = () => lab.classList.remove('over');
  lab.ondrop = (e) => { e.preventDefault(); lab.classList.remove('over'); take(e.dataTransfer.files[0]); };
}
function matchSummary(up) {
  const found = Object.entries(up.map).filter(([f, c]) => c && f !== 'consent_date').map(([f]) => FIELD_LABEL[f]);
  return `<div class="found"><b>${fmt(up.rows.length)} people</b> in ${esc(up.fileName)} ${up.map.email ? '' : '<span class="err">· no email column found, choose it below</span>'}
    <div class="chips">${found.map((x) => `<span class="chip">✓ ${esc(x)}</span>`).join('')}</div></div>
    <details ${up.map.email ? '' : 'open'}><summary>Change which column is which</summary><div class="map">${Object.keys(FIELDS).map((f) => `<div><label>${FIELD_LABEL[f]}${f === 'email' ? ' *' : ''}</label><select data-f="${f}"><option value="">(not used)</option>${up.cols.map((c) => `<option ${c === up.map[f] ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>`).join('')}</div>
    <p class="note">Other columns are kept too, and you can use them in emails as {{column_name}}.</p></details>`;
}
function bindMap(el, up, after) { $$('select[data-f]', el).forEach((s) => s.onchange = () => { up.map[s.dataset.f] = s.value; after && after(); }); }

// ---------- new campaign wizard ----------
let W = null;
async function newCampaign() {
  if (!W) W = { step: 1, source: 'upload', up: null, listIds: [], listName: '', consent: false, name: '', followUp: 7, steps: DEFAULT_STEPS.map((s) => ({ ...s })), cur: 0, campaignId: null };
  const [lists, S, inb] = await Promise.all([q(sb.from('list_stats').select('*').order('created_at', { ascending: false })), getSettings(), q(sb.from('inbox_today').select('*'))]);
  const accounts = inb.filter((i) => i.active && i.email_address);
  const stepper = `<ol class="stepper">${['Who', 'Emails', 'Review and launch'].map((t, i) => `<li class="${W.step === i + 1 ? 'on' : W.step > i + 1 ? 'done' : ''}"><span>${W.step > i + 1 ? '✓' : i + 1}</span>${t}</li>`).join('')}</ol>`;
  const head = `<div class="head"><div><p class="note"><a href="#campaigns">← Campaigns</a></p><h1 class="d">New campaign</h1></div><button class="ghost" id="wCancel">Discard</button></div>${stepper}`;
  const sample = async () => {
    if (W.source === 'upload' && W.up) return sampleVars(mapRows([W.up.rows[0]], W.up.map)[0]);
    if (W.listIds.length) {
      const { data } = await sb.from('list_members').select('contacts(*)').eq('list_id', W.listIds[0]).limit(1);
      if (data?.[0]?.contacts) return sampleVars(data[0].contacts);
    }
    return sampleVars();
  };
  const peopleCount = () => W.source === 'upload' ? (W.up?.rows.length || 0) : lists.filter((l) => W.listIds.includes(l.id)).reduce((a, l) => a + Number(l.contacts), 0);

  if (W.step === 1) {
    view.innerHTML = head + `<div class="card wcard"><h2>Who should get this campaign?</h2>
      <div class="choices"><label class="choice ${W.source === 'upload' ? 'on' : ''}"><input type="radio" name="src" value="upload" ${W.source === 'upload' ? 'checked' : ''}><b>Upload a CSV</b><span>A new list of people</span></label>
      <label class="choice ${W.source === 'list' ? 'on' : ''} ${lists.length ? '' : 'off'}"><input type="radio" name="src" value="list" ${W.source === 'list' ? 'checked' : ''} ${lists.length ? '' : 'disabled'}><b>Use a saved list</b><span>${lists.length ? fmt(lists.length) + ' lists saved' : 'None yet'}</span></label></div>
      <div id="src"></div></div>
      <div class="wnav"><span></span><button class="primary big" id="wNext">Next: write emails →</button></div>`;
    const src = $('#src');
    const drawUpload = () => {
      if (!W.up) { src.innerHTML = '<div id="dz"></div>'; dropZone($('#dz'), (up) => { W.up = up; W.listName = up.fileName.replace(/\.csv$/i, ''); drawUpload(); }); return; }
      src.innerHTML = matchSummary(W.up) + `<div class="two" style="margin-top:14px"><div class="fld"><label for="lname">Save this list as</label><input id="lname" value="${esc(W.listName)}"></div><div class="fld"><label>&nbsp;</label><button class="ghost" id="reup">Choose a different file</button></div></div>
        <label class="tick"><input type="checkbox" id="consent" ${W.consent ? 'checked' : ''}> Everyone on this list agreed to receive emails from me</label>`;
      bindMap(src, W.up, drawUpload);
      $('#lname').oninput = (e) => W.listName = e.target.value;
      $('#consent').onchange = (e) => W.consent = e.target.checked;
      $('#reup').onclick = () => { W.up = null; drawUpload(); };
    };
    const drawLists = () => {
      src.innerHTML = `<div class="lists">${lists.map((l) => `<label class="lrow"><input type="checkbox" value="${l.id}" ${W.listIds.includes(l.id) ? 'checked' : ''}><b>${esc(l.name)}</b><span class="note">${fmt(l.contacts)} people · ${when(l.created_at)}</span></label>`).join('')}</div>`;
      $$('input', src).forEach((c) => c.onchange = () => { W.listIds = $$('input:checked', src).map((x) => x.value); });
    };
    (W.source === 'upload' ? drawUpload : drawLists)();
    $$('input[name=src]').forEach((r) => r.onchange = () => { W.source = r.value; newCampaign(); });
    $('#wNext').onclick = () => {
      if (W.source === 'upload') {
        if (!W.up) return toast('Choose a CSV file first.', true);
        if (!W.up.map.email) return toast('Choose which column has the email address.', true);
        if (!W.consent) return toast('Please confirm everyone on the list agreed to get your emails.', true);
      } else if (!W.listIds.length) return toast('Tick at least one list.', true);
      if (!W.name) W.name = (W.source === 'upload' ? W.listName : lists.find((l) => l.id === W.listIds[0])?.name || 'Campaign') + ' – ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      W.step = 2; newCampaign();
    };
  }

  if (W.step === 2) {
    const vars = await sample();
    view.innerHTML = head + `<div class="card wcard"><div class="two"><div class="fld"><label for="cname">Campaign name</label><input id="cname" value="${esc(W.name)}"></div>
      <div class="fld"><label for="fud">Wait between emails</label><div class="range"><input id="fud" type="number" min="1" max="60" value="${esc(W.followUp)}"><span>days, if no reply</span></div></div></div></div>
      <div class="editor">
        <div class="card"><div class="tabs small">${W.steps.map((_, i) => `<button data-i="${i}" class="${i === W.cur ? 'on' : ''}">Email ${i + 1}</button>`).join('')}<button id="addS" title="Add an email">+</button></div>
          <div class="fld"><label for="subj">Subject</label><input id="subj" value="${esc(W.steps[W.cur].subject)}"></div>
          <div class="fld"><label for="body">Message</label><textarea id="body" rows="12">${esc(W.steps[W.cur].body)}</textarea></div>
          <p class="note vars">Insert: ${['first_name', 'company', 'niche', 'city', 'personal_line', 'booking_link'].map((v) => `<button class="chip" data-v="${v}">${v.replace('_', ' ')}</button>`).join('')}</p>
          ${W.steps.length > 1 ? '<button class="ghost small" id="delS">Remove this email</button>' : ''}</div>
        <div><p class="note" style="margin:0 0 6px">Preview with ${esc(vars.first_name)} ${esc(vars.company ? 'from ' + vars.company : '')}</p><div id="pv">${previewBox(W.steps[W.cur], vars, S, accounts[0]?.sender_name)}</div>
          <p class="note">${W.cur === 0 ? 'Sent first.' : `Sent ${W.followUp} days after email ${W.cur}, only if they haven't replied.`} Links are tracked and an unsubscribe link is added automatically.</p></div>
      </div>
      <div class="wnav"><button class="ghost" id="wBack">← Back</button><button class="primary big" id="wNext">Next: review →</button></div>`;
    const upd = () => { W.steps[W.cur] = { subject: $('#subj').value, body: $('#body').value }; $('#pv').innerHTML = previewBox(W.steps[W.cur], vars, S, accounts[0]?.sender_name); };
    $('#subj').oninput = upd; $('#body').oninput = upd;
    $('#cname').oninput = (e) => W.name = e.target.value;
    $('#fud').oninput = (e) => W.followUp = Math.max(1, Number(e.target.value) || 7);
    $$('.tabs button[data-i]').forEach((b) => b.onclick = () => { upd(); W.cur = Number(b.dataset.i); newCampaign(); });
    $('#addS').onclick = () => { upd(); W.steps.push({ subject: 'Re: ' + (W.steps[0].subject || ''), body: 'Hi {{first_name}},\n\n\n\nAftab' }); W.cur = W.steps.length - 1; newCampaign(); };
    $('#delS') && ($('#delS').onclick = () => { W.steps.splice(W.cur, 1); W.cur = Math.max(0, W.cur - 1); newCampaign(); });
    $$('.vars .chip').forEach((c) => c.onclick = () => { const t = $('#body'), ins = `{{${c.dataset.v}}}`; const p = t.selectionStart ?? t.value.length; t.value = t.value.slice(0, p) + ins + t.value.slice(t.selectionEnd ?? p); t.focus(); upd(); });
    $('#wBack').onclick = () => { upd(); W.step = 1; newCampaign(); };
    $('#wNext').onclick = () => { upd(); if (W.steps.some((s) => !s.subject.trim() || !s.body.trim())) return toast('Every email needs a subject and a message.', true); W.step = 3; newCampaign(); };
  }

  if (W.step === 3) {
    const n = peopleCount();
    const cap = accounts.reduce((a, i) => a + capFor(i, S.ramp), 0);
    const daysNeeded = cap ? Math.ceil(n / cap) : 0;
    const warn = [];
    if (!accounts.length) warn.push(['No sending account is set up yet. Add your Gmail first, or the campaign will wait.', '#settings/accounts', 'Add Gmail account']);
    if (!S.sender_footer || /\[your business address\]/i.test(S.sender_footer)) warn.push(['Your email footer still needs your business address.', '#settings', 'Edit footer']);
    if (W.steps.some((s) => /\{\{\s*booking_link\s*\}\}/.test(s.body)) && !S.booking_link) warn.push(['An email uses {{booking_link}} but no booking link is set.', '#settings', 'Add link']);
    view.innerHTML = head + `<div class="card wcard"><h2>Ready to launch</h2>
      <dl class="summary">
        <dt>Who</dt><dd><b>${fmt(n)} people</b> from ${W.source === 'upload' ? `your upload "${esc(W.listName)}"` : `${W.listIds.length} saved ${W.listIds.length === 1 ? 'list' : 'lists'}`}. Anyone unsubscribed, bounced or in a blocked country is skipped.</dd>
        <dt>Emails</dt><dd><b>${W.steps.length} ${W.steps.length === 1 ? 'email' : 'emails'}</b>, ${W.followUp} days apart. Anyone who replies stops getting them.</dd>
        <dt>From</dt><dd>${accounts.length ? accounts.map((a) => esc(a.email_address)).join(', ') : '<span class="err">No sending account yet</span>'}</dd>
        <dt>When</dt><dd>${esc(scheduleText(S))}. ${cap ? `Your accounts can send about <b>${fmt(cap)} emails a day</b> right now, so everyone gets their first email within about <b>${fmt(daysNeeded)} ${daysNeeded === 1 ? 'day' : 'days'}</b>.` : ''}</dd>
      </dl>
      ${warn.map(([t, href, l]) => `<div class="warnrow"><span>⚠ ${esc(t)}</span><a class="btn small" href="${href}">${l}</a></div>`).join('')}
      <div class="testrow"><div class="fld" style="flex:1"><label for="tmail">Send yourself a test of email 1 first (arrives in about 2 minutes)</label><input id="tmail" type="email" placeholder="you@example.com" value="${esc(S.notify_email || '')}"></div><button id="wTest">Send test</button></div>
    </div>
    <div class="wnav"><button class="ghost" id="wBack">← Back</button><div class="row"><button class="ghost" id="wDraft">Save as draft</button><button class="primary big" id="wGo">Launch campaign</button></div></div>`;
    const saveCampaign = async () => {
      if (!W.campaignId) W.campaignId = (await q(sb.from('campaigns').insert({ name: W.name || 'Campaign', follow_up_days: W.followUp }).select('id').single())).id;
      else await q(sb.from('campaigns').update({ name: W.name, follow_up_days: W.followUp }).eq('id', W.campaignId));
      await q(sb.from('campaign_steps').delete().eq('campaign_id', W.campaignId));
      await q(sb.from('campaign_steps').insert(W.steps.map((s, i) => ({ campaign_id: W.campaignId, step: i + 1, ...s }))));
      return W.campaignId;
    };
    $('#wBack').onclick = () => { W.step = 2; newCampaign(); };
    $('#wTest').onclick = async (e) => {
      const em = $('#tmail').value.trim(); if (!em) return toast('Enter the address to send the test to.', true);
      e.target.disabled = true;
      try { await saveCampaign(); await q(sb.rpc('send_test', { p_campaign: W.campaignId, p_email: em })); toast(`Test queued. It arrives at ${em} in about 2 minutes, if n8n is running.`); } finally { e.target.disabled = false; }
    };
    $('#wDraft').onclick = async () => { const id = await saveCampaign(); W = null; toast('Saved as draft'); location.hash = '#campaign/' + id; };
    $('#wGo').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'Launching...';
      try {
        const id = await saveCampaign();
        let listIds = W.listIds;
        if (W.source === 'upload') {
          const r = await importRows(W.listName, mapRows(W.up.rows, W.up.map), W.up.fileName, (a, b) => { e.target.textContent = `Importing ${fmt(a)} of ${fmt(b)}...`; });
          listIds = [r.listId];
          toast(`${fmt(r.added + r.already_in_database)} people added (${fmt(r.invalid + r.duplicates_in_file + r.blocked_country + r.unsubscribed)} skipped).`);
        }
        const st = await q(sb.rpc('start_campaign', { p_campaign: id, p_list_ids: listIds }));
        W = null; toast(`Launched. ${fmt(st.enrolled)} people will start getting emails in the next sending hours.`);
        location.hash = '#campaign/' + id;
      } catch (err) { e.target.disabled = false; e.target.textContent = 'Launch campaign'; }
    };
  }
  $('#wCancel').onclick = () => { if (confirmLeave()) { W = null; location.hash = '#campaigns'; } };
}
function confirmLeave() { return true; }

// ---------- one campaign ----------
async function campaign(id, tab = 'overview') {
  const [c, steps, S, inb] = await Promise.all([
    q(sb.from('campaign_stats').select('*').eq('id', id).single()),
    q(sb.from('campaign_steps').select('*').eq('campaign_id', id).order('step')),
    getSettings(), q(sb.from('inbox_today').select('*')),
  ]);
  const accounts = inb.filter((i) => i.active && i.email_address);
  const tabs = [['overview', 'Overview'], ['emails', 'Emails'], ['people', `People (${fmt(c.enrolled)})`]];
  view.innerHTML = `<div class="head"><div><p class="note"><a href="#campaigns">← Campaigns</a></p><h1 class="d">${esc(c.name)}</h1>
      <p class="sub">${pill(CAMP, c.status)} &nbsp;${c.started_at ? 'Started ' + when(c.started_at) : 'Not launched yet'} · ${fmt(c.steps)} emails, ${fmt(c.follow_up_days)} days apart</p></div>
      <div class="row">${c.status === 'active' ? '<button id="pause">Pause</button>' : ''}${c.status === 'paused' ? '<button class="primary" id="resume">Resume sending</button>' : ''}${c.status === 'draft' ? '<button class="primary" id="addPeople2">Choose people and launch</button>' : ''}<button class="ghost" id="testBtn">Send me a test</button></div></div>
    <div class="tabs">${tabs.map(([k, l]) => `<a href="#campaign/${id}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div id="tab"></div>
    <dialog id="dlg"></dialog>`;
  const tabEl = $('#tab');
  const dlg = $('#dlg');
  $('#testBtn').onclick = () => {
    dlg.innerHTML = `<form method="dialog" class="dform"><h3>Send me a test</h3><p class="note">Email 1 goes to this address in about 2 minutes, marked [Test]. It doesn't count in your numbers.</p>
      <input id="tm" type="email" required value="${esc(S.notify_email || '')}" placeholder="you@example.com"><div class="row" style="margin-top:12px"><button value="cancel" class="ghost" formnovalidate>Cancel</button><button class="primary" id="tmGo" value="ok">Send test</button></div></form>`;
    dlg.showModal();
    $('#tmGo').onclick = async (e) => { e.preventDefault(); const em = $('#tm').value.trim(); if (!em) return; await q(sb.rpc('send_test', { p_campaign: id, p_email: em })); dlg.close(); toast(`Test queued for ${em}. It arrives in about 2 minutes, if n8n is running.`); };
  };
  $('#pause') && ($('#pause').onclick = async () => { await q(sb.from('campaigns').update({ status: 'paused' }).eq('id', id)); toast('Paused. Nobody gets emails from this campaign until you resume.'); route(); });
  $('#resume') && ($('#resume').onclick = async () => { await q(sb.from('campaigns').update({ status: 'active' }).eq('id', id)); toast('Sending again.'); route(); });
  const openAdd = async () => {
    const lists = await q(sb.from('list_stats').select('*').order('created_at', { ascending: false }));
    dlg.innerHTML = `<form method="dialog" class="dform"><h3>${c.status === 'draft' ? 'Choose people and launch' : 'Add more people'}</h3>
      ${lists.length ? `<div class="lists">${lists.map((l) => `<label class="lrow"><input type="checkbox" value="${l.id}"><b>${esc(l.name)}</b><span class="note">${fmt(l.contacts)} people</span></label>`).join('')}</div>` : '<p class="note">No lists yet. Upload one in Contacts first.</p>'}
      <p class="note">People already in this campaign, unsubscribed or bounced are skipped.</p>
      <div class="row" style="margin-top:12px"><button value="cancel" class="ghost" formnovalidate>Cancel</button><button class="primary" id="addGo" ${lists.length ? '' : 'disabled'}>${c.status === 'draft' ? 'Launch' : 'Add'}</button></div></form>`;
    dlg.showModal();
    $('#addGo').onclick = async (e) => {
      e.preventDefault(); const ids = $$('.lists input:checked', dlg).map((x) => x.value);
      if (!ids.length) return toast('Tick at least one list.', true);
      const r = await q(sb.rpc('start_campaign', { p_campaign: id, p_list_ids: ids })); dlg.close();
      toast(`${fmt(r.enrolled)} people added.`); location.hash = `#campaign/${id}/people`; route();
    };
  };
  $('#addPeople2') && ($('#addPeople2').onclick = openAdd);

  if (tab === 'overview') {
    const [stepStats, events] = await Promise.all([
      q(sb.from('step_stats').select('*').eq('campaign_id', id).order('step')),
      q(sb.from('events').select('type,created_at,contacts(email,first_name,company)').eq('campaign_id', id).order('created_at', { ascending: false }).limit(12)),
    ]);
    const done = c.enrolled - c.active_contacts;
    tabEl.innerHTML = `
      <div class="tiles">
        <div class="tile"><span class="tl">People</span><b>${fmt(c.enrolled)}</b><span>${fmt(c.active_contacts)} still in progress</span></div>
        <div class="tile"><span class="tl">Emails sent</span><b>${fmt(c.sent)}</b><span>${fmt(c.bounced)} bounced</span></div>
        <div class="tile hot"><span class="tl">Replied</span><b>${fmt(c.replied)}</b><span>${pct(c.replied, c.enrolled)} of people</span></div>
        <div class="tile hot"><span class="tl">Booked a call</span><b>${fmt(c.booked)}</b><span>${pct(c.booked, c.enrolled)} of people</span></div>
        <div class="tile"><span class="tl">Clicked</span><b>${fmt(c.clicked)}</b><span>${pct(c.clicked, c.sent)} of emails</span></div>
        <div class="tile"><span class="tl">Unsubscribed</span><b>${fmt(c.unsubscribed)}</b><span>${pct(c.unsubscribed, c.enrolled)} of people</span></div>
      </div>
      <div class="card" style="margin-bottom:12px"><div class="ch"><h3>Progress</h3><span class="note">${fmt(done)} of ${fmt(c.enrolled)} people finished</span></div><div class="cbar big"><i style="width:${c.enrolled ? (100 * done) / c.enrolled : 0}%"></i></div>
        ${c.status === 'active' && !accounts.length ? '<p class="err" style="margin:10px 0 0">No sending account is switched on, so nothing can go out. <a href="#settings/accounts">Add your Gmail</a>.</p>' : ''}
        ${c.status === 'active' && accounts.length ? `<p class="note" style="margin:10px 0 0">Sending ${esc(scheduleText(S))}.</p>` : ''}</div>
      <div class="grid3">
        <div class="card span2"><div class="ch"><h3>How each email did</h3></div>${stepStats.length ? `<div class="scroll"><table><thead><tr><th>Email</th><th class="n">Sent</th><th class="n">Opened</th><th class="n">Clicked</th><th class="n">Replied</th></tr></thead><tbody>
          ${steps.map((st) => { const s = stepStats.find((x) => x.step === st.step) || { sent: 0, opened: 0, clicked: 0, replied: 0 }; return `<tr><td><b>Email ${st.step}</b> <span class="note">${esc(st.subject)}</span></td><td class="n">${fmt(s.sent)}</td><td class="n">${fmt(s.opened)} <span class="note">${pct(s.opened, s.sent)}</span></td><td class="n">${fmt(s.clicked)} <span class="note">${pct(s.clicked, s.sent)}</span></td><td class="n">${fmt(s.replied)} <span class="note">${pct(s.replied, s.sent)}</span></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="note">Numbers appear here once emails go out.</p>'}</div>
        <div class="card"><div class="ch"><h3>Latest activity</h3></div><ul class="feed">${events.map((e) => `<li>${pill(EVENT, e.type)}<span class="who">${esc(e.contacts?.first_name || e.contacts?.email || '')}</span><time>${when(e.created_at)}</time></li>`).join('') || '<li class="note">Nothing yet.</li>'}</ul></div>
      </div>`;
  }

  if (tab === 'emails') {
    let cur = 0; const st = steps.length ? steps.map((s) => ({ subject: s.subject, body: s.body })) : DEFAULT_STEPS.map((s) => ({ ...s }));
    const { data: one } = await sb.from('enrollments').select('contacts(*)').eq('campaign_id', id).eq('is_test', false).limit(1);
    const vars = sampleVars(one?.[0]?.contacts);
    const draw = () => {
      tabEl.innerHTML = `<div class="card" style="margin-bottom:12px"><div class="two"><div class="fld"><label for="cname">Campaign name</label><input id="cname" value="${esc(c.name)}"></div><div class="fld"><label for="fud">Wait between emails</label><div class="range"><input id="fud" type="number" min="1" max="60" value="${esc(c.follow_up_days)}"><span>days, if no reply</span></div></div></div></div>
        <div class="editor"><div class="card"><div class="tabs small">${st.map((_, i) => `<button data-i="${i}" class="${i === cur ? 'on' : ''}">Email ${i + 1}</button>`).join('')}<button id="addS">+</button></div>
          <div class="fld"><label for="subj">Subject</label><input id="subj" value="${esc(st[cur].subject)}"></div>
          <div class="fld"><label for="body">Message</label><textarea id="body" rows="12">${esc(st[cur].body)}</textarea></div>
          <p class="note vars">Insert: ${['first_name', 'company', 'niche', 'city', 'personal_line', 'booking_link'].map((v) => `<button class="chip" data-v="${v}">${v.replace('_', ' ')}</button>`).join('')}</p>
          <div class="row">${st.length > 1 ? '<button class="ghost small" id="delS">Remove this email</button>' : ''}<span class="spacer"></span><button class="primary" id="saveE">Save changes</button></div></div>
          <div><p class="note" style="margin:0 0 6px">Preview with ${esc(vars.first_name)}</p><div id="pv">${previewBox(st[cur], vars, S, accounts[0]?.sender_name)}</div>
          <p class="note">Changes apply to emails not sent yet.</p></div></div>`;
      const upd = () => { st[cur] = { subject: $('#subj').value, body: $('#body').value }; $('#pv').innerHTML = previewBox(st[cur], vars, S, accounts[0]?.sender_name); };
      $('#subj').oninput = upd; $('#body').oninput = upd;
      $$('.tabs.small button[data-i]').forEach((b) => b.onclick = () => { upd(); cur = Number(b.dataset.i); draw(); });
      $('#addS').onclick = () => { upd(); st.push({ subject: 'Re: ' + (st[0]?.subject || ''), body: 'Hi {{first_name}},\n\n\n\nAftab' }); cur = st.length - 1; draw(); };
      $('#delS') && ($('#delS').onclick = () => { st.splice(cur, 1); cur = Math.max(0, cur - 1); draw(); });
      $$('.vars .chip').forEach((ch) => ch.onclick = () => { const t = $('#body'), ins = `{{${ch.dataset.v}}}`; const p = t.selectionStart ?? t.value.length; t.value = t.value.slice(0, p) + ins + t.value.slice(t.selectionEnd ?? p); t.focus(); upd(); });
      $('#saveE').onclick = async () => {
        upd(); if (st.some((s) => !s.subject.trim() || !s.body.trim())) return toast('Every email needs a subject and a message.', true);
        await q(sb.from('campaigns').update({ name: $('#cname').value.trim() || c.name, follow_up_days: Math.max(1, Number($('#fud').value) || 7) }).eq('id', id));
        await q(sb.from('campaign_steps').delete().eq('campaign_id', id));
        await q(sb.from('campaign_steps').insert(st.map((s, i) => ({ campaign_id: id, step: i + 1, ...s }))));
        toast('Saved');
      };
    };
    draw();
  }

  if (tab === 'people') {
    let filter = 'all', term = '';
    const enr = await q(sb.from('enrollments').select('id,status,step,next_send_at,last_sent_at,send_now,is_test,contacts(email,first_name,last_name,company)').eq('campaign_id', id).order('created_at').limit(2000));
    const counts = enr.reduce((a, e) => { a[e.status] = (a[e.status] || 0) + 1; return a; }, {});
    const draw = () => {
      const rows = enr.filter((e) => (filter === 'all' || e.status === filter) && (!term || `${e.contacts?.email} ${e.contacts?.first_name} ${e.contacts?.company}`.toLowerCase().includes(term)));
      tabEl.innerHTML = `<div class="row" style="margin-bottom:10px"><div class="chips">${[['all', 'Everyone', enr.length], ...Object.entries(counts).map(([k, n]) => [k, (PERSON[k] || [k])[0], n])].map(([k, l, n]) => `<button class="chip ${filter === k ? 'on' : ''}" data-f="${k}">${esc(l)} <b>${fmt(n)}</b></button>`).join('')}</div><span class="spacer"></span>
        <input id="ps" placeholder="Search people" value="${esc(term)}" style="max-width:240px"><button class="ghost" id="addPeople">+ Add people</button></div>
        <div class="card scroll"><table><thead><tr><th>Person</th><th>Status</th><th class="n">Emails sent</th><th>Next email</th><th></th></tr></thead><tbody>
        ${rows.slice(0, 500).map((e) => { const waiting = ['queued', 'in_sequence'].includes(e.status); const due = !e.next_send_at || Date.parse(e.next_send_at) <= Date.now();
          const nxt = !waiting ? '' : e.send_now ? '<span class="ok">Within 2 minutes</span>' : due ? 'Next sending hours' : when(e.next_send_at);
          return `<tr><td><b>${esc([e.contacts?.first_name, e.contacts?.last_name].filter(Boolean).join(' ') || '–')}</b> <span class="note">${esc(e.contacts?.email || '')}${e.contacts?.company ? ' · ' + esc(e.contacts.company) : ''}</span>${e.is_test ? ' <span class="badge b-muted">test</span>' : ''}</td>
            <td>${pill(PERSON, e.status)}</td><td class="n">${e.step}</td><td class="note">${nxt}</td>
            <td class="n">${waiting && !e.send_now && c.status === 'active' ? `<button class="small sendnow" data-e="${e.id}" title="Send their next email now, skipping sending hours">Send now</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="5" class="note">Nobody here yet.</td></tr>'}
        </tbody></table>${rows.length > 500 ? `<p class="note">Showing 500 of ${fmt(rows.length)}. Use search to find someone.</p>` : ''}</div>`;
      $$('.chips .chip[data-f]').forEach((b) => b.onclick = () => { filter = b.dataset.f; draw(); });
      $('#ps').oninput = (e) => { term = e.target.value.toLowerCase(); const p = e.target.selectionStart; draw(); const n = $('#ps'); n.focus(); n.setSelectionRange(p, p); };
      $('#addPeople').onclick = openAdd;
      $$('.sendnow').forEach((b) => b.onclick = async () => { b.disabled = true; await q(sb.from('enrollments').update({ send_now: true }).eq('id', b.dataset.e)); const e = enr.find((x) => x.id === b.dataset.e); e.send_now = true; toast('Sending within about 2 minutes, if n8n is running.'); draw(); });
    };
    draw();
  }
}

// ---------- contacts ----------
async function contacts() {
  const lists = await q(sb.from('list_stats').select('*').order('created_at', { ascending: false }));
  const { count } = await sb.from('contacts').select('id', { count: 'exact', head: true });
  view.innerHTML = `<div class="head"><div><h1 class="d">Contacts</h1><p class="sub">${fmt(count)} people in ${fmt(lists.length)} lists.</p></div><button class="primary" id="upBtn">Upload a CSV</button></div>
    <div id="upBox" class="card hidden" style="margin-bottom:12px"></div>
    <div class="grid3"><div class="card"><div class="ch"><h3>Lists</h3></div>${lists.length ? `<div class="lists">${lists.map((l) => `<div class="lrow"><b>${esc(l.name)}</b><span class="note">${fmt(l.contacts)} people · ${when(l.created_at)}</span></div>`).join('')}</div>` : '<p class="note">No lists yet.</p>'}</div>
    <div class="card span2"><div class="ch"><h3>Find someone</h3></div><input id="search" placeholder="Search by email, name or company" autocomplete="off"><div id="results" class="scroll" style="margin-top:10px"></div></div></div>`;
  const box = $('#upBox');
  $('#upBtn').onclick = () => {
    box.classList.remove('hidden'); let up = null, consent = false, listName = '';
    const draw = () => {
      if (!up) { box.innerHTML = '<h3>Upload a CSV</h3><div id="dz" style="margin-top:10px"></div>'; dropZone($('#dz'), (u) => { up = u; listName = u.fileName.replace(/\.csv$/i, ''); draw(); }); return; }
      box.innerHTML = `<h3>Upload a CSV</h3>` + matchSummary(up) + `<div class="two" style="margin-top:12px"><div class="fld"><label for="lname">Save this list as</label><input id="lname" value="${esc(listName)}"></div><div></div></div>
        <label class="tick"><input type="checkbox" id="consent" ${consent ? 'checked' : ''}> Everyone on this list agreed to receive emails from me</label>
        <div class="row"><button class="primary" id="doImport">Import ${fmt(up.rows.length)} people</button><button class="ghost" id="reup">Choose a different file</button><span id="prog" class="note"></span></div>`;
      bindMap(box, up, draw);
      $('#lname').oninput = (e) => listName = e.target.value; $('#consent').onchange = (e) => consent = e.target.checked;
      $('#reup').onclick = () => { up = null; draw(); };
      $('#doImport').onclick = async (e) => {
        if (!up.map.email) return toast('Choose which column has the email address.', true);
        if (!consent) return toast('Please confirm everyone agreed to get your emails.', true);
        e.target.disabled = true;
        try {
          const r = await importRows(listName, mapRows(up.rows, up.map), up.fileName, (a, b) => $('#prog').textContent = `Importing ${fmt(a)} of ${fmt(b)}...`);
          box.innerHTML = `<h3>Imported</h3><p><b>${fmt(r.added)}</b> new people added${r.already_in_database ? `, <b>${fmt(r.already_in_database)}</b> were already in your contacts` : ''}.</p>
            ${r.invalid + r.duplicates_in_file + r.blocked_country + r.unsubscribed ? `<p class="note">Skipped: ${[[r.invalid, 'bad email'], [r.duplicates_in_file, 'repeated in the file'], [r.blocked_country, 'blocked country'], [r.unsubscribed, 'unsubscribed before']].filter(([n]) => n).map(([n, l]) => `${fmt(n)} ${l}`).join(', ')}.</p>` : ''}
            <div class="row"><a class="btn primary" href="#new">Email this list: new campaign</a><button class="ghost" onclick="location.reload()">Done</button></div>`;
        } catch { e.target.disabled = false; }
      };
    };
    draw(); box.scrollIntoView({ behavior: 'smooth' });
  };
  let t; $('#search').oninput = (e) => { clearTimeout(t); t = setTimeout(() => search(e.target.value), 250); };
  search('');
}
async function search(term) {
  let qb = sb.from('contacts').select('email,first_name,last_name,company,country,status,created_at').order('created_at', { ascending: false }).limit(50);
  const s = term.trim().replace(/[%,()]/g, '');
  if (s) qb = qb.or(`email.ilike.%${s}%,first_name.ilike.%${s}%,last_name.ilike.%${s}%,company.ilike.%${s}%`);
  const rows = await q(qb);
  const CST = { active: ['Can be emailed', 'go'], unsubscribed: ['Unsubscribed', 'bad'], bounced: ['Bounced', 'bad'], invalid: ['Invalid', 'bad'] };
  $('#results').innerHTML = `<table><thead><tr><th>Person</th><th>Company</th><th>Country</th><th>Status</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td><b>${esc([r.first_name, r.last_name].filter(Boolean).join(' ') || '–')}</b> <span class="note">${esc(r.email)}</span></td><td>${esc(r.company)}</td><td>${esc(r.country)}</td><td>${pill(CST, r.status)}</td></tr>`).join('') || '<tr><td colspan="4" class="note">No contacts found.</td></tr>'}</tbody></table>`;
}

// ---------- settings ----------
const ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto', 'Europe/London', 'Europe/Dublin', 'Europe/Paris', 'Europe/Berlin', 'Europe/Amsterdam', 'Australia/Sydney', 'Asia/Dubai', 'Asia/Karachi', 'UTC'];
async function settings(tab = 'general') {
  const tabs = [['general', 'General'], ['accounts', 'Sending accounts'], ['advanced', 'Advanced']];
  view.innerHTML = `<div class="head"><div><h1 class="d">Settings</h1></div></div><div class="tabs">${tabs.map(([k, l]) => `<a href="#settings/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div><div id="tab"></div>`;
  const el = $('#tab');
  const S = await getSettings();
  const toggle = (id, on, label, help) => `<label class="tg"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span class="sw"></span><span><b>${label}</b><small>${help}</small></span></label>`;
  const field = (id, label, help, input) => `<div class="fld"><label for="${id}">${label}</label>${input}${help ? `<small>${help}</small>` : ''}</div>`;
  const hours = (sel) => Array.from({ length: 25 }, (_, h) => `<option value="${h}" ${String(h) === String(sel) ? 'selected' : ''}>${hourLabel(h)}</option>`).join('');
  const zones = (sel) => [...new Set([sel, ...ZONES].filter(Boolean))].map((z) => `<option ${z === sel ? 'selected' : ''}>${esc(z)}</option>`).join('');
  const saveVals = async (vals) => { for (const [key, value] of Object.entries(vals)) await q(sb.from('settings').update({ value }).eq('key', key)); toast('Saved'); };

  if (tab === 'general') {
    const days = String(S.send_days || '').split(',').map((x) => x.trim());
    const [gMin, gMax] = String(S.random_gap_minutes || '1-15').split('-');
    const ramp = String(S.ramp || '5,10,15,20').split(',');
    el.innerHTML = `<div class="sections"><div class="col">
      <section class="card"><h3>When emails go out</h3>
        ${toggle('s_paused', yesv(S.sending_paused), 'Pause all sending', 'Stops every campaign right away. Switch off to carry on where you left off.')}
        <div class="two">${field('s_ws', 'From', '', `<select id="s_ws">${hours(S.send_window_start)}</select>`)}${field('s_we', 'Until', '', `<select id="s_we">${hours(S.send_window_end)}</select>`)}</div>
        <small class="note" style="margin-top:-8px">In each person's own time zone, so US and UK contacts get emails during their working day.</small>
        ${field('', 'Days', '', `<div class="days">${DAYNAMES.slice(1).map((l, i) => `<label><input type="checkbox" class="dy" value="${i + 1}" ${days.includes(String(i + 1)) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`)}
        ${field('s_deftz', 'If someone has no time zone, use', '', `<select id="s_deftz">${zones(S.default_timezone)}</select>`)}
      </section>
      <section class="card"><h3>Alerts</h3>
        ${field('s_notify', 'Email me replies and booked calls at', '', `<input id="s_notify" type="email" placeholder="you@example.com" value="${esc(S.notify_email)}">`)}
        ${field('s_daytz', 'My time zone', 'Used for "today" in your numbers', `<select id="s_daytz">${zones(S.day_timezone)}</select>`)}
      </section></div><div class="col">
      <section class="card"><h3>Your emails</h3>
        ${field('s_footer', 'Footer under every email', 'Your name, what you do and your business address. An unsubscribe link is added after it.', `<textarea id="s_footer" rows="2" style="min-height:70px">${esc(S.sender_footer)}</textarea>`)}
        ${field('s_book', 'Booking link', 'Used wherever an email says {{booking_link}}', `<input id="s_book" type="url" placeholder="https://..." value="${esc(S.booking_link)}">`)}
        ${toggle('s_clicks', yesv(S.track_clicks), 'Count link clicks', 'Recommended. Clicks are one of the best signs of interest.')}
        ${toggle('s_opens', yesv(S.track_opens), 'Count opens', 'Approximate, and can slightly affect inbox placement.')}
      </section>
      <section class="card"><h3>Who never gets emailed</h3>
        ${field('s_block', 'Countries', 'Separate with commas', `<input id="s_block" value="${esc(S.blocked_countries)}">`)}
      </section>
      <details class="card adv"><summary><h3>Pace and warm-up</h3><span class="note">Already set to safe defaults</span></summary>
        ${field('s_igap', 'Minimum gap between emails from the same account', 'Minutes', `<input id="s_igap" type="number" min="1" max="240" value="${esc(S.inbox_min_gap_minutes || '20')}" style="max-width:120px">`)}
        ${field('s_gmin', 'Extra random wait before each email', 'Minutes, so emails never go out like clockwork', `<div class="range"><input id="s_gmin" type="number" min="0" max="60" step="0.5" value="${esc(gMin)}"><span>to</span><input id="s_gmax" type="number" min="0" max="60" step="0.5" value="${esc(gMax ?? gMin)}"><span>minutes</span></div>`)}
        ${field('', 'Daily limit per account while it warms up', 'New accounts start low and grow each week, never above the account\'s own maximum', `<div class="ramp">${['Week 1', 'Week 2', 'Week 3', 'Week 4+'].map((w, i) => `<label><span>${w}</span><input class="rp" type="number" min="1" max="100" value="${esc(ramp[i] ?? ramp[ramp.length - 1])}"></label>`).join('')}</div>`)}
      </details></div></div>
      <div class="savebar"><span class="note">Changes apply to every campaign.</span><button class="primary" id="saveS">Save changes</button></div>`;
    $('#saveS').onclick = async () => {
      const dsel = $$('.dy:checked').map((x) => x.value);
      if (!dsel.length) return toast('Choose at least one day.', true);
      if (Number($('#s_we').value) <= Number($('#s_ws').value)) return toast('"Until" must be later than "From".', true);
      await saveVals({
        sending_paused: $('#s_paused').checked ? 'yes' : 'no', send_window_start: $('#s_ws').value, send_window_end: $('#s_we').value, send_days: dsel.join(','),
        default_timezone: $('#s_deftz').value, notify_email: $('#s_notify').value.trim(), day_timezone: $('#s_daytz').value,
        sender_footer: $('#s_footer').value.trim(), booking_link: $('#s_book').value.trim(),
        track_clicks: $('#s_clicks').checked ? 'yes' : 'no', track_opens: $('#s_opens').checked ? 'yes' : 'no',
        blocked_countries: $('#s_block').value.split(',').map((x) => x.trim()).filter(Boolean).join(','),
        inbox_min_gap_minutes: String(Math.max(1, Number($('#s_igap').value) || 20)),
        random_gap_minutes: `${Number($('#s_gmin').value) || 0}-${Math.max(Number($('#s_gmin').value) || 0, Number($('#s_gmax').value) || 0)}`,
        ramp: $$('.rp').map((x) => Math.max(1, Number(x.value) || 1)).join(','),
      });
    };
  }

  if (tab === 'accounts') {
    const rows = (await q(sb.from('inbox_today').select('*'))).sort((a, b) => Number(a.id.replace(/\D/g, '')) - Number(b.id.replace(/\D/g, '')));
    const used = rows.filter((r) => r.email_address || r.active);
    const free = rows.filter((r) => !r.email_address && !r.active);
    el.innerHTML = `<div class="head" style="margin-top:4px"><p class="sub" style="margin:0">Gmail accounts your campaigns send from. Each one sends slowly and warms up over 4 weeks.</p>${free.length ? '<button class="primary" id="addAcc">+ Add Gmail account</button>' : ''}</div>
      <div id="addBox"></div>
      ${used.length ? `<div class="accs">${used.map((r) => { const cap = capFor(r, S.ramp); const wk = Math.floor((Date.now() - Date.parse(r.start_date)) / (7 * 864e5)) + 1; return `<div class="card acc" data-id="${esc(r.id)}">
        <div class="row"><span class="av sm">${esc((r.email_address || '?')[0].toUpperCase())}</span><div class="mi"><b>${esc(r.email_address || '(no address)')}</b><small>Sends as "${esc(r.sender_name)}" · n8n slot ${esc(r.id)}</small></div><span class="spacer"></span>
          <label class="tg"><input type="checkbox" class="aon" ${r.active ? 'checked' : ''}><span class="sw"></span><span><b>${r.active ? 'On' : 'Off'}</b></span></label></div>
        <div class="mbx"><div class="row"><span class="note">Today</span><span class="spacer"></span><b>${fmt(r.sent_today)} / ${cap}</b></div><div class="mb"><i style="width:${Math.min(100, (100 * r.sent_today) / Math.max(1, cap))}%"></i></div>
          <span class="note">${wk <= 3 ? `Warming up: week ${wk} of 4` : 'Fully warmed up'} · up to ${fmt(r.max_daily)} a day</span></div>
        ${r.email_address ? '' : '<p class="warnrow" style="margin:0">⚠ Add the Gmail address you connected in n8n: open Edit below.</p>'}
        <details ${r.email_address ? '' : 'open'}><summary>Edit</summary><div class="two"><div class="fld"><label>Gmail address</label><input class="ea" type="email" value="${esc(r.email_address || '')}"></div><div class="fld"><label>Sender name</label><input class="sn" value="${esc(r.sender_name)}"></div>
          <div class="fld"><label>Most emails a day</label><input class="md" type="number" min="1" max="100" value="${esc(r.max_daily)}"></div><div class="fld"><label>Warm-up started</label><input class="sd" type="date" value="${esc(r.start_date)}"></div></div>
          <div class="row"><button class="primary small sv">Save</button><button class="ghost small rm">Remove</button></div></details></div>`; }).join('')}</div>`
        : `<div class="empty card"><h2 class="d">No sending account yet</h2><p>Add the Gmail you connected in n8n, and your campaigns can start sending.</p>${free.length ? '<button class="primary big" id="addAcc2">+ Add Gmail account</button>' : ''}</div>`}`;
    const add = () => {
      const slot = free[0];
      $('#addBox').innerHTML = `<div class="card" style="margin-bottom:12px"><h3>Add a Gmail account</h3>
        <div class="two" style="margin-top:10px"><div class="fld"><label for="na">Gmail address</label><input id="na" type="email" placeholder="name@gmail.com"></div><div class="fld"><label for="nn">Name people see</label><input id="nn" value="Aftab Ahmed"></div></div>
        <div class="steps-box"><b>Also connect it in n8n (one time, about 2 minutes):</b><ol>
          <li>In <b>Email Platform 1: Send</b>, open <b>Send from ${esc(slot.id)}</b>, choose <b>Create new credential</b>, paste your Google Client ID and secret, click <b>Sign in with Google</b> and pick this Gmail.</li>
          <li>In <b>Email Platform 2: Replies</b>, open <b>New mail in ${esc(slot.id)}</b>, choose the same credential and switch it on.</li>
          <li>Save both workflows.</li></ol></div>
        <div class="row"><button class="primary" id="naGo">Add account</button><button class="ghost" id="naX">Cancel</button></div></div>`;
      $('#naX').onclick = () => $('#addBox').innerHTML = '';
      $('#naGo').onclick = async () => {
        const em = $('#na').value.trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return toast('Enter the Gmail address.', true);
        await q(sb.from('inboxes').update({ email_address: em, sender_name: $('#nn').value.trim() || 'Aftab Ahmed', active: true, start_date: new Date().toISOString().slice(0, 10) }).eq('id', slot.id));
        toast(`${em} added as ${slot.id}. Remember to connect it in n8n.`); settings('accounts');
      };
    };
    $('#addAcc') && ($('#addAcc').onclick = add); $('#addAcc2') && ($('#addAcc2').onclick = add);
    $$('.acc').forEach((card) => {
      const id = card.dataset.id;
      $('.aon', card).onchange = async (e) => { await q(sb.from('inboxes').update({ active: e.target.checked }).eq('id', id)); toast(e.target.checked ? 'Account switched on' : 'Account switched off'); settings('accounts'); };
      $('.sv', card).onclick = async () => { await q(sb.from('inboxes').update({ email_address: $('.ea', card).value.trim().toLowerCase() || null, sender_name: $('.sn', card).value.trim(), max_daily: Number($('.md', card).value) || 20, start_date: $('.sd', card).value }).eq('id', id)); toast('Saved'); settings('accounts'); };
      $('.rm', card).onclick = async () => { await q(sb.from('inboxes').update({ email_address: null, active: false }).eq('id', id)); toast('Removed. Also disconnect it in n8n if you no longer use it.'); settings('accounts'); };
    });
  }

  if (tab === 'advanced') {
    const key = S.n8n_api_key || '';
    el.innerHTML = `<div class="sections"><div class="col"><section class="card"><h3>n8n connection</h3>
        <p class="note">n8n sends your emails through Gmail. It checks with this platform every 2 minutes using this key.</p>
        ${field('', 'Platform address for n8n', '', `<div class="mono">${esc(FN)}/n8n</div>`)}
        ${field('', 'Secret key (keep it private)', '', `<div class="row"><span class="mono" id="key">••••••••••••••••••••</span><button class="small" id="show">Show</button><button class="small" id="copy">Copy</button></div>`)}
      </section>
      <section class="card"><h3>Booked calls from GoHighLevel</h3>
        <p class="note">In GoHighLevel, make a workflow: trigger <b>Appointment booked</b>, action <b>Webhook</b> (POST) to this address. Bookings then show up in your numbers.</p>
        <div class="row"><span class="mono">${esc(FN)}/booked?key=••••</span><button class="small" id="copyB">Copy</button></div></section></div>
      <div class="col"><section class="card"><h3>Platform address</h3>
        ${field('s_app', 'Web address of this platform', 'Used for the unsubscribe page. Change only if the address changes.', `<input id="s_app" type="url" value="${esc(S.app_url)}">`)}
        <div class="row"><span class="spacer"></span><button class="primary" id="saveA">Save</button></div></section></div></div>`;
    $('#show').onclick = () => { $('#key').textContent = key; };
    $('#copy').onclick = () => navigator.clipboard.writeText(key).then(() => toast('Key copied'));
    $('#copyB').onclick = () => navigator.clipboard.writeText(`${FN}/booked?key=${key}`).then(() => toast('Webhook address copied'));
    $('#saveA').onclick = () => saveVals({ app_url: $('#s_app').value.trim().replace(/\/$/, '') });
  }
}

// ---------- outreach ----------
const CHANNELS = [['email', 'Email'], ['linkedin', 'LinkedIn'], ['instagram', 'Instagram'], ['whatsapp', 'WhatsApp'], ['facebook', 'Facebook'], ['call', 'Call'], ['other', 'Other']];
const CH = Object.fromEntries(CHANNELS);
const OSTAT = { contacted: ['Contacted', 'muted'], replied: ['Replied', 'go'], call_booked: ['Call booked', 'hot'], client: ['Client', 'hot'], not_interested: ['Not interested', 'muted'], no_response: ['No response', 'wait'] };
const MISSION_END = Date.parse('2027-03-31T23:59:59');
const localDate = (ms = Date.now()) => new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const TARGETS = { reached: 150, replies: 6, calls: 3, clients_week: 1 };
async function scoreboard() { return (await q(sb.from('weekly_scoreboard').select('*').single())) || {}; }
function scoreTiles(sc, compact) {
  const days = Math.max(0, Math.ceil((MISSION_END - Date.now()) / 864e5));
  const t = (label, n, target, hot) => { const ok = Number(n) >= target; return `<div class="tile${hot ? ' hot' : ''}"><span class="tl">${label}</span><b>${fmt(n)} <small class="of">/ ${fmt(target)}</small></b><div class="mb"><i style="width:${Math.min(100, (100 * Number(n)) / target)}%"></i></div><span>${ok ? '<span class="ok">Target hit</span>' : `${fmt(Math.max(0, target - Number(n)))} to go`}</span></div>`; };
  return `<div class="tiles score">
    ${t('Reached this week', sc.reached || 0, TARGETS.reached)}
    ${t('Replies', sc.replies || 0, TARGETS.replies)}
    ${t('Calls booked', sc.calls || 0, TARGETS.calls, true)}
    ${t('Clients signed', sc.clients_week || 0, TARGETS.clients_week, true)}
    <div class="tile mission"><span class="tl">Mission: 10 clients by 31 Mar 2027</span><b>${fmt(sc.clients_total || 0)} <small class="of">/ 10</small></b><div class="mb"><i style="width:${Math.min(100, (100 * Number(sc.clients_total || 0)) / 10)}%"></i></div><span>${fmt(days)} days left</span></div>
    ${compact ? '' : `<button class="tile due${Number(sc.follow_ups_due) ? ' warn' : ''}" id="dueTile"><span class="tl">Follow-ups due</span><b>${fmt(sc.follow_ups_due || 0)}</b><span>${Number(sc.follow_ups_due) ? 'Show them' : 'All caught up'}</span></button>`}
  </div>`;
}
function fillTemplate(body, f, S) {
  const first = String(f.person || '').trim().split(/\s+/)[0] || 'there';
  body = String(body || '').replace(/^(Subject:[^\n]*?)\{\{\s*first_name\s*\}\},?\s*/i, (m, a) => (f.person ? m : a));
  const vars = { first_name: first, business: f.business || 'your business', niche: f.niche || 'local', city: f.city || '', personal_line: f.personal_line || '', booking_link: S.booking_link || '[your booking link]' };
  return String(body || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => vars[k] ?? '')
    .split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\s+/, '');
}
function splitSubject(text) {
  const m = text.match(/^Subject:\s*(.*)\n+/i);
  return m ? { subject: m[1].trim(), body: text.slice(m[0].length) } : { subject: '', body: text };
}
function openLink(ch, f, text) {
  if (ch === 'whatsapp') { const d = String(f.phone || '').replace(/\D/g, ''); return d ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : ''; }
  if (ch === 'email') { if (!f.email) return ''; const { subject, body } = splitSubject(text); return `mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`; }
  if (['linkedin', 'instagram', 'facebook', 'other'].includes(ch)) { const u = String(f.website || '').trim(); return /^https?:\/\//i.test(u) ? u : (u ? 'https://' + u : ''); }
  return '';
}
async function outreach(tab = 'log') {
  const [sc, S] = await Promise.all([scoreboard(), getSettings()]);
  view.innerHTML = `<div class="head"><div><h1 class="d">Outreach</h1><p class="sub">Log every business you contact, on any channel. Your weekly numbers update as you go.</p></div></div>
    <div id="score">${scoreTiles(sc)}</div>
    <div class="tabs"><a href="#outreach/log" class="${tab === 'log' ? 'on' : ''}">Log</a><a href="#outreach/templates" class="${tab === 'templates' ? 'on' : ''}">Message templates</a></div>
    <div id="tab"></div><dialog id="dlg"></dialog>`;
  const refreshScore = async () => { $('#score').innerHTML = scoreTiles(await scoreboard()); bindDue(); };
  let filter = 'all';
  const bindDue = () => { const d = $('#dueTile'); if (d) d.onclick = () => { if (tab !== 'log') { location.hash = '#outreach/log'; return; } filter = 'due'; drawTable && drawTable(); $('#olog')?.scrollIntoView({ behavior: 'smooth' }); }; };
  let drawTable = null;
  bindDue();
  const el = $('#tab');
  if (tab === 'templates') return outreachTemplates(el);

  const [templates, camps] = await Promise.all([
    q(sb.from('message_templates').select('*').order('sort').order('created_at')),
    q(sb.from('campaigns').select('id,name,status').in('status', ['active', 'draft']).order('created_at', { ascending: false })),
  ]);
  let rows = await q(sb.from('outreach').select('*').order('created_at', { ascending: false }).limit(1000));
  const F = { channel: 'linkedin' };
  let tplId = null;
  el.innerHTML = `<div class="editor">
    <div class="card"><h3>Add a business</h3>
      <div class="fld" style="margin-top:12px"><label>Channel</label><div class="chips" id="chs">${CHANNELS.map(([k, l]) => `<button type="button" class="chip" data-ch="${k}">${l}</button>`).join('')}</div></div>
      <div class="two">
        <div class="fld"><label for="o_person">Person's name</label><input id="o_person" placeholder="Sarah Miller"></div>
        <div class="fld"><label for="o_business">Business</label><input id="o_business" placeholder="Bright Smile Dental"></div>
        <div class="fld"><label for="o_email">Email</label><input id="o_email" type="email" placeholder="sarah@brightsmile.com"></div>
        <div class="fld"><label for="o_phone">Phone / WhatsApp</label><input id="o_phone" type="tel" placeholder="+1 512 555 0134"></div>
        <div class="fld"><label for="o_website">Website or profile link</label><input id="o_website" placeholder="linkedin.com/in/..."></div>
        <div class="fld"><label for="o_niche">Industry</label><input id="o_niche" placeholder="dental clinic"></div>
        <div class="fld"><label for="o_city">City</label><input id="o_city" placeholder="Austin"></div>
        <div class="fld"><label for="o_country">Country</label><input id="o_country" placeholder="United States"></div>
      </div>
      <div class="fld"><label for="o_personal_line">Personal line</label><textarea id="o_personal_line" rows="2" style="min-height:60px" placeholder="I saw you just opened a second location in Round Rock."></textarea><small>Something specific about them. It makes the message feel written for them, not sent to everyone.</small></div>
      <div class="two">
        <div class="fld"><label for="o_notes">Notes (only for you)</label><input id="o_notes" placeholder="Met at a webinar"></div>
        <div class="fld"><label for="o_fu">Follow up in</label><select id="o_fu"><option value="3">3 days</option><option value="5" selected>5 days</option><option value="7">7 days</option><option value="">No follow-up</option></select></div>
      </div>
      <label class="tick"><input type="checkbox" id="o_camp"> Also add to an email campaign</label>
      <div id="campBox" class="hidden">
        ${camps.length ? `<div class="fld"><label for="o_cid">Campaign</label><select id="o_cid">${camps.map((c) => `<option value="${c.id}">${esc(c.name)}${c.status === 'draft' ? ' (draft, not sending yet)' : ''}</option>`).join('')}</select></div>
        <label class="tick"><input type="checkbox" id="o_now"> Send the first email now (within about 2 minutes)</label>` : '<p class="note">No campaigns yet. <a href="#new">Create one</a> first.</p>'}
      </div>
      <div class="row"><button class="primary big" id="o_save">Save to log</button><span id="o_msg" class="note"></span></div>
    </div>
    <div><div class="card msgcard"><div class="ch"><h3>Message</h3><select id="tpl" style="width:auto;max-width:60%"></select></div>
      <div id="mprev" class="mprev"></div>
      <div class="row" style="margin-top:12px"><button id="mcopy">Copy message</button><a class="btn primary" id="mopen" target="_blank" rel="noopener">Open</a><span class="spacer"></span><a href="#outreach/templates" class="note">Edit templates</a></div>
      <p class="note" id="mhint" style="margin-bottom:0"></p></div></div>
  </div>
  <div class="card" id="olog" style="margin-top:12px"><div class="row" style="margin-bottom:10px"><div class="chips" id="ofil"></div><span class="spacer"></span><input id="osearch" placeholder="Search" style="max-width:220px"></div><div class="scroll" id="otable"></div></div>`;

  const val = (k) => ($('#o_' + k)?.value || '').trim();
  const form = () => ({ channel: F.channel, person: val('person'), business: val('business'), email: val('email'), phone: val('phone'), website: val('website'), niche: val('niche'), city: val('city'), country: val('country'), personal_line: val('personal_line'), notes: val('notes') });
  const tplFor = () => templates.filter((t) => t.channel === F.channel);
  const drawTpl = () => {
    const list = tplFor();
    if (!list.find((t) => t.id === tplId)) tplId = list[0]?.id || null;
    $('#tpl').innerHTML = list.length ? list.map((t) => `<option value="${t.id}" ${t.id === tplId ? 'selected' : ''}>${esc(t.name)}</option>`).join('') : '<option value="">No templates for this channel</option>';
    drawMsg();
  };
  const drawMsg = () => {
    const t = templates.find((x) => x.id === tplId); const f = form();
    const text = t ? fillTemplate(t.body, f, S) : '';
    $('#mprev').textContent = text || 'Pick a template, or add one under Message templates.';
    const link = openLink(F.channel, f, text); const o = $('#mopen');
    if (link) { o.href = link; o.classList.remove('hidden'); o.textContent = { whatsapp: 'Open WhatsApp', email: 'Open in email app', linkedin: 'Open profile', instagram: 'Open profile', facebook: 'Open profile', other: 'Open link' }[F.channel] || 'Open'; }
    else { o.removeAttribute('href'); o.classList.add('hidden'); }
    $('#mhint').textContent = F.channel === 'whatsapp' && !f.phone ? 'Add their phone number (with country code) to open WhatsApp with this message.'
      : ['linkedin', 'instagram', 'facebook'].includes(F.channel) && !f.website ? 'Add their profile link to open it in one click. Copy the message, then paste it there.'
      : F.channel === 'email' && !f.email ? 'Add their email to open it in your email app, or tick "Also add to an email campaign".'
      : F.channel === 'linkedin' && /Connection note/i.test(t?.name || '') && text.length > 300 ? `This note is ${text.length} characters. LinkedIn allows 300, so shorten it.` : '';
    window.__lastMessage = text;
  };
  const drawCh = () => { $$('#chs .chip').forEach((b) => b.classList.toggle('on', b.dataset.ch === F.channel)); drawTpl(); };
  $$('#chs .chip').forEach((b) => b.onclick = () => { F.channel = b.dataset.ch; drawCh(); });
  $('#tpl').onchange = (e) => { tplId = e.target.value; drawMsg(); };
  $$('#tab .editor input, #tab .editor textarea').forEach((i) => i.addEventListener('input', drawMsg));
  $('#o_camp').onchange = (e) => $('#campBox').classList.toggle('hidden', !e.target.checked);
  $('#mcopy').onclick = () => { const t = window.__lastMessage || ''; if (!t) return; navigator.clipboard?.writeText(t).then(() => toast('Message copied')).catch(() => toast('Could not copy. Select the text and copy it.', true)); };
  drawCh();

  $('#o_save').onclick = async (e) => {
    const f = form();
    if (!f.person && !f.business) return toast("Add the person's name or the business.", true);
    const wantCamp = $('#o_camp').checked;
    if (wantCamp && !f.email) return toast('Add their email to put them in an email campaign.', true);
    if (wantCamp && !camps.length) return toast('Create a campaign first.', true);
    e.target.disabled = true;
    try {
      const fu = $('#o_fu').value;
      const row = { ...f, status: 'contacted', follow_up_on: fu ? localDate(Date.now() + Number(fu) * 864e5) : null };
      let note = '';
      if (wantCamp) {
        const cid = $('#o_cid').value;
        const r = await q(sb.rpc('add_to_campaign', { p_campaign: cid, p: f, p_send_now: $('#o_now').checked }));
        row.contact_id = r.contact_id; row.campaign_id = cid;
        note = r.campaign_status === 'draft' ? ' Added to the campaign, which starts sending when you launch it.' : r.send_now ? ' First email goes out in about 2 minutes.' : ' Added to the campaign.';
      }
      for (const k of Object.keys(row)) if (row[k] === '') row[k] = null;
      const saved = await q(sb.from('outreach').insert(row).select().single());
      rows.unshift(saved);
      toast(`${f.business || f.person} saved.${note}`);
      ['person', 'business', 'email', 'phone', 'website', 'niche', 'city', 'country', 'personal_line', 'notes'].forEach((k) => { $('#o_' + k).value = ''; });
      $('#o_camp').checked = false; $('#campBox').classList.add('hidden'); if ($('#o_now')) $('#o_now').checked = false;
      drawMsg(); drawTable(); refreshScore();
    } finally { e.target.disabled = false; }
  };

  let term = '';
  const today = localDate();
  const isDue = (r) => r.follow_up_on && r.follow_up_on <= today && ['contacted', 'replied', 'no_response'].includes(r.status);
  drawTable = () => {
    const counts = rows.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
    const chips = [['all', 'All', rows.length], ['due', 'Follow-ups due', rows.filter(isDue).length], ...Object.keys(OSTAT).map((k) => [k, OSTAT[k][0], counts[k] || 0])];
    $('#ofil').innerHTML = chips.map(([k, l, n]) => `<button class="chip ${filter === k ? 'on' : ''}" data-f="${k}">${esc(l)} <b>${fmt(n)}</b></button>`).join('');
    $$('#ofil .chip').forEach((b) => b.onclick = () => { filter = b.dataset.f; drawTable(); });
    const list = rows.filter((r) => (filter === 'all' || (filter === 'due' ? isDue(r) : r.status === filter)) &&
      (!term || `${r.person} ${r.business} ${r.email} ${r.niche} ${r.city}`.toLowerCase().includes(term)));
    $('#otable').innerHTML = `<table class="otab"><thead><tr><th>Who</th><th>Channel</th><th>Status</th><th>Follow up</th><th>Added</th><th></th></tr></thead><tbody>
      ${list.map((r) => `<tr data-id="${r.id}" class="${isDue(r) ? 'due' : ''}"><td><b>${esc(r.person || r.business || '–')}</b>${r.person && r.business ? ` <span class="note">${esc(r.business)}</span>` : ''}${r.notes ? ` <span class="nt" title="${esc(r.notes)}">ⓘ</span>` : ''}${r.campaign_id ? ' <span class="badge b-muted">in campaign</span>' : ''}</td>
        <td><span class="badge b-muted">${esc(CH[r.channel] || r.channel)}</span></td>
        <td><select class="ost">${Object.entries(OSTAT).map(([k, [l]]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td><input class="ofu" type="date" value="${esc(r.follow_up_on || '')}"></td>
        <td class="note">${when(r.created_at)}</td>
        <td class="n"><button class="small ghost odel" title="Delete">Delete</button></td></tr>`).join('') || `<tr><td colspan="6" class="note">${rows.length ? 'Nothing matches.' : 'Nobody logged yet. Add the first business above.'}</td></tr>`}
      </tbody></table>${list.length ? '' : ''}`;
    $$('#otable tr[data-id]').forEach((tr) => {
      const id = tr.dataset.id; const r = rows.find((x) => x.id === id);
      $('.ost', tr).onchange = async (e) => { const saved = await q(sb.from('outreach').update({ status: e.target.value }).eq('id', id).select().single()); Object.assign(r, saved); toast(`${r.business || r.person}: ${OSTAT[r.status][0]}`); drawTable(); refreshScore(); };
      $('.ofu', tr).onchange = async (e) => { const saved = await q(sb.from('outreach').update({ follow_up_on: e.target.value || null }).eq('id', id).select().single()); Object.assign(r, saved); toast('Follow-up date saved'); drawTable(); refreshScore(); };
      $('.odel', tr).onclick = () => {
        const dlg = $('#dlg');
        dlg.innerHTML = `<form method="dialog" class="dform"><h3>Delete this entry?</h3><p class="note">${esc(r.person || r.business)} will be removed from your outreach log. Contacts and campaigns aren't touched.</p><div class="row" style="margin-top:12px"><button value="cancel" class="ghost">Cancel</button><button class="primary" id="delGo" value="ok">Delete</button></div></form>`;
        dlg.showModal();
        $('#delGo').onclick = async (ev) => { ev.preventDefault(); await q(sb.from('outreach').delete().eq('id', id)); rows = rows.filter((x) => x.id !== id); dlg.close(); toast('Deleted'); drawTable(); refreshScore(); };
      };
    });
  };
  $('#osearch').oninput = (e) => { term = e.target.value.toLowerCase(); drawTable(); };
  drawTable();
}
async function outreachTemplates(el) {
  const list = await q(sb.from('message_templates').select('*').order('sort').order('created_at'));
  el.innerHTML = `<div class="card" style="margin-bottom:12px"><div class="row"><p class="note" style="margin:0;flex:1">Placeholders fill in from the business you add: ${['first_name', 'business', 'niche', 'city', 'personal_line', 'booking_link'].map((v) => `<code class="ph">{{${v}}}</code>`).join(' ')}. Empty ones disappear neatly. For email, a first line "Subject: ..." becomes the subject.</p>
      <select id="ntch" style="width:auto">${CHANNELS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><button class="primary" id="ntadd">+ New template</button></div></div>
    <div id="tlist">${CHANNELS.filter(([k]) => list.some((t) => t.channel === k)).map(([k, l]) => `<h2>${l}</h2>${list.filter((t) => t.channel === k).map((t) => `<div class="card tpl" data-id="${t.id}">
      <div class="fld"><label>Name</label><input class="tn" value="${esc(t.name)}"></div>
      <div class="fld"><label>Message</label><textarea class="tb" rows="6">${esc(t.body)}</textarea></div>
      <div class="row"><span class="note tc">${t.body.length} characters</span><span class="spacer"></span><button class="ghost small tdel">Delete</button><button class="primary small tsave">Save</button></div></div>`).join('')}`).join('') || '<p class="note">No templates yet.</p>'}</div><dialog id="tdlg"></dialog>`;
  $('#ntadd').onclick = async () => {
    const ch = $('#ntch').value;
    await q(sb.from('message_templates').insert({ channel: ch, name: 'New ' + CH[ch] + ' message', body: 'Hi {{first_name}},\n\n{{personal_line}}\n\n', sort: 100 }));
    toast('Template added. Edit it below.'); outreachTemplates(el);
  };
  $$('.tpl').forEach((card) => {
    const id = card.dataset.id;
    $('.tb', card).oninput = (e) => { $('.tc', card).textContent = e.target.value.length + ' characters'; };
    $('.tsave', card).onclick = async () => { const name = $('.tn', card).value.trim(), body = $('.tb', card).value; if (!name || !body.trim()) return toast('A template needs a name and a message.', true); await q(sb.from('message_templates').update({ name, body }).eq('id', id)); toast('Template saved'); };
    $('.tdel', card).onclick = () => {
      const dlg = $('#tdlg');
      dlg.innerHTML = `<form method="dialog" class="dform"><h3>Delete this template?</h3><p class="note">${esc($('.tn', card).value)}</p><div class="row" style="margin-top:12px"><button value="cancel" class="ghost">Cancel</button><button class="primary" id="tdGo" value="ok">Delete</button></div></form>`;
      dlg.showModal();
      $('#tdGo').onclick = async (ev) => { ev.preventDefault(); await q(sb.from('message_templates').delete().eq('id', id)); dlg.close(); toast('Template deleted'); outreachTemplates(el); };
    };
  });
}

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') showLogin(); });
boot();
}
