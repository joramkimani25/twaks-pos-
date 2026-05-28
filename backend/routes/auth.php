<?php
declare(strict_types=1);

// POST /auth/login
route('POST', '/auth/login', function (array $p, array $body): void {
    $username = trim($body['username'] ?? '');
    $password = $body['password'] ?? '';

    if (!$username || !$password) {
        Response::error('Username and password are required');
    }

    $pdo  = Db::auth();
    $stmt = $pdo->prepare(
        'SELECT u.id, u.password_hash, u.full_name, u.email, u.active, r.name AS role
         FROM   users u
         JOIN   roles r ON r.id = u.role_id
         WHERE  u.username = :username'
    );
    $stmt->execute(['username' => $username]);
    $user = $stmt->fetch();

    if (!$user || !Auth::verifyPassword($password, $user['password_hash'])) {
        Response::unauthorized('Invalid username or password');
    }

    if (!$user['active']) {
        Response::forbidden('Account is deactivated');
    }

    // Get branches this user can access
    $bStmt = $pdo->prepare(
        'SELECT b.id, b.name FROM branches b
         JOIN   user_branches ub ON ub.branch_id = b.id
         WHERE  ub.user_id = :uid AND b.active = TRUE
         ORDER  BY b.name'
    );
    $bStmt->execute(['uid' => $user['id']]);
    $branches = $bStmt->fetchAll();

    // Admin sees all branches
    if ($user['role'] === 'admin') {
        $branches = $pdo->query(
            "SELECT id, name FROM branches WHERE active = TRUE ORDER BY name"
        )->fetchAll();
    }
    $branches = Auth::filterBranchesForSite($branches);

    $token = Auth::createSession($user['id']);

    Auth::audit($user['id'], 'login');

    Response::success([
        'token'    => $token,
        'user'     => [
            'id'        => $user['id'],
            'username'  => $username,
            'full_name' => $user['full_name'],
            'email'     => $user['email'],
            'role'      => $user['role'],
        ],
        'branches' => $branches,
    ], 'Login successful');
});

// GET /auth/me
route('GET', '/auth/me', function (array $p, array $body): void {
    $session = Auth::require();

    $pdo  = Db::auth();
    $stmt = $pdo->prepare(
        'SELECT b.id, b.name FROM branches b
         JOIN   user_branches ub ON ub.branch_id = b.id
         WHERE  ub.user_id = :uid AND b.active = TRUE
         ORDER  BY b.name'
    );
    $stmt->execute(['uid' => $session['user_id']]);
    $branches = $stmt->fetchAll();

    if ($session['role'] === 'admin') {
        $branches = $pdo->query("SELECT id, name FROM branches WHERE active = TRUE ORDER BY name")->fetchAll();
    }
    $branches = Auth::filterBranchesForSite($branches);

    Response::success([
        'user'     => [
            'id'        => $session['user_id'],
            'username'  => $session['username'],
            'full_name' => $session['full_name'],
            'email'     => $session['email'],
            'role'      => $session['role'],
            'branch_id' => $session['branch_id'],
        ],
        'branches' => $branches,
    ]);
});

// POST /auth/select-branch
route('POST', '/auth/select-branch', function (array $p, array $body): void {
    $session  = Auth::require();
    $branchId = $body['branch_id'] ?? '';

    if (!$branchId) Response::error('branch_id is required');

    // Verify branch exists
    $stmt = Db::auth()->prepare("SELECT id, name FROM branches WHERE id = :id AND active = TRUE");
    $stmt->execute(['id' => $branchId]);
    $branch = $stmt->fetch();
    if (!$branch) Response::notFound('Branch not found');

    if (!in_array($branchId, Db::branches(), true)) {
        Response::forbidden('Branch is not available on this POS site');
    }

    // Non-admins must have explicit access
    if ($session['role'] !== 'admin') {
        Auth::assertBranchAccess($session['user_id'], $branchId);
    }

    // Update current session's branch
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    preg_match('/^Bearer\s+(.+)$/i', $header, $m);
    $token = $m[1] ?? '';

    Db::auth()->prepare("UPDATE sessions SET branch_id = :bid WHERE token = :token")
        ->execute(['bid' => $branchId, 'token' => $token]);

    Auth::audit($session['user_id'], 'select_branch', 'branch', $branchId, [], $branchId);

    Response::success(['branch' => $branch], 'Branch selected');
});

// POST /auth/logout
route('POST', '/auth/logout', function (array $p, array $body): void {
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/^Bearer\s+(.+)$/i', $header, $m)) {
        Db::auth()->prepare("DELETE FROM sessions WHERE token = :token")
            ->execute(['token' => $m[1]]);
    }
    Response::success(null, 'Logged out');
});
