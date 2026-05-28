<?php
declare(strict_types=1);

/**
 * Seed: creates the super-admin user and all 4 branch databases.
 * Run from the backend/ directory:
 *   php seed/seed.php
 */

chdir(dirname(__DIR__));
$config = require __DIR__ . '/../config/config.php';

require_once __DIR__ . '/../lib/Db.php';
require_once __DIR__ . '/../lib/Response.php';
require_once __DIR__ . '/../lib/Auth.php';

Db::init($config);
Auth::init($config);

// ── Helper ────────────────────────────────────────────────────────────────────
function say(string $msg): void { echo $msg . PHP_EOL; }

function runSql(PDO $pdo, string $file): void {
    say("  Running $file...");
    $sql = file_get_contents($file);
    $pdo->exec($sql);
}

// ── 1. Run auth DB migration ──────────────────────────────────────────────────
say('=== Migrating auth DB ===');
runSql(Db::auth(), __DIR__ . '/../migrations/001_auth_db.sql');
say('Auth DB migrated.');

// ── 2. Run branch DB migrations ───────────────────────────────────────────────
say('=== Migrating branch DBs ===');
foreach (Db::branchKeys() as $branchKey) {
    say("  Branch: $branchKey");
    runSql(Db::branch($branchKey), __DIR__ . '/../migrations/002_branch_db.sql');
}
say('Branch DBs migrated.');

// ── 3. Create default admin user ─────────────────────────────────────────────
say('=== Creating admin user ===');
$pdo = Db::auth();

$username = 'admin';
$password = 'admin123';

$chk = $pdo->prepare("SELECT id FROM users WHERE username = :u");
$chk->execute(['u' => $username]);
$existing = $chk->fetch();

if ($existing) {
    say("  Admin user already exists (id={$existing['id']})");
} else {
    $roleRow = $pdo->prepare("SELECT id FROM roles WHERE name = 'admin'");
    $roleRow->execute();
    $roleId  = $roleRow->fetchColumn();

    $ins = $pdo->prepare(
        "INSERT INTO users (username, full_name, password_hash, role_id)
         VALUES (:u, :fn, :ph, :rid) RETURNING id"
    );
    $ins->execute([
        'u'   => $username,
        'fn'  => 'System Administrator',
        'ph'  => Auth::hashPassword($password),
        'rid' => $roleId,
    ]);
    $adminId = $ins->fetchColumn();

    // Grant all branches to admin
    $branches = $pdo->query("SELECT id FROM branches WHERE active = TRUE")->fetchAll();
    foreach ($branches as $b) {
        $pdo->prepare("INSERT INTO user_branches (user_id, branch_id) VALUES (:uid, :bid) ON CONFLICT DO NOTHING")
            ->execute(['uid' => $adminId, 'bid' => $b['id']]);
    }

    say("  Admin created (id=$adminId)");
    say("  Username: $username");
    say("  Password: $password");
    say("  *** CHANGE THE PASSWORD ON FIRST LOGIN ***");
}

say('');
say('=== Seed complete ===');
say('Start the PHP dev server: php -S 0.0.0.0:8000 -t backend/');
