<?php
declare(strict_types=1);

class Db
{
    private static array $pool   = [];
    private static array $config = [];

    public static function init(array $cfg): void
    {
        self::$config = $cfg;
    }

    public static function auth(): PDO
    {
        return self::connection(self::$config['auth_db']);
    }

    public static function branch(string $branchKey): PDO
    {
        $dbName = self::$config['branches'][$branchKey] ?? null;
        if (!$dbName) {
            throw new RuntimeException("Unknown branch: $branchKey", 400);
        }
        return self::connection($dbName);
    }

    private static function connection(string $dbName): PDO
    {
        if (isset(self::$pool[$dbName])) {
            return self::$pool[$dbName];
        }
        $c   = self::$config;
        $dsn = "pgsql:host={$c['db_host']};port={$c['db_port']};dbname={$dbName}";
        $pdo = new PDO($dsn, $c['db_user'], $c['db_password'], [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
        self::$pool[$dbName] = $pdo;
        return $pdo;
    }

    /** All branch keys with a configured database (includes inactive / hidden). */
    public static function branchKeys(): array
    {
        return array_keys(self::$config['branches']);
    }

    /** Deployment profile: main POS (:8080) or hardwood-only POS (:8070). */
    public static function site(): string
    {
        static $site = null;
        if ($site !== null) {
            return $site;
        }
        $raw = $_SERVER['POS_SITE'] ?? getenv('POS_SITE') ?: 'main';
        $site = strtolower(trim((string) $raw));
        if ($site === 'hardwood_junior') {
            $site = 'hardwood';
        }
        if (!in_array($site, ['main', 'hardwood'], true)) {
            $site = 'main';
        }
        return $site;
    }

    public static function isHardwoodSite(): bool
    {
        return self::site() === 'hardwood';
    }

    /** Branch keys that are active in auth DB and configured — filtered by POS site. */
    public static function branches(): array
    {
        $configured = array_flip(self::branchKeys());

        if (self::isHardwoodSite()) {
            return isset($configured['hardwood_junior']) ? ['hardwood_junior'] : [];
        }

        $stmt = self::auth()->query('SELECT id FROM branches WHERE active = TRUE ORDER BY name');
        $ids = [];
        foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $id = (string) $id;
            if ($id === 'hardwood_junior') {
                continue;
            }
            if (isset($configured[$id])) {
                $ids[] = $id;
            }
        }
        return $ids;
    }

    /** Full branch rows for the current POS site (API / admin / back office). */
    public static function branchRows(): array
    {
        $ids = self::branches();
        if ($ids === []) {
            return [];
        }
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $stmt = self::auth()->prepare(
            "SELECT id, name, address, phone FROM branches WHERE id IN ($placeholders) ORDER BY name"
        );
        $stmt->execute($ids);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /** SQL IN list for site branch ids (for dynamic queries). */
    public static function branchesSqlIn(PDO $pdo): string
    {
        $ids = self::branches();
        if ($ids === []) {
            return "''";
        }
        return implode(',', array_map(static fn (string $id) => $pdo->quote($id), $ids));
    }
}
