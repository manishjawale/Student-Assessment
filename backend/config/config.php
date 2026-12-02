<?php
// Copy to config.local.php to override without touching this file, or use environment variables.
$local = __DIR__ . '/config.local.php';
$cfg = [
    'db' => [
        'dsn'  => getenv('IAR_DB_DSN')  ?: 'mysql:host=127.0.0.1;port=3306;dbname=iar_system;charset=utf8mb4',
        'user' => getenv('IAR_DB_USER') ?: 'root',
        'pass' => getenv('IAR_DB_PASS') !== false ? getenv('IAR_DB_PASS') : '',
    ],
    // Front-end origin allowed for CORS during development (Vite dev server)
    'cors_origin' => getenv('IAR_CORS_ORIGIN') ?: 'http://localhost:5173',
    // DEMO ONLY: return the OTP in the API response so it can be shown on screen.
    // Set to false in production and configure SMS/e-mail delivery in src/Notifier.php.
    'otp_demo' => getenv('IAR_OTP_DEMO') !== false ? getenv('IAR_OTP_DEMO') === '1' : true,
    'timezone' => 'Asia/Kolkata',
    'log_dir'  => __DIR__ . '/../storage',
];
if (is_file($local)) { $cfg = array_replace_recursive($cfg, require $local); }
return $cfg;
