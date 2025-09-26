(function() {
  // Dynamic values from /api/health
  let baseDomain = '';
  let subSuffix = '';

  const baseDomainEl = document.getElementById('baseDomain');
  const subSuffixEl = document.getElementById('subSuffix');
  const exampleAliasEl = document.getElementById('exampleAlias');

  function deriveSuffix(dom, target) {
    try {
      if (!dom || !target) return '';
      const host = String(target).replace(/^https?:\/\//,'').replace(/\/.*$/,''); // strip scheme/path
      const parts = host.split('.');
      const domParts = String(dom).split('.');
      if (host.endsWith(dom)) {
        const diff = parts.slice(0, parts.length - domParts.length);
        return diff.slice(-1)[0] || '';
      }
      return parts[0] || '';
    } catch (_) { return ''; }
  }

  function applyConfig(dom, suffix, target) {
    baseDomain = dom || baseDomain;
    subSuffix = suffix || subSuffix;
    if (!subSuffix) subSuffix = deriveSuffix(baseDomain, target);

    if (baseDomainEl) baseDomainEl.textContent = baseDomain || '';
    if (subSuffixEl) subSuffixEl.textContent = subSuffix || '';
    for (const el of document.querySelectorAll('.baseDom')) el.textContent = baseDomain || '';
    for (const el of document.querySelectorAll('.subSuffix')) el.textContent = subSuffix || '';

    if (exampleAliasEl) exampleAliasEl.textContent = `appa.${subSuffix || 'doh'}.${baseDomain || 'example.com'}`;

    const re = document.getElementById('renameExample');
    if (re) {
      const left = `appa.${subSuffix || 'doh'}.${baseDomain || 'example.com'}`;
      const right = `saugata.${subSuffix || 'doh'}.${baseDomain || 'example.com'}`;
      re.innerHTML = `Example: rename <code>${left}</code> to <code>${right}</code>.`;
    }
  }

  const app = document.getElementById('app');
  const login = document.getElementById('login');
  const loginToken = document.getElementById('loginToken');
  const loginBtn = document.getElementById('loginBtn');
  const loginError = document.getElementById('loginError');

  const aliasForm = document.getElementById('aliasForm');
  const deleteSelectedBtn = document.getElementById('deleteSelected');
  const refreshBtn = document.getElementById('refreshList');
  const result = document.getElementById('result');
  const urlsList = document.getElementById('urls');
  const aliasList = document.getElementById('aliasList');
  const renameForm = document.getElementById('renameForm');

  const signOutBtn = document.getElementById('signOutBtn');
  const topbar = document.querySelector('.topbar');
  const toast = document.getElementById('toast');

  let requiresAuth = false;

  function showToast(message, durationMs = 3000) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => toast.classList.add('hidden'), durationMs);
  }
  function showCountdownToast(seconds, template = 'Refreshing in {s}s…', onDone) {
    if (!toast) { setTimeout(onDone, seconds*1000); return; }
    let s = seconds;
    const render = () => { toast.textContent = template.replace('{s}', String(s)); toast.classList.remove('hidden'); };
    render();
    clearInterval(window.__toastInterval);
    window.__toastInterval = setInterval(() => {
      s -= 1;
      if (s <= 0) { clearInterval(window.__toastInterval); toast.classList.add('hidden'); if (onDone) onDone(); }
      else { render(); }
    }, 1000);
  }
  async function copyTextToClipboard(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch(_){}
    try { const ta=document.createElement('textarea'); ta.value=text; ta.style.position='fixed'; ta.style.left='-9999px'; document.body.appendChild(ta); ta.focus(); ta.select(); const ok=document.execCommand('copy'); document.body.removeChild(ta); return ok; } catch(_){ return false; }
  }

  function showLogin() { app.style.display='none'; login.classList.remove('hidden'); loginError.classList.add('hidden'); }
  function showApp() { login.classList.add('hidden'); app.style.display=''; if (topbar) topbar.classList.toggle('hidden', !requiresAuth); }

  async function getToken(){ return localStorage.getItem('ADMIN_SHARED_SECRET') || ''; }
  function setToken(tok){ if (tok) localStorage.setItem('ADMIN_SHARED_SECRET', tok); }
  function clearToken(){ localStorage.removeItem('ADMIN_SHARED_SECRET'); }

  async function api(path, method='GET', body, customToken){
    const token = customToken !== undefined ? customToken : await getToken();
    const headers = { 'Content-Type':'application/json' };
    if (requiresAuth && token) headers['Authorization'] = `Bearer ${token}`;
    const resp = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.ok === false) { const err = new Error(data.error || resp.statusText || 'Request failed'); err.status = resp.status; throw err; }
    return data;
  }
  async function validateToken(tok){ try{ await api('/api/aliases','GET',null,tok); return true; } catch{ return false; } }

  async function checkAuthSetting() {
    try {
      const info = await api('/api/health','GET',null,'');
      requiresAuth = !!info.auth;
      applyConfig(info.baseDomain, info.suffix, info.target);
      if (!requiresAuth) { showApp(); await loadAliases(); return; }
      const token = await getToken();
      if (token && await validateToken(token)) { showApp(); await loadAliases(); } else { showLogin(); }
    } catch {
      showApp(); await loadAliases();
    }
  }

  if (loginBtn) loginBtn.addEventListener('click', async () => {
    const tok = (loginToken.value || '').trim();
    if (!tok) { loginError.textContent='Please enter admin token.'; loginError.classList.remove('hidden'); return; }
    const ok = await validateToken(tok);
    if (ok) { setToken(tok); loginError.classList.add('hidden'); showApp(); await loadAliases(); }
    else { clearToken(); loginError.textContent='Incorrect token. Please try again.'; loginError.classList.remove('hidden'); }
  });

  if (signOutBtn) { signOutBtn.addEventListener('click', () => { clearToken(); if (topbar) topbar.classList.add('hidden'); showLogin(); }); }

  async function loadAliases(){
    aliasList.innerHTML = '<div class="muted">Loading…</div>';
    try {
      const data = await api('/api/aliases');
      const items = data.aliases || [];
      if (items.length === 0) { aliasList.innerHTML = '<div class="muted">No aliases yet.</div>'; return; }
      const frag = document.createDocumentFragment();
      for (const it of items) {
        const row = document.createElement('label'); row.className='row';
        const cb = document.createElement('input'); cb.type='checkbox'; cb.value=it.alias;
        const txt = document.createElement('span'); txt.className='rowtext'; txt.textContent = it.name;
        row.appendChild(cb); row.appendChild(txt); frag.appendChild(row);
      }
      aliasList.innerHTML=''; aliasList.appendChild(frag);
    } catch(e) { aliasList.innerHTML = '<div class="error">Failed to load aliases: '+ e.message +'</div>'; }
  }

  async function createAlias(alias){ return api('/api/alias','POST',{ alias }); }
  async function deleteSelected(){
    const selected = Array.from(aliasList.querySelectorAll('input[type="checkbox"]:checked')).map(x => x.value);
    if (selected.length === 0) return alert('Select at least one alias');
    if (!confirm('Delete selected: ' + selected.join(', ') + ' ?')) return;
    await api('/api/aliases/delete','POST',{ aliases: selected });
    await loadAliases();
  }
  async function renameAlias(from,to){ return api('/api/alias/rename','POST',{ from,to }); }

  function showUrls(urls) {
    if (!urlsList) return;
    urlsList.innerHTML='';
    const pairs = [['DoH', urls.doh || ''], ['DoT', urls.dot || ''], ['DoQ', urls.doq || '']];
    for (const [label, url] of pairs) {
      const li = document.createElement('li');
      const row = document.createElement('div'); row.className='urlrow';
      const lab = document.createElement('span'); lab.className='label'; lab.textContent = label + ':';
      const code = document.createElement('code'); code.textContent = url;
      const btn = document.createElement('button'); btn.type='button'; btn.className='copybtn'; btn.textContent='Copy';
      btn.addEventListener('click', async () => {
        const ok = await copyTextToClipboard(url);
        const prev = btn.textContent; btn.textContent = ok ? 'Copied!' : 'Copy failed'; setTimeout(()=> btn.textContent = prev, 1200);
      });
      row.appendChild(lab); row.appendChild(code); row.appendChild(btn);
      li.appendChild(row); urlsList.appendChild(li);
    }
    result.classList.remove('hidden');
  }

  aliasForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const alias = (document.getElementById('alias').value || '').trim();
    if (!alias) return;
    result.classList.add('hidden'); urlsList.innerHTML='';
    try {
      const out = await createAlias(alias);
      showUrls(out.urls || {});
      aliasForm.reset();
      showCountdownToast(5, 'Alias created. Refreshing in {s}s…', loadAliases);
    } catch(e2) { alert('Error: ' + e2.message); }
  });

  refreshBtn.addEventListener('click', loadAliases);
  deleteSelectedBtn.addEventListener('click', async () => { try { await deleteSelected(); } catch(e) { alert('Delete failed: ' + e.message); } });
  renameForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const from = (document.getElementById('fromAlias').value || '').trim();
    const to = (document.getElementById('toAlias').value || '').trim();
    if (!from || !to) return;
    try {
      const out = await renameAlias(from, to);
      showUrls(out.urls || {});
      showToast(`Renamed to ${to}`);
      renameForm.reset();
      await loadAliases();
    } catch(e2) { alert('Rename failed: ' + e2.message); }
  });

  (async function init(){ await checkAuthSetting(); })();
})();
