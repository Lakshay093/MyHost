/**
 * MyHost - Quick Database Setup Script
 * Run this ONCE after creating the database to verify tables exist.
 * Usage: node setup-db.js
 */

require('dotenv').config();
const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

async function setup() {
    console.log('🔧 MyHost Database Setup\n');

    const config = {
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        multipleStatements: false, // we run statements one-by-one below
    };

    let connection;
    try {
        connection = await mysql.createConnection(config);
        console.log('✅ Connected to MySQL');

        // Create DB and switch to it — use query() not execute() for DDL
        const dbName = process.env.DB_NAME || 'myhost_db';
        await connection.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        await connection.query(`USE \`${dbName}\``);
        console.log(`✅ Using database: ${dbName}`);

        // Run the schema file
        const sqlFile = path.join(__dirname, 'database.sql');
        if (!fs.existsSync(sqlFile)) {
            console.error('❌ database.sql not found!');
            return;
        }

        const sql = fs.readFileSync(sqlFile, 'utf8');

        // Split into individual statements, skip comments and blanks
        const statements = sql
            .split(';')
            .map(s => s.trim())
            .filter(s => s.length > 3 && !s.startsWith('--') && !s.startsWith('/*'));

        let success = 0, warnings = 0;
        for (const stmt of statements) {
            try {
                // Always use query() for DDL (CREATE, ALTER, DROP, INSERT, USE, SHOW, etc.)
                // execute() uses prepared statements — NOT supported for DDL in MySQL
                await connection.query(stmt);
                success++;
            } catch (err) {
                const msg = err.message;
                // Ignore harmless "already exists" / duplicate errors
                if (
                    msg.includes('already exists') ||
                    msg.includes('Duplicate entry') ||
                    msg.includes('Duplicate key name')
                ) {
                    success++; // still counts as success — idempotent
                } else {
                    console.warn(`⚠️  Warning: ${msg.substring(0, 100)}`);
                    warnings++;
                }
            }
        }

        console.log(`✅ Ran ${success} SQL statements (${warnings} non-fatal warnings)`);



        // Verify tables exist
        const [tables] = await connection.query('SHOW TABLES');
        console.log(`\n📋 Tables in ${dbName}:`);
        tables.forEach(t => console.log(`   ✔ ${Object.values(t)[0]}`));

        console.log('\n✅ Database setup complete!');
        console.log('🚀 Server is starting...\n');

    } catch (err) {
        console.error('❌ Setup failed:', err.message);
        console.error('\nPlease check your .env file:');
        console.error('  DB_HOST, DB_USER, DB_PASSWORD, DB_NAME\n');
        // Don't exit — let the bat continue so server still starts
    } finally {
        if (connection) await connection.end();
    }
}

setup();
