const config = require('../config');
const fs = require('fs');
const mysql = require('mysql2/promise');
const path = require('path');

async function run() {
    // First connection without database to create it if it doesn't exist
    const connection = await mysql.createConnection({
        host: config.db.host,
        port: config.db.port,
        user: config.db.user,
        password: config.db.password,
        multipleStatements: true,
    });

    console.log('Connected to MySQL server.');
    const [existing] = await connection.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'college_scorecard' AND table_type = 'BASE TABLE'");
    if (existing.length && !process.argv.includes('--reset')) {
        await connection.end();
        throw new Error('Database already has tables. Reinitialization requires npm run init-db -- --reset.');
    }

    const schemaPath = path.join(__dirname, '../database/schema.sql');
    const sql = fs.readFileSync(schemaPath, 'utf8');

    console.log('Executing schema.sql...');
    await connection.query(sql);

    console.log('Database and tables initialized successfully.');
    await connection.end();
}

run().catch((err) => {
    console.error('Error initializing database:', err.message);
    process.exit(1);
});
