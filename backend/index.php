<?php
declare(strict_types=1);

ini_set('display_errors', '0');
error_reporting(E_ALL);

// ── Bootstrap ────────────────────────────────────────────────────────────────
$config = require __DIR__ . '/config/config.php';

require_once __DIR__ . '/lib/Db.php';
require_once __DIR__ . '/lib/Response.php';
require_once __DIR__ . '/lib/Auth.php';
require_once __DIR__ . '/lib/PaymentHelper.php';
require_once __DIR__ . '/lib/CreditHelper.php';

Db::init($config);
Auth::init($config);

// ── CORS ─────────────────────────────────────────────────────────────────────
$allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:3000',
];
$extra = getenv('CORS_ORIGINS');
if ($extra !== false && trim($extra) !== '') {
    foreach (explode(',', $extra) as $o) {
        $t = trim($o);
        if ($t !== '') {
            $allowedOrigins[] = $t;
        }
    }
}

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$corsOrigin = $allowedOrigins[0];

if ($origin !== '') {
    if (in_array($origin, $allowedOrigins, true)) {
        $corsOrigin = $origin;
    } else {
        // Same-origin requests via reverse proxy (UI + /api on one host)
        $host      = $_SERVER['HTTP_HOST'] ?? '';
        $hostClean = preg_replace('/:\d+$/', '', $host);
        $originHost = parse_url($origin, PHP_URL_HOST);
        if ($hostClean !== '' && $originHost !== false && $originHost !== null
            && strcasecmp((string) $originHost, $hostClean) === 0) {
            $corsOrigin = $origin;
        }
    }
}

header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, PATCH, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Branch-ID');
if ($origin !== '') {
    header("Access-Control-Allow-Origin: $corsOrigin");
    header('Access-Control-Allow-Credentials: true');
}
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// ── Request Parsing ───────────────────────────────────────────────────────────
$method  = $_SERVER['REQUEST_METHOD'];
$rawUri  = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?? '/';
// Strip /api prefix when deployed under a sub-path
$uri     = '/' . ltrim(preg_replace('#^/api#', '', $rawUri), '/');
$uri     = rtrim($uri, '/') ?: '/';
$body    = (array) (json_decode(file_get_contents('php://input'), true) ?? []);

// ── Router ────────────────────────────────────────────────────────────────────
$routes = [];

function route(string $method, string $path, callable $handler): void
{
    global $routes;
    $routes[] = compact('method', 'path', 'handler');
}

function matchRoute(string $pattern, string $uri, array &$params): bool
{
    $regex = '#^' . preg_replace('/\{(\w+)\}/', '(?P<$1>[^/]+)', $pattern) . '$#';
    if (preg_match($regex, $uri, $m)) {
        foreach ($m as $k => $v) {
            if (is_string($k)) $params[$k] = $v;
        }
        return true;
    }
    return false;
}

// ── Load Routes ───────────────────────────────────────────────────────────────
require __DIR__ . '/routes/config.php';
require __DIR__ . '/routes/auth.php';
require __DIR__ . '/routes/branches.php';
require __DIR__ . '/routes/products.php';
require __DIR__ . '/routes/sales.php';
require __DIR__ . '/routes/inventory.php';
require __DIR__ . '/routes/pos.php';
require __DIR__ . '/routes/purchases.php';
require __DIR__ . '/routes/expenses.php';
require __DIR__ . '/routes/reports.php';
require __DIR__ . '/routes/admin.php';
require __DIR__ . '/routes/branch_users.php';
require __DIR__ . '/routes/backoffice.php';
require __DIR__ . '/routes/payments_gateway.php';

// ── Dispatch ──────────────────────────────────────────────────────────────────
$params  = [];
$matched = false;

foreach ($routes as $r) {
    if ($r['method'] === $method && matchRoute($r['path'], $uri, $params)) {
        $matched = true;
        try {
            ($r['handler'])($params, $body);
        } catch (Throwable $e) {
            $code = (int) $e->getCode();
            Response::error($e->getMessage(), $code >= 400 && $code < 600 ? $code : 500);
        }
        break;
    }
}

if (!$matched) {
    Response::error("Route not found: $method $uri", 404);
}
