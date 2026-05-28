<?php
declare(strict_types=1);

// Load .env file if it exists
$envFile = dirname(__DIR__) . '/.env';
if (file_exists($envFile)) {
    foreach (file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        if (str_starts_with(trim($line), '#')) continue;
        [$k, $v] = array_map('trim', explode('=', $line, 2) + ['', '']);
        // Do not override variables already set in the environment (e.g. Docker Compose).
        if ($k && getenv($k) === false) {
            putenv("$k=$v");
        }
    }
}

function env(string $key, string $default = ''): string {
    $v = getenv($key);
    return $v !== false ? $v : $default;
}

return [
    'token_lifetime' => 86400 * 7,   // 7 days
    'db_host'     => env('DB_HOST',     'localhost'),
    'db_port'     => env('DB_PORT',     '5432'),
    'db_user'     => env('DB_USER',     'postgres'),
    'db_password' => env('DB_PASSWORD', 'postgres'),
    'auth_db'     => env('AUTH_DB',     'twakas_auth'),
    'branches'    => [
        'kabucho_gee'     => env('BRANCH_DB_KABUCHO_GEE',     'twakas_kabucho_gee'),
        't_wakas'         => env('BRANCH_DB_T_WAKAS',         'twakas_t_wakas'),
        't_two'           => env('BRANCH_DB_T_TWO',           'twakas_t_two'),
        // Inactive in branches table — hidden from UI until re-enabled
        'hardwood_junior' => env('BRANCH_DB_HARDWOOD_JUNIOR', 'twakas_hardwood_junior'),
    ],
];
