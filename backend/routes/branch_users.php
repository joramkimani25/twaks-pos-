<?php
declare(strict_types=1);

/**
 * Branch-level user management.
 * Managers can list, create, update and deactivate cashiers in their own branch.
 * Admins can do the same for any branch they are currently logged into.
 *
 * Cashiers and stock-controllers created here are automatically assigned
 * to the current session branch.  Managers cannot create other managers
 * or admins — only admins (via /admin/users) can do that.
 */

// GET /branch-users
route('GET', '/branch-users', function (array $p, array $body): void {
    $session = Auth::requireRole(['admin', 'manager'], true);
    $branchId = (string) $session['branch_id'];

    $pdo  = Db::auth();
    $stmt = $pdo->prepare(
        "SELECT u.id, u.username, u.full_name, u.email, u.active, u.created_at,
                r.name AS role
         FROM   users u
         JOIN   roles r ON r.id = u.role_id
         JOIN   user_branches ub ON ub.user_id = u.id AND ub.branch_id = :bid
         WHERE  r.name NOT IN ('admin')
         ORDER  BY u.full_name"
    );
    $stmt->execute(['bid' => $branchId]);
    Response::success($stmt->fetchAll());
});

// POST /branch-users
route('POST', '/branch-users', function (array $p, array $body): void {
    $session  = Auth::requireRole(['admin', 'manager'], true);
    $branchId = (string) $session['branch_id'];

    $username = trim((string) ($body['username']  ?? ''));
    $password = (string) ($body['password']  ?? '');
    $fullName = trim((string) ($body['full_name'] ?? ''));
    $role     = strtolower(trim((string) ($body['role'] ?? 'cashier')));

    if (!$username) Response::error('username is required');
    if (!$password) Response::error('password is required');
    if (strlen($password) < 6) Response::error('Password must be at least 6 characters');

    $allowedRoles = Auth::branchAssignableRoles($session['role']);

    if (!in_array($role, $allowedRoles, true)) {
        Response::forbidden('Invalid role for branch user');
    }

    $pdo = Db::auth();

    $chk = $pdo->prepare("SELECT id FROM users WHERE username = :u");
    $chk->execute(['u' => $username]);
    if ($chk->fetch()) Response::error('Username already exists');

    $roleRow = $pdo->prepare("SELECT id FROM roles WHERE name = :n");
    $roleRow->execute(['n' => $role]);
    $roleId = $roleRow->fetchColumn();
    if (!$roleId) Response::error('Invalid role');

    $pdo->beginTransaction();
    try {
        $ins = $pdo->prepare(
            "INSERT INTO users (username, full_name, email, password_hash, role_id)
             VALUES (:u, :fn, :em, :ph, :rid) RETURNING id"
        );
        $ins->execute([
            'u'   => $username,
            'fn'  => $fullName ?: $username,
            'em'  => trim((string) ($body['email'] ?? '')),
            'ph'  => Auth::hashPassword($password),
            'rid' => $roleId,
        ]);
        $userId = $ins->fetchColumn();

        // Assign to current branch
        $pdo->prepare(
            "INSERT INTO user_branches (user_id, branch_id) VALUES (:uid, :bid) ON CONFLICT DO NOTHING"
        )->execute(['uid' => $userId, 'bid' => $branchId]);

        $pdo->commit();
        Auth::audit($session['user_id'], 'branch_create_user', 'user', (string) $userId,
            ['username' => $username, 'role' => $role, 'branch' => $branchId], $branchId);
        Response::created(['id' => $userId], 'User created');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});

// PUT /branch-users/{id}
route('PUT', '/branch-users/{id}', function (array $p, array $body): void {
    $session  = Auth::requireRole(['admin', 'manager'], true);
    $branchId = (string) $session['branch_id'];
    $targetId = $p['id'];

    $pdo = Db::auth();

    // Verify target belongs to this branch and is not an admin
    $chk = $pdo->prepare(
        "SELECT u.id, r.name AS role
         FROM   users u
         JOIN   roles r ON r.id = u.role_id
         JOIN   user_branches ub ON ub.user_id = u.id AND ub.branch_id = :bid
         WHERE  u.id = :uid AND r.name NOT IN ('admin')"
    );
    $chk->execute(['bid' => $branchId, 'uid' => $targetId]);
    $target = $chk->fetch(PDO::FETCH_ASSOC);
    if (!$target) Response::notFound('User not found in this branch');

    // Prevent editing own account through this endpoint
    if ($targetId === $session['user_id']) {
        Response::error('Use profile settings to edit your own account');
    }

    if ($session['role'] === 'manager' && ($target['role'] ?? '') === 'manager') {
        Response::forbidden('Managers cannot edit other managers');
    }

    $allowedRoles = Auth::branchAssignableRoles($session['role']);

    $fields = [];
    $params = ['id' => $targetId];

    if (isset($body['role'])) {
        $newRole = strtolower(trim((string) $body['role']));
        if (!in_array($newRole, $allowedRoles, true)) {
            Response::forbidden('Invalid role for branch user');
        }
        if (($target['role'] ?? '') === 'manager' && $session['role'] !== 'admin') {
            Response::forbidden('Only admins can change a manager role');
        }
        $roleRow = $pdo->prepare('SELECT id FROM roles WHERE name = :n');
        $roleRow->execute(['n' => $newRole]);
        $roleId = $roleRow->fetchColumn();
        if (!$roleId) Response::error('Invalid role');
        $fields[] = 'role_id = :rid';
        $params['rid'] = $roleId;
    }

    if (isset($body['full_name'])) {
        $fields[] = 'full_name = :fn';
        $params['fn'] = trim((string) $body['full_name']);
    }
    if (isset($body['email'])) {
        $fields[] = 'email = :em';
        $params['em'] = trim((string) $body['email']);
    }
    if (isset($body['active'])) {
        $fields[] = 'active = :active';
        $params['active'] = (bool) $body['active'];
    }
    if (!empty($body['password'])) {
        if (strlen((string) $body['password']) < 6) {
            Response::error('Password must be at least 6 characters');
        }
        $fields[] = 'password_hash = :ph';
        $params['ph'] = Auth::hashPassword((string) $body['password']);
    }

    if ($fields) {
        $fields[] = 'updated_at = NOW()';
        $pdo->prepare("UPDATE users SET " . implode(', ', $fields) . " WHERE id = :id")
            ->execute($params);
    }

    $auditDetails = [];
    if (isset($body['role'])) {
        $auditDetails['role'] = strtolower(trim((string) $body['role']));
        $auditDetails['previous_role'] = $target['role'] ?? null;
    }
    Auth::audit($session['user_id'], 'branch_update_user', 'user', $targetId, $auditDetails, $branchId);
    Response::success(null, 'User updated');
});
