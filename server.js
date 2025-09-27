import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(helmet());
app.set('trust proxy', 1);

const CF_API_TOKEN = process.env.CF_API_TOKEN;
const CF_ZONE_ID = process.env.CF_ZONE_ID;
const BASE_DOMAIN = process.env.BASE_DOMAIN || 'technochat.in';
const SUBDOMAIN_SUFFIX = process.env.SUBDOMAIN_SUFFIX || 'doh';
const DOH_TARGET = process.env.DOH_TARGET || `doh.${BASE_DOMAIN}`;
const ADMIN_SHARED_SECRET = process.env.ADMIN_SHARED_SECRET || '';

const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 60000);
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 10);

if (!CF_API_TOKEN || !CF_ZONE_ID) {
  console.warn('WARNING: CF_API_TOKEN or CF_ZONE_ID not set. API calls will fail.');
}

const writeLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/', express.static(path.join(__dirname, 'public')));

function requireAuth(req, res, next) {
  if (!ADMIN_SHARED_SECRET) return next();
  const auth = req.headers['authorization'] || '';
  if (auth === `Bearer ${ADMIN_SHARED_SECRET}`) return next();
  return res.status(401).json({ ok: false, error: 'Unauthorized' });
}

function isValidLabel(label) {
  if (!label) return false;
  const lower = label.toLowerCase();
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(lower);
}

async function cfApi(apiPath, opts = {}) {
  const url = `https://api.cloudflare.com/client/v4${apiPath}`;
  const resp = await fetch(url, {
    ...opts,
    headers: {
      'Authorization': `Bearer ${CF_API_TOKEN}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {})
    }
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data.success === false) {
    const errMsg = (data?.errors || []).map(e => e.message).join('; ') || resp.statusText;
    const error = new Error(errMsg || `Cloudflare API error (${resp.status})`);
    error.status = resp.status;
    throw error;
  }
  return data;
}

function fqdnFor(alias) {
  return `${alias.toLowerCase()}.${SUBDOMAIN_SUFFIX}.${BASE_DOMAIN}`;
}
function parseAliasFromName(name) {
  const suffix = `.${SUBDOMAIN_SUFFIX}.${BASE_DOMAIN}`;
  if (!name.endsWith(suffix)) return null;
  const label = name.slice(0, -suffix.length);
  return label || null;
}
function buildUrls(alias) {
  const host = `${alias.toLowerCase()}.${SUBDOMAIN_SUFFIX}.${BASE_DOMAIN}`;
  return {
    doh: `https://${host}/dns-query`,
    dot: `tls://${host}`,
    doq: `quic://${host}`
  };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, baseDomain: BASE_DOMAIN, suffix: SUBDOMAIN_SUFFIX, target: DOH_TARGET, auth: !!ADMIN_SHARED_SECRET });
});

app.post('/api/alias', requireAuth, writeLimiter, async (req, res) => {
  try {
    const { alias } = req.body || {};
    if (!isValidLabel(alias)) return res.status(400).json({ ok:false, error:'Invalid alias. Use [a-z0-9-], 1-63 chars, no leading/trailing hyphen.'});
    const name = fqdnFor(alias);
    const existing = await cfApi(`/zones/${CF_ZONE_ID}/dns_records?type=CNAME&name=${encodeURIComponent(name)}`);
    if (existing?.result?.length) {
      return res.status(200).json({ ok: true, created: false, name, urls: buildUrls(alias), note: 'Record already exists' });
    }
    const payload = { type:'CNAME', name, content: DOH_TARGET, ttl:300, proxied:false };
    await cfApi(`/zones/${CF_ZONE_ID}/dns_records`, { method:'POST', body: JSON.stringify(payload) });
    return res.status(201).json({ ok:true, created:true, name, urls: buildUrls(alias) });
  } catch (e) { return res.status(e.status || 500).json({ ok:false, error:e.message || 'Unknown error' }); }
});

app.get('/api/aliases', requireAuth, async (req, res) => {
  try {
    let page = 1; const perPage = 100; const results = [];
    while (true) {
      const data = await cfApi(`/zones/${CF_ZONE_ID}/dns_records?type=CNAME&page=${page}&per_page=${perPage}`);
      const records = (data?.result || []).filter(r => {
        if (!r?.name) return false;
        const alias = parseAliasFromName(r.name);
        if (!alias) return false;
        if (DOH_TARGET && r.content && typeof r.content === 'string') {
          return r.content.toLowerCase() === DOH_TARGET.toLowerCase();
        }
        return true;
      }).map(r => ({ id:r.id, name:r.name, alias:parseAliasFromName(r.name), content:r.content, proxied:r.proxied, ttl:r.ttl }));
      results.push(...records);
      const info = data?.result_info;
      if (!info || page >= (info.total_pages || 1)) break;
      page += 1;
    }
    results.sort((a,b) => a.alias.localeCompare(b.alias));
    res.json({ ok:true, count:results.length, aliases:results });
  } catch (e) { res.status(e.status || 500).json({ ok:false, error:e.message || 'Unknown error' }); }
});

app.post('/api/aliases/delete', requireAuth, writeLimiter, async (req, res) => {
  try {
    const { aliases } = req.body || {};
    if (!Array.isArray(aliases) || aliases.length === 0) return res.status(400).json({ ok:false, error:'Provide aliases: ["appa", ...]' });
    const deleted = [];
    for (const a of aliases) {
      const name = fqdnFor(a);
      const lookup = await cfApi(`/zones/${CF_ZONE_ID}/dns_records?type=CNAME&name=${encodeURIComponent(name)}`);
      const rec = lookup?.result?.[0];
      if (rec) { await cfApi(`/zones/${CF_ZONE_ID}/dns_records/${rec.id}`, { method:'DELETE' }); deleted.push(a); }
    }
    res.json({ ok:true, deleted });
  } catch (e) { res.status(e.status || 500).json({ ok:false, error:e.message || 'Unknown error' }); }
});

// SAFE RENAME: only rename if source exists and target doesn't; otherwise error.
app.post('/api/alias/rename', requireAuth, writeLimiter, async (req, res) => {
  try {
    const { from, to } = req.body || {};
    if (!isValidLabel(from) || !isValidLabel(to)) return res.status(400).json({ ok:false, error:'Invalid alias labels' });

    const oldName = fqdnFor(from);
    const newName = fqdnFor(to);

    // 1) Ensure source exists (and points to DOH_TARGET)
    const oldLookup = await cfApi(`/zones/${CF_ZONE_ID}/dns_records?type=CNAME&name=${encodeURIComponent(oldName)}`);
    const oldRec = (oldLookup?.result || []).find(r =>
      r?.name?.toLowerCase() === oldName.toLowerCase() &&
      String(r?.content || '').toLowerCase() === DOH_TARGET.toLowerCase()
    );
    if (!oldRec) {
      return res.status(404).json({ ok:false, error:`Source alias not found: ${oldName}` });
    }

    // 2) Ensure target does NOT exist
    const newLookup = await cfApi(`/zones/${CF_ZONE_ID}/dns_records?type=CNAME&name=${encodeURIComponent(newName)}`);
    const newRec = (newLookup?.result || []).find(r => r?.name?.toLowerCase() === newName.toLowerCase());
    if (newRec) {
      return res.status(409).json({ ok:false, error:`Target alias already exists: ${newName}` });
    }

    // 3) Create new record
    const createPayload = { type:'CNAME', name:newName, content:DOH_TARGET, ttl:300, proxied:false };
    const created = await cfApi(`/zones/${CF_ZONE_ID}/dns_records`, { method:'POST', body: JSON.stringify(createPayload) });
    const createdId = created?.result?.id;

    // 4) Delete old record; if this fails, roll back the new record
    try {
      await cfApi(`/zones/${CF_ZONE_ID}/dns_records/${oldRec.id}`, { method:'DELETE' });
    } catch (delErr) {
      if (createdId) {
        try { await cfApi(`/zones/${CF_ZONE_ID}/dns_records/${createdId}`, { method:'DELETE' }); } catch(_) {}
      }
      const msg = delErr?.message || 'Failed to delete source alias';
      return res.status(500).json({ ok:false, error:`${msg}. Rename aborted.` });
    }

    return res.json({ ok:true, renamed:{ from, to }, urls: buildUrls(to) });
  } catch (e) {
    res.status(e.status || 500).json({ ok:false, error:e.message || 'Unknown error' });
  }
});

const port = Number(process.env.PORT || 8080);
app.listen(port, () => console.log(`Alias app listening on :${port}`));
