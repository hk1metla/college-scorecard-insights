-- Database Initialization Script (Stage 1 Aligned)
-- [ORIGINAL CODE] 3NF Schema Design and Normalization Logic
CREATE DATABASE IF NOT EXISTS college_scorecard;
USE college_scorecard;

-- ===========================================
-- CLEANUP (Sequential Drop)
-- ===========================================
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS program_metric_fact;
DROP TABLE IF EXISTS institution_metric_fact;
DROP TABLE IF EXISTS degree_programs;
DROP TABLE IF EXISTS cred_levels;
DROP TABLE IF EXISTS cip_codes;
DROP TABLE IF EXISTS institutions;
DROP TABLE IF EXISTS metrics;
SET FOREIGN_KEY_CHECKS = 1;

-- ===========================================
-- DIMENSION TABLES
-- ===========================================

-- 1. Institutions Table
CREATE TABLE institutions (
    unitid INT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    city VARCHAR(100),
    state VARCHAR(50),
    control INT, -- 1=Public, 2=Pr NP, 3=Pr FP
    INDEX (state),
    INDEX (control)
);

-- 2. CIP Codes dimension
CREATE TABLE cip_codes (
    cipcode INT PRIMARY KEY,
    cipdesc VARCHAR(255)
);

-- 3. Credential Levels dimension
CREATE TABLE cred_levels (
    credlev INT PRIMARY KEY,
    creddesc VARCHAR(255)
);

-- 4. Degree Programs dimension (The Grain)
CREATE TABLE degree_programs (
    unitid INT,
    cipcode INT,
    credlev INT,
    PRIMARY KEY (unitid, cipcode, credlev),
    FOREIGN KEY (unitid) REFERENCES institutions(unitid),
    FOREIGN KEY (cipcode) REFERENCES cip_codes(cipcode),
    FOREIGN KEY (credlev) REFERENCES cred_levels(credlev),
    INDEX (unitid),
    INDEX (cipcode, credlev)
);

-- 5. Metrics Definition Table
CREATE TABLE metrics (
    metric_id INT AUTO_INCREMENT PRIMARY KEY,
    metric_code VARCHAR(100) NOT NULL UNIQUE,
    grain ENUM('institution', 'program') NOT NULL
);

-- ===========================================
-- FACT TABLES
-- ===========================================

-- 6. Institution Metric Fact Table
CREATE TABLE institution_metric_fact (
    unitid INT,
    metric_id INT,
    value DOUBLE,
    status ENUM('VALID', 'NA', 'PS', 'INVALID'), -- 'VALID', 'NA', 'PS', etc.
    PRIMARY KEY (unitid, metric_id),
    FOREIGN KEY (unitid) REFERENCES institutions(unitid),
    FOREIGN KEY (metric_id) REFERENCES metrics(metric_id),
    INDEX (metric_id, status)
);

-- 7. Program Metric Fact Table
CREATE TABLE program_metric_fact (
    unitid INT,
    cipcode INT,
    credlev INT,
    metric_id INT,
    value DOUBLE,
    status ENUM('VALID', 'NA', 'PS', 'INVALID'),
    PRIMARY KEY (unitid, cipcode, credlev, metric_id),
    FOREIGN KEY (unitid, cipcode, credlev) REFERENCES degree_programs(unitid, cipcode, credlev),
    FOREIGN KEY (metric_id) REFERENCES metrics(metric_id),
    INDEX (metric_id, status, cipcode, credlev)
);

-- ===========================================
-- Updates for Stage 1 Alignment
-- ===========================================

-- Ensure status adheres to VALID, NA, PS, INVALID
ALTER TABLE institution_metric_fact
MODIFY status ENUM('VALID', 'NA', 'PS', 'INVALID');

ALTER TABLE program_metric_fact
MODIFY status ENUM('VALID', 'NA', 'PS', 'INVALID');

-- Placeholder for derived metrics
-- Example: Earnings to Debt Ratio
CREATE OR REPLACE VIEW rq1_base_view AS
SELECT 
    i.unitid,
    i.name,
    i.state,
    c.value AS completion_value,
    c.status AS completion_status,
    e.value AS earnings_value,
    e.status AS earnings_status
FROM institutions i
LEFT JOIN institution_metric_fact c ON i.unitid = c.unitid 
    AND c.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'C150_4')
LEFT JOIN institution_metric_fact e ON i.unitid = e.unitid 
    AND e.metric_id = (SELECT metric_id FROM metrics WHERE metric_code = 'MD_EARN_WNE_P10');

-- Additional views for RQ2, RQ3, RQ4 can be added similarly.
