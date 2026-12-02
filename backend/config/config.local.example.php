<?php
// Copy this file to config.local.php and adjust. config.local.php is not tracked in version control.
return [
    'db' => [
        'dsn'  => 'mysql:host=127.0.0.1;port=3306;dbname=iar_system;charset=utf8mb4',
        'user' => 'iar_app',
        'pass' => 'change-me',
    ],
    'cors_origin' => 'http://localhost:5173', // Vite dev server; not needed when front end and API share a host
    'otp_demo'    => false,                   // production: never show or log the OTP
];
