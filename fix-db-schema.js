require('dotenv').config();
const mysql = require('mysql2/promise');

async function run() {
    console.log('🔧 Running Robust Database Schema Fix...\n');

    const config = {
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'myhost_db',
    };

    let connection;
    try {
        connection = await mysql.createConnection(config);
        console.log('✅ Connected to MySQL database:', config.database);

        // 1. Check if 'oauth_provider' column exists
        const [columns] = await connection.query(
            `SHOW COLUMNS FROM users LIKE 'oauth_provider'`
        );

        if (columns.length === 0) {
            console.log('➕ Adding oauth_provider column...');
            await connection.query(
                `ALTER TABLE users ADD COLUMN oauth_provider ENUM('google', 'facebook', 'github') NULL`
            );
            console.log('✅ Added oauth_provider column successfully.');
        } else {
            console.log('ℹ️ oauth_provider column already exists.');
        }

        // 2. Check if 'oauth_provider_id' column exists
        const [columnsId] = await connection.query(
            `SHOW COLUMNS FROM users LIKE 'oauth_provider_id'`
        );

        if (columnsId.length === 0) {
            console.log('➕ Adding oauth_provider_id column...');
            await connection.query(
                `ALTER TABLE users ADD COLUMN oauth_provider_id VARCHAR(255) NULL`
            );
            console.log('✅ Added oauth_provider_id column successfully.');
        } else {
            console.log('ℹ️ oauth_provider_id column already exists.');
        }

        // 3. Make 'password' column nullable so OAuth users can register/login without a password
        console.log('🔧 Modifying password column to be NULLable...');
        await connection.query(
            `ALTER TABLE users MODIFY COLUMN password VARCHAR(255) NULL`
        );
        console.log('✅ Modified password column successfully.');

        // 4. Ensure email is UNIQUE
        try {
            console.log('🔧 Ensuring email column has unique constraint...');
            await connection.query(
                `ALTER TABLE users MODIFY COLUMN email VARCHAR(100) UNIQUE`
            );
            console.log('✅ Ensured unique email successfully.');
        } catch (e) {
            console.log('ℹ️ Email unique constraint already exists or could not be altered directly (probably already unique).');
        }

        // 5. Add index for OAuth fields
        try {
            console.log('➕ Adding index for oauth fields...');
            await connection.query(
                `ALTER TABLE users ADD INDEX idx_oauth (oauth_provider, oauth_provider_id)`
            );
            console.log('✅ Added index successfully.');
        } catch (e) {
            console.log('ℹ️ Index idx_oauth might already exist, skipping: ' + e.message);
        }

        console.log('\n🎉 Database Schema Fix Completed Successfully!');
    } catch (err) {
        console.error('❌ Error fixing schema:', err);
    } finally {
        if (connection) {
            await connection.end();
        }
    }
}

run();
