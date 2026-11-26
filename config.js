require('dotenv').config();
const path = require('path');

const demoData = process.env.DEMO_DATA !== 'false';
const database = process.env.DB_NAME || 'college_scorecard';
if (database !== 'college_scorecard') {
  throw new Error('DB_NAME must be college_scorecard to match database/schema.sql.');
}

module.exports = {
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'scorecard',
    password: process.env.DB_PASSWORD || '',
    database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  },
  server: { port: Number(process.env.PORT || 3000) },
  basePath: (process.env.BASE_PATH || '').replace(/\/$/, ''),
  demoData,
  csv: {
    institution: process.env.CSV_INST_PATH || path.join(__dirname, 'data', 'demo', 'institutions.csv'),
    fieldOfStudy: process.env.CSV_FOS_PATH || path.join(__dirname, 'data', 'demo', 'programs.csv'),
  },
};
