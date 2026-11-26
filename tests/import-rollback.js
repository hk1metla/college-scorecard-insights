// Run against the initialized demo database with no other writers.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const mysql = require('mysql2/promise');
const config = require('../config');

async function main() {
  const { host, port, user, password, database } = config.db;
  const db = await mysql.createConnection({ host, port, user, password, database });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'scorecard-import-'));
  const tables = ['institutions', 'degree_programs', 'cip_codes', 'cred_levels', 'metrics',
    'institution_metric_fact', 'program_metric_fact'];
  async function snapshot() {
    const records = [];
    for (const table of tables) {
      const [rows] = await db.query('SELECT * FROM ' + table);
      records.push(rows.map(row => JSON.stringify(row)).sort());
    }
    return records;
  }
  try {
    const before = await snapshot();
    assert.equal(before[0].length, 6, 'Load the six-institution fixture before running this check.');
    const file = path.join(dir, 'programs.csv');
    const [header, first] = (await fs.readFile(path.join(__dirname, '../data/demo/programs.csv'), 'utf8')).split(/\r?\n/);
    for (const content of ['unrecognised_column\nvalue\n', header + '\n', [header, first, 'broken,row'].join('\n')]) {
      await fs.writeFile(file, content);
      const result = spawnSync(process.execPath, [path.join(__dirname, '../scripts/ingest.js'), '--reset'],
        { env: { ...process.env, CSV_FOS_PATH: file }, encoding: 'utf8' });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(await snapshot(), before, 'A rejected replacement altered the database');
    }
    console.log('Three rejected imports preserved all seven tables.');
  } finally {
    await db.end();
    await fs.rm(dir, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
