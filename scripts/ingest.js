const fs = require('node:fs');
const { pipeline } = require('node:stream');
const mysql = require('mysql2/promise');
const csv = require('csv-parser');
const config = require('../config');

const institutionMetrics = ['C150_4', 'MD_EARN_WNE_P10'];
const programMetrics = ['EARN_MDN_HI_1YR', 'DEBT_ALL_STGP_ANY_MDN'];
const institutionColumns = ['UNITID', 'INSTNM', 'CITY', 'STABBR', 'CONTROL', ...institutionMetrics];
const programColumns = ['UNITID', 'CIPCODE', 'CIPDESC', 'CREDLEV', 'CREDDESC', ...programMetrics];
const tables = ['program_metric_fact', 'institution_metric_fact', 'degree_programs', 'cred_levels',
  'cip_codes', 'institutions', 'metrics'];

async function* readRows(file, required) {
  const parser = csv({ strict: true, mapHeaders: ({ header }) => header.replace(/^\uFEFF/, '').trim() });
  let sawHeader = false;
  parser.once('headers', headers => {
    sawHeader = true;
    const missing = required.filter(column => !headers.includes(column));
    if (missing.length || new Set(headers).size !== headers.length) {
      parser.destroy(new Error(file + ': invalid CSV header. Missing or repeated columns: ' + missing.join(', ')));
    }
  });
  pipeline(fs.createReadStream(file), parser, () => {});
  for await (const row of parser) yield row;
  if (!sawHeader) throw new Error(file + ': empty CSV');
}

function key(raw) {
  const text = String(raw ?? '').trim();
  const number = Number(text);
  return /^\d+$/.test(text) && number > 0 && number <= 2147483647 ? number : null;
}

function metric(raw) {
  const text = String(raw ?? '').trim();
  if (['', 'NULL', 'NA'].includes(text)) return [null, 'NA'];
  if (['PrivacySuppressed', 'Privacy Suppressed', 'PS'].includes(text)) return [null, 'PS'];
  const value = Number(text);
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) && Number.isFinite(value)
    ? [value, 'VALID'] : [null, 'INVALID'];
}

async function replaceData(db) {
  const [engines] = await db.query(
    'SELECT TABLE_NAME, ENGINE FROM information_schema.tables WHERE table_schema=DATABASE() AND TABLE_NAME IN (?)',
    [tables]
  );
  if (engines.length !== tables.length || engines.some(row => row.ENGINE !== 'InnoDB')) {
    throw new Error('All seven Scorecard tables must exist and use InnoDB for a transactional import.');
  }
  const [[lock]] = await db.query("SELECT GET_LOCK('college_scorecard_import', 10) AS acquired");
  if (Number(lock.acquired) !== 1) throw new Error('Another Scorecard import is running.');

  await db.beginTransaction();
  try {
    for (const table of tables) await db.query('DELETE FROM ' + table);
    const ids = new Map();
    for (const [grain, codes] of [['institution', institutionMetrics], ['program', programMetrics]]) {
      for (const code of codes) {
        const [row] = await db.execute('INSERT INTO metrics (metric_code, grain) VALUES (?, ?)', [code, grain]);
        ids.set(code, row.insertId);
      }
    }

    const institutions = new Set();
    let skippedInstitutionKeys = 0;
    for await (const row of readRows(config.csv.institution, institutionColumns)) {
      const unit = key(row.UNITID);
      if (unit === null) { skippedInstitutionKeys++; continue; }
      if (!institutions.has(unit)) {
        await db.execute('INSERT INTO institutions (unitid, name, city, state, control) VALUES (?, ?, ?, ?, ?)',
          [unit, row.INSTNM || 'Unknown', row.CITY || null, row.STABBR || null, key(row.CONTROL)]);
        institutions.add(unit);
      }
      for (const code of institutionMetrics) {
        await db.execute('INSERT INTO institution_metric_fact (unitid,metric_id,value,status) VALUES (?,?,?,?) ' +
          'ON DUPLICATE KEY UPDATE value=VALUES(value),status=VALUES(status)', [unit, ids.get(code), ...metric(row[code])]);
      }
    }
    if (!institutions.size) throw new Error('Institution file contains no usable institution keys.');

    const cips = new Set();
    const levels = new Set();
    let programs = 0;
    let unmatched = 0;
    let invalid = 0;
    for await (const row of readRows(config.csv.fieldOfStudy, programColumns)) {
      const unit = key(row.UNITID), cip = key(row.CIPCODE), level = key(row.CREDLEV);
      if ([unit, cip, level].includes(null)) { invalid++; continue; }
      if (!institutions.has(unit)) { unmatched++; continue; }
      if (!cips.has(cip)) {
        await db.execute('INSERT INTO cip_codes (cipcode,cipdesc) VALUES (?,?)', [cip, row.CIPDESC || 'Unknown Program']);
        cips.add(cip);
      }
      if (!levels.has(level)) {
        await db.execute('INSERT INTO cred_levels (credlev,creddesc) VALUES (?,?)', [level, row.CREDDESC || String(level)]);
        levels.add(level);
      }
      await db.execute('INSERT INTO degree_programs (unitid,cipcode,credlev) VALUES (?,?,?) ' +
        'ON DUPLICATE KEY UPDATE unitid=VALUES(unitid)', [unit, cip, level]);
      for (const code of programMetrics) {
        await db.execute('INSERT INTO program_metric_fact (unitid,cipcode,credlev,metric_id,value,status) VALUES (?,?,?,?,?,?) ' +
          'ON DUPLICATE KEY UPDATE value=VALUES(value),status=VALUES(status)', [unit, cip, level, ids.get(code), ...metric(row[code])]);
      }
      programs++;
    }
    if (!programs) throw new Error('Field-of-study file contains no programmes matching a loaded institution.');
    await db.commit();
    console.log('Import committed.', { institutions: institutions.size, programRows: programs,
      skippedInstitutionKeys, invalidProgramKeys: invalid, unmatchedPrograms: unmatched });
  } catch (error) {
    await db.rollback();
    throw error;
  }
}

async function run() {
  if (!process.argv.includes('--reset')) throw new Error('Use --reset to replace the current dataset.');
  for (const file of Object.values(config.csv)) await fs.promises.access(file, fs.constants.R_OK);
  const { waitForConnections, connectionLimit, queueLimit, ...options } = config.db;
  const db = await mysql.createConnection(options);
  try {
    await replaceData(db);
  } finally {
    await db.end(); // Closing the connection also releases the import lock.
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
