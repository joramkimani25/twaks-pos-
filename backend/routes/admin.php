<?php
declare(strict_types=1);

// GET /admin/users
route('GET', '/admin/users', function (array $p, array $body): void {
    Auth::requireRole(['admin']);
    $pdo = Db::auth();
    $branchIn = Db::branchesSqlIn($pdo);

    $stmt = $pdo->query(
        "SELECT u.id, u.username, u.full_name, u.email, u.active, u.created_at,
                r.name AS role,
                COALESCE(
                    (SELECT json_agg(b.name ORDER BY b.name)
                     FROM user_branches ub
                     JOIN branches b ON b.id = ub.branch_id AND b.active = TRUE
                     WHERE ub.user_id = u.id
                       AND ub.branch_id IN ($branchIn)),
                    '[]'::json
                ) AS branches
         FROM   users u
         JOIN   roles r ON r.id = u.role_id
         ORDER  BY u.full_name"
    );

    Response::success($stmt->fetchAll());
});

// POST /admin/users
route('POST', '/admin/users', function (array $p, array $body): void {
    $session = Auth::requireRole(['admin']);

    $username  = trim($body['username']  ?? '');
    $password  = $body['password']  ?? '';
    $fullName  = trim($body['full_name'] ?? '');
    $role      = $body['role']      ?? 'cashier';
    $branches  = $body['branches']  ?? [];

    if (!$username || !$password) Response::error('username and password are required');
    if (strlen($password) < 6)    Response::error('Password must be at least 6 characters');

    $validRoles = ['admin', 'manager', 'cashier', 'super_cashier', 'stock_controller'];
    if (!in_array($role, $validRoles, true)) Response::error('Invalid role');

    $pdo = Db::auth();

    // Check username unique
    $chk = $pdo->prepare("SELECT id FROM users WHERE username = :u");
    $chk->execute(['u' => $username]);
    if ($chk->fetch()) Response::error('Username already exists');

    $roleRow = $pdo->prepare("SELECT id FROM roles WHERE name = :n");
    $roleRow->execute(['n' => $role]);
    $roleId  = $roleRow->fetchColumn();

    $pdo->beginTransaction();
    try {
        $ins = $pdo->prepare(
            "INSERT INTO users (username, full_name, email, password_hash, role_id)
             VALUES (:u, :fn, :em, :ph, :rid) RETURNING id"
        );
        $ins->execute([
            'u'   => $username,
            'fn'  => $fullName,
            'em'  => trim($body['email'] ?? ''),
            'ph'  => Auth::hashPassword($password),
            'rid' => $roleId,
        ]);
        $userId = $ins->fetchColumn();

        // Assign branches (active only)
        $activeBranches = Db::branches();
        foreach ($branches as $branchId) {
            if (!in_array($branchId, $activeBranches, true)) {
                Response::error('Invalid or inactive branch: ' . $branchId, 422);
            }
            $pdo->prepare("INSERT INTO user_branches (user_id, branch_id) VALUES (:uid, :bid) ON CONFLICT DO NOTHING")
                ->execute(['uid' => $userId, 'bid' => $branchId]);
        }

        $pdo->commit();
        Auth::audit($session['user_id'], 'create_user', 'user', $userId, ['username' => $username]);
        Response::created(['id' => $userId], 'User created');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});

// PUT /admin/users/{id}
route('PUT', '/admin/users/{id}', function (array $p, array $body): void {
    $session = Auth::requireRole(['admin']);
    $pdo     = Db::auth();

    $stmt = $pdo->prepare("SELECT id FROM users WHERE id = :id");
    $stmt->execute(['id' => $p['id']]);
    if (!$stmt->fetch()) Response::notFound('User not found');

    $fields = [];
    $params = ['id' => $p['id']];

    if (isset($body['full_name']))  { $fields[] = 'full_name = :fn';  $params['fn']  = trim($body['full_name']); }
    if (isset($body['email']))      { $fields[] = 'email = :em';      $params['em']  = trim($body['email']); }
    if (isset($body['active']))     { $fields[] = 'active = :active'; $params['active'] = (bool) $body['active']; }
    if (!empty($body['password'])) {
        if (strlen($body['password']) < 6) Response::error('Password must be at least 6 characters');
        $fields[] = 'password_hash = :ph';
        $params['ph'] = Auth::hashPassword($body['password']);
    }
    if (isset($body['role'])) {
        $roleRow = $pdo->prepare("SELECT id FROM roles WHERE name = :n");
        $roleRow->execute(['n' => $body['role']]);
        $roleId = $roleRow->fetchColumn();
        if (!$roleId) Response::error('Invalid role');
        $fields[] = 'role_id = :rid';
        $params['rid'] = $roleId;
    }

    if ($fields) {
        $fields[] = 'updated_at = NOW()';
        $pdo->prepare("UPDATE users SET " . implode(', ', $fields) . " WHERE id = :id")->execute($params);
    }

    // Update branch assignments if provided
    if (isset($body['branches'])) {
        $activeBranches = Db::branches();
        $pdo->prepare("DELETE FROM user_branches WHERE user_id = :uid")->execute(['uid' => $p['id']]);
        foreach ($body['branches'] as $branchId) {
            if (!in_array($branchId, $activeBranches, true)) {
                Response::error('Invalid or inactive branch: ' . $branchId, 422);
            }
            $pdo->prepare("INSERT INTO user_branches (user_id, branch_id) VALUES (:uid, :bid) ON CONFLICT DO NOTHING")
                ->execute(['uid' => $p['id'], 'bid' => $branchId]);
        }
    }

    Auth::audit($session['user_id'], 'update_user', 'user', $p['id']);
    Response::success(null, 'User updated');
});

// DELETE /admin/users/{id}
route('DELETE', '/admin/users/{id}', function (array $p, array $body): void {
    $session = Auth::requireRole(['admin']);
    $pdo     = Db::auth();

    // Don't delete self
    if ($p['id'] === $session['user_id']) Response::error("Cannot delete your own account");

    // Keep at least one admin account in the system.
    $isAdminStmt = $pdo->prepare(
        "SELECT r.name
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.id = :id"
    );
    $isAdminStmt->execute(['id' => $p['id']]);
    $roleName = (string) ($isAdminStmt->fetchColumn() ?: '');
    if ($roleName === 'admin') {
        $countAdminsStmt = $pdo->query(
            "SELECT COUNT(*)
             FROM users u
             JOIN roles r ON r.id = u.role_id
             WHERE r.name = 'admin'"
        );
        $adminCount = (int) $countAdminsStmt->fetchColumn();
        if ($adminCount <= 1) {
            Response::error('Cannot delete the last admin account');
        }
    }

    $del = $pdo->prepare("DELETE FROM users WHERE id = :id");
    $del->execute(['id' => $p['id']]);
    if ($del->rowCount() === 0) {
        Response::notFound('User not found');
    }

    Auth::audit($session['user_id'], 'delete_user', 'user', $p['id']);
    Response::success(null, 'User permanently deleted');
});

// GET /admin/audit
route('GET', '/admin/audit', function (array $p, array $body): void {
    Auth::requireRole(['admin']);
    $pdo = Db::auth();

    $page    = max(1, (int) ($_GET['page']     ?? 1));
    $perPage = min(100, max(10, (int) ($_GET['per_page'] ?? 30)));
    $offset  = ($page - 1) * $perPage;
    $from    = trim((string) ($_GET['from'] ?? ''));
    $to      = trim((string) ($_GET['to'] ?? ''));

    $where = [];
    $params = [];
    if ($from !== '') {
        $where[] = 'ae.created_at >= :from';
        $params['from'] = $from . ' 00:00:00';
    }
    if ($to !== '') {
        $where[] = 'ae.created_at <= :to';
        $params['to'] = $to . ' 23:59:59';
    }
    $q = trim((string) ($_GET['q'] ?? ''));
    if ($q !== '') {
        $where[] = "(
            ae.action ILIKE :q OR
            COALESCE(ae.entity_type, '') ILIKE :q OR
            COALESCE(ae.entity_id::text, '') ILIKE :q OR
            COALESCE(ae.branch_id, '') ILIKE :q OR
            COALESCE(u.username, '') ILIKE :q OR
            COALESCE(u.full_name, '') ILIKE :q OR
            COALESCE(ae.details::text, '') ILIKE :q
        )";
        $params['q'] = '%' . $q . '%';
    }
    $whereSql = $where ? ('WHERE ' . implode(' AND ', $where)) : '';

    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM audit_events ae $whereSql");
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();

    $stmt = $pdo->prepare(
        "SELECT ae.*, u.username, u.full_name
         FROM   audit_events ae
         LEFT   JOIN users u ON u.id = ae.user_id
         $whereSql
         ORDER  BY ae.created_at DESC
         LIMIT  :lim OFFSET :off"
    );
    foreach ($params as $k => $v) {
        $stmt->bindValue(":$k", $v);
    }
    $stmt->bindValue(':lim', $perPage, PDO::PARAM_INT);
    $stmt->bindValue(':off', $offset, PDO::PARAM_INT);
    $stmt->execute();

    Response::paginate($stmt->fetchAll(), $total, $page, $perPage);
});

// GET /admin/roles
route('GET', '/admin/roles', function (array $p, array $body): void {
    Auth::requireRole(['admin', 'manager']);
    $rows = Db::auth()->query("SELECT id, name, description FROM roles ORDER BY id")->fetchAll();
    Response::success($rows);
});
