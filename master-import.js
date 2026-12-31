// Reads the HR "Employee Master" Excel (.xlsx) and merges it into the app state.
// Zero dependencies: minimal zip + SpreadsheetML reader.
// Expected columns (header names, order-independent):
//   Emp. ID | Employee's Name | Department | Designation | Location | Country |
//   Contact details | Official Mail-ID | Office Address | Office Contact No
const zlib = require('zlib');

// ---------- xlsx reading ----------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a valid .xlsx file');
  const n = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16); const files = {};
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    const ds = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const raw = buf.subarray(ds, ds + csize);
    files[name] = method === 0 ? raw : zlib.inflateRawSync(raw);
    p += 46 + nl + el + cl;
  }
  return files;
}
const dec = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
function sheetRows(files) {
  const ss = files['xl/sharedStrings.xml']
    ? [...files['xl/sharedStrings.xml'].toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => dec([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''))) : [];
  const name = Object.keys(files).filter(f => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort()[0];
  if (!name) throw new Error('No worksheet found');
  const rows = [];
  for (const r of files[name].toString('utf8').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = {};
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const t = /t="(\w+)"/.exec(c[2]), v = /<v>([\s\S]*?)<\/v>/.exec(c[3] || ''), is = /<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/.exec(c[3] || '');
      let val = v ? v[1] : is ? is[1] : '';
      val = t && t[1] === 's' ? ss[+val] : dec(val);
      if (val !== '' && val != null) row[c[1]] = String(val).trim();
    }
    if (Object.keys(row).length) rows.push(row);
  }
  return rows;
}

// ---------- normalising ----------
const key = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function phone(v) {
  v = String(v || '').trim(); if (!v) return '';
  const two = v.match(/^(\+?[\d\s-]{10,})\s*[\/,;]\s*(\+?[\d\s-]{10,})$/) || v.match(/^(\d{10})\s+(\d{10})$/);
  if (two) return phone(two[1]) + ' / ' + phone(two[2]);
  const d = v.replace(/\D/g, '');
  if (v.startsWith('+')) return '+' + d;
  if (d.length === 10) return '+91' + d;
  if (d.length >= 11) return '+' + d;
  return v;
}
function officePhone(v) {   // office numbers: 91-… , 971… are country-prefixed
  v = String(v || '').trim(); if (!v) return '';
  const d = v.replace(/\D/g, '');
  return v.startsWith('+') || /^(91\d{10}|971\d{7,9}|966\d{8,9}|20\d{9,10})$/.test(d) ? '+' + d : phone(v);
}
const common = arr => { const m = {}; arr.filter(Boolean).forEach(x => m[x] = (m[x] || 0) + 1); return Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0] || ''; };

function parseMaster(buf) {
  const rows = sheetRows(unzip(buf));
  const hi = rows.findIndex(r => Object.values(r).some(v => /mail/i.test(v)));
  if (hi < 0) throw new Error('Could not find the header row (needs an "Official Mail-ID" column)');
  const cols = {};
  for (const [c, v] of Object.entries(rows[hi])) {
    const k = key(v);
    if (k.includes('empid') || k === 'employeeid') cols.empId = c;
    else if (k.includes('name')) cols.name = c;
    else if (k.includes('department')) cols.department = c;
    else if (k.includes('designation')) cols.designation = c;
    else if (k === 'location') cols.location = c;
    else if (k === 'country') cols.country = c;
    else if (k.includes('contactdetail') || k === 'mobile') cols.mobile = c;
    else if (k.includes('mail')) cols.email = c;
    else if (k.includes('officeaddress')) cols.address = c;
    else if (k.includes('officecontact')) cols.officePhone = c;
  }
  for (const need of ['name', 'email', 'designation']) if (!cols[need]) throw new Error('Missing column: ' + need);
  const raw = rows.slice(hi + 1).filter(r => r[cols.email] && /@/.test(r[cols.email]));
  // merge department spellings that differ only by case/spacing
  const depVariants = {}; raw.forEach(r => { const d = (r[cols.department] || '').replace(/\s+/g, ' ').trim(); (depVariants[d.toLowerCase()] ||= []).push(d); });
  const depName = d => d ? common(depVariants[d.replace(/\s+/g, ' ').trim().toLowerCase()] || [d]) : '';
  const emps = raw.map(r => ({
    empId: r[cols.empId] || '', name: r[cols.name].replace(/\s+/g, ' ').trim(), email: r[cols.email].trim().toLowerCase(),
    designation: (r[cols.designation] || '').replace(/\s+/g, ' ').trim(), department: depName(r[cols.department] || ''),
    location: (r[cols.location] || '').trim(), country: (r[cols.country] || '').trim(), mobile: phone(r[cols.mobile]),
    address: (r[cols.address] || '').replace(/\s+/g, ' ').trim(), ophone: officePhone(r[cols.officePhone])
  }));
  const offices = []; const byLoc = {};
  raw.forEach(r => { const l = (r[cols.location] || '').trim(); if (l) (byLoc[l] ||= []).push(r) });
  for (const [name, rs] of Object.entries(byLoc))
    offices.push({ name, country: common(rs.map(r => r[cols.country])), address: common(rs.map(r => (r[cols.address] || '').replace(/\s+/g, ' ').trim())), phone: officePhone(common(rs.map(r => r[cols.officePhone]))) });
  return { emps, offices };
}

// ---------- merge into app state ----------
// Per-employee address/phone overrides coming from the Excel row (only when it differs from the location's office details)
function excelOverride(rowVal, officeVal, cur) {
  rowVal = rowVal || ''; officeVal = officeVal || '';
  if (rowVal === officeVal) return cur;                 // same as office: keep whatever the app has
  return rowVal;                                        // '' = explicitly no line; otherwise a custom value
}
function mergeMaster(S, parsed) {
  S.emps ||= []; S.master ||= { nid: 1, offices: [] };
  S.master.nid = Math.max(S.master.nid || 1, ...S.master.offices.map(o => o.id + 1), 1);
  S.nid = Math.max(S.nid || 1, ...S.emps.map(e => e.id + 1), 1);
  const sum = { added: 0, updated: 0, unchanged: 0, officesAdded: 0, officesUpdated: 0, notInMaster: [], missingAddress: [], otherDomain: [] };
  const changedOffices = new Set();
  for (const p of parsed.offices) {
    let o = S.master.offices.find(x => x.name.toLowerCase() === p.name.toLowerCase());
    if (!o) { o = { id: S.master.nid++, name: p.name, country: p.country, address: p.address, phone: p.phone }; S.master.offices.push(o); sum.officesAdded++; }
    else {
      let ch = false;
      for (const f of ['country', 'address', 'phone']) if (p[f] && p[f] !== o[f]) { o[f] = p[f]; ch = true; }
      if (ch) { changedOffices.add(o.id); sum.officesUpdated++; }
    }
    if (!o.address) sum.missingAddress.push(o.name);
  }
  const seen = new Set();
  for (const p of parsed.emps) {
    seen.add(p.email);
    const off = S.master.offices.find(o => o.name.toLowerCase() === p.location.toLowerCase());
    let e = S.emps.find(x => x.email.toLowerCase() === p.email);
    if (!e) {
      const ne = { id: S.nid++, name: p.name, email: p.email, designation: p.designation, mobile: p.mobile, department: p.department, empId: p.empId, loc: off?.id, v: 0 };
      if (off) { const a = excelOverride(p.address, off.address, undefined), ph = excelOverride(p.ophone, off.phone, undefined); if (a !== undefined) ne.address = a; if (ph !== undefined) ne.ophone = ph; }
      S.emps.push(ne); sum.added++; continue;
    }
    let sig = false;
    if (p.name && p.name !== e.name) { e.name = p.name; sig = true; }
    if (p.designation && p.designation !== e.designation) { e.designation = p.designation; sig = true; }
    if (p.mobile !== (e.mobile || '') && (p.mobile || e.mobile)) { e.mobile = p.mobile; sig = true; }
    if (off && off.id !== e.loc) { e.loc = off.id; sig = true; }
    else if (!p.location && e.loc !== undefined) { e.loc = undefined; sig = true; }   // location cleared in the Excel
    if (changedOffices.has(e.loc)) sig = true;
    if (off && off.id === e.loc) {
      const a = excelOverride(p.address, off.address, e.address), ph = excelOverride(p.ophone, off.phone, e.ophone);
      if (a !== e.address) { e.address = a; sig = true; }
      if (ph !== e.ophone) { e.ophone = ph; sig = true; }
    }
    let meta = false;
    if (p.department && p.department !== e.department) { e.department = p.department; meta = true; }
    if (p.empId && p.empId !== e.empId) { e.empId = p.empId; meta = true; }
    if (sig) { e.v = 0; sum.updated++; } else if (meta) sum.updated++; else sum.unchanged++;
  }
  for (const e of S.emps) if (!seen.has(e.email.toLowerCase())) sum.notInMaster.push(e.email);
  // employees at offices whose address/phone changed must be refreshed even if not in this file
  S.emps.forEach(e => { if (changedOffices.has(e.loc)) e.v = 0; });
  S.master.offices = S.master.offices.filter(o => !(o.name === 'Noida (HQ)' && !S.emps.some(e => e.loc === o.id)));   // unused seed office
  sum.otherDomain = S.emps.filter(e => !/@idcubesystems\.com$/i.test(e.email)).map(e => e.email);
  return sum;
}
module.exports = { parseMaster, mergeMaster };
