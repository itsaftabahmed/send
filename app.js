{
const sb = window.supabase.createClient(window.APP_CONFIG.supabaseUrl, window.APP_CONFIG.supabaseAnonKey);
const FN = window.APP_CONFIG.supabaseUrl + '/functions/v1';
const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '–');
const when = (t) => t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const badge = (s) => `<span class="badge ${esc(String(s).replace(/\s/g, '_'))}">${esc(String(s).replace(/_/g, ' '))}</span>`;
function toast(msg, isErr) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `<span class="${isErr ? 'err' : ''}">${esc(msg)}</span>`;
  document.body.appendChild(t); setTimeout(() => t.remove(), isErr ? 7000 : 3500);
}
async function q(p) { const { data, error } = await p; if (error) { toast(error.message, true); throw error; } return data; }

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
function showLogin(msg) {
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
  if (msg) $('#loginMsg').textContent = msg;
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#loginMsg').textContent = 'Signing in...';
  const { error } = await sb.auth.signInWithPassword({ email: $('#em').value.trim(), password: $('#pw').value });
  if (error) { $('#loginMsg').textContent = error.message; return; }
  $('#loginMsg').textContent = ''; boot();
});
$('#signupBtn').addEventListener('click', async () => {
  const email = $('#em').value.trim(), password = $('#pw').value;
  if (!email || password.length < 8) { $('#loginMsg').textContent = 'Enter your email and a password of at least 8 characters.'; return; }
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) { $('#loginMsg').textContent = error.message; return; }
  $('#loginMsg').textContent = data.session ? '' : 'Account created. Check your email to confirm it, then sign in. (The first account becomes the owner.)';
  if (data.session) boot();
});
$('#logout').addEventListener('click', async () => { await sb.auth.signOut(); showLogin(); });

// ---------- routing ----------
const routes = { dashboard, campaigns, campaign, contacts, inboxes, settings, setup };
function route() {
  const [name, arg] = (location.hash.slice(1) || 'dashboard').split('/');
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + (name === 'campaign' ? 'campaigns' : name)));
  view.innerHTML = '<p class="note">Loading...</p>';
  (routes[name] || dashboard)(arg).catch((e) => { console.error(e); view.innerHTML = `<p class="err">Something went wrong: ${esc(e.message || e)}</p>`; });
}
window.addEventListener('hashchange', () => { if (!$('#app').classList.contains('hidden')) route(); });

// ---------- charts ----------
const tip = $('#tip');
function barChart(rows, key, label, alt) {
  const max = Math.max(1, ...rows.map((r) => Number(r[key])));
  const bars = rows.map((r) => {
    const v = Number(r[key]);
    return `<i class="${v ? '' : 'zero'}" style="height:${Math.max(1, (100 * v) / max)}%" data-t="${esc(new Date(r.day + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}: ${fmt(v)} ${esc(label)}"></i>`;
  }).join('');
  const d = (x) => new Date(x + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `<div class="chart${alt ? ' alt' : ''}" role="img" aria-label="${esc(label)} per day"><span class="max">${fmt(max)}</span>${bars}</div>
    <div class="axis"><span>${d(rows[0].day)}</span><span>${d(rows[rows.length - 1].day)}</span></div>`;
}
document.addEventListener('mousemove', (e) => {
  const t = e.target.closest && e.target.closest('.chart i');
  if (!t) { tip.style.display = 'none'; return; }
  tip.textContent = t.dataset.t; tip.style.display = 'block';
  tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + 'px'; tip.style.top = (e.clientY - 34) + 'px';
});

// ---------- dashboard ----------
let RANGE = 30;
async function dashboard() {
  const [days, camps, inb, events, settingsRows, listCount] = await Promise.all([
    q(sb.from('daily_stats').select('*').order('day')),
    q(sb.from('campaign_stats').select('*').order('created_at', { ascending: false })),
    q(sb.from('inbox_today').select('*')),
    q(sb.from('events').select('type,created_at,url,contacts(email,first_name,company)').order('created_at', { ascending: false }).limit(12)),
    q(sb.from('settings').select('key,value')),
    sb.from('lists').select('id', { count: 'exact', head: true }),
  ]);
  const S = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
  const cur = days.slice(-RANGE), prev = days.slice(-2 * RANGE, -RANGE);
  const sum = (rows, k) => rows.reduce((a, r) => a + Number(r[k]), 0);
  const v = (k) => sum(cur, k), pv = (k) => sum(prev, k);
  const sent = v('sent'), psent = pv('sent');
  const paused = /^(yes|true|1)$/i.test(S.sending_paused || '');
  const hasPrev = prev.length === RANGE;
  const delta = (now, before, isRate) => {
    if (!hasPrev || (!now && !before)) return '';
    const d = now - before;
    if (Math.abs(d) < (isRate ? 0.05 : 0.5)) return '<em class="flat">same as before</em>';
    return `<em class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${isRate ? Math.abs(d).toFixed(1) + ' pts' : fmt(Math.abs(d))}</em>`;
  };
  const rate = (a, b) => (b ? (100 * a) / b : 0);
  const tile = (label, value, sub, d, hot) => `<div class="tile${hot ? ' hot' : ''}"><span class="tl">${label}</span><b>${value}</b><span>${sub}</span>${d ? `<span class="dl">${d} <small>vs previous ${RANGE} days</small></span>` : ''}</div>`;

  // Setup checklist until everything is in place
  inb.sort((a, b) => Number(a.id.replace(/\D/g, '')) - Number(b.id.replace(/\D/g, '')));
  const active = inb.filter((i) => i.active);
  const checks = [
    ['Add your Gmail to an inbox', active.some((i) => i.email_address), '#inboxes'],
    ['Add your business address to the email footer', S.sender_footer && !/\[your business address\]/i.test(S.sender_footer), '#settings'],
    ['Set where reply alerts go', !!S.notify_email, '#settings'],
    ['Upload a list', listCount.count > 0, '#contacts'],
    ['Start a campaign', camps.some((c) => c.status !== 'draft'), '#campaigns'],
  ];
  const todo = checks.filter((c) => !c[1]).length;

  const funnel = [['Sent', sent], ['Opened', v('opened')], ['Clicked', v('clicked')], ['Replied', v('replied')], ['Booked', v('booked')]];
  view.innerHTML = `
    <div class="head"><div><h1 class="d">Dashboard</h1>
      <p class="sub">${paused ? '<span class="pill warn">Sending is paused</span> ' : '<span class="pill ok">Sending is on</span> '}${fmt(active.length)} active ${active.length === 1 ? 'inbox' : 'inboxes'} · ${fmt(camps.filter((c) => c.status === 'active').length)} active campaigns</p></div>
      <div class="row"><div class="seg" role="group" aria-label="Date range">${[7, 30, 90].map((n) => `<button data-r="${n}" class="${n === RANGE ? 'on' : ''}">${n} days</button>`).join('')}</div>
      <a class="btn" href="#contacts">Upload a list</a><a class="btn primary" href="#campaigns">New campaign</a></div></div>
    ${todo ? `<div class="card setup"><div class="row"><h3>Finish setting up</h3><span class="note">${checks.length - todo} of ${checks.length} done</span></div>
      <ol>${checks.map(([t, ok, href]) => `<li class="${ok ? 'done' : ''}"><span class="ck">${ok ? '✓' : ''}</span>${ok ? esc(t) : `<a href="${href}">${esc(t)}</a>`}</li>`).join('')}</ol></div>` : ''}
    <div class="tiles">
      ${tile('Emails sent', fmt(sent), `last ${RANGE} days`, delta(sent, psent))}
      ${tile('Reply rate', sent ? rate(v('replied'), sent).toFixed(1) + '%' : '–', `${fmt(v('replied'))} replies`, delta(rate(v('replied'), sent), rate(pv('replied'), psent), true), true)}
      ${tile('Calls booked', fmt(v('booked')), 'from these emails', delta(v('booked'), pv('booked')), true)}
      ${tile('Click rate', sent ? rate(v('clicked'), sent).toFixed(1) + '%' : '–', `${fmt(v('clicked'))} clicked`, delta(rate(v('clicked'), sent), rate(pv('clicked'), psent), true))}
      ${tile('Open rate', sent ? rate(v('opened'), sent).toFixed(1) + '%' : '–', 'approximate', delta(rate(v('opened'), sent), rate(pv('opened'), psent), true))}
      ${tile('Bounce rate', sent ? rate(v('bounced'), sent).toFixed(1) + '%' : '–', `${fmt(v('bounced'))} bounced · ${fmt(v('unsubscribed'))} unsubscribed`, '')}
    </div>
    <div class="grid3">
      <div class="card span2"><div class="ch"><h3>Emails sent per day</h3><span class="note">hover a bar for the day</span></div>${barChart(cur, 'sent', 'sent')}</div>
      <div class="card"><h3>From send to booked call</h3><p class="note">Last ${RANGE} days</p>
        <div class="funnel">${funnel.map(([l, n], i) => `<div class="fr"><span>${l}</span><div class="fb"><i style="width:${sent ? Math.max(n ? 2 : 0, (100 * n) / sent) : 0}%" class="${i >= 3 ? 'hot' : ''}"></i></div><b>${fmt(n)}</b><small>${i && sent ? rate(n, sent).toFixed(1) + '%' : ''}</small></div>`).join('')}</div>
        <p class="note" style="margin-top:10px">Opens are rough: some email apps load images automatically, others block them. Trust clicks and replies.</p></div>
    </div>
    <div class="grid3">
      <div class="card span2"><div class="ch"><h3>Campaigns</h3><a href="#campaigns">All campaigns →</a></div><div class="scroll">${campaignTable(camps)}</div></div>
      <div class="card"><div class="ch"><h3>Inboxes today</h3><a href="#inboxes">Manage →</a></div>
        ${active.map((i) => { const cap = capFor(i, S.ramp); return `<div class="meter"><div class="row"><b>${esc(i.email_address || i.id)}</b><span class="spacer"></span><span class="note">${fmt(i.sent_today)} / ${cap}</span></div><div class="mb"><i style="width:${Math.min(100, (100 * i.sent_today) / Math.max(1, cap))}%"></i></div></div>`; }).join('') || '<p class="note">No inbox is switched on. <a href="#inboxes">Add one</a>.</p>'}
      </div>
    </div>
    <div class="grid3">
      <div class="card span2"><div class="ch"><h3>Replies per day</h3></div>${barChart(cur, 'replied', 'replies', true)}</div>
      <div class="card"><div class="ch"><h3>Latest activity</h3></div><ul class="feed">
        ${events.map((e) => `<li>${badge(e.type)}<span class="who">${esc(e.contacts?.first_name || e.contacts?.email || '')}${e.contacts?.company ? ` <span class="note">${esc(e.contacts.company)}</span>` : ''}</span><time>${when(e.created_at)}</time></li>`).join('') || '<li class="note">Nothing yet. Activity appears here as emails go out.</li>'}
      </ul></div>
    </div>`;
  view.querySelectorAll('.seg button').forEach((b) => b.onclick = () => { RANGE = Number(b.dataset.r); dashboard(); });
}
function capFor(i, ramp) {
  const r = String(ramp || '5,10,15,20').split(',').map(Number);
  const week = Math.max(0, Math.floor((Date.now() - Date.parse(i.start_date)) / (7 * 864e5)));
  return Math.min(i.max_daily, r[Math.min(week, r.length - 1)] ?? i.max_daily);
}
function campaignTable(camps) {
  if (!camps.length) return '<p class="note">No campaigns yet. <a href="#campaigns">Create one</a>.</p>';
  return `<table><thead><tr><th>Campaign</th><th>Status</th><th class="n">Contacts</th><th class="n">Sent</th><th class="n">Opened</th><th class="n">Clicked</th><th class="n">Replied</th><th class="n">Booked</th><th class="n">Bounced</th><th class="n">Unsub</th></tr></thead><tbody>
  ${camps.map((c) => `<tr class="click" data-href="#campaign/${c.id}"><td class="cn"><b>${esc(c.name)}</b></td><td>${badge(c.status)}</td><td class="n">${fmt(c.enrolled)}</td><td class="n">${fmt(c.sent)}</td>
    <td class="n">${fmt(c.opened)} <span class="note">${pct(c.opened, c.sent)}</span></td><td class="n">${fmt(c.clicked)} <span class="note">${pct(c.clicked, c.sent)}</span></td>
    <td class="n">${fmt(c.replied)} <span class="note">${pct(c.replied, c.enrolled)}</span></td><td class="n">${fmt(c.booked)}</td><td class="n">${fmt(c.bounced)}</td><td class="n">${fmt(c.unsubscribed)}</td></tr>`).join('')}
  </tbody></table>`;
}
view.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-href]'); if (tr && !e.target.closest('button,a,input,select')) location.hash = tr.dataset.href; });

// ---------- campaigns ----------
const DEFAULT_STEPS = [
  { subject: '{{first_name}}: quick idea for {{company}}', body: "Hi {{first_name}},\n\n{{personal_line}}\n\nI build AI automations for {{niche}} businesses: missed-call text-back, instant replies to new leads, and booking reminders that run day and night.\n\nWould it be useful if I sent you a 2-minute video showing how this would work for {{company}}?\n\nAftab" },
  { subject: 'Re: {{first_name}}: quick idea for {{company}}', body: "Hi {{first_name}},\n\nJust following up. Every new enquiry gets a reply in under a minute, day or night, and the call goes straight into your calendar.\n\nWant me to show you what that would look like for {{company}}?\n\nAftab" },
  { subject: 'Re: {{first_name}}: quick idea for {{company}}', body: "Hi {{first_name}},\n\nIf this isn't a priority right now, no problem. If it is, you can pick a time here: {{booking_link}}\n\nAftab" },
  { subject: 'Closing the loop', body: "Hi {{first_name}},\n\nI won't keep filling your inbox. If you ever want help automating follow-ups or bookings at {{company}}, just reply and I'll take it from there.\n\nAll the best,\nAftab" },
];
async function campaigns() {
  const camps = await q(sb.from('campaign_stats').select('*').order('created_at', { ascending: false }));
  view.innerHTML = `<div class="row"><div><h1 class="d">Campaigns</h1><p class="sub">Each campaign is a sequence of emails sent to the lists you choose.</p></div><span class="spacer"></span><button class="primary" id="newC">New campaign</button></div>
    <div class="card scroll">${campaignTable(camps)}</div>`;
  $('#newC').onclick = async () => {
    const name = prompt === undefined ? '' : '';
    const c = await q(sb.from('campaigns').insert({ name: 'New campaign ' + new Date().toLocaleDateString('en-GB') }).select().single());
    await q(sb.from('campaign_steps').insert(DEFAULT_STEPS.map((s, i) => ({ campaign_id: c.id, step: i + 1, ...s }))));
    location.hash = '#campaign/' + c.id;
  };
}
async function campaign(id) {
  const [c, steps, stats, stepStats, lists, enr] = await Promise.all([
    q(sb.from('campaigns').select('*').eq('id', id).single()),
    q(sb.from('campaign_steps').select('*').eq('campaign_id', id).order('step')),
    q(sb.from('campaign_stats').select('*').eq('id', id).single()),
    q(sb.from('step_stats').select('*').eq('campaign_id', id).order('step')),
    q(sb.from('list_stats').select('*').order('created_at', { ascending: false })),
    q(sb.from('enrollments').select('id,status,step,next_send_at,last_sent_at,send_now,inbox,contacts(email,first_name,company)').eq('campaign_id', id).order('last_sent_at', { ascending: false, nullsFirst: false }).limit(200)),
  ]);
  const vars = ['first_name', 'last_name', 'company', 'niche', 'city', 'country', 'website', 'personal_line', 'booking_link'];
  const stepRow = (s, i) => `<div class="step" data-i="${i}"><div class="row"><b>Email ${i + 1}</b><span class="note">${i === 0 ? 'sent first' : 'sent ' + esc(c.follow_up_days) + ' days after the previous one, if no reply'}</span><span class="spacer"></span><button class="small" data-del="${i}">Remove</button></div>
    <label>Subject</label><input class="subj" value="${esc(s.subject)}"><label>Body</label><textarea class="body">${esc(s.body)}</textarea></div>`;
  view.innerHTML = `
    <div class="row"><div><p class="note"><a href="#campaigns">← Campaigns</a></p><h1 class="d">${esc(c.name)}</h1><p class="sub">${badge(c.status)} ${c.started_at ? 'Started ' + when(c.started_at) : 'Not started'}</p></div><span class="spacer"></span>
      ${c.status === 'active' ? '<button id="pause">Pause</button>' : ''}${c.status === 'paused' ? '<button class="primary" id="resume">Resume</button>' : ''}</div>
    <div class="tiles">
      <div class="tile"><b>${fmt(stats.enrolled)}</b><span>Contacts (${fmt(stats.active_contacts)} still in sequence)</span></div>
      <div class="tile"><b>${fmt(stats.sent)}</b><span>Sent</span></div>
      <div class="tile"><b>${pct(stats.opened, stats.sent)}</b><span>Opened (${fmt(stats.opened)})</span></div>
      <div class="tile"><b>${pct(stats.clicked, stats.sent)}</b><span>Clicked (${fmt(stats.clicked)})</span></div>
      <div class="tile hot"><b>${pct(stats.replied, stats.enrolled)}</b><span>Replied (${fmt(stats.replied)})</span></div>
      <div class="tile hot"><b>${fmt(stats.booked)}</b><span>Booked</span></div>
      <div class="tile"><b>${fmt(stats.bounced)}</b><span>Bounced</span></div>
      <div class="tile"><b>${fmt(stats.unsubscribed)}</b><span>Unsubscribed</span></div>
    </div>
    ${stepStats.length ? `<h2>By email</h2><div class="card scroll"><table><thead><tr><th>Email</th><th class="n">Sent</th><th class="n">Opened</th><th class="n">Clicked</th><th class="n">Replied</th></tr></thead><tbody>
      ${stepStats.map((s) => `<tr><td>Email ${s.step}</td><td class="n">${fmt(s.sent)}</td><td class="n">${fmt(s.opened)} <span class="note">${pct(s.opened, s.sent)}</span></td><td class="n">${fmt(s.clicked)} <span class="note">${pct(s.clicked, s.sent)}</span></td><td class="n">${fmt(s.replied)} <span class="note">${pct(s.replied, s.sent)}</span></td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="grid2">
      <div>
        <h2>Emails</h2>
        <div class="card">
          <label for="cname">Campaign name</label><input id="cname" value="${esc(c.name)}">
          <label for="fud">Days between emails</label><input id="fud" type="number" min="1" max="60" value="${esc(c.follow_up_days)}" style="width:120px">
          <p class="note vars" style="margin-top:12px">Click to copy a placeholder: ${vars.map((v) => `<code>{{${v}}}</code>`).join('')}<br>Any extra CSV column works too, for example <code>{{custom_column}}</code>. Links are tracked automatically. Your footer and an unsubscribe link are added to every email.</p>
          <div id="steps">${steps.map(stepRow).join('')}</div>
          <div class="row"><button id="addStep">Add email</button><span class="spacer"></span><button class="primary" id="saveC">Save</button></div>
        </div>
      </div>
      <div>
        <h2>${c.status === 'draft' ? 'Start sending' : 'Add more contacts'}</h2>
        <div class="card">
          <p class="note">Choose the lists to email. People already in this campaign, unsubscribed or bounced are skipped.</p>
          ${lists.length ? lists.map((l) => `<label class="row" style="color:var(--ink);font-size:14px;margin:8px 0"><input type="checkbox" value="${l.id}" style="width:auto"> ${esc(l.name)} <span class="note">${fmt(l.contacts)} contacts</span></label>`).join('') : '<p class="note">No lists yet. <a href="#contacts">Upload one</a>.</p>'}
          <button class="primary" id="startC" ${lists.length ? '' : 'disabled'}>${c.status === 'draft' ? 'Start campaign' : 'Add to campaign'}</button>
          <p class="note">Sending follows your Settings: working hours in each contact's time zone, daily limits per inbox and natural gaps. Use <b>Send now</b> next to a contact to send their next email straight away.</p>
        </div>
        <h2>Contacts in this campaign</h2>
        <div class="card scroll" style="max-height:520px;overflow:auto"><table><thead><tr><th>Contact</th><th>Status</th><th class="n">Sent</th><th>Next email</th><th></th></tr></thead><tbody>
          ${enr.map((e) => { const waiting = ['queued', 'in_sequence'].includes(e.status); const due = !e.next_send_at || Date.parse(e.next_send_at) <= Date.now();
            const nxt = !waiting ? '' : e.send_now ? '<span class="ok">Sending within 2 minutes</span>' : due ? 'In the next sending hours' : when(e.next_send_at);
            return `<tr><td>${esc(e.contacts?.first_name || '')} <span class="note">${esc(e.contacts?.email || '')}</span></td><td>${badge(e.status)}</td><td class="n">${e.step}</td><td class="note">${nxt}</td>
            <td>${waiting && !e.send_now && c.status === 'active' ? `<button class="small sendnow" data-e="${e.id}" title="Skip sending hours and gaps for this one email">Send now</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="5" class="note">No contacts yet.</td></tr>'}
        </tbody></table></div>
      </div>
    </div>`;
  const collect = () => [...document.querySelectorAll('#steps .step')].map((d) => ({ subject: $('.subj', d).value, body: $('.body', d).value }));
  const redraw = (arr) => { $('#steps').innerHTML = arr.map(stepRow).join(''); };
  $('#addStep').onclick = () => { const a = collect(); a.push({ subject: 'Re: ' + (a[0]?.subject || ''), body: 'Hi {{first_name}},\n\n\n\nAftab' }); redraw(a); };
  $('#steps').addEventListener('click', (e) => { const i = e.target.dataset.del; if (i !== undefined) { const a = collect(); a.splice(Number(i), 1); redraw(a); } });
  document.querySelectorAll('.vars code').forEach((el) => el.onclick = () => { navigator.clipboard?.writeText(el.textContent).then(() => toast('Copied ' + el.textContent)).catch(() => {}); });
  async function save() {
    const a = collect().filter((s) => s.subject.trim() || s.body.trim());
    if (!a.length) { toast('Add at least one email.', true); return false; }
    await q(sb.from('campaigns').update({ name: $('#cname').value.trim() || c.name, follow_up_days: Math.max(1, Number($('#fud').value) || 7) }).eq('id', id));
    await q(sb.from('campaign_steps').delete().eq('campaign_id', id));
    await q(sb.from('campaign_steps').insert(a.map((s, i) => ({ campaign_id: id, step: i + 1, ...s }))));
    return true;
  }
  $('#saveC').onclick = async () => { if (await save()) { toast('Saved'); route(); } };
  $('#startC').onclick = async () => {
    const ids = [...document.querySelectorAll('input[type=checkbox]:checked')].map((x) => x.value);
    if (!ids.length) { toast('Choose at least one list.', true); return; }
    if (!(await save())) return;
    const r = await q(sb.rpc('start_campaign', { p_campaign: id, p_list_ids: ids }));
    toast(`${fmt(r.enrolled)} contacts added. Sending starts on the next run.`); route();
  };
  view.querySelectorAll('.sendnow').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    await q(sb.from('enrollments').update({ send_now: true }).eq('id', b.dataset.e));
    toast('Queued to send now. It goes out within about 2 minutes, as long as n8n is running.'); route();
  });
  $('#pause') && ($('#pause').onclick = async () => { await q(sb.from('campaigns').update({ status: 'paused' }).eq('id', id)); route(); });
  $('#resume') && ($('#resume').onclick = async () => { await q(sb.from('campaigns').update({ status: 'active' }).eq('id', id)); route(); });
}

// ---------- contacts and upload ----------
const FIELDS = { email: ['email', 'e-mail', 'email address', 'emailaddress', 'mail', 'work email'], first_name: ['first name', 'firstname', 'first', 'given name'], last_name: ['last name', 'lastname', 'last', 'surname', 'family name'], full_name: ['name', 'full name', 'fullname', 'contact name', 'contact'], company: ['company', 'company name', 'business', 'business name', 'organization', 'organisation', 'account name'], website: ['website', 'url', 'web', 'site', 'domain', 'company website'], niche: ['niche', 'industry', 'category', 'sector', 'business type'], city: ['city', 'town', 'location'], country: ['country', 'country name'], timezone: ['timezone', 'time zone', 'tz'], personal_line: ['personal line', 'icebreaker', 'first line', 'personalization', 'personalisation', 'opener'], consent_date: ['consent date', 'opt-in date', 'optin date', 'subscribed', 'signup date'] };
const norm = (s) => String(s || '').trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
async function contacts() {
  const lists = await q(sb.from('list_stats').select('*').order('created_at', { ascending: false }));
  const { count } = await sb.from('contacts').select('id', { count: 'exact', head: true });
  view.innerHTML = `
    <h1 class="d">Contacts</h1><p class="sub">${fmt(count)} contacts in ${fmt(lists.length)} lists.</p>
    <div class="grid2">
      <div><h2>Upload a CSV</h2><div class="card" id="up">
        <label for="file">CSV file (needs at least an email column)</label><input id="file" type="file" accept=".csv,text/csv">
        <div id="mapper"></div>
      </div></div>
      <div><h2>Lists</h2><div class="card scroll"><table><thead><tr><th>List</th><th class="n">Contacts</th><th>Added</th></tr></thead><tbody>
        ${lists.map((l) => `<tr><td>${esc(l.name)}</td><td class="n">${fmt(l.contacts)}</td><td class="note">${when(l.created_at)}</td></tr>`).join('') || '<tr><td colspan="3" class="note">No lists yet.</td></tr>'}
      </tbody></table></div></div>
    </div>
    <h2>Find a contact</h2>
    <div class="card"><input id="search" placeholder="Search by email, name or company" autocomplete="off"><div id="results" class="scroll" style="margin-top:10px"></div></div>`;
  $('#file').onchange = (e) => { const f = e.target.files[0]; if (f) Papa.parse(f, { header: true, skipEmptyLines: true, complete: (r) => mapper(r, f.name) }); };
  let t; $('#search').oninput = (e) => { clearTimeout(t); t = setTimeout(() => search(e.target.value), 250); };
  search('');
}
async function search(term) {
  let qb = sb.from('contacts').select('email,first_name,last_name,company,country,status,created_at').order('created_at', { ascending: false }).limit(50);
  const s = term.trim().replace(/[%,()]/g, '');
  if (s) qb = qb.or(`email.ilike.%${s}%,first_name.ilike.%${s}%,last_name.ilike.%${s}%,company.ilike.%${s}%`);
  const rows = await q(qb);
  $('#results').innerHTML = `<table><thead><tr><th>Email</th><th>Name</th><th>Company</th><th>Country</th><th>Status</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(r.email)}</td><td>${esc([r.first_name, r.last_name].filter(Boolean).join(' '))}</td><td>${esc(r.company)}</td><td>${esc(r.country)}</td><td>${badge(r.status)}</td></tr>`).join('') || '<tr><td colspan="5" class="note">No contacts found.</td></tr>'}</tbody></table>`;
}
function mapper(parsed, fileName) {
  const cols = parsed.meta.fields || [];
  const rows = parsed.data;
  const guess = {};
  for (const [f, al] of Object.entries(FIELDS)) guess[f] = cols.find((c) => norm(c) === norm(f) || al.includes(norm(c))) || '';
  const opts = (sel) => `<option value="">(not used)</option>` + cols.map((c) => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const labels = { email: 'Email *', first_name: 'First name', last_name: 'Last name', full_name: 'Full name (split if no first name)', company: 'Company', website: 'Website', niche: 'Niche / industry', city: 'City', country: 'Country', timezone: 'Time zone', personal_line: 'Personal line', consent_date: 'Consent date' };
  $('#mapper').innerHTML = `
    <p class="note" style="margin-top:12px">${fmt(rows.length)} rows found in ${esc(fileName)}. Check which column goes where. Other columns are kept and usable as <code>{{column_name}}</code>.</p>
    <div class="map">${Object.keys(FIELDS).map((f) => `<div><label>${labels[f]}</label><select data-f="${f}">${opts(guess[f])}</select></div>`).join('')}</div>
    <label for="lname">List name</label><input id="lname" value="${esc(fileName.replace(/\.csv$/i, ''))}">
    <label class="row" style="color:var(--ink);font-size:14px;margin-top:14px"><input type="checkbox" id="consent" style="width:auto"> Everyone on this list agreed to receive emails from me</label>
    <div class="row" style="margin-top:12px"><button class="primary" id="doImport">Import ${fmt(rows.length)} rows</button><span id="prog" class="note"></span></div>`;
  $('#doImport').onclick = async () => {
    const map = Object.fromEntries([...document.querySelectorAll('#mapper select')].map((s) => [s.dataset.f, s.value]));
    if (!map.email) { toast('Choose the email column.', true); return; }
    if (!$('#consent').checked) { toast('Please confirm everyone agreed to get your emails.', true); return; }
    const used = new Set(Object.values(map).filter(Boolean));
    const out = rows.map((r) => {
      const o = {};
      for (const f of Object.keys(FIELDS)) if (map[f]) o[f] = String(r[map[f]] ?? '').trim();
      if (!o.first_name && o.full_name) { const p = o.full_name.split(/\s+/); o.first_name = p.shift(); o.last_name = o.last_name || p.join(' '); }
      delete o.full_name;
      const custom = {};
      for (const c of Object.keys(r)) if (!used.has(c) && c) custom[c.trim().toLowerCase().replace(/\W+/g, '_')] = String(r[c] ?? '').trim();
      o.custom = custom;
      return o;
    });
    const btn = $('#doImport'); btn.disabled = true;
    const tot = { total: 0, added: 0, already_in_database: 0, invalid: 0, duplicates_in_file: 0, blocked_country: 0, unsubscribed: 0 };
    let listId = null;
    try {
      for (let i = 0; i < out.length; i += 500) {
        $('#prog').textContent = `Importing ${fmt(Math.min(i + 500, out.length))} of ${fmt(out.length)}...`;
        const r = await q(sb.rpc('import_contacts', { p_list_name: $('#lname').value, p_rows: out.slice(i, i + 500), p_source: fileName, p_list_id: listId }));
        listId = r.list_id;
        for (const k of Object.keys(tot)) tot[k] += r[k] || 0;
      }
      $('#up').innerHTML = `<p class="ok"><b>Imported.</b></p><table><tbody>
        <tr><td>New contacts added</td><td class="n"><b>${fmt(tot.added)}</b></td></tr>
        <tr><td>Already in your database (added to this list)</td><td class="n">${fmt(tot.already_in_database)}</td></tr>
        <tr><td>Skipped: bad email</td><td class="n">${fmt(tot.invalid)}</td></tr>
        <tr><td>Skipped: repeated in the file</td><td class="n">${fmt(tot.duplicates_in_file)}</td></tr>
        <tr><td>Skipped: blocked country</td><td class="n">${fmt(tot.blocked_country)}</td></tr>
        <tr><td>Skipped: unsubscribed before</td><td class="n">${fmt(tot.unsubscribed)}</td></tr></tbody></table>
        <div class="row" style="margin-top:14px"><a class="btn" href="#campaigns" style="text-decoration:none">Send to this list: open a campaign</a><button onclick="location.reload()">Upload another</button></div>`;
    } catch (e) { btn.disabled = false; $('#prog').textContent = ''; }
  };
}

// ---------- inboxes ----------
async function inboxes() {
  const [rows, s] = await Promise.all([q(sb.from('inbox_today').select('*').order('id')), q(sb.from('settings').select('value').eq('key', 'ramp').single())]);
  rows.sort((a, b) => Number(a.id.replace(/\D/g, '')) - Number(b.id.replace(/\D/g, '')));
  view.innerHTML = `<h1 class="d">Inboxes</h1><p class="sub">Up to 10 Gmail inboxes send in parallel. Each must also be connected in n8n (the "Send from inboxN" node).</p>
    <div class="card scroll"><table><thead><tr><th>Inbox</th><th>Gmail address</th><th>Sender name</th><th>Start date</th><th class="n">Max a day</th><th class="n">Today</th><th>On</th><th></th></tr></thead><tbody>
    ${rows.map((r) => `<tr data-id="${esc(r.id)}"><td><b>${esc(r.id)}</b></td><td><input class="ea" value="${esc(r.email_address || '')}" placeholder="you@gmail.com"></td><td><input class="sn" value="${esc(r.sender_name)}"></td>
      <td><input class="sd" type="date" value="${esc(r.start_date)}"></td><td class="n"><input class="md" type="number" min="1" max="100" value="${esc(r.max_daily)}" style="width:80px"></td>
      <td class="n">${fmt(r.sent_today)} / ${capFor(r, s.value)}</td><td><input class="ac" type="checkbox" ${r.active ? 'checked' : ''} style="width:auto"></td><td><button class="small save">Save</button></td></tr>`).join('')}
    </tbody></table></div>
    <p class="note">Daily limit ramps up by week (Settings → ramp) and never goes above "Max a day". The start date sets the ramp.</p>`;
  view.querySelectorAll('button.save').forEach((b) => b.onclick = async () => {
    const tr = b.closest('tr');
    await q(sb.from('inboxes').update({ email_address: $('.ea', tr).value.trim() || null, sender_name: $('.sn', tr).value.trim(), start_date: $('.sd', tr).value, max_daily: Number($('.md', tr).value) || 20, active: $('.ac', tr).checked }).eq('id', tr.dataset.id));
    toast(tr.dataset.id + ' saved');
  });
}

// ---------- settings ----------
const DAYS = [['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat'], ['7', 'Sun']];
const ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto', 'Europe/London', 'Europe/Dublin', 'Europe/Paris', 'Europe/Berlin', 'Europe/Amsterdam', 'Australia/Sydney', 'Asia/Dubai', 'Asia/Karachi', 'UTC'];
async function settings() {
  const S = Object.fromEntries((await q(sb.from('settings').select('key,value'))).map((r) => [r.key, r.value]));
  const yes = (k) => /^(yes|true|1)$/i.test(S[k] || '');
  const hours = (sel) => Array.from({ length: 25 }, (_, h) => `<option value="${h}" ${String(h) === String(sel) ? 'selected' : ''}>${h === 24 ? 'midnight (24:00)' : String(h).padStart(2, '0') + ':00'}</option>`).join('');
  const zones = (sel) => [...new Set([sel, ...ZONES].filter(Boolean))].map((z) => `<option ${z === sel ? 'selected' : ''}>${esc(z)}</option>`).join('');
  const days = String(S.send_days || '').split(',').map((x) => x.trim());
  const [gMin, gMax] = String(S.random_gap_minutes || '1-15').split('-');
  const ramp = String(S.ramp || '5,10,15,20').split(',');
  const toggle = (id, on, label, help) => `<label class="tg"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span class="sw"></span><span><b>${label}</b><small>${help}</small></span></label>`;
  const field = (id, label, help, input) => `<div class="fld"><label for="${id}">${label}</label>${input}${help ? `<small>${help}</small>` : ''}</div>`;
  view.innerHTML = `
    <div class="head"><div><h1 class="d">Settings</h1><p class="sub">These apply to every campaign.</p></div><button class="primary" id="saveS">Save changes</button></div>
    <div class="sections"><div class="col">
      <section class="card"><h3>Sending</h3>
        ${toggle('s_paused', yes('sending_paused'), 'Pause all sending', 'Stops every campaign right away. Nothing is lost; switch off to continue.')}
        <div class="two">
          ${field('s_ws', 'Send from', "In each contact's own time zone", `<select id="s_ws">${hours(S.send_window_start)}</select>`)}
          ${field('s_we', 'Send until', 'Emails stop at this hour', `<select id="s_we">${hours(S.send_window_end)}</select>`)}
        </div>
        ${field('', 'Sending days', "In each contact's own time zone", `<div class="days">${DAYS.map(([v, l]) => `<label><input type="checkbox" class="dy" value="${v}" ${days.includes(v) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`)}
        ${field('s_gmin', 'Random gap before each email', 'A random wait between these two numbers (in minutes), so emails never go out in a batch.', `<div class="range"><input id="s_gmin" type="number" min="0" max="60" step="0.5" value="${esc(gMin)}" aria-label="Minimum minutes"><span>to</span><input id="s_gmax" type="number" min="0" max="60" step="0.5" value="${esc(gMax ?? gMin)}" aria-label="Maximum minutes"><span>minutes</span></div>`)}
        ${field('s_igap', 'Minimum time between emails from the same inbox', 'In minutes. Keeps each Gmail sending at a natural pace. "Send now" skips this.', `<input id="s_igap" type="number" min="1" max="240" value="${esc(S.inbox_min_gap_minutes || '20')}" style="max-width:120px">`)}
        ${field('', 'Daily limit per inbox while warming up', 'New inboxes start low and grow each week. Never above the inbox\'s own maximum.', `<div class="ramp">${['Week 1', 'Week 2', 'Week 3', 'Week 4+'].map((w, i) => `<label><span>${w}</span><input class="rp" type="number" min="1" max="100" value="${esc(ramp[i] ?? ramp[ramp.length - 1])}"></label>`).join('')}</div>`)}
      </section>
      <section class="card"><h3>Alerts and reports</h3>
        ${field('s_notify', 'Send reply and booking alerts to', 'n8n emails you here when someone replies or books', `<input id="s_notify" type="email" placeholder="you@example.com" value="${esc(S.notify_email)}">`)}
        ${field('s_daytz', 'Your time zone', 'Used to count "today" for daily limits and charts', `<select id="s_daytz">${zones(S.day_timezone)}</select>`)}
      </section></div><div class="col">
      <section class="card"><h3>Your emails</h3>
        ${field('s_footer', 'Footer', 'Shown under every email. Include your business address. An unsubscribe link is added after it.', `<textarea id="s_footer" rows="2" style="min-height:70px">${esc(S.sender_footer)}</textarea>`)}
        ${field('s_book', 'Booking link', 'Used where you write {{booking_link}} in an email', `<input id="s_book" type="url" placeholder="https://..." value="${esc(S.booking_link)}">`)}
        ${toggle('s_clicks', yes('track_clicks'), 'Track link clicks', 'Links go through a short redirect so clicks can be counted.')}
        ${toggle('s_opens', yes('track_opens'), 'Track opens', 'Adds an invisible image. Approximate, and can slightly affect inbox placement.')}
      </section>
      <section class="card"><h3>Who gets emailed</h3>
        ${field('s_block', 'Never email these countries', 'Separate with commas. Contacts with these countries are skipped on upload and never emailed.', `<input id="s_block" value="${esc(S.blocked_countries)}">`)}
        ${field('s_deftz', 'Time zone for contacts without one', 'Used for sending hours when a contact has no time zone', `<select id="s_deftz">${zones(S.default_timezone)}</select>`)}
      </section>
      <section class="card"><h3>Advanced</h3>
        ${field('s_app', 'Platform address', 'Used for the unsubscribe page link. Change only if the web address changes.', `<input id="s_app" type="url" value="${esc(S.app_url)}">`)}
      </section></div>
    </div>
    <div class="row" style="margin-top:16px"><span class="spacer"></span><button class="primary" id="saveS2">Save changes</button></div>`;
  const save = async () => {
    const dsel = [...view.querySelectorAll('.dy:checked')].map((x) => x.value);
    if (!dsel.length) { toast('Choose at least one sending day.', true); return; }
    if (Number($('#s_we').value) <= Number($('#s_ws').value)) { toast('"Send until" must be later than "Send from".', true); return; }
    const vals = {
      sending_paused: $('#s_paused').checked ? 'yes' : 'no',
      send_window_start: $('#s_ws').value, send_window_end: $('#s_we').value, send_days: dsel.join(','),
      random_gap_minutes: `${Number($('#s_gmin').value) || 0}-${Math.max(Number($('#s_gmin').value) || 0, Number($('#s_gmax').value) || 0)}`,
      inbox_min_gap_minutes: String(Math.max(1, Number($('#s_igap').value) || 20)),
      ramp: [...view.querySelectorAll('.rp')].map((x) => Math.max(1, Number(x.value) || 1)).join(','),
      sender_footer: $('#s_footer').value.trim(), booking_link: $('#s_book').value.trim(),
      track_clicks: $('#s_clicks').checked ? 'yes' : 'no', track_opens: $('#s_opens').checked ? 'yes' : 'no',
      blocked_countries: $('#s_block').value.split(',').map((x) => x.trim()).filter(Boolean).join(','),
      default_timezone: $('#s_deftz').value, notify_email: $('#s_notify').value.trim(), day_timezone: $('#s_daytz').value,
      app_url: $('#s_app').value.trim().replace(/\/$/, ''),
    };
    for (const [key, value] of Object.entries(vals)) await q(sb.from('settings').update({ value }).eq('key', key));
    toast('Settings saved');
  };
  $('#saveS').onclick = save; $('#saveS2').onclick = save;
}

// ---------- n8n setup ----------
async function setup() {
  const key = (await q(sb.from('settings').select('value').eq('key', 'n8n_api_key').single())).value;
  view.innerHTML = `<h1 class="d">Connect n8n</h1><p class="sub">n8n does the sending through your Gmail inboxes. It talks to this platform with a secret key.</p>
    <div class="card">
      <label>API address</label><div class="mono">${esc(FN)}/n8n</div>
      <label>Secret key (keep private)</label><div class="row"><span class="mono" id="key">••••••••••••••••</span><button class="small" id="show">Show</button><button class="small" id="copy">Copy</button></div>
      <label>Booking webhook (paste into GoHighLevel: Workflow → Appointment booked → Webhook POST)</label><div class="row"><span class="mono" id="bk">${esc(FN)}/booked?key=••••</span><button class="small" id="copyB">Copy</button></div>
      <h2>Steps</h2>
      <ol class="note" style="line-height:1.8">
        <li>Import the 3 platform workflows into n8n (Send, Replies, Daily report).</li>
        <li>In each, open the node called <b>Platform key</b> and paste the secret key.</li>
        <li>Connect Gmail in the <b>Send from inbox1</b> node (and inbox2... for more), and in the <b>New mail in inbox1</b> trigger.</li>
        <li>Add the same Gmail addresses on the Inboxes page and switch them on.</li>
        <li>Activate the workflows. Start a campaign and watch the dashboard.</li>
      </ol>
    </div>`;
  $('#show').onclick = () => { $('#key').textContent = key; };
  $('#copy').onclick = () => navigator.clipboard.writeText(key).then(() => toast('Key copied'));
  $('#copyB').onclick = () => navigator.clipboard.writeText(`${FN}/booked?key=${key}`).then(() => toast('Webhook copied'));
}

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') showLogin(); });
boot();
}
