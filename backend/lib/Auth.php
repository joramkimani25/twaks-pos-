<?php
declare(strict_types=1);

class Auth
{
    private static array $config = [];

    public static function init(array $cfg): void
    {
        self::$config = $cfg;
    }

    // ── Token generation ────────────────────────────────────────────────────

    public static function generateToken(): string
    {
        return bin2hex(random_bytes(32));
    }

    // ── Session creation ────────────────────────────────────────────────────

    public static function createSession(string $userId, ?string $branchId = null): string
    {
        $token     = self::generateToken();
        $expiresAt = date('Y-m-d H:i:s', time() + (self::$config['token_lifetime'] ?? 604800));

        $pdo = Db::auth();
        $pdo->prepare(
            'INSERT INTO sessions (token, user_id, branch_id, expires_at)
             VALUES (:token, :user_id, :branch_id, :expires_at)'
        )->execute([
            'token'      => $token,
            'user_id'    => $userId,
            'branch_id'  => $branchId,
            'expires_at' => $expiresAt,
        ]);

        return $token;
    }

    // ── Token validation ────────────────────────────────────────────────────

    public static function validateToken(string $token): ?array
    {
        $pdo  = Db::auth();
        $stmt = $pdo->prepare(
            'SELECT s.user_id, s.branch_id, s.expires_at,
                    u.username, u.full_name, u.active, u.email,
                    r.name AS role
             FROM   sessions s
             JOIN   users    u ON u.id = s.user_id
             JOIN   roles    r ON r.id = u.role_id
             WHERE  s.token = :token
               AND  s.expires_at > NOW()'
        );
        $stmt->execute(['token' => $token]);
        $row = $stmt->fetch();
        if (!$row || !$row['active']) return null;

        return [
            'user_id'   => $row['user_id'],
            'username'  => $row['username'],
            'full_name' => $row['full_name'],
            'email'     => $row['email'],
            'role'      => $row['role'],
            'branch_id' => $row['branch_id'],
        ];
    }

    // ── Request guard ────────────────────────────────────────────────────────

    /**
     * Reads Bearer token from Authorization header, validates it,
     * and optionally enforces branch context.
     * Returns the session user array or sends 401/403 and exits.
     */
    public static function require(bool $requireBranch = false): array
    {
        $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
        if (!preg_match('/^Bearer\s+(.+)$/i', $header, $m)) {
            Response::unauthorized('Missing or malformed Authorization header');
        }

        $user = self::validateToken($m[1]);
        if (!$user) {
            Response::unauthorized('Invalid or expired token');
        }

        if ($requireBranch && empty($user['branch_id'])) {
            Response::forbidden('No branch selected – call POST /auth/select-branch first');
        }

        return $user;
    }

    /** Same as require() but also checks user has a specific role. */
    public static function requireRole(string|array $roles, bool $requireBranch = false): array
    {
        $user  = self::require($requireBranch);
        $roles = (array) $roles;
        if (!in_array($user['role'], $roles, true)) {
            Response::forbidden('Insufficient permissions');
        }
        return $user;
    }

    // ── Branch access guard ──────────────────────────────────────────────────

    public static function assertBranchAccess(string $userId, string $branchId): void
    {
        $pdo  = Db::auth();
        $stmt = $pdo->prepare(
            'SELECT 1 FROM user_branches WHERE user_id = :uid AND branch_id = :bid'
        );
        $stmt->execute(['uid' => $userId, 'bid' => $branchId]);
        if (!$stmt->fetch()) {
            Response::forbidden('You do not have access to this branch');
        }
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    public static function hashPassword(string $password): string
    {
        return password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
    }

    public static function verifyPassword(string $password, string $hash): bool
    {
        return password_verify($password, $hash);
    }

    // ── Audit log ────────────────────────────────────────────────────────────

    public static function audit(
        string  $userId,
        string  $action,
        string  $resourceType = '',
        string  $resourceId   = '',
        array   $details      = [],
        ?string $branchId     = null
    ): void {
        try {
            Db::auth()->prepare(
                'INSERT INTO audit_events
                    (user_id, branch_id, action, resource_type, resource_id, details, ip_address)
                 VALUES
                    (:uid, :bid, :action, :rt, :rid, :details, :ip)'
            )->execute([
                'uid'     => $userId,
                'bid'     => $branchId,
                'action'  => $action,
                'rt'      => $resourceType,
                'rid'     => $resourceId,
                'details' => json_encode($details),
                'ip'      => $_SERVER['REMOTE_ADDR'] ?? '',
            ]);
        } catch (Throwable) {
            // Non-fatal – don't break the main flow
        }
    }

    /** POS operator roles (own-branch sales; no cross-branch transfer). */
    public static function isCashierTier(string $role): bool
    {
        return in_array($role, ['cashier', 'super_cashier'], true);
    }

    /** Managers, admins, and super cashiers may move stock between branches. */
    public static function canTransferBetweenBranches(string $role): bool
    {
        return in_array($role, ['admin', 'manager', 'super_cashier'], true);
    }

    /** Roles a branch admin/manager may assign when creating or editing branch users. */
    public static function branchAssignableRoles(string $actorRole): array
    {
        return $actorRole === 'admin'
            ? ['cashier', 'super_cashier', 'manager', 'stock_controller']
            : ['cashier', 'super_cashier', 'stock_controller'];
    }

    /** Keep only branches allowed on this POS site (main vs hardwood :8070). */
    public static function filterBranchesForSite(array $rows): array
    {
        $allowed = array_flip(Db::branches());
        return array_values(array_filter($rows, static function ($row) use ($allowed) {
            $id = is_array($row) ? (string) ($row['id'] ?? '') : '';
            return $id !== '' && isset($allowed[$id]);
        }));
    }
}
