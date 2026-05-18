const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');
const bodyParser = require('body-parser');
const nodemailer = require('nodemailer');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Security Middleware ──────────────────────────────────────────────────────
app.use(helmet({
    contentSecurityPolicy: false, // disabled so CDN scripts load fine
}));

const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000').split(',');
app.use(cors({
    origin: function (origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true,
}));

// Rate limiting
const generalLimiter = rateLimit({
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW || '15') * 60 * 1000,
    max: parseInt(process.env.RATE_LIMIT_MAX || '100'),
    message: { error: 'Too many requests, please try again later.' },
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: 'Too many login attempts, please try again after 15 minutes.' },
});

app.use('/api/', generalLimiter);
app.use('/api/login', authLimiter);
app.use('/api/register', authLimiter);

// ─── Body Parsing ─────────────────────────────────────────────────────────────
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(cookieParser());



// ─── Static Files ─────────────────────────────────────────────────────────────
// Serve the Public folder (capital P — project uses capital P)
app.use(express.static(path.join(__dirname, 'Public')));

// ─── Database Connection Pool ─────────────────────────────────────────────────
const dbConfig = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'myhost_db',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    charset: 'utf8mb4',
};

let pool;
try {
    pool = mysql.createPool(dbConfig);
    console.log('✅ Database pool created');
} catch (err) {
    console.error('❌ Failed to create DB pool:', err.message);
}

// ─── Email Configuration ──────────────────────────────────────────────────────
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
});

// ─── JWT Helpers ──────────────────────────────────────────────────────────────
const JWT_SECRET = process.env.JWT_SECRET || 'myhost_secret_key_change_in_production';

function generateToken(payload) {
    return jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' });
}

const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Access token required' });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ error: 'Invalid or expired token' });
        }
        req.user = user;
        next();
    });
};

// ─── Helper ───────────────────────────────────────────────────────────────────
function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// ─── Auth Routes ──────────────────────────────────────────────────────────────

// POST /api/register
app.post('/api/register', async (req, res) => {
    try {
        const { fullName, email, password, phone } = req.body;

        if (!fullName || !email || !password) {
            return res.status(400).json({ error: 'Full name, email, and password are required' });
        }

        if (!isValidEmail(email)) {
            return res.status(400).json({ error: 'Invalid email address' });
        }

        if (password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters' });
        }

        const [existing] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
        if (existing.length > 0) {
            return res.status(409).json({ error: 'An account with this email already exists' });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const [result] = await pool.execute(
            'INSERT INTO users (full_name, email, password, phone, created_at) VALUES (?, ?, ?, ?, NOW())',
            [fullName.trim(), email.toLowerCase(), hashedPassword, phone || null]
        );

        const token = generateToken({ userId: result.insertId, email: email.toLowerCase() });

        // Welcome email (non-blocking)
        transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: email,
            subject: 'Welcome to MyHost!',
            html: `
                <h2>Welcome to MyHost, ${fullName}!</h2>
                <p>Your account has been created successfully.</p>
                <p>You can now log in and manage your hosting services.</p>
                <br>
                <p>Best regards,<br>The MyHost Team</p>
            `,
        }).catch(err => console.warn('Welcome email failed:', err.message));

        res.status(201).json({
            success: true,
            message: 'Account created successfully',
            token,
            user: { id: result.insertId, fullName: fullName.trim(), email: email.toLowerCase() },
        });

    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
});

// POST /api/login
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }

        const [users] = await pool.execute(
            'SELECT id, full_name, email, password, status FROM users WHERE email = ?',
            [email.toLowerCase()]
        );

        if (users.length === 0) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const user = users[0];

        if (user.status !== 'active') {
            return res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
        }

        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const token = generateToken({ userId: user.id, email: user.email });

        res.json({
            success: true,
            message: 'Login successful',
            token,
            user: { id: user.id, fullName: user.full_name, email: user.email },
        });

    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed. Please try again.' });
    }
});

// POST /api/logout (just client-side token removal, but endpoint for completeness)
app.post('/api/logout', authenticateToken, (req, res) => {
    res.json({ success: true, message: 'Logged out successfully' });
});

// ─── Dashboard ────────────────────────────────────────────────────────────────

// GET /api/dashboard
app.get('/api/dashboard', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.userId;

        const [[user]] = await pool.execute(
            'SELECT id, full_name, email, phone, created_at, status FROM users WHERE id = ?',
            [userId]
        );

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const [hostingAccounts] = await pool.execute(
            'SELECT * FROM hosting_accounts WHERE user_id = ? ORDER BY created_at DESC',
            [userId]
        );

        const [orders] = await pool.execute(
            'SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
            [userId]
        );

        const [domains] = await pool.execute(
            'SELECT * FROM domains WHERE user_id = ? ORDER BY created_at DESC',
            [userId]
        );

        const [tickets] = await pool.execute(
            'SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 10',
            [userId]
        );

        res.json({
            success: true,
            data: {
                user: {
                    id: user.id,
                    fullName: user.full_name,
                    email: user.email,
                    phone: user.phone,
                    createdAt: user.created_at,
                    status: user.status,
                },
                hostingAccounts,
                orders,
                domains,
                tickets,
            },
        });

    } catch (error) {
        console.error('Dashboard error:', error);
        res.status(500).json({ error: 'Failed to load dashboard data' });
    }
});

// ─── Profile ──────────────────────────────────────────────────────────────────

// PUT /api/profile
app.put('/api/profile', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.userId;
        const { fullName, phone } = req.body;

        if (!fullName || fullName.trim().length < 2) {
            return res.status(400).json({ error: 'Full name must be at least 2 characters' });
        }

        await pool.execute(
            'UPDATE users SET full_name = ?, phone = ?, updated_at = NOW() WHERE id = ?',
            [fullName.trim(), phone || null, userId]
        );

        res.json({ success: true, message: 'Profile updated successfully' });

    } catch (error) {
        console.error('Profile update error:', error);
        res.status(500).json({ error: 'Failed to update profile' });
    }
});

// PUT /api/profile/password
app.put('/api/profile/password', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.userId;
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({ error: 'Current password and new password are required' });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({ error: 'New password must be at least 6 characters' });
        }

        const [[user]] = await pool.execute('SELECT password FROM users WHERE id = ?', [userId]);

        const validPassword = await bcrypt.compare(currentPassword, user.password);
        if (!validPassword) {
            return res.status(401).json({ error: 'Current password is incorrect' });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 12);
        await pool.execute('UPDATE users SET password = ?, updated_at = NOW() WHERE id = ?', [hashedPassword, userId]);

        res.json({ success: true, message: 'Password changed successfully' });

    } catch (error) {
        console.error('Password change error:', error);
        res.status(500).json({ error: 'Failed to change password' });
    }
});

// ─── Contact Form ─────────────────────────────────────────────────────────────

// POST /api/contact
app.post('/api/contact', async (req, res) => {
    try {
        const { name, email, subject, message } = req.body;

        if (!name || !email || !subject || !message) {
            return res.status(400).json({ error: 'All fields are required' });
        }

        if (!isValidEmail(email)) {
            return res.status(400).json({ error: 'Invalid email address' });
        }

        await pool.execute(
            'INSERT INTO contact_messages (name, email, subject, message, created_at) VALUES (?, ?, ?, ?, NOW())',
            [name.trim(), email.toLowerCase(), subject.trim(), message.trim()]
        );

        // Notify admin
        transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: process.env.EMAIL_USER || 'lakshaydiman21518@gmail.com',
            subject: `[MyHost] New Contact: ${subject}`,
            html: `
                <h3>New Contact Form Submission</h3>
                <p><strong>Name:</strong> ${name}</p>
                <p><strong>Email:</strong> ${email}</p>
                <p><strong>Subject:</strong> ${subject}</p>
                <p><strong>Message:</strong></p>
                <p>${message.replace(/\n/g, '<br>')}</p>
            `,
        }).catch(err => console.warn('Contact notification email failed:', err.message));

        // Auto-reply to sender
        transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: email,
            subject: 'We received your message - MyHost Support',
            html: `
                <p>Hi ${name},</p>
                <p>Thank you for contacting MyHost. We've received your message and will get back to you within 2-4 hours.</p>
                <p><strong>Your message:</strong></p>
                <blockquote>${message}</blockquote>
                <br>
                <p>Best regards,<br>MyHost Support Team</p>
            `,
        }).catch(err => console.warn('Auto-reply email failed:', err.message));

        res.json({ success: true, message: 'Message sent successfully! We will respond within 2-4 hours.' });

    } catch (error) {
        console.error('Contact form error:', error);
        res.status(500).json({ error: 'Failed to send message. Please try again.' });
    }
});

// ─── Domain Management ────────────────────────────────────────────────────────

// POST /api/domain/search
app.post('/api/domain/search', async (req, res) => {
    try {
        const { domainName } = req.body;

        if (!domainName || domainName.trim().length < 2) {
            return res.status(400).json({ error: 'Please enter a valid domain name' });
        }

        const cleanName = domainName.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');

        if (!cleanName) {
            return res.status(400).json({ error: 'Domain name can only contain letters, numbers, and hyphens' });
        }

        const extensions = [
            { ext: '.com', price: 9.99 },
            { ext: '.net', price: 8.99 },
            { ext: '.org', price: 7.99 },
            { ext: '.in', price: 5.99 },
            { ext: '.us', price: 6.99 },
            { ext: '.co.uk', price: 11.99 },
        ];

        const results = [];

        for (const { ext, price } of extensions) {
            const fullDomain = cleanName + ext;
            const [existing] = await pool.execute(
                "SELECT id FROM domains WHERE domain_name = ? AND status = 'registered'",
                [fullDomain]
            );

            results.push({
                domain: fullDomain,
                available: existing.length === 0,
                price,
            });
        }

        res.json({ success: true, results });

    } catch (error) {
        console.error('Domain search error:', error);
        res.status(500).json({ error: 'Domain search failed. Please try again.' });
    }
});

// POST /api/domain/register — register a domain (authenticated)
app.post('/api/domain/register', authenticateToken, async (req, res) => {
    try {
        const { domainName, price } = req.body;
        const userId = req.user.userId;

        if (!domainName) {
            return res.status(400).json({ error: 'Domain name is required' });
        }

        // Check availability
        const [existing] = await pool.execute(
            "SELECT id FROM domains WHERE domain_name = ? AND status = 'registered'",
            [domainName]
        );

        if (existing.length > 0) {
            return res.status(409).json({ error: 'This domain is already registered' });
        }

        const ext = '.' + domainName.split('.').slice(1).join('.');

        // Create order first
        const [orderResult] = await pool.execute(
            "INSERT INTO orders (user_id, order_type, plan_type, amount, status, created_at) VALUES (?, 'domain', ?, ?, 'completed', NOW())",
            [userId, domainName, price || 9.99]
        );

        // Register domain
        await pool.execute(
            "INSERT INTO domains (user_id, domain_name, extension, price, status, registered_at, expires_at, created_at) VALUES (?, ?, ?, ?, 'registered', NOW(), DATE_ADD(NOW(), INTERVAL 1 YEAR), NOW())",
            [userId, domainName, ext, price || 9.99]
        );

        res.json({
            success: true,
            message: `Domain ${domainName} registered successfully!`,
            orderId: orderResult.insertId,
        });

    } catch (error) {
        console.error('Domain registration error:', error);
        res.status(500).json({ error: 'Domain registration failed. Please try again.' });
    }
});

// ─── Hosting Purchases ────────────────────────────────────────────────────────

// POST /api/purchase
app.post('/api/purchase', authenticateToken, async (req, res) => {
    try {
        const { plan, amount } = req.body;
        const userId = req.user.userId;

        if (!plan || !amount) {
            return res.status(400).json({ error: 'Plan and amount are required' });
        }

        const validPlans = ['premium', 'business', 'cloud_startup'];
        if (!validPlans.includes(plan.toLowerCase())) {
            return res.status(400).json({ error: 'Invalid hosting plan selected' });
        }

        // Create order
        const [orderResult] = await pool.execute(
            "INSERT INTO orders (user_id, order_type, plan_type, amount, status, created_at, payment_date) VALUES (?, 'hosting', ?, ?, 'completed', NOW(), NOW())",
            [userId, plan.toLowerCase(), parseFloat(amount)]
        );

        // Create hosting account (expires in 1 month by default)
        const diskSpace = plan === 'cloud_startup' ? 700 : plan === 'business' ? 300 : 100;
        const bandwidth = plan === 'premium' ? 1000 : 2000;

        await pool.execute(
            "INSERT INTO hosting_accounts (user_id, order_id, plan_type, disk_space_gb, bandwidth_gb, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, 'active', NOW(), DATE_ADD(NOW(), INTERVAL 1 MONTH))",
            [userId, orderResult.insertId, plan.toLowerCase(), diskSpace, bandwidth]
        );

        // Order confirmation email
        transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: req.user.email,
            subject: `Order Confirmed - ${plan} Hosting Plan`,
            html: `
                <h2>Order Confirmation</h2>
                <p>Your <strong>${plan}</strong> hosting plan has been activated!</p>
                <p><strong>Order ID:</strong> #${orderResult.insertId}</p>
                <p><strong>Amount:</strong> $${amount}</p>
                <p><strong>Status:</strong> Active</p>
                <p>Log in to your dashboard to manage your hosting account.</p>
                <br>
                <p>Thank you for choosing MyHost!</p>
            `,
        }).catch(err => console.warn('Order confirmation email failed:', err.message));

        res.json({
            success: true,
            message: 'Hosting plan purchased and activated successfully!',
            orderId: orderResult.insertId,
        });

    } catch (error) {
        console.error('Purchase error:', error);
        res.status(500).json({ error: 'Purchase failed. Please try again.' });
    }
});

// ─── Newsletter ───────────────────────────────────────────────────────────────

// POST /api/newsletter
app.post('/api/newsletter', async (req, res) => {
    try {
        const { email } = req.body;

        if (!email || !isValidEmail(email)) {
            return res.status(400).json({ error: 'Please provide a valid email address' });
        }

        const [existing] = await pool.execute(
            'SELECT id FROM newsletter_subscribers WHERE email = ?',
            [email.toLowerCase()]
        );

        if (existing.length > 0) {
            return res.status(409).json({ error: 'This email is already subscribed to our newsletter' });
        }

        await pool.execute(
            "INSERT INTO newsletter_subscribers (email, subscribed_at, status) VALUES (?, NOW(), 'active')",
            [email.toLowerCase()]
        );

        res.json({ success: true, message: 'Successfully subscribed to our newsletter!' });

    } catch (error) {
        console.error('Newsletter error:', error);
        res.status(500).json({ error: 'Subscription failed. Please try again.' });
    }
});

// ─── Support Tickets ──────────────────────────────────────────────────────────

// POST /api/tickets
app.post('/api/tickets', authenticateToken, async (req, res) => {
    try {
        const { subject, message, priority } = req.body;
        const userId = req.user.userId;

        if (!subject || !message) {
            return res.status(400).json({ error: 'Subject and message are required' });
        }

        const validPriorities = ['low', 'medium', 'high', 'urgent'];
        const ticketPriority = validPriorities.includes(priority) ? priority : 'medium';

        const [result] = await pool.execute(
            "INSERT INTO support_tickets (user_id, subject, message, priority, status, created_at) VALUES (?, ?, ?, ?, 'open', NOW())",
            [userId, subject.trim(), message.trim(), ticketPriority]
        );

        // Notify admin
        transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: process.env.EMAIL_USER || 'lakshaydiman21518@gmail.com',
            subject: `[Support Ticket #${result.insertId}] ${subject}`,
            html: `
                <h3>New Support Ticket #${result.insertId}</h3>
                <p><strong>User ID:</strong> ${userId}</p>
                <p><strong>Subject:</strong> ${subject}</p>
                <p><strong>Priority:</strong> ${ticketPriority}</p>
                <p><strong>Message:</strong></p>
                <p>${message.replace(/\n/g, '<br>')}</p>
            `,
        }).catch(err => console.warn('Ticket notification email failed:', err.message));

        res.status(201).json({
            success: true,
            message: 'Support ticket submitted successfully! We will respond shortly.',
            ticketId: result.insertId,
        });

    } catch (error) {
        console.error('Support ticket error:', error);
        res.status(500).json({ error: 'Failed to submit support ticket. Please try again.' });
    }
});

// GET /api/tickets — get user's tickets
app.get('/api/tickets', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.userId;

        const [tickets] = await pool.execute(
            'SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC',
            [userId]
        );

        res.json({ success: true, tickets });

    } catch (error) {
        console.error('Get tickets error:', error);
        res.status(500).json({ error: 'Failed to load support tickets.' });
    }
});

// ─── Admin Stats ──────────────────────────────────────────────────────────────

// GET /api/admin/stats (authenticated — add role check in production)
app.get('/api/admin/stats', authenticateToken, async (req, res) => {
    try {
        const [[{ count: totalUsers }]] = await pool.execute('SELECT COUNT(*) as count FROM users');
        const [[{ count: totalOrders }]] = await pool.execute('SELECT COUNT(*) as count FROM orders');
        const [[{ count: activeHosting }]] = await pool.execute("SELECT COUNT(*) as count FROM hosting_accounts WHERE status = 'active'");
        const [[{ total: totalRevenue }]] = await pool.execute("SELECT COALESCE(SUM(amount), 0) as total FROM orders WHERE status = 'completed'");
        const [[{ count: openTickets }]] = await pool.execute("SELECT COUNT(*) as count FROM support_tickets WHERE status = 'open'");

        res.json({
            success: true,
            stats: {
                totalUsers,
                totalOrders,
                activeHosting,
                totalRevenue: parseFloat(totalRevenue),
                openTickets,
            },
        });

    } catch (error) {
        console.error('Admin stats error:', error);
        res.status(500).json({ error: 'Failed to load statistics.' });
    }
});

// ─── Health Check ─────────────────────────────────────────────────────────────
app.get('/api/health', async (req, res) => {
    try {
        await pool.execute('SELECT 1');
        res.json({ status: 'ok', database: 'connected', timestamp: new Date().toISOString() });
    } catch (error) {
        res.status(503).json({ status: 'error', database: 'disconnected', error: error.message });
    }
});



// ─── HTML Page Routes ─────────────────────────────────────────────────────────
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'Public', 'index.html'));
});

app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, 'Public', 'dashboard.html'));
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, 'Public', 'Login page', 'login.html'));
});

app.get('/payment', (req, res) => {
    res.sendFile(path.join(__dirname, 'Public', 'Paymentgateway.html'));
});

const pageRoutes = ['about', 'contact', 'domain', 'hosting', 'team', 'testimonial', 'comparison'];
pageRoutes.forEach(page => {
    app.get(`/${page}`, (req, res) => {
        res.sendFile(path.join(__dirname, 'Public', `${page}.html`));
    });
});

// ─── 404 & Error Handling ─────────────────────────────────────────────────────
app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found' });
    }
    // For non-API routes, serve index.html (SPA fallback)
    res.status(404).sendFile(path.join(__dirname, 'Public', 'index.html'));
});

app.use((err, req, res, next) => {
    console.error('Unhandled error:', err.stack);
    res.status(500).json({ error: 'Internal server error' });
});

// ─── Start Server ─────────────────────────────────────────────────────────────
app.listen(PORT, () => {
    console.log(`\n🚀 MyHost server running on http://localhost:${PORT}`);
    console.log(`📦 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`🗄️  Database: ${process.env.DB_NAME || 'myhost_db'} @ ${process.env.DB_HOST || 'localhost'}\n`);
});

module.exports = app;