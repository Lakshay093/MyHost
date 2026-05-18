-- MyHost Database Schema
-- Run: mysql -u root -p < database.sql

CREATE DATABASE IF NOT EXISTS myhost_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE myhost_db;

-- ──────────────────────────────────────────────────────────────
-- Users
-- ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    phone VARCHAR(20),
    status ENUM('active', 'inactive', 'suspended') DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_email (email),
    INDEX idx_status (status)
);

-- ──────────────────────────────────────────────────────────────
-- Contact Messages
-- ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS contact_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL,
    subject VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    status ENUM('new', 'read', 'replied') DEFAULT 'new',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_created_at (created_at),
    INDEX idx_status (status)
);

-- ──────────────────────────────────────────────────────────────
-- Domains
-- ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS domains (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT,
    domain_name VARCHAR(100) UNIQUE NOT NULL,
    extension VARCHAR(10) NOT NULL,
    price DECIMAL(10, 2) NOT NULL DEFAULT 9.99,
    status ENUM('available', 'registered', 'expired') DEFAULT 'available',
    registered_at TIMESTAMP NULL,
    expires_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_domain_name (domain_name),
    INDEX idx_user_id (user_id),
    INDEX idx_status (status)
);

-- ──────────────────────────────────────────────────────────────
-- Orders
-- ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS orders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    order_type ENUM('hosting', 'domain', 'both') DEFAULT 'hosting',
    plan_type VARCHAR(50) NOT NULL,
    amount DECIMAL(10, 2) NOT NULL,
    status ENUM('pending', 'completed', 'failed', 'refunded') DEFAULT 'pending',
    payment_method VARCHAR(50),
    payment_id VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    payment_date TIMESTAMP NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_user_id (user_id),
    INDEX idx_status (status),
    INDEX idx_created_at (created_at)
);

-- ──────────────────────────────────────────────────────────────
-- Hosting Accounts
-- ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hosting_accounts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    order_id INT NOT NULL,
    plan_type ENUM('premium', 'business', 'cloud_startup') NOT NULL,
    domain_name VARCHAR(100),
    server_info JSON,
    status ENUM('active', 'suspended', 'cancelled', 'expired') DEFAULT 'active',
    disk_space_gb INT DEFAULT 100,
    bandwidth_gb INT DEFAULT 1000,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    INDEX idx_user_id (user_id),
    INDEX idx_status (status),
    INDEX idx_expires_at (expires_at)
);

-- ──────────────────────────────────────────────────────────────
-- Newsletter Subscribers
-- ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(100) UNIQUE NOT NULL,
    subscribed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    status ENUM('active', 'unsubscribed') DEFAULT 'active',
    INDEX idx_email (email),
    INDEX idx_status (status)
);

-- ──────────────────────────────────────────────────────────────
-- Support Tickets
-- ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS support_tickets (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    subject VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    priority ENUM('low', 'medium', 'high', 'urgent') DEFAULT 'medium',
    status ENUM('open', 'in_progress', 'resolved', 'closed') DEFAULT 'open',
    assigned_to INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_user_id (user_id),
    INDEX idx_status (status),
    INDEX idx_priority (priority)
);

-- ──────────────────────────────────────────────────────────────
-- Payments
-- ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    order_id INT NOT NULL,
    amount DECIMAL(10, 2) NOT NULL,
    payment_method VARCHAR(50) NOT NULL,
    transaction_id VARCHAR(100),
    status ENUM('pending', 'completed', 'failed', 'refunded') DEFAULT 'pending',
    payment_data JSON,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    INDEX idx_user_id (user_id),
    INDEX idx_order_id (order_id),
    INDEX idx_status (status)
);

-- ──────────────────────────────────────────────────────────────
-- Admin Users
-- ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS admin_users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    role ENUM('super_admin', 'admin', 'support') DEFAULT 'support',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMP NULL,
    status ENUM('active', 'inactive') DEFAULT 'active',
    INDEX idx_username (username),
    INDEX idx_role (role)
);

-- ──────────────────────────────────────────────────────────────
-- Sample Data (password for all: "password123" — bcrypt hash)
-- ──────────────────────────────────────────────────────────────
INSERT IGNORE INTO users (full_name, email, password, phone) VALUES
('Lakshay Kumar', 'lakshay@myhost.com', '$2a$12$N3Z1jH.VTmA6.0EjxWlYl.1L7k5.8QCT7gLw3GZfuUhzs9wJKqO3q', '+91 7018321518'),
('Test User', 'test@example.com', '$2a$12$N3Z1jH.VTmA6.0EjxWlYl.1L7k5.8QCT7gLw3GZfuUhzs9wJKqO3q', '+91 9876543210');

-- Sample available domains (not registered)
INSERT IGNORE INTO domains (domain_name, extension, price, status) VALUES
('example.com', '.com', 9.99, 'available'),
('mysite.net', '.net', 8.99, 'available'),
('business.org', '.org', 7.99, 'available'),
('webapp.in', '.in', 5.99, 'available');

-- Admin user (password: admin123)
INSERT IGNORE INTO admin_users (username, email, password, role) VALUES
('admin', 'admin@myhost.com', '$2a$12$N3Z1jH.VTmA6.0EjxWlYl.1L7k5.8QCT7gLw3GZfuUhzs9wJKqO3q', 'super_admin');

-- Additional composite indexes for performance
CREATE INDEX IF NOT EXISTS idx_orders_created_payment ON orders(created_at, payment_date);
CREATE INDEX IF NOT EXISTS idx_hosting_accounts_plan_status ON hosting_accounts(plan_type, status);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
