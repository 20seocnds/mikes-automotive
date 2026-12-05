/* Mike's Automotive — car inventory and monthly financials.
   Data lives in Supabase (tables: cars, expenses, photos; storage bucket: car-photos). */

// ---------- Setup ----------
const CONFIG = {
  url: 'https://fabqtjdxyfsxpmhbamtv.supabase.co',
  key: 'sb_publishable_Fwj2VIKjc0fMI801uDdKtA_r80RDSBd',
  loginEmail: 'meddyou@yahoo.com' // ← the email of the Supabase user whose password is the PIN
};
const sb = window.supabase.createClient(CONFIG.url, CONFIG.key, {auth: {persistSession: true, autoRefreshToken: true}});
const BUCKET = 'car-photos';

let S = {cars: []};

const CATS = [['car','Car price'],['towing','Towing'],['parts','Parts'],['mechanical','Labor'],['detail','Detail'],['auction','Auction fees'],['other','Other']];
const CATN = Object.fromEntries(CATS);
const CATC = {car:'#1e40af',towing:'#d97706',parts:'#7c3aed',mechanical:'#dc2626',detail:'#0891b2',auction:'#059669',other:'#94a3b8'};
const EXP_CATS = CATS.filter(c => c[0] !== 'car');

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = v => { const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; };
const money = n => { const neg = n < 0, v = Math.abs(Math.round(n * 100) / 100); return (neg ? '-' : '') + '$' + v.toLocaleString('en-US', {minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2}); };
const signCls = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
const today = () => new Date().toLocaleDateString('en-CA');
const mKey = d => String(d || '').slice(0, 7);
const mLabel = k => { const d = new Date(k + '-01T12:00'); return isNaN(d) ? 'No date' : d.toLocaleString('en-US', {month: 'long', year: 'numeric'}); };
const dLabel = d => { const x = new Date(d + 'T12:00'); return isNaN(x) ? '—' : x.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: x.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'}); };
const daysBetween = (a, b) => Math.max(0, Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5));
const carName = c => [c.year, c.make, c.model].filter(Boolean).join(' ') || 'Untitled car';
const expTotal = c => (c.expenses || []).reduce((s, e) => s + num(e.amt), 0);
const allIn = c => num(c.price) + expTotal(c);
const profitOf = c => c.sold ? num(c.sold.price) - allIn(c) : 0;
const carById = id => S.cars.find(c => c.id === id);
const photoUrl = p => p.url || '';
const fileBase = c => carName(c).replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') || 'car';
function catTotals(c) {
  const t = {car: num(c.price)};
  (c.expenses || []).forEach(e => { t[e.cat] = (t[e.cat] || 0) + num(e.amt); });
  return t;
}

let tt;
function toast(msg, ms = 2400) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms); }

// ---------- Data (Supabase) ----------
const toRow = c => ({year: c.year, make: c.make, model: c.model, trim: c.trim, body: c.body, engine: c.engine, color: c.color, miles: c.miles, vin: c.vin,
  bought: c.bought || null, price: num(c.price), bought_from: c.from, notes: c.notes,
  sold_price: c.sold ? num(c.sold.price) : null, sold_date: c.sold ? c.sold.date : null, sold_to: c.sold ? c.sold.to : null, updated_at: new Date().toISOString()});
const fromExp = e => ({id: e.id, cat: e.category, amt: num(e.amount), date: e.date, note: e.note || ''});

async function loadAll() {
  const [cars, exps, phs] = await Promise.all([
    sb.from('cars').select('*').order('bought', {ascending: false}),
    sb.from('expenses').select('*'),
    sb.from('photos').select('*').order('sort').order('created_at')
  ]);
  const err = cars.error || exps.error || phs.error;
  if (err) throw err;
  const urls = {};
  if (phs.data.length) {
    const {data} = await sb.storage.from(BUCKET).createSignedUrls(phs.data.map(p => p.path), 60 * 60 * 24);
    (data || []).forEach(u => { if (u.signedUrl) urls[u.path] = u.signedUrl; });
  }
  S.cars = cars.data.map(r => ({
    id: r.id, year: r.year || '', make: r.make || '', model: r.model || '', trim: r.trim || '', body: r.body || '', engine: r.engine || '',
    color: r.color || '', miles: r.miles || '', vin: r.vin || '', bought: r.bought || '', price: num(r.price), from: r.bought_from || '', notes: r.notes || '',
    sold: r.sold_price != null ? {price: num(r.sold_price), date: r.sold_date || today(), to: r.sold_to || ''} : null,
    expenses: exps.data.filter(e => e.car_id === r.id).map(fromExp),
    photos: phs.data.filter(p => p.car_id === r.id).map(p => ({id: p.id, path: p.path, url: urls[p.path] || ''}))
  }));
}
// Every change goes through here: run it, then reload so the screen matches what's saved.
async function act(fn, ok) {
  toast('Saving…', 15000);
  try { await fn(); await loadAll(); render(); toast(ok || 'Saved'); return true; }
  catch (e) { console.error(e); toast('Couldn’t save — check the connection and try again', 3500); try { await loadAll(); render(); } catch (_) {} return false; }
}
const must = r => { if (r.error) throw r.error; return r.data; };
const db = {
  async addCar(c, extra, files, onProg) {
    const row = must(await sb.from('cars').insert(toRow(c)).select().single());
    if (extra.length) must(await sb.from('expenses').insert(extra.map(e => ({car_id: row.id, category: e.cat, amount: num(e.amt), date: e.date, note: e.note || null}))));
    if (files.length) await db.uploadPhotos(row.id, files, onProg, 0);
    return row.id;
  },
  async updateCar(c) { must(await sb.from('cars').update(toRow(c)).eq('id', c.id)); },
  async deleteCar(c) {
    const paths = (c.photos || []).map(p => p.path);
    if (paths.length) await sb.storage.from(BUCKET).remove(paths);
    must(await sb.from('cars').delete().eq('id', c.id));
  },
  async saveExpense(carId, e, isNew) {
    const row = {car_id: carId, category: e.cat, amount: num(e.amt), date: e.date, note: e.note || null};
    must(isNew ? await sb.from('expenses').insert(row) : await sb.from('expenses').update(row).eq('id', e.id));
  },
  async deleteExpense(e) { must(await sb.from('expenses').delete().eq('id', e.id)); },
  async uploadPhotos(carId, files, onProg, start) {
    let ok = 0;
    for (let i = 0; i < files.length; i++) {
      onProg && onProg(i + 1, files.length);
      try {
        const blob = await shrink(files[i]);
        const path = `${carId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        must(await sb.storage.from(BUCKET).upload(path, blob, {contentType: 'image/jpeg'}));
        must(await sb.from('photos').insert({car_id: carId, path, sort: start + i}));
        ok++;
      } catch (e) { console.error(e); }
    }
    if (ok < files.length) toast(`${files.length - ok} photo${files.length - ok > 1 ? 's' : ''} didn’t upload`, 3500);
    return ok;
  },
  async deletePhotos(list) {
    await sb.storage.from(BUCKET).remove(list.map(p => p.path));
    must(await sb.from('photos').delete().in('id', list.map(p => p.id)));
  }
};

// ---------- VIN ----------
const YRS = 'ABCDEFGHJKLMNPRSTVWXY123456789';
function vinCheckOk(v) {
  const tr = {A:1,B:2,C:3,D:4,E:5,F:6,G:7,H:8,J:1,K:2,L:3,M:4,N:5,P:7,R:9,S:2,T:3,U:4,V:5,W:6,X:7,Y:8,Z:9};
  const w = [8,7,6,5,4,3,2,10,0,9,8,7,6,5,4,3,2];
  let sum = 0;
  for (let i = 0; i < 17; i++) { const ch = v[i]; sum += (/\d/.test(ch) ? +ch : (tr[ch] || 0)) * w[i]; }
  const r = sum % 11;
  return (r === 10 ? 'X' : String(r)) === v[8];
}
const cleanVin = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const isVin = v => /^[A-HJ-NPR-Z0-9]{17}$/.test(v);
const titleCase = s => String(s || '').toLowerCase().replace(/\b[a-z]/g, m => m.toUpperCase()).replace(/\b(Bmw|Gmc|Mini|Ram|Suv|Awd|Fwd|Rwd|4wd)\b/g, m => m.toUpperCase());

// Looks the VIN up in NHTSA's free vPIC database and fills the form.
async function vinLookup(f) {
  const msg = f.querySelector('#vinmsg');
  const vin = cleanVin(f.vin.value);
  f.vin.value = vin;
  if (vin.length !== 17) { msg.textContent = `A VIN is 17 characters — this has ${vin.length}.`; return; }
  if (/[IOQ]/.test(vin)) { msg.textContent = 'VINs never use the letters I, O or Q — check for a 1 or 0.'; return; }
  const warn = vinCheckOk(vin) || !/^[1-5]/.test(vin) ? '' : '⚠️ This VIN doesn’t pass the check-digit test — one character may be wrong. ';
  msg.textContent = warn + 'Looking up the car…';
  try {
    const r = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`);
    const d = (await r.json()).Results[0] || {};
    const put = (k, v) => { v = String(v || '').trim(); if (v && f[k]) f[k].value = v; };
    put('year', d.ModelYear); put('make', titleCase(d.Make)); put('model', d.Model);
    put('trim', [d.Trim, d.Series].filter(Boolean)[0]);
    put('body', String(d.BodyClass || '').replace(/\s*\(.*?\)/g, '').replace('Sport Utility Vehicle', 'SUV').replace('Multi-Purpose Vehicle', 'SUV'));
    const disp = d.DisplacementL ? (+d.DisplacementL).toFixed(1) + 'L' : '';
    const cyl = d.EngineCylinders ? (d.EngineConfiguration && /V/.test(d.EngineConfiguration) ? 'V' + d.EngineCylinders : d.EngineCylinders + '-cyl') : '';
    const drive = ({'FWD/Front-Wheel Drive':'FWD','RWD/Rear-Wheel Drive':'RWD','AWD/All-Wheel Drive':'AWD','4WD/4-Wheel Drive/4x4':'4WD'})[d.DriveType] || '';
    put('engine', [[disp, cyl].filter(Boolean).join(' '), drive].filter(Boolean).join(' · '));
    const found = d.Make || d.Model;
    vinDone(f, vin, warn + (found ? 'Filled in from the NHTSA database. Give it a quick look.' : 'NHTSA didn’t recognize this VIN — fill in the details by hand.'));
  } catch (e) {
    vinDone(f, vin, warn + 'Couldn’t reach the VIN database — fill in the details by hand.');
  }
}
function vinDone(f, vin, text) {
  const box = f.querySelector('#vinsum');
  if (box) { box.style.display = ''; box.innerHTML = `<div class="label">VIN</div><div style="font-weight:700;letter-spacing:.06em">${esc(vin)}</div><div style="font-size:14px;margin-top:6px">${esc(text)}</div>`; }
  if (f._reveal) f._reveal();
  const msg = f.querySelector('#vinmsg'); if (msg) msg.textContent = text;
}

// Reads the VIN barcode on a door-jamb sticker from a photo. Tries the photo
// at four rotations and a couple of sizes, since stickers are often shot sideways.
async function vinFromPhoto(f, file) {
  const msg = f.querySelector('#vinmsg');
  msg.textContent = 'Reading the barcode…';
  try {
    const bmp = await loadBitmap(file);
    const Z = window.ZXing;
    const hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.DATA_MATRIX, Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.PDF_417]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.MultiFormatReader(); reader.setHints(hints);
    const found = [];
    for (const max of [1600, 2400, 1000]) {
      for (const deg of [0, 90, 180, 270]) {
        const cv = drawRotated(bmp, deg, max);
        for (const Bin of [Z.HybridBinarizer, Z.GlobalHistogramBinarizer]) {
          try {
            const res = reader.decode(new Z.BinaryBitmap(new Bin(new Z.HTMLCanvasElementLuminanceSource(cv))), hints);
            const txt = cleanVin(res.getText());
            const m = txt.match(/[A-HJ-NPR-Z0-9]{17}/g) || [];
            m.forEach(v => found.push(v));
            if (txt.length === 18 && /^I/.test(txt)) found.push(txt.slice(1)); // some stickers prefix an "I"
          } catch (e) { /* not found at this angle */ }
          const good = found.find(v => isVin(v) && (vinCheckOk(v) || !/^[1-5]/.test(v))) || found.find(isVin);
          if (good) { f.vin.value = good; vinLookup(f); return; }
        }
      }
      await new Promise(r => setTimeout(r)); // let the screen breathe between passes
    }
    msg.textContent = 'Couldn’t find a VIN barcode. Get closer so the barcode fills the photo — or type the VIN.';
  } catch (e) { console.error(e); msg.textContent = 'Couldn’t read that photo — type the VIN instead.'; }
}
async function loadBitmap(file) {
  try { return await createImageBitmap(file, {imageOrientation: 'from-image'}); }
  catch (e) { return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
}
function drawRotated(img, deg, max) {
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.round(img.width * s), h = Math.round(img.height * s);
  const side = deg % 180 !== 0, cv = document.createElement('canvas');
  cv.width = side ? h : w; cv.height = side ? w : h;
  const g = cv.getContext('2d', {willReadFrequently: true});
  g.translate(cv.width / 2, cv.height / 2); g.rotate(deg * Math.PI / 180); g.drawImage(img, -w / 2, -h / 2, w, h);
  return cv;
}

// ---------- Photos ----------
async function shrink(file, max = 1600) {
  const img = await loadBitmap(file);
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.82));
}
const fileCache = new Map();
function prefetch(c, list) {
  list.forEach(p => {
    if (!fileCache.has(p.id)) fileCache.set(p.id, sb.storage.from(BUCKET).download(p.path)
      .then(r => r.data ? new File([r.data], `${fileBase(c)}-${c.photos.indexOf(p) + 1}.jpg`, {type: 'image/jpeg'}) : null).catch(() => null));
  });
}
async function photoFiles(c, list) { prefetch(c, list); return (await Promise.all(list.map(p => fileCache.get(p.id)))).filter(Boolean); }
async function sharePhotos(c, list) {
  if (!list.length) return;
  try {
    const files = await photoFiles(c, list);
    if (files.length && navigator.canShare && navigator.canShare({files})) { await navigator.share({files}); return; }
    toast('Sharing isn’t supported on this device — use Download instead', 3500);
  } catch (e) { if (!e || e.name !== 'AbortError') toast('Couldn’t share — try again'); }
}
async function downloadPhotos(c, list) {
  const files = await photoFiles(c, list);
  if (!files.length) { toast('Couldn’t get the photos — try again'); return; }
  for (const f of files) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    await new Promise(r => setTimeout(r, 350));
  }
}

// ---------- Financials ----------
function buildBooks() {
  const M = {};
  const m = k => M[k] || (M[k] = {key: k, spend: {}, spent: 0, sales: 0, profit: 0, sold: [], bought: [], exps: []});
  for (const c of S.cars) {
    if (c.bought) { const b = m(mKey(c.bought)); b.bought.push(c); b.spend.car = (b.spend.car || 0) + num(c.price); b.spent += num(c.price); }
    for (const e of c.expenses || []) {
      const b = m(mKey(e.date || c.bought)); b.spend[e.cat] = (b.spend[e.cat] || 0) + num(e.amt); b.spent += num(e.amt); b.exps.push({e, c});
    }
    if (c.sold) { const b = m(mKey(c.sold.date)); b.sales += num(c.sold.price); b.profit += profitOf(c); b.sold.push(c); }
  }
  m(mKey(today()));
  return M;
}
function monthStatus(b) {
  if (!b.bought.length) return '';
  const open = b.bought.filter(c => !c.sold).length;
  return open ? `<span class="pill open">Open · ${open} unsold</span>` : `<span class="pill closed">Closed</span>`;
}
function bars(t, b) {
  const items = CATS.filter(([k]) => t[k] > 0);
  if (!items.length) return `<div class="row mute">Nothing spent yet.</div>`;
  const tot = items.reduce((x, [k]) => x + t[k], 0);
  return items.map(([k, n]) => `<a class="row" href="#cat-${esc(b.key)}-${k}"><span><i class="dot" style="background:${CATC[k]}"></i>${n}</span><span style="display:flex;align-items:center;gap:10px"><span class="num">${money(t[k])}</span><span class="chev">›</span></span></a>`).join('')
    + `<div class="row"><b>Total spent</b><b class="num">${money(tot)}</b></div>`;
}
function statsCard(b) {
  return `<div class="card stats num"><div><span>Spent</span><b>${money(b.spent)}</b></div><div><span>Sales</span><b>${money(b.sales)}</b></div><div><span>Profit</span><b class="${signCls(b.profit)}">${money(b.profit)}</b></div></div>`;
}
const CARICON = `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h14M3 13l2-6h14l2 6v4H3z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>`;
const thumbOf = c => c.photos && c.photos.length && c.photos[0].url ? `<img class="thumb" src="${esc(photoUrl(c.photos[0]))}" alt="" loading="lazy">` : `<span class="thumb">${CARICON}</span>`;

// ---------- Views ----------
function viewCars() {
  const stock = S.cars.filter(c => !c.sold).sort((a, b) => String(b.bought).localeCompare(String(a.bought)));
  const soldNow = S.cars.filter(c => c.sold && mKey(c.sold.date) === mKey(today())).length;
  let h = `<div class="top"><div><h1>My Cars</h1><p class="sub">${stock.length} in stock</p></div><button class="btn pri" data-act="addCar">+ Add car</button></div>`;
  if (!stock.length) h += `<div class="card empty">No cars in stock.<br>Tap <b>+ Add car</b> when you buy one.</div>`;
  else h += `<div class="card">` + stock.map(c => `<a class="car" href="#car-${esc(c.id)}">${thumbOf(c)}<div class="t"><b>${esc(carName(c))}</b><span class="sub">${c.bought ? 'Bought ' + dLabel(c.bought) + ' · ' + daysBetween(c.bought, today()) + ' days' : 'No purchase date'}</span></div><div class="amt num">${money(allIn(c))}<small>all in</small></div></a>`).join('') + `</div>`;
  if (soldNow) h += `<p class="note">${soldNow} car${soldNow > 1 ? 's' : ''} sold this month — see <a href="#books" style="color:var(--acc);font-weight:700">Financials</a>.</p>`;
  h += `<p class="note" style="text-align:center;margin-top:40px"><button class="link" data-act="signOut" style="font-size:15px;color:var(--mute)">Sign out</button></p>`;
  return h;
}

let sel = null;
function viewCar(c) {
  const t = catTotals(c), total = allIn(c), photos = c.photos || [];
  const back = c.sold ? `<a class="btn ghost" href="#month-${esc(mKey(c.sold.date))}">‹ ${esc(mLabel(mKey(c.sold.date)))}</a>` : `<a class="btn ghost" href="#cars">‹ My Cars</a>`;
  const sub = [c.trim, c.color, c.miles ? num(c.miles).toLocaleString('en-US') + ' mi' : ''].filter(Boolean).map(esc).join(' · ');
  let h = `<div class="navrow">${back}<button class="btn sm" data-act="editCar" style="background:var(--neg);color:#fff;padding:9px 18px">Edit</button></div>
  <div class="top" style="margin-top:0"><div><h1>${esc(carName(c))}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div></div>`;
  if (c.sold) {
    const p = profitOf(c);
    h += `<div class="card soldbox">
      <div class="row"><span class="mute">Sold</span><span>${dLabel(c.sold.date)}${c.bought ? ` <span class="mute">· ${daysBetween(c.bought, c.sold.date)} days</span>` : ''}</span></div>
      ${c.sold.to ? `<div class="row"><span class="mute">Sold to</span><span>${esc(c.sold.to)}</span></div>` : ''}
      <div class="row"><span class="mute">Sold for</span><b class="num">${money(num(c.sold.price))}</b></div>
      <div class="row"><span class="mute">All in</span><b class="num">${money(total)}</b></div>
      <div class="row"><b>Profit</b><b class="num ${signCls(p)}" style="font-size:24px">${money(p)}</b></div></div>`;
  } else {
    h += `<div class="card pad"><div class="label">You're all in for</div><div class="big num">${money(total)}</div>
      <div class="sub" style="margin-bottom:14px">${c.bought ? 'Bought ' + dLabel(c.bought) + ' · ' + daysBetween(c.bought, today()) + ' days ago' : ''}</div>
      <button class="btn pri big" data-act="sell">Mark as sold</button></div>`;
  }
  h += `<div class="sect"><h2>Photos${photos.length ? ' · ' + photos.length : ''}</h2><div style="display:flex;gap:8px">${photos.length ? `<button class="btn sm" data-act="${sel ? 'selDone' : 'selStart'}">${sel ? 'Done' : 'Select'}</button>` : ''}<button class="btn sm" data-act="addPhotos">+ Add</button></div></div>`;
  if (photos.length) {
    h += `<div class="card ${sel ? 'selecting' : ''}"><div class="grid">` + photos.map((p, i) => `<div class="ph ${sel && sel.has(p.id) ? 'on' : ''}" data-act="photo" data-i="${i}"><img src="${esc(photoUrl(p))}" alt="" loading="lazy"><span class="ck">${sel && sel.has(p.id) ? '✓' : ''}</span></div>`).join('') + `</div>`;
    if (sel) h += `<div class="selbar"><button class="btn sm" data-act="selAll">${sel.size === photos.length ? 'Select none' : 'Select all'}</button><button class="btn sm pri" data-act="selShare" ${sel.size ? '' : 'disabled'}>Share ${sel.size || ''}</button><button class="btn sm" data-act="selSave" ${sel.size ? '' : 'disabled'}>Download</button><button class="btn sm danger" data-act="selDel" ${sel.size ? '' : 'disabled'}>Delete</button></div>`;
    h += `</div>`;
  } else h += `<div class="card empty" style="padding:22px">No photos yet.</div>`;
  const ex = [...(c.expenses || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  h += `<div class="sect"><h2>Expenses</h2><button class="btn sm" data-act="addExp">+ Add</button></div>`;
  h += ex.length ? `<div class="card">` + ex.map(e => `<div class="row tap" data-act="editExp" data-id="${esc(e.id)}"><div style="min-width:0"><div><i class="dot" style="background:${CATC[e.cat] || CATC.other}"></i>${esc(CATN[e.cat] || 'Other')}</div><div class="sub" style="margin-left:20px">${dLabel(e.date)}${e.note ? ' · ' + esc(e.note) : ''}</div></div><b class="num">${money(num(e.amt))}</b></div>`).join('') + `</div>`
    : `<div class="card empty" style="padding:22px">No expenses yet.</div>`;
  h += `<div class="sect"><h2>Cost breakdown</h2></div><div class="card">` +
    CATS.filter(([k]) => t[k]).map(([k, n]) => `<div class="row"><span><i class="dot" style="background:${CATC[k]}"></i>${n}</span><span class="num">${money(t[k])}</span></div>`).join('') +
    `<div class="row"><b>All in</b><b class="num">${money(total)}</b></div></div>`;
  const det = [['Bought', c.bought ? dLabel(c.bought) : ''], ['From', c.from], ['VIN', c.vin], ['Body', c.body], ['Engine', c.engine]].filter(x => x[1]);
  if (det.length) h += `<div class="sect"><h2>Details</h2></div><div class="card">` + det.map(([k, v]) => `<div class="row"><span class="mute">${k}</span><span style="text-align:right;${k === 'VIN' ? 'letter-spacing:.05em;font-weight:600;word-break:break-all' : ''}">${esc(v)}</span></div>`).join('') + `</div>`;
  if (c.notes) h += `<div class="sect"><h2>Notes</h2></div><div class="card pad" style="white-space:pre-wrap">${esc(c.notes)}</div>`;
  if (c.sold) h += `<div class="two" style="margin-top:22px"><button class="btn" data-act="sell">Edit sale</button><button class="btn danger" data-act="undoSale">Undo sale</button></div>`;
  return h;
}

function soldList(list) {
  return `<div class="card">` + list.map(c => { const p = profitOf(c); return `<a class="car" href="#car-${esc(c.id)}">${thumbOf(c)}<div class="t"><b>${esc(carName(c))}</b><span class="sub num">Sold ${money(num(c.sold.price))} · in ${money(allIn(c))}</span></div><div class="amt num ${signCls(p)}">${money(p)}<small>profit</small></div></a>`; }).join('') + `</div>`;
}
function viewBooks() {
  const M = buildBooks(), cur = M[mKey(today())];
  const prior = Object.keys(M).filter(k => k !== cur.key).sort().reverse();
  let h = `<div class="top"><div><h1>${esc(mLabel(cur.key))}</h1><p class="sub">This month</p></div>${monthStatus(cur)}</div>`;
  h += statsCard(cur);
  h += `<div class="sect"><h2>Spent by category</h2></div><div class="card">${bars(cur.spend, cur)}</div>`;
  if (cur.sold.length) h += `<div class="sect"><h2>Cars sold</h2></div>` + soldList(cur.sold);
  h += `<div class="sect"><h2>Prior months</h2></div>`;
  h += prior.length ? `<div class="card">` + prior.map(k => `<a class="row" href="#month-${esc(k)}"><b>${esc(mLabel(k))}</b><span style="display:flex;align-items:center;gap:10px">${monthStatus(M[k])}<span class="chev">›</span></span></a>`).join('') + `</div>`
    : `<div class="card empty" style="padding:22px">No prior months yet.</div>`;
  return h;
}
function viewMonth(k) {
  const b = buildBooks()[k] || {key: k, spend: {}, spent: 0, sales: 0, profit: 0, sold: [], bought: [], exps: []};
  let h = `<div class="navrow"><a class="btn ghost" href="#books">‹ Financials</a></div>
    <div class="top" style="margin-top:0"><div><h1>${esc(mLabel(k))}</h1><p class="sub">${b.sold.length} sold · ${b.bought.length} bought</p></div>${monthStatus(b)}</div>`;
  h += statsCard(b);
  h += `<div class="sect"><h2>Cars sold</h2></div>`;
  h += b.sold.length ? soldList(b.sold) : `<div class="card empty" style="padding:22px">No cars sold this month.</div>`;
  h += `<div class="sect"><h2>Spent by category</h2></div><div class="card">${bars(b.spend, b)}</div>`;
  return h;
}
function viewCat(mk, k) {
  const b = buildBooks()[mk] || {key: mk, bought: [], exps: []};
  const isCur = mk === mKey(today());
  const lines = k === 'car'
    ? b.bought.slice().sort((x, y) => String(y.bought).localeCompare(String(x.bought))).map(c => ({c, date: c.bought, note: c.from ? 'From ' + c.from : '', amt: num(c.price)}))
    : b.exps.filter(x => x.e.cat === k).sort((x, y) => String(y.e.date).localeCompare(String(x.e.date))).map(({e, c}) => ({c, date: e.date, note: e.note, amt: num(e.amt)}));
  const tot = lines.reduce((x, l) => x + l.amt, 0);
  let h = `<div class="navrow"><a class="btn ghost" href="${isCur ? '#books' : '#month-' + esc(mk)}">‹ ${esc(mLabel(mk))}</a></div>
    <div class="top" style="margin-top:0"><div><h1><i class="dot" style="background:${CATC[k]};width:14px;height:14px;vertical-align:middle"></i>${esc(CATN[k] || 'Other')}</h1><p class="sub">${esc(mLabel(mk))} · ${lines.length} item${lines.length === 1 ? '' : 's'}</p></div></div>
    <div class="card pad"><div class="label">Total</div><div class="big num">${money(tot)}</div></div>`;
  h += lines.length ? `<div class="card">` + lines.map(l => `<a class="row" href="#car-${esc(l.c.id)}"><div style="min-width:0"><b>${esc(carName(l.c))}</b><div class="sub">${dLabel(l.date)}${l.note ? ' · ' + esc(l.note) : ''}</div></div><b class="num">${money(l.amt)}</b></a>`).join('') + `</div>`
    : `<div class="card empty">Nothing here.</div>`;
  return h;
}

// ---------- Router ----------
let current = null;
function render() {
  if (!signedIn) return;
  const h = location.hash.slice(1) || 'cars';
  let html, tab = 'cars';
  const prev = current; current = null;
  if (h.startsWith('car-') && carById(h.slice(4))) { current = carById(h.slice(4)); if (!prev || current.id !== prev.id) sel = null; html = viewCar(current); tab = current.sold ? 'books' : 'cars'; }
  else if (/^cat-\d{4}-\d{2}-[a-z]+$/.test(h)) { html = viewCat(h.slice(4, 11), h.slice(12)); tab = 'books'; }
  else if (h.startsWith('month-')) { html = viewMonth(h.slice(6)); tab = 'books'; }
  else if (h === 'books') { html = viewBooks(); tab = 'books'; }
  else html = viewCars();
  $('#app').innerHTML = html;
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
}
window.addEventListener('hashchange', () => { sel = null; render(); window.scrollTo(0, 0); });

// ---------- Sheets (forms) ----------
function closeSheet() { $('#sheet').classList.remove('on'); $('#sheet').innerHTML = ''; }
function sheet(title, inner, onSubmit, after, saveLabel = 'Save') {
  const el = $('#sheet');
  el.innerHTML = `<div class="scrim" data-close></div><form class="panel" novalidate><div class="phd"><button type="button" class="link" data-close>Cancel</button><b>${esc(title)}</b><button class="link strong" id="sv">${esc(saveLabel)}</button></div><div class="pb">${inner}</div></form>`;
  el.classList.add('on');
  const f = el.querySelector('form');
  el.querySelectorAll('[data-close]').forEach(b => b.onclick = closeSheet);
  f.onsubmit = e => {
    e.preventDefault();
    const bad = [...f.querySelectorAll('[required]')].find(i => !i.value.trim());
    if (bad) { bad.focus(); toast('Fill in ' + (bad.dataset.lbl || 'the required field')); return; }
    if (onSubmit(Object.fromEntries(new FormData(f)), f) !== false) closeSheet();
  };
  if (after) after(f);
}
function confirmSheet(title, msg, label, fn) {
  sheet(title, `<p style="margin:0 0 18px">${esc(msg)}</p><button type="button" class="btn big" style="background:var(--neg);color:#fff" id="yes">${esc(label)}</button>`, () => false, f => {
    f.querySelector('#yes').onclick = () => { closeSheet(); fn(); };
    f.querySelector('#sv').style.visibility = 'hidden';
  });
}
const fld = (name, label, val = '', o = {}) => `<label class="f"><span>${esc(label)}</span>${o.area ? `<textarea name="${name}" rows="3" placeholder="${esc(o.ph || '')}">${esc(val)}</textarea>` : `<input name="${name}" value="${esc(val)}" type="${o.type || 'text'}" ${o.money ? 'inputmode="decimal"' : ''} ${o.numeric ? 'inputmode="numeric"' : ''} placeholder="${esc(o.ph || '')}" ${o.req ? `required data-lbl="${esc(label)}"` : ''} autocomplete="off"></label>`}`;
const moneyStr = v => (v || v === 0) && num(v) ? String(num(v)) : '';
const CAM = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>`;

function carForm(c, isNew) {
  c = c || {};
  const vinRow = `<div class="vinrow"><input name="vin" value="${esc(c.vin || '')}" placeholder="Enter VIN" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="VIN"><button type="button" class="cam" id="vinScan" aria-label="Scan VIN barcode with camera">${CAM}</button></div><input type="file" accept="image/*" capture="environment" id="vinFile" hidden><div id="vinmsg"></div>`;
  const step1 = isNew
    ? `<div id="step1"><h3 class="steph">Scan VIN</h3>${vinRow}<div class="or">or</div><button type="button" class="btn big" id="manual">Enter car manually</button></div>`
    : `<label class="f"><span>VIN</span></label>${vinRow}<div style="height:16px"></div>`;
  return step1 + `<div id="step2" ${isNew ? 'style="display:none"' : ''}>
  ${isNew ? '<div class="vinbox" id="vinsum" style="display:none"></div>' : ''}
  <div class="r3 ymm">${fld('year', 'Year', c.year, {numeric: 1, ph: '2015'})}${fld('make', 'Make', c.make, {ph: 'Honda', req: 1})}${fld('model', 'Model', c.model, {ph: 'Accord', req: 1})}</div>
  <div class="r3">${fld('miles', 'Miles', c.miles, {numeric: 1, ph: '120000'})}${fld('price', 'Paid ($)', moneyStr(c.price), {money: 1, ph: '0'})}${fld('bought', 'Date bought', c.bought || today(), {type: 'date'})}</div>
  ${isNew ? `<div class="r3">${fld('auction', 'Auction ($)', '', {money: 1, ph: '0'})}${fld('towing', 'Towing ($)', '', {money: 1, ph: '0'})}${fld('from', 'Bought from', c.from, {ph: 'Copart'})}</div>` : ''}
  <div class="r3">${fld('color', 'Color', c.color, {ph: 'Silver'})}${fld('trim', 'Trim', c.trim, {ph: 'EX-L'})}${fld('body', 'Body', c.body, {ph: 'Sedan'})}</div>
  ${isNew ? fld('engine', 'Engine / drive', c.engine, {ph: '2.4L 4-cyl · FWD'}) : `<div class="r2">${fld('engine', 'Engine / drive', c.engine, {ph: '2.4L 4-cyl · FWD'})}${fld('from', 'Bought from', c.from, {ph: 'Copart'})}</div>`}
  ${isNew ? `<div class="f"><span>Photos</span><button type="button" class="btn sm" id="pickPh">📷 Add photos</button><input type="file" accept="image/*" multiple id="phFile" hidden><div class="pend" id="pend"></div></div>` : ''}
  ${fld('notes', 'Notes', c.notes, {area: 1, ph: 'Needs brakes, small dent on door…'})}
  ${isNew ? '' : `<button type="button" class="btn danger big" id="del" style="margin-top:6px">Delete this car</button>`}</div>`;
}
function readCar(d, c) {
  const t = k => String(d[k] || '').trim();
  Object.assign(c, {vin: cleanVin(t('vin')), year: t('year'), make: t('make'), model: t('model'), trim: t('trim'), body: t('body'), engine: t('engine'), color: t('color'), miles: t('miles'), bought: d.bought || today(), price: num(d.price), from: t('from'), notes: t('notes')});
  return c;
}
function wireVin(f) {
  f.vin.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); vinLookup(f); } });
  const fi = f.querySelector('#vinFile');
  f.querySelector('#vinScan').onclick = () => fi.click();
  fi.onchange = () => { if (fi.files[0]) vinFromPhoto(f, fi.files[0]); fi.value = ''; };
  let last = '';
  f.vin.addEventListener('input', () => { const v = cleanVin(f.vin.value); if (v.length === 17 && v !== last) { last = v; vinLookup(f); } });
  const step1 = f.querySelector('#step1'), step2 = f.querySelector('#step2'), sv = f.querySelector('#sv');
  if (step1) {
    sv.style.visibility = 'hidden';
    f._reveal = () => { step1.style.display = 'none'; step2.style.display = ''; sv.style.visibility = ''; f.closest('.panel').scrollTop = 0; };
    f.querySelector('#manual').onclick = () => f._reveal();
  }
}
function pickFiles(multiple, cb) {
  const fi = document.createElement('input');
  fi.type = 'file'; fi.accept = 'image/*'; fi.multiple = multiple;
  fi.onchange = () => cb([...fi.files]);
  fi.click();
}

const actions = {
  addCar() {
    let pending = [];
    sheet('Add a car', carForm(null, true), (d, f) => {
      const c = readCar(d, {});
      const extra = [];
      if (num(d.auction)) extra.push({cat: 'auction', amt: num(d.auction), date: c.bought});
      if (num(d.towing)) extra.push({cat: 'towing', amt: num(d.towing), date: c.bought});
      const sv = f.querySelector('#sv'); sv.disabled = true; sv.textContent = 'Saving…';
      let newId;
      act(async () => { newId = await db.addCar(c, extra, pending, (i, n) => { sv.textContent = `Photo ${i}/${n}…`; }); }, 'Car added')
        .then(ok => { if (ok) { closeSheet(); location.hash = 'car-' + newId; } else { sv.disabled = false; sv.textContent = 'Save'; } });
      return false;
    }, f => {
      wireVin(f);
      f.querySelector('#pickPh').onclick = () => pickFiles(true, files => {
        pending = pending.concat(files);
        const box = f.querySelector('#pend'); box.innerHTML = '';
        pending.forEach(file => { const i = document.createElement('img'); i.src = URL.createObjectURL(file); box.appendChild(i); });
      });
    });
  },
  editCar() {
    const c = current;
    sheet('Edit car', carForm(c, false), d => { const copy = readCar(d, {...c}); act(() => db.updateCar(copy)); }, f => {
      wireVin(f);
      f.querySelector('#del').onclick = () => confirmSheet('Delete car?', `This removes ${carName(c)}, its photos and expenses${c.sold ? ', and its sale from your financials' : ''} for good.`, 'Delete car', () => {
        location.hash = 'cars';
        act(() => db.deleteCar(c), 'Car deleted');
      });
    });
  },
  addPhotos() {
    const c = current;
    pickFiles(true, files => {
      if (!files.length) return;
      act(() => db.uploadPhotos(c.id, files, (i, n) => toast(`Uploading photo ${i} of ${n}…`, 30000), (c.photos || []).length), files.length + ' photo' + (files.length > 1 ? 's' : '') + ' added');
    });
  },
  photo(el) {
    const c = current, p = c.photos[+el.dataset.i];
    if (!p) return;
    if (sel) { sel.has(p.id) ? sel.delete(p.id) : (sel.add(p.id), prefetch(c, [p])); render(); return; }
    openViewer(c, +el.dataset.i);
  },
  selStart() { sel = new Set(); render(); },
  selDone() { sel = null; render(); },
  selAll() { const ps = current.photos || []; sel = sel.size === ps.length ? new Set() : new Set(ps.map(p => p.id)); if (sel.size) prefetch(current, ps); render(); },
  selShare() { sharePhotos(current, current.photos.filter(p => sel.has(p.id))); },
  selSave() { downloadPhotos(current, current.photos.filter(p => sel.has(p.id))); },
  selDel() {
    const list = current.photos.filter(p => sel.has(p.id));
    confirmSheet('Delete photos?', `Delete ${list.length} photo${list.length > 1 ? 's' : ''} for good?`, 'Delete', () => { sel = null; act(() => db.deletePhotos(list), 'Photos deleted'); });
  },
  addExp() { expSheet(current, null); },
  editExp(el) { expSheet(current, (current.expenses || []).find(e => e.id === el.dataset.id)); },
  sell() {
    const c = current, s = c.sold || {};
    sheet(c.sold ? 'Edit sale' : 'Mark as sold',
      `<div class="preview num"><span>All in</span><span>${money(allIn(c))}</span></div>
       <div class="g2">${fld('price', 'Sold for ($)', moneyStr(s.price), {money: 1, ph: '0', req: 1})}${fld('date', 'Date sold', s.date || today(), {type: 'date'})}</div>
       ${fld('to', 'Sold to (optional)', s.to)}
       <div class="preview num" id="pp"><span>Profit</span><span>—</span></div>`,
      d => { const copy = {...c, sold: {price: num(d.price), date: d.date || today(), to: String(d.to || '').trim()}}; act(() => db.updateCar(copy), 'Sold! Moved to Financials'); }, f => {
        const upd = () => { const p = num(f.price.value) - allIn(c); const el = f.querySelector('#pp span:last-child'); const has = f.price.value.trim(); el.textContent = has ? money(p) : '—'; el.className = has ? signCls(p) : ''; };
        f.price.addEventListener('input', upd); upd(); setTimeout(() => f.price.focus(), 50);
      });
  },
  undoSale() {
    const c = current;
    confirmSheet('Undo sale?', `${carName(c)} will go back into My Cars as unsold.`, 'Undo sale', () => act(() => db.updateCar({...c, sold: null}), 'Back in stock'));
  },
  signOut() {
    confirmSheet('Sign out?', 'You’ll need the PIN to get back in on this device.', 'Sign out', async () => { await sb.auth.signOut(); location.hash = ''; showPin(); });
  }
};

function openViewer(c, i) {
  const v = $('#viewer'), ps = c.photos;
  v.innerHTML = `<div class="vt"><b id="vn"></b><button class="link" style="color:#fff;font-weight:700" id="vx">Close</button></div>
    <div class="vs" id="vs">${ps.map(p => `<div><img src="${esc(photoUrl(p))}" alt=""></div>`).join('')}</div>
    <div class="vb"><button class="btn" id="vsh" style="background:var(--acc)">Share</button><button class="btn" id="vd">Download</button></div>`;
  v.classList.add('on');
  const vs = v.querySelector('#vs'), idx = () => Math.round(vs.scrollLeft / vs.clientWidth);
  const lab = () => v.querySelector('#vn').textContent = `${idx() + 1} of ${ps.length}`;
  requestAnimationFrame(() => { vs.scrollLeft = i * vs.clientWidth; lab(); });
  prefetch(c, [ps[i]]);
  vs.onscroll = () => { lab(); prefetch(c, [ps[idx()]]); };
  v.querySelector('#vx').onclick = closeViewer;
  v.querySelector('#vsh').onclick = () => sharePhotos(c, [ps[idx()]]);
  v.querySelector('#vd').onclick = () => downloadPhotos(c, [ps[idx()]]);
}
function closeViewer() { const v = $('#viewer'); v.classList.remove('on'); v.innerHTML = ''; }

function expSheet(c, e) {
  const isNew = !e; e = e || {cat: 'parts', date: today()};
  const chips = EXP_CATS.map(([k, n]) => `<label><input type="radio" name="cat" value="${k}" ${e.cat === k ? 'checked' : ''}><span>${n}</span></label>`).join('');
  sheet(isNew ? 'Add expense' : 'Edit expense',
    `<div class="f"><span>Type</span><div class="chips">${chips}</div></div>
     <div class="g2">${fld('amt', 'Amount ($)', moneyStr(e.amt), {money: 1, ph: '0', req: 1})}${fld('date', 'Date', e.date, {type: 'date'})}</div>
     ${fld('note', 'What for (optional)', e.note, {ph: 'Brake pads, alternator, tow from auction…'})}
     ${isNew ? '' : `<button type="button" class="btn danger big" id="del">Delete expense</button>`}`,
    d => {
      const x = {id: e.id, cat: d.cat || 'other', amt: num(d.amt), date: d.date || today(), note: String(d.note || '').trim()};
      act(() => db.saveExpense(c.id, x, isNew), isNew ? 'Expense added' : 'Saved');
    }, f => {
      if (isNew) setTimeout(() => f.amt.focus(), 50);
      const del = f.querySelector('#del');
      if (del) del.onclick = () => { closeSheet(); act(() => db.deleteExpense(e), 'Expense deleted'); };
    });
}

document.addEventListener('click', ev => {
  const el = ev.target.closest('#app [data-act]');
  if (!el || !actions[el.dataset.act] || el.disabled) return;
  ev.preventDefault();
  actions[el.dataset.act](el);
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') { closeSheet(); closeViewer(); }
  if ($('#viewer').classList.contains('on') && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) {
    const vs = $('#vs'); vs.scrollBy({left: (ev.key === 'ArrowRight' ? 1 : -1) * vs.clientWidth, behavior: 'smooth'});
  }
});

// ---------- PIN sign-in ----------
let signedIn = false, pin = '';
function showPin(msg) {
  signedIn = false;
  document.body.classList.add('locked');
  const p = $('#pin');
  p.innerHTML = `<div class="pinbox"><h1>Enter PIN</h1><div class="dots" id="dots">${'<i></i>'.repeat(6)}</div><p class="pinmsg" id="pinmsg">${esc(msg || '')}</p>
    <div class="keys">${[1,2,3,4,5,6,7,8,9,'',0,'⌫'].map(k => k === '' ? '<span></span>' : `<button type="button" data-k="${k}">${k}</button>`).join('')}</div></div>`;
  pin = ''; drawDots();
  p.querySelectorAll('[data-k]').forEach(b => b.onclick = () => key(b.dataset.k));
}
function drawDots() { document.querySelectorAll('#dots i').forEach((d, i) => d.classList.toggle('on', i < pin.length)); }
function key(k) {
  if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k;
  drawDots();
  if (pin.length === 6) tryPin(pin);
}
document.addEventListener('keydown', e => { if (!signedIn && $('#pin').innerHTML) { if (/^\d$/.test(e.key)) key(e.key); if (e.key === 'Backspace') key('⌫'); } });
async function tryPin(p) {
  const m = $('#pinmsg');
  if (!CONFIG.loginEmail) { m.textContent = 'Setup isn’t finished — the sign-in email is missing.'; pin = ''; drawDots(); return; }
  m.textContent = 'Checking…';
  const {error} = await sb.auth.signInWithPassword({email: CONFIG.loginEmail, password: p});
  if (error) {
    m.textContent = /rate|many/i.test(error.message) ? 'Too many tries — wait a few minutes.' : 'Wrong PIN — try again.';
    $('#dots').classList.add('shake'); setTimeout(() => $('#dots') && $('#dots').classList.remove('shake'), 500);
    pin = ''; drawDots(); return;
  }
  await enter();
}
async function enter() {
  $('#pin').innerHTML = ''; document.body.classList.remove('locked');
  signedIn = true;
  $('#app').innerHTML = `<div class="empty">Loading…</div>`;
  try { await loadAll(); render(); }
  catch (e) { console.error(e); $('#app').innerHTML = `<div class="card empty">Couldn’t load your cars. Check the connection and pull down to refresh.</div>`; }
}
// Refresh when the app comes back to the front, so two phones stay in step.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && signedIn && !$('#sheet').classList.contains('on')) { try { await loadAll(); render(); } catch (e) {} }
});
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') showPin(); });

(async () => {
  const {data} = await sb.auth.getSession();
  if (data.session) enter(); else showPin();
})();
