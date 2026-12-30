// Usage:  node import-master.js "employee Master.xlsx"
// Merges the HR Employee Master into data.json (a backup is written to data.backup.json first).
const fs = require('fs'), path = require('path');
const { parseMaster, mergeMaster } = require('./master-import');
const file = process.argv[2];
if (!file) { console.error('Usage: node import-master.js <employee-master.xlsx>'); process.exit(1); }
const DATA = path.join(process.env.DATA_DIR || __dirname, 'data.json');
const S = fs.existsSync(DATA) ? JSON.parse(fs.readFileSync(DATA, 'utf8')) : { emps: [], nid: 1 };
if (fs.existsSync(DATA)) fs.copyFileSync(DATA, DATA.replace(/data\.json$/, 'data.backup.json'));
const sum = mergeMaster(S, parseMaster(fs.readFileSync(file)));
fs.writeFileSync(DATA, JSON.stringify(S));
console.log(JSON.stringify(sum, null, 2));
