const express = require('express');
const mysql = require('mysql2/promise');
const path = require('path');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');

const app = express();

// Shared environment-based configuration for local and Coursera execution.
const config = require('./config');

const port = process.env.PORT || config.server.port;

// Database connection pool
let pool;
try {
    pool = mysql.createPool(config.db);
    console.log('Database pool created successfully');
    console.log(`   Host: ${config.db.host}`);
    console.log(`   User: ${config.db.user}`);
    console.log(`   Database: ${config.db.database}`);
} catch (err) {
    console.error('Error creating database pool:', err.message);
    process.exit(1);
}

// Test database connection
pool.getConnection()
    .then(connection => {
        console.log('Database connection test successful');
        connection.release();
    })
    .catch(err => {
        console.error('Database connection test failed:', err.message);
        console.error('   Error code:', err.code);
        console.error('\nTroubleshooting tips:');
        console.error('   1. Check if MySQL is running: systemctl status mysql');
        console.error('   2. Verify database credentials in .env');
        console.error('   3. Ensure the database "college_scorecard" exists');
        console.error('   4. Check DB_USER has proper database permissions');
        console.error('   5. Try connecting manually: mysql -u YOUR_DB_USER -p college_scorecard\n');
    });

// Middleware
app.use(express.json());

// Security middleware
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            ...helmet.contentSecurityPolicy.getDefaultDirectives(),
            "script-src": ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
            "img-src": ["'self'", "data:", "https://images.unsplash.com"],
            "connect-src": ["'self'", "https://cdn.jsdelivr.net"]
        }
    }
}));

app.use(compression());
app.use(morgan('dev'));

// Handle Coursera proxy path
app.use((req, res, next) => {
    if (config.basePath && req.url.startsWith(config.basePath)) {
        req.url = req.url.slice(config.basePath.length);
        if (req.url === '') {
            req.url = '/';
        }
    }
    next();
});

// Serve static files
if (config.basePath) app.use(config.basePath, express.static(path.join(__dirname, 'public')));
app.use(express.static(path.join(__dirname, 'public')));

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Set base path for all views
app.use((req, res, next) => {
    res.locals.basePath = config.basePath;
    res.locals.demoData = config.demoData;
    next();
});

// Validation middleware
const validateState = (req, res, next) => {
    let state = req.query.state;
    if (state) {
        state = state.trim().toUpperCase();
        // Express 5 exposes req.query as a getter; use the validated local value below.
    }
    if (state && !/^[A-Z]{2}$/.test(state)) {
        return res.status(400).send('Invalid state abbreviation. Must be a 2-letter code.');
    }
    next();
};

const validateLimit = (req, res, next) => {
    const limit = req.query.limit;
    if (limit && (!Number.isInteger(Number(limit)) || limit < 1 || limit > 200)) {
        return res.status(400).send('Invalid limit. Must be an integer between 1 and 200.');
    }
    next();
};

const validateProgram = (req, res, next) => {
    const { cip, cred } = req.query;
    if (cip && !/^[0-9]+$/.test(cip)) return res.status(400).send('Invalid CIP code formatting.');
    if (cred && !/^[0-9]+$/.test(cred)) return res.status(400).send('Invalid credential level.');
    next();
};

// Error handling wrapper
const asyncHandler = fn => (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(err => {
        console.error('Route error:', err);
        res.status(500).send(`Internal Server Error: ${err.message}`);
    });
};

// Routes

// Home/Dashboard
app.get('/', asyncHandler(async (req, res) => {
    const [[{ total_inst }]] = await pool.execute('SELECT COUNT(*) as total_inst FROM institutions');
    const [[{ total_prog }]] = await pool.execute('SELECT COUNT(*) as total_prog FROM degree_programs');
    const [[{ valid_facts }]] = await pool.execute('SELECT COUNT(*) as valid_facts FROM institution_metric_fact WHERE status = "VALID"');

    res.render('index', {
        title: 'Dashboard',
        stats: { total_inst, total_prog, valid_facts },
        institutionCount: total_inst
    });
}));

// RQ1: State Rankings
app.get('/rq1', validateState, asyncHandler(async (req, res) => {
    const state = (req.query.state || '').trim().toUpperCase();
    const mode = req.query.mode || 'strict';

    let query = `
        SELECT 
            i.unitid, i.name, i.city, i.state,
            c.value as completion, 
            c.status as completion_status,
            e.value as earnings,
            e.status as earnings_status
        FROM institutions i
        LEFT JOIN (SELECT unitid, value, status FROM institution_metric_fact WHERE metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'C150_4')) c ON i.unitid = c.unitid
        LEFT JOIN (SELECT unitid, value, status FROM institution_metric_fact WHERE metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'MD_EARN_WNE_P10')) e ON i.unitid = e.unitid
    `;

    const params = [];
    if (state) {
        query += ' WHERE i.state = ?';
        params.push(state);
    }

    const [rows] = await pool.query(query, params);

    // Process rows and calculate scores with clamped scaling
    const processed = rows.map(row => {
        const hasComp = row.completion_status === 'VALID';
        const hasEarn = row.earnings_status === 'VALID';

        let score = null;
        let data_completeness = 0;

        if (mode === 'strict') {
            if (hasComp && hasEarn) {
                const compScaled = Math.min(Math.max(row.completion, 0), 1);
                const earnScaled = Math.min(row.earnings / 150000, 1);
                score = (compScaled * 0.5) + (earnScaled * 0.5);
                data_completeness = 100;
            }
        } else {
            if (hasComp || hasEarn) {
                const compScaled = hasComp ? Math.min(Math.max(row.completion, 0), 1) : 0;
                const earnScaled = hasEarn ? Math.min(row.earnings / 150000, 1) : 0;
                const compPart = compScaled * 0.5;
                const earnPart = earnScaled * 0.5;
                const divisor = (hasComp ? 0.5 : 0) + (hasEarn ? 0.5 : 0);
                score = (compPart + earnPart) / divisor;
                data_completeness = (hasComp ? 50 : 0) + (hasEarn ? 50 : 0);
            }
        }

        return { ...row, score, data_completeness };
    })
        .filter(r => r.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 100);

    const cohortSummary = {
        included: processed.length,
        excluded: rows.length - processed.length
    };
    res.render('rq1', { title: 'State Rankings', data: processed, filters: { state, mode }, cohortSummary });
}));

// RQ2: Program Value Ranking
app.get('/rq2', validateLimit, validateProgram, asyncHandler(async (req, res) => {
    const cip = req.query.cip || '';
    const cred = req.query.cred || '';
    const limit = parseInt(req.query.limit) || 100;

    if (!cip || !cred) {
        return res.render('rq2', { title: 'Program Value', data: [], filters: { cip, cred, limit } });
    }

    // Division-by-zero protection with NULLIF
    const query = `
        SELECT 
            i.name as institution,
            cc.cipdesc as program,
            cl.creddesc as credential,
            e.value as median_earnings,
            d.value as median_debt,
            (e.value / NULLIF(d.value, 0)) as ratio
        FROM degree_programs dp
        JOIN institutions i ON dp.unitid = i.unitid
        JOIN cip_codes cc ON dp.cipcode = cc.cipcode
        JOIN cred_levels cl ON dp.credlev = cl.credlev
        JOIN program_metric_fact e ON dp.unitid = e.unitid AND dp.cipcode = e.cipcode AND dp.credlev = e.credlev 
            AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'EARN_MDN_HI_1YR') AND e.status = 'VALID'
        JOIN program_metric_fact d ON dp.unitid = d.unitid AND dp.cipcode = d.cipcode AND dp.credlev = d.credlev 
            AND d.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'DEBT_ALL_STGP_ANY_MDN') AND d.status = 'VALID'
        WHERE dp.cipcode = ? AND dp.credlev = ? AND d.value > 0
        ORDER BY ratio DESC
        LIMIT ?
    `;

    const [rows] = await pool.query(query, [cip, cred, limit]);
    res.render('rq2', { title: 'Program Value', data: rows, filters: { cip, cred, limit } });
}));

// RQ3: Outcomes by Control
app.get('/rq3', validateLimit, validateProgram, asyncHandler(async (req, res) => {
    const cip = req.query.cip || '';
    const cred = req.query.cred || '';
    const limit = parseInt(req.query.limit) || 100;

    if (!cip || !cred) {
        return res.render('rq3', { title: 'Benchmarking', data: [], filters: { cip, cred, limit } });
    }

    const query = `
        SELECT 
            i.control,
            AVG(e.value) as avg_earnings,
            AVG(d.value) as avg_debt,
            COUNT(e.value) as valid_earn_count,
            COUNT(d.value) as valid_debt_count,
            COUNT(DISTINCT dp.unitid) as inst_count,
            COUNT(*) as program_count
        FROM degree_programs dp
        JOIN institutions i ON dp.unitid = i.unitid
        LEFT JOIN program_metric_fact e ON dp.unitid = e.unitid AND dp.cipcode = e.cipcode AND dp.credlev = e.credlev 
            AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'EARN_MDN_HI_1YR') AND e.status = 'VALID'
        LEFT JOIN program_metric_fact d ON dp.unitid = d.unitid AND dp.cipcode = d.cipcode AND dp.credlev = d.credlev 
            AND d.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'DEBT_ALL_STGP_ANY_MDN') AND d.status = 'VALID'
        WHERE dp.cipcode = ? AND dp.credlev = ?
        GROUP BY i.control
        LIMIT ?
    `;

    const [rows] = await pool.query(query, [cip, cred, limit]);
    res.render('rq3', { title: 'Outcomes by Control', data: rows, filters: { cip, cred, limit } });
}));

// RQ4: Advising Lens
app.get('/rq4', validateState, validateLimit, validateProgram, asyncHandler(async (req, res) => {
    const state = (req.query.state || '').trim().toUpperCase();
    const cip = req.query.cip || '';
    const cred = req.query.cred || '';
    const limit = parseInt(req.query.limit) || 20;

    if (!state || !cip || !cred) {
        return res.render('rq4', { title: 'Top Choices', data: [], filters: { state, cip, cred, limit } });
    }

    // Excludes zero or invalid debt values
    const query = `
        SELECT 
            i.name as institution,
            i.city,
            cc.cipdesc as program,
            e.value as median_earnings,
            d.value as median_debt
        FROM degree_programs dp
        JOIN institutions i ON dp.unitid = i.unitid
        JOIN cip_codes cc ON dp.cipcode = cc.cipcode
        JOIN program_metric_fact e ON dp.unitid = e.unitid AND dp.cipcode = e.cipcode AND dp.credlev = e.credlev 
            AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'EARN_MDN_HI_1YR') AND e.status = 'VALID'
        JOIN program_metric_fact d ON dp.unitid = d.unitid AND dp.cipcode = d.cipcode AND dp.credlev = d.credlev 
            AND d.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'DEBT_ALL_STGP_ANY_MDN') AND d.status = 'VALID'
        WHERE i.state = ? AND dp.cipcode = ? AND dp.credlev = ? AND d.value > 0
        ORDER BY e.value DESC, d.value ASC
        LIMIT ?
    `;

    const [rows] = await pool.query(query, [state, cip, cred, limit]);
    res.render('rq4', { title: 'Advising Lens', data: rows, filters: { state, cip, cred, limit } });
}));

// Query Runner - Interactive query interface
app.get('/queries', asyncHandler(async (req, res) => {
    const queryType = req.query.type || '';
    const state = (req.query.state || '').trim().toUpperCase();
    const cip = req.query.cip || '';
    const cred = req.query.cred || '';
    const limit = parseInt(req.query.limit) || 50;
    
    let data = [];
    let chartData = null;
    let description = '';
    let explanation = '';
    let chartType = 'bar';

    if (queryType) {
        switch(queryType) {
            case 'state-ranking-strict':
                description = 'State Rankings (Strict Mode)';
                explanation = 'Institutions ranked by combined completion (50%) and earnings (50%). Only includes institutions with both metrics available.';
                
                let query = `
                    SELECT 
                        i.unitid, i.name, i.city, i.state,
                        c.value as completion, 
                        e.value as earnings
                    FROM institutions i
                    JOIN institution_metric_fact c ON i.unitid = c.unitid 
                        AND c.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'C150_4') 
                        AND c.status = 'VALID'
                    JOIN institution_metric_fact e ON i.unitid = e.unitid 
                        AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'MD_EARN_WNE_P10') 
                        AND e.status = 'VALID'
                `;
                
                const params = [];
                if (state) {
                    query += ' WHERE i.state = ?';
                    params.push(state);
                }
                query += ' ORDER BY e.value DESC LIMIT ?';
                params.push(limit);
                
                const [rows] = await pool.query(query, params);
                data = rows.map(r => ({
                    ...r,
                    score: (r.completion * 0.5) + ((r.earnings / 150000) * 0.5)
                }));
                
                chartData = {
                    labels: data.slice(0, 10).map(d => d.name.substring(0, 30)),
                    datasets: [{
                        label: 'Median Earnings',
                        data: data.slice(0, 10).map(d => d.earnings),
                        backgroundColor: 'rgba(59, 130, 246, 0.6)'
                    }]
                };
                break;

            case 'earnings-only':
                description = 'Top Institutions by Earnings';
                explanation = 'Institutions ranked solely by median earnings 10 years after entry. No completion rate consideration.';
                
                const earnQuery = `
                    SELECT 
                        i.unitid, i.name, i.city, i.state,
                        f.value as earnings
                    FROM institutions i
                    JOIN institution_metric_fact f ON i.unitid = f.unitid
                    WHERE f.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'MD_EARN_WNE_P10')
                    AND f.status = 'VALID'
                    ${state ? 'AND i.state = ?' : ''}
                    ORDER BY f.value DESC
                    LIMIT ?
                `;
                
                const earnParams = state ? [state, limit] : [limit];
                const [earnRows] = await pool.query(earnQuery, earnParams);
                data = earnRows;
                
                chartData = {
                    labels: data.slice(0, 10).map(d => d.name.substring(0, 30)),
                    datasets: [{
                        label: 'Median Earnings',
                        data: data.slice(0, 10).map(d => d.earnings),
                        backgroundColor: 'rgba(16, 185, 129, 0.6)'
                    }]
                };
                break;

            case 'completion-only':
                description = 'Top Institutions by Completion Rate';
                explanation = 'Institutions ranked solely by 4-year completion rate. No earnings consideration.';
                
                const compQuery = `
                    SELECT 
                        i.unitid, i.name, i.city, i.state,
                        f.value as completion
                    FROM institutions i
                    JOIN institution_metric_fact f ON i.unitid = f.unitid
                    WHERE f.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'C150_4')
                    AND f.status = 'VALID'
                    ${state ? 'AND i.state = ?' : ''}
                    ORDER BY f.value DESC
                    LIMIT ?
                `;
                
                const compParams = state ? [state, limit] : [limit];
                const [compRows] = await pool.query(compQuery, compParams);
                data = compRows;
                
                chartData = {
                    labels: data.slice(0, 10).map(d => d.name.substring(0, 30)),
                    datasets: [{
                        label: 'Completion Rate (%)',
                        data: data.slice(0, 10).map(d => d.completion * 100),
                        backgroundColor: 'rgba(245, 158, 11, 0.6)'
                    }]
                };
                break;

            case 'program-value':
                description = 'Program Value Rankings';
                explanation = 'Programs ranked by earnings-to-debt ratio. Higher ratios indicate better ROI for students.';
                
                if (cip && cred) {
                    const progQuery = `
                        SELECT 
                            i.name as institution,
                            cc.cipdesc as program,
                            e.value as median_earnings,
                            d.value as median_debt,
                            (e.value / NULLIF(d.value, 0)) as ratio
                        FROM degree_programs dp
                        JOIN institutions i ON dp.unitid = i.unitid
                        JOIN cip_codes cc ON dp.cipcode = cc.cipcode
                        JOIN program_metric_fact e ON dp.unitid = e.unitid AND dp.cipcode = e.cipcode AND dp.credlev = e.credlev 
                            AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'EARN_MDN_HI_1YR') AND e.status = 'VALID'
                        JOIN program_metric_fact d ON dp.unitid = d.unitid AND dp.cipcode = d.cipcode AND dp.credlev = d.credlev 
                            AND d.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'DEBT_ALL_STGP_ANY_MDN') AND d.status = 'VALID'
                        WHERE dp.cipcode = ? AND dp.credlev = ? AND d.value > 0
                        ORDER BY ratio DESC
                        LIMIT ?
                    `;
                    
                    const [progRows] = await pool.query(progQuery, [cip, cred, limit]);
                    data = progRows;
                    
                    chartData = {
                        labels: data.slice(0, 10).map(d => d.institution.substring(0, 30)),
                        datasets: [{
                            label: 'Earnings/Debt Ratio',
                            data: data.slice(0, 10).map(d => d.ratio),
                            backgroundColor: 'rgba(139, 92, 246, 0.6)'
                        }]
                    };
                }
                break;

            case 'missingness-overview':
                description = 'Data Quality Overview';
                explanation = 'Distribution of data status across all metrics. Shows percentage of VALID, NA, and PS values.';
                chartType = 'pie';
                
                const missQuery = `
                    SELECT status, COUNT(*) as count
                    FROM institution_metric_fact
                    GROUP BY status
                `;
                
                const [missRows] = await pool.query(missQuery);
                data = missRows;
                
                chartData = {
                    labels: data.map(d => d.status),
                    datasets: [{
                        data: data.map(d => d.count),
                        backgroundColor: [
                            'rgba(16, 185, 129, 0.8)',
                            'rgba(245, 158, 11, 0.8)',
                            'rgba(239, 68, 68, 0.8)'
                        ]
                    }]
                };
                break;
        }
    }

    res.render('queries', { 
        title: 'Query Runner',
        data, 
        chartData,
        chartType,
        description, 
        explanation,
        filters: { queryType, state, cip, cred, limit }
    });
}));

// CSV Download endpoint
app.get('/download-csv', asyncHandler(async (req, res) => {
    const type = req.query.type || '';
    const state = (req.query.state || '').trim().toUpperCase();
    const cip = req.query.cip || '';
    const cred = req.query.cred || '';
    const mode = req.query.mode || 'strict';
    
    let data = [];
    let filename = 'export.csv';
    let headers = [];

    switch(type) {
    case 'rq1':
        filename = `state-rankings-${state || 'all'}-${mode}.csv`;
        let query = `
            SELECT 
                i.unitid, i.name, i.city, i.state,
                c.value as completion, 
                c.status as completion_status,
                e.value as earnings,
                e.status as earnings_status
            FROM institutions i
            LEFT JOIN (SELECT unitid, value, status FROM institution_metric_fact WHERE metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'C150_4')) c ON i.unitid = c.unitid
            LEFT JOIN (SELECT unitid, value, status FROM institution_metric_fact WHERE metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'MD_EARN_WNE_P10')) e ON i.unitid = e.unitid
        `;
        
        const params = [];
        if (state) {
            query += ' WHERE i.state = ?';
            params.push(state);
        }
        
        const [rows] = await pool.query(query, params);
        data = rows.filter(r => {
            const hasComp = r.completion_status === 'VALID';
            const hasEarn = r.earnings_status === 'VALID';
            if (mode === 'strict') {
                return hasComp && hasEarn;
            }
            return hasComp || hasEarn;
        });
        
        headers = ['UnitID', 'Institution', 'City', 'State', 'Completion Rate', 'Median Earnings'];
        break;

    case 'rq2':
        filename = `program-value-cip${cip}-cred${cred}.csv`;
        const rq2Query = `
            SELECT 
                i.name as institution,
                cc.cipdesc as program,
                cl.creddesc as credential,
                e.value as median_earnings,
                d.value as median_debt,
                (e.value / NULLIF(d.value, 0)) as ratio
            FROM degree_programs dp
            JOIN institutions i ON dp.unitid = i.unitid
            JOIN cip_codes cc ON dp.cipcode = cc.cipcode
            JOIN cred_levels cl ON dp.credlev = cl.credlev
            JOIN program_metric_fact e ON dp.unitid = e.unitid AND dp.cipcode = e.cipcode AND dp.credlev = e.credlev 
                AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'EARN_MDN_HI_1YR') AND e.status = 'VALID'
            JOIN program_metric_fact d ON dp.unitid = d.unitid AND dp.cipcode = d.cipcode AND dp.credlev = d.credlev 
                AND d.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'DEBT_ALL_STGP_ANY_MDN') AND d.status = 'VALID'
            WHERE dp.cipcode = ? AND dp.credlev = ? AND d.value > 0
            ORDER BY ratio DESC
        `;
        
        const [rq2Rows] = await pool.query(rq2Query, [cip, cred]);
        data = rq2Rows;
        headers = ['Institution', 'Program', 'Credential', 'Median Earnings', 'Median Debt', 'Value Ratio'];
        break;

    case 'rq4':
        filename = `advising-${state}-cip${cip}-cred${cred}.csv`;
        const rq4Query = `
            SELECT 
                i.name as institution,
                i.city,
                cc.cipdesc as program,
                e.value as median_earnings,
                d.value as median_debt
            FROM degree_programs dp
            JOIN institutions i ON dp.unitid = i.unitid
            JOIN cip_codes cc ON dp.cipcode = cc.cipcode
            JOIN program_metric_fact e ON dp.unitid = e.unitid AND dp.cipcode = e.cipcode AND dp.credlev = e.credlev 
                AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'EARN_MDN_HI_1YR') AND e.status = 'VALID'
            JOIN program_metric_fact d ON dp.unitid = d.unitid AND dp.cipcode = d.cipcode AND dp.credlev = d.credlev 
                AND d.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'DEBT_ALL_STGP_ANY_MDN') AND d.status = 'VALID'
            WHERE i.state = ? AND dp.cipcode = ? AND dp.credlev = ? AND d.value > 0
            ORDER BY e.value DESC, d.value ASC
        `;
        
        const [rq4Rows] = await pool.query(rq4Query, [state, cip, cred]);
        data = rq4Rows;
        headers = ['Institution', 'City', 'Program', 'Median Earnings', 'Median Debt'];
        break;

    case 'state-ranking-strict':
        filename = `state-ranking-strict-${state || 'all'}.csv`;
        const strictQuery = `
            SELECT 
                i.unitid, i.name, i.city, i.state,
                c.value as completion, 
                e.value as earnings
            FROM institutions i
            JOIN institution_metric_fact c ON i.unitid = c.unitid 
                AND c.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'C150_4') 
                AND c.status = 'VALID'
            JOIN institution_metric_fact e ON i.unitid = e.unitid 
                AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'MD_EARN_WNE_P10') 
                AND e.status = 'VALID'
            ${state ? 'WHERE i.state = ?' : ''}
            ORDER BY e.value DESC
            LIMIT 100
        `;
        const strictParams = state ? [state] : [];
        const [strictRows] = await pool.query(strictQuery, strictParams);
        data = strictRows;
        headers = ['UnitID', 'Institution', 'City', 'State', 'Completion Rate', 'Median Earnings'];
        break;

    case 'earnings-only':
        filename = `earnings-only-${state || 'all'}.csv`;
        const earnOnlyQuery = `
            SELECT 
                i.unitid, i.name, i.city, i.state,
                f.value as earnings
            FROM institutions i
            JOIN institution_metric_fact f ON i.unitid = f.unitid
            WHERE f.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'MD_EARN_WNE_P10')
            AND f.status = 'VALID'
            ${state ? 'AND i.state = ?' : ''}
            ORDER BY f.value DESC
            LIMIT 100
        `;
        const earnOnlyParams = state ? [state] : [];
        const [earnOnlyRows] = await pool.query(earnOnlyQuery, earnOnlyParams);
        data = earnOnlyRows;
        headers = ['UnitID', 'Institution', 'City', 'State', 'Median Earnings'];
        break;

    case 'completion-only':
        filename = `completion-only-${state || 'all'}.csv`;
        const compOnlyQuery = `
            SELECT 
                i.unitid, i.name, i.city, i.state,
                f.value as completion
            FROM institutions i
            JOIN institution_metric_fact f ON i.unitid = f.unitid
            WHERE f.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'C150_4')
            AND f.status = 'VALID'
            ${state ? 'AND i.state = ?' : ''}
            ORDER BY f.value DESC
            LIMIT 100
        `;
        const compOnlyParams = state ? [state] : [];
        const [compOnlyRows] = await pool.query(compOnlyQuery, compOnlyParams);
        data = compOnlyRows;
        headers = ['UnitID', 'Institution', 'City', 'State', 'Completion Rate'];
        break;

    case 'program-value':
        filename = `program-value-cip${cip}-cred${cred}.csv`;
        if (cip && cred) {
            const progValQuery = `
                SELECT 
                    i.name as institution,
                    cc.cipdesc as program,
                    e.value as median_earnings,
                    d.value as median_debt,
                    (e.value / NULLIF(d.value, 0)) as ratio
                FROM degree_programs dp
                JOIN institutions i ON dp.unitid = i.unitid
                JOIN cip_codes cc ON dp.cipcode = cc.cipcode
                JOIN program_metric_fact e ON dp.unitid = e.unitid AND dp.cipcode = e.cipcode AND dp.credlev = e.credlev 
                    AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'EARN_MDN_HI_1YR') AND e.status = 'VALID'
                JOIN program_metric_fact d ON dp.unitid = d.unitid AND dp.cipcode = d.cipcode AND dp.credlev = d.credlev 
                    AND d.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'DEBT_ALL_STGP_ANY_MDN') AND d.status = 'VALID'
                WHERE dp.cipcode = ? AND dp.credlev = ? AND d.value > 0
                ORDER BY ratio DESC
                LIMIT 100
            `;
            const [progValRows] = await pool.query(progValQuery, [cip, cred]);
            data = progValRows;
        }
        headers = ['Institution', 'Program', 'Median Earnings', 'Median Debt', 'Value Ratio'];
        break;

    case 'missingness-overview':
        filename = `data-quality-overview.csv`;
        const missQuery = `
            SELECT status, COUNT(*) as count
            FROM institution_metric_fact
            GROUP BY status
        `;
        const [missRows] = await pool.query(missQuery);
        data = missRows;
        headers = ['Status', 'Count'];
        break;

    default:
        return res.status(400).send('Invalid download type');
}

    // Generate CSV content
    const csvRows = [headers.join(',')];
    data.forEach(row => {
        const values = Object.values(row).map(val => {
            if (val === null || val === undefined) return '';
            const str = String(val);
            return str.includes(',') ? `"${str}"` : str;
        });
        csvRows.push(values.join(','));
    });

    const csv = csvRows.join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
}));

// Audit: Data missingness breakdown
app.get('/audit', asyncHandler(async (req, res) => {
    const instQuery = `
        SELECT m.metric_code, f.status, COUNT(*) as count
        FROM institution_metric_fact f
        JOIN metrics m ON f.metric_id = m.metric_id
        GROUP BY m.metric_code, f.status
    `;
    const progQuery = `
        SELECT m.metric_code, f.status, COUNT(*) as count
        FROM program_metric_fact f
        JOIN metrics m ON f.metric_id = m.metric_id
        GROUP BY m.metric_code, f.status
    `;

    const [instStats] = await pool.execute(instQuery);
    const [progStats] = await pool.execute(progQuery);

    res.render('audit', {
        title: 'Data Audit',
        stats: { inst: instStats, prog: progStats }
    });
}));

// Visuals Page
app.get('/visuals', asyncHandler(async (req, res) => {
    res.render('visuals', { title: 'Data Insights & Visuals' });
}));

// API for Visuals Data
app.get('/api/stats', asyncHandler(async (req, res) => {
    const stateQuery = `
        SELECT i.state, AVG(f.value) as avg_earnings
        FROM institutions i
        JOIN institution_metric_fact f ON i.unitid = f.unitid
        WHERE f.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'MD_EARN_WNE_P10')
        AND f.status = 'VALID'
        GROUP BY i.state
        ORDER BY avg_earnings DESC
        LIMIT 10
    `;

    const compQuery = `
        SELECT 
            FLOOR(value * 10) / 10 as bin,
            COUNT(*) as count
        FROM institution_metric_fact
        WHERE metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'C150_4')
        AND status = 'VALID'
        GROUP BY bin
        ORDER BY bin
    `;

    const scatterQuery = `
        SELECT 
            c.value as completion,
            e.value as earnings
        FROM institution_metric_fact c
        JOIN institution_metric_fact e ON c.unitid = e.unitid
        WHERE c.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'C150_4')
        AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'MD_EARN_WNE_P10')
        AND c.status = 'VALID' AND e.status = 'VALID'
        LIMIT 500
    `;

    const controlQuery = `
        SELECT 
            control,
            COUNT(*) as count
        FROM institutions
        GROUP BY control
    `;

    const credQuery = `
        SELECT 
            cl.creddesc,
            COUNT(*) as count
        FROM degree_programs dp
        JOIN cred_levels cl ON dp.credlev = cl.credlev
        GROUP BY cl.creddesc
        ORDER BY count DESC
    `;

    const [stateStats] = await pool.execute(stateQuery);
    const [compStats] = await pool.execute(compQuery);
    const [scatterData] = await pool.execute(scatterQuery);
    const [controlData] = await pool.execute(controlQuery);
    const [credData] = await pool.execute(credQuery);

    res.json({ stateStats, compStats, scatterData, controlData, credData });
}));

// Health check endpoint
app.get('/health', asyncHandler(async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ 
        status: 'ok', 
        database: 'connected',
        timestamp: new Date().toISOString()
    });
}));

// 404 handler
app.use((req, res) => {
    res.status(404).send('Page not found');
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    res.status(500).send(`Server Error: ${err.message}`);
});

// Start Server
app.listen(port, () => {
    console.log(`\nServer running at http://localhost:${port}`);
    console.log(`Dashboard: http://localhost:${port}/`);
    console.log(`Health check: http://localhost:${port}/health`);
    console.log(`\nFor Coursera Lab access:`);
    console.log(`Use: https://yusostadgfja.labs.coursera.org/proxy/8088/`);
    console.log(`\nCSV Paths configured:`);
    console.log(`   Institution: ${config.csv.institution}`);
    console.log(`   Field of Study: ${config.csv.fieldOfStudy}\n`);
});

// Graceful shutdown handlers
process.on('SIGTERM', async () => {
    console.log('SIGTERM received, closing server...');
    await pool.end();
    process.exit(0);
});

process.on('SIGINT', async () => {
    console.log('\nSIGINT received, closing server...');
    await pool.end();
    process.exit(0);
});