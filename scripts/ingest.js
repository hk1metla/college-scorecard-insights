const fs = require('fs');
const mysql = require('mysql2/promise');
const csv = require('csv-parser');

const config = require('../config');

async function run() {
  for (const [name, file] of Object.entries(config.csv)) {
    if (!fs.existsSync(file)) throw new Error(`${name} CSV not found: ${file}`);
  }
  if (!process.argv.includes('--reset')) {
    throw new Error('Ingestion replaces existing data. Run npm run ingest -- --reset against a disposable college_scorecard database.');
  }
  let connection;
  
  try {
    // Connect to database
    connection = await mysql.createConnection(config.db);
    console.log('Connected to MySQL.');

    // Step 1: Deterministic reset
    console.log('\nResetting database (Truncating tables)...');
    await connection.execute('SET FOREIGN_KEY_CHECKS = 0');
    await connection.execute('TRUNCATE TABLE program_metric_fact');
    await connection.execute('TRUNCATE TABLE institution_metric_fact');
    await connection.execute('TRUNCATE TABLE degree_programs');
    await connection.execute('TRUNCATE TABLE cred_levels');
    await connection.execute('TRUNCATE TABLE cip_codes');
    await connection.execute('TRUNCATE TABLE institutions');
    await connection.execute('TRUNCATE TABLE metrics');
    await connection.execute('SET FOREIGN_KEY_CHECKS = 1');
    console.log('Database reset complete.');

    // Step 2: Metric Map Initialization
    console.log('\nInitializing metrics...');
    const metricDefinitions = [
      { code: 'C150_4', grain: 'institution' },
      { code: 'MD_EARN_WNE_P10', grain: 'institution' },
      { code: 'EARN_MDN_HI_1YR', grain: 'program' },
      { code: 'DEBT_ALL_STGP_ANY_MDN', grain: 'program' }
    ];

    for (const m of metricDefinitions) {
      await connection.execute(
        'INSERT INTO metrics (metric_code, grain) VALUES (?, ?)',
        [m.code, m.grain]
      );
    }

    const [metricRows] = await connection.execute('SELECT metric_id, metric_code FROM metrics');
    const metricMap = metricRows.reduce((acc, row) => ({ ...acc, [row.metric_code]: row.metric_id }), {});
    console.log('Metrics initialized:', Object.keys(metricMap).join(', '));

    // Helper function for NA/PS/PrivacySuppressed handling
    const processValue = (rawValue) => {
      let status = 'VALID';
      let value = null;

      if (!rawValue || rawValue === '' || rawValue === 'NULL' || rawValue === 'NA') {
        status = 'NA';
      } else if (rawValue === 'PrivacySuppressed' || rawValue === 'PS' || rawValue === 'Privacy Suppressed') {
        status = 'PS';
      } else {
        value = parseFloat(rawValue);
        if (isNaN(value)) {
          status = 'INVALID';
          value = null;
        }
      }
      return { value, status };
    };

    // Step 3: Process Institutions
    const instPath = config.csv.institution;
    
    if (!fs.existsSync(instPath)) {
      throw new Error(`Institution CSV not found at: ${instPath}`);
    }

    console.log(`\nProcessing Institutions CSV from ${instPath}...`);
    const instStream = fs.createReadStream(instPath).pipe(csv());

    let instCount = 0;
    let instMetricCount = 0;

    for await (const row of instStream) {
      const unitid = parseInt(row['UNITID']);
      if (isNaN(unitid)) continue;

      // Insert institution
      await connection.execute(
        `INSERT IGNORE INTO institutions (unitid, name, city, state, control)
         VALUES (?, ?, ?, ?, ?)`,
        [
          unitid,
          row['INSTNM'] || 'Unknown',
          row['CITY'] || null,
          row['STABBR'] || null,
          parseInt(row['CONTROL']) || null
        ]
      );

      // Insert institutional metrics
      for (const mCode of ['C150_4', 'MD_EARN_WNE_P10']) {
        const { value, status } = processValue(row[mCode]);
        await connection.execute(
          `INSERT INTO institution_metric_fact (unitid, metric_id, value, status)
           VALUES (?, ?, ?, ?) 
           ON DUPLICATE KEY UPDATE value = VALUES(value), status = VALUES(status)`,
          [unitid, metricMap[mCode], value, status]
        );
        instMetricCount++;
      }

      instCount++;
      if (instCount % 1000 === 0) {
        console.log(`   Processed ${instCount} institutions...`);
      }
    }

    console.log(`Loaded ${instCount} institutions with ${instMetricCount} metrics`);

    // Step 4: Process Field of Study
    const fosPath = config.csv.fieldOfStudy;
    
    if (!fs.existsSync(fosPath)) {
      console.warn(`Field of Study CSV not found at: ${fosPath}`);
      console.log('   Skipping program data ingestion.');
    } else {
      console.log(`\nProcessing Field of Study CSV from ${fosPath}...`);
      const fosStream = fs.createReadStream(fosPath).pipe(csv());
      
      let fosCount = 0;
      let cipCount = 0;
      let credCount = 0;
      let progMetricCount = 0;
      const cipSet = new Set();
      const credSet = new Set();

      for await (const row of fosStream) {
        const unitid = parseInt(row['UNITID']);
        const cipcode = parseInt(row['CIPCODE']);
        const credlev = parseInt(row['CREDLEV']);

        if (isNaN(unitid) || isNaN(cipcode) || isNaN(credlev)) continue;

        // Insert CIP code (dimension)
        if (!cipSet.has(cipcode)) {
          await connection.execute(
            'INSERT IGNORE INTO cip_codes (cipcode, cipdesc) VALUES (?, ?)',
            [cipcode, row['CIPDESC'] || 'Unknown Program']
          );
          cipSet.add(cipcode);
          cipCount++;
        }

        // Insert credential level (dimension)
        if (!credSet.has(credlev)) {
          await connection.execute(
            'INSERT IGNORE INTO cred_levels (credlev, creddesc) VALUES (?, ?)',
            [credlev, row['CREDDESC'] || `Credential Level ${credlev}`]
          );
          credSet.add(credlev);
          credCount++;
        }

        // Insert degree program
        try {
          await connection.execute(
            `INSERT IGNORE INTO degree_programs (unitid, cipcode, credlev)
             VALUES (?, ?, ?)`,
            [unitid, cipcode, credlev]
          );

          // Insert program metrics
          for (const mCode of ['EARN_MDN_HI_1YR', 'DEBT_ALL_STGP_ANY_MDN']) {
            const { value, status } = processValue(row[mCode]);
            await connection.execute(
              `INSERT INTO program_metric_fact (unitid, cipcode, credlev, metric_id, value, status)
               VALUES (?, ?, ?, ?, ?, ?) 
               ON DUPLICATE KEY UPDATE value = VALUES(value), status = VALUES(status)`,
              [unitid, cipcode, credlev, metricMap[mCode], value, status]
            );
            progMetricCount++;
          }

          fosCount++;
          if (fosCount % 5000 === 0) {
            console.log(`   Processed ${fosCount} field of study records...`);
          }
        } catch (err) {
          // If institution doesn't exist, skip this program
          if (err.code !== 'ER_NO_REFERENCED_ROW_2') {
            console.error(`   Error processing program (unitid: ${unitid}, cip: ${cipcode}, cred: ${credlev}):`, err.message);
          }
        }
      }

      console.log(`Loaded ${cipCount} CIP codes`);
      console.log(`Loaded ${credCount} credential levels`);
      console.log(`Loaded ${fosCount} degree programs with ${progMetricCount} metrics`);
    }

    // Step 5: Display final summary
    console.log('\nFINAL DATABASE SUMMARY:');
    
    const [[{ total_inst }]] = await connection.execute('SELECT COUNT(*) as total_inst FROM institutions');
    const [[{ total_cip }]] = await connection.execute('SELECT COUNT(*) as total_cip FROM cip_codes');
    const [[{ total_cred }]] = await connection.execute('SELECT COUNT(*) as total_cred FROM cred_levels');
    const [[{ total_prog }]] = await connection.execute('SELECT COUNT(*) as total_prog FROM degree_programs');
    const [[{ total_inst_metrics }]] = await connection.execute('SELECT COUNT(*) as total_inst_metrics FROM institution_metric_fact');
    const [[{ valid_inst_metrics }]] = await connection.execute('SELECT COUNT(*) as valid_inst_metrics FROM institution_metric_fact WHERE status = "VALID"');
    const [[{ total_prog_metrics }]] = await connection.execute('SELECT COUNT(*) as total_prog_metrics FROM program_metric_fact');
    const [[{ valid_prog_metrics }]] = await connection.execute('SELECT COUNT(*) as valid_prog_metrics FROM program_metric_fact WHERE status = "VALID"');

    console.log(`   Institutions: ${total_inst}`);
    console.log(`   CIP Codes: ${total_cip}`);
    console.log(`   Credential Levels: ${total_cred}`);
    console.log(`   Degree Programs: ${total_prog}`);
    console.log(`   Institution Metrics: ${total_inst_metrics} (${valid_inst_metrics} valid)`);
    console.log(`   Program Metrics: ${total_prog_metrics} (${valid_prog_metrics} valid)`);
    
    console.log('\nIngestion complete!\n');

  } catch (error) {
    console.error('\nError during ingestion:', error.message);
    console.error(error);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
      console.log('Database connection closed.');
    }
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });