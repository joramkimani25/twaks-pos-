<?php
declare(strict_types=1);

/**
 * Parse CSV text into associative rows using the first line as headers.
 *
 * @return array<int, array<string, string>>
 */
function inv_parse_csv_rows(string $text): array
{
    $text = trim($text);
    if ($text === '') return [];

    $lines = preg_split('/\r\n|\r|\n/', $text);
    if (!$lines || count($lines) < 2) return [];

    $firstLine = (string) $lines[0];
    $delimiter = ',';
    $commaCount = substr_count($firstLine, ',');
    $semiCount = substr_count($firstLine, ';');
    $tabCount = substr_count($firstLine, "\t");
    if ($semiCount > $commaCount && $semiCount >= $tabCount) {
        $delimiter = ';';
    } elseif ($tabCount > $commaCount && $tabCount > $semiCount) {
        $delimiter = "\t";
    }

    $headers = str_getcsv((string) array_shift($lines), $delimiter);
    $headers = array_map(static function ($h): string {
        $key = trim((string) $h);
        // Handle UTF-8 BOM from Excel CSV exports.
        $key = preg_replace('/^\xEF\xBB\xBF/', '', $key) ?? $key;
        return strtolower($key);
    }, $headers);

    $aliases = [
        'product' => 'name',
        'product name' => 'name',
        'product_name' => 'name',
        'item name' => 'name',
        'product_name' => 'name',
        'item' => 'name',
        'on hand' => 'on_hand',
        'on_hand' => 'on_hand',
        'stock' => 'on_hand',
        'qty' => 'on_hand',
        'quantity' => 'on_hand',
        'opening stock' => 'on_hand',
        'opening qty' => 'on_hand',
        'opening quantity' => 'on_hand',
        'stock qty' => 'on_hand',
        'stock quantity' => 'on_hand',
        'in stock' => 'on_hand',
        'min stock' => 'min_stock_level',
        'minimum stock' => 'min_stock_level',
        'min_stock' => 'min_stock_level',
        'buy price' => 'cost_price',
        'buy' => 'cost_price',
        'cost' => 'cost_price',
        'cost price' => 'cost_price',
        'sell price' => 'selling_price',
        'sell' => 'selling_price',
        'price' => 'selling_price',
        'retail' => 'selling_price',
        'uom' => 'unit',
    ];

    $rows = [];
    foreach ($lines as $line) {
        if (trim((string) $line) === '') continue;
        $cols = str_getcsv((string) $line, $delimiter);
        $row = [];
        foreach ($headers as $i => $key) {
            if ($key === '') continue;
            $key = $aliases[$key] ?? $key;
            $row[$key] = trim((string) ($cols[$i] ?? ''));
        }
        if ($row) $rows[] = $row;
    }

    return $rows;
}

function inv_num(mixed $value, float $default = 0.0): float
{
    if ($value === null) return $default;
    $str = trim((string) $value);
    if ($str === '') return $default;
    $normalized = str_replace([',', ' '], '', $str);
    return is_numeric($normalized) ? (float) $normalized : $default;
}

function inv_uuid4(): string
{
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

/** @param array<int, array{product_id?: string, product_name: string, sku?: string|null, unit?: string, quantity: float}> $lines */
function inv_insert_transfer_lines(PDO $pdo, string $transferId, array $lines): void
{
    if ($lines === []) return;
    $stmt = $pdo->prepare(
        "INSERT INTO stock_transfer_lines (transfer_id, product_id, product_name, sku, unit, quantity)
         VALUES (:tid, :pid, :name, :sku, :unit, :qty)"
    );
    foreach ($lines as $line) {
        $stmt->execute([
            'tid' => $transferId,
            'pid' => isset($line['product_id']) && $line['product_id'] !== '' ? $line['product_id'] : null,
            'name' => (string) $line['product_name'],
            'sku' => isset($line['sku']) && trim((string) $line['sku']) !== '' ? trim((string) $line['sku']) : null,
            'unit' => (string) ($line['unit'] ?? 'pcs'),
            'qty' => (float) $line['quantity'],
        ]);
    }
}

/**
 * @param array<int, string> $transferIds
 * @return array<string, array<int, array<string, mixed>>>
 */
function inv_fetch_transfer_lines_batch(PDO $pdo, array $transferIds): array
{
    if ($transferIds === []) return [];

    $byTid = [];
    $missing = $transferIds;

    try {
        $placeholders = implode(',', array_fill(0, count($transferIds), '?'));
        $stmt = $pdo->prepare(
            "SELECT transfer_id::text AS transfer_id,
                    product_id::text AS product_id,
                    product_name,
                    sku,
                    unit,
                    quantity
             FROM stock_transfer_lines
             WHERE transfer_id::text IN ({$placeholders})
             ORDER BY id ASC"
        );
        $stmt->execute($transferIds);
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $tid = (string) $row['transfer_id'];
            unset($row['transfer_id']);
            $row['quantity'] = (float) $row['quantity'];
            $byTid[$tid][] = $row;
        }
        $missing = array_values(array_filter($transferIds, static fn (string $tid): bool => empty($byTid[$tid])));
    } catch (Throwable) {
        $missing = $transferIds;
    }

    if ($missing === []) return $byTid;

    $placeholders = implode(',', array_fill(0, count($missing), '?'));
    $fallback = $pdo->prepare(
        "SELECT sm.reference_id::text AS transfer_id,
                sm.product_id::text AS product_id,
                p.name AS product_name,
                p.sku,
                p.unit,
                ABS(sm.quantity) AS quantity
         FROM stock_movements sm
         JOIN products p ON p.id = sm.product_id
         WHERE sm.reference_id::text IN ({$placeholders})
           AND sm.reference_type = 'transfer'
           AND sm.quantity <> 0
         ORDER BY sm.id ASC"
    );
    $fallback->execute($missing);
    foreach ($fallback->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $tid = (string) $row['transfer_id'];
        unset($row['transfer_id']);
        $row['quantity'] = (float) $row['quantity'];
        $byTid[$tid][] = $row;
    }

    return $byTid;
}

function inv_transfer_allowed_branches(): array
{
    return ['kabucho_gee', 't_wakas', 't_two'];
}

function inv_norm_branch_id(string $branchId): string
{
    return strtolower(trim($branchId));
}

// GET /inventory
route('GET', '/inventory', function (array $p, array $body): void {
    $session = Auth::require(true);

    $branchOverride = strtolower(trim((string) ($_GET['branch_id'] ?? '')));
    if ($branchOverride === '' || $branchOverride === strtolower((string) $session['branch_id'])) {
        $effectiveBranch = (string) $session['branch_id'];
    } else {
        if (!in_array($branchOverride, Db::branches(), true)) {
            Response::error('Invalid branch', 422);
        }
        if ($session['role'] !== 'admin') {
            Auth::assertBranchAccess((string) $session['user_id'], $branchOverride);
        }
        $effectiveBranch = $branchOverride;
    }
    $pdo = Db::branch($effectiveBranch);

    $q       = $_GET['q']         ?? '';
    $catId   = $_GET['category']  ?? '';
    $lowOnly = ($_GET['low_stock'] ?? '') === '1';
    $page    = max(1, (int) ($_GET['page']     ?? 1));
    $perPage = min(200, max(10, (int) ($_GET['per_page'] ?? 50)));
    $offset  = ($page - 1) * $perPage;

    $where  = ['ps.active = TRUE'];
    $params = [];

    if ($q !== '') {
        $where[]     = "(ps.name ILIKE :q OR ps.sku ILIKE :q)";
        $params['q'] = "%$q%";
    }
    if ($catId !== '') {
        $where[]         = 'ps.category_id = :cat';
        $params['cat']   = (int) $catId;
    }
    if ($lowOnly) {
        $where[] = 'ps.on_hand <= ps.min_stock_level';
    }

    $whereStr = 'WHERE ' . implode(' AND ', $where);

    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM product_stock ps $whereStr");
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();

    $stmt = $pdo->prepare(
        "SELECT ps.id, ps.sku, ps.name, ps.unit, ps.selling_price, ps.cost_price,
                ps.min_stock_level, ps.on_hand,
                c.name AS category,
                (ps.on_hand <= ps.min_stock_level) AS is_low_stock
         FROM   product_stock ps
         LEFT   JOIN categories c ON c.id = ps.category_id
         $whereStr
         ORDER  BY ps.name
         LIMIT  :lim OFFSET :off"
    );
    $stmt->bindValue(':lim', $perPage, PDO::PARAM_INT);
    $stmt->bindValue(':off', $offset,  PDO::PARAM_INT);
    foreach ($params as $k => $v) $stmt->bindValue(":$k", $v);
    $stmt->execute();

    Response::paginate($stmt->fetchAll(), $total, $page, $perPage);
});

// GET /inventory/movements
route('GET', '/inventory/movements', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $productId = $_GET['product_id'] ?? '';
    $from      = $_GET['from'] ?? date('Y-m-01');
    $to        = $_GET['to']   ?? date('Y-m-d');
    $page      = max(1, (int) ($_GET['page']     ?? 1));
    $perPage   = min(100, max(10, (int) ($_GET['per_page'] ?? 30)));
    $offset    = ($page - 1) * $perPage;

    $where  = ["DATE(sm.created_at) BETWEEN :from AND :to"];
    $params = ['from' => $from, 'to' => $to];

    if ($productId !== '') {
        $where[]              = 'sm.product_id = :pid';
        $params['pid']        = $productId;
    }

    $whereStr = 'WHERE ' . implode(' AND ', $where);

    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM stock_movements sm $whereStr");
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();

    $stmt = $pdo->prepare(
        "SELECT sm.*, p.name AS product_name, p.sku
         FROM   stock_movements sm
         JOIN   products p ON p.id = sm.product_id
         $whereStr
         ORDER  BY sm.created_at DESC
         LIMIT  :lim OFFSET :off"
    );
    $stmt->bindValue(':lim', $perPage, PDO::PARAM_INT);
    $stmt->bindValue(':off', $offset,  PDO::PARAM_INT);
    foreach ($params as $k => $v) $stmt->bindValue(":$k", $v);
    $stmt->execute();

    Response::paginate($stmt->fetchAll(), $total, $page, $perPage);
});

// POST /inventory/adjust
route('POST', '/inventory/adjust', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'stock_controller'], true)) Response::forbidden();

    $lines  = $body['lines']  ?? [];
    $reason = trim($body['reason'] ?? 'Manual adjustment');

    if (empty($lines)) Response::error('No adjustment lines provided');

    $pdo = Db::branch($session['branch_id']);
    $pdo->beginTransaction();

    try {
        $refNo = 'ADJ-' . date('Ymd') . '-' . random_int(1000, 9999);
        $adjStmt = $pdo->prepare(
            "INSERT INTO stock_adjustments (reference_no, adjusted_by, reason, notes)
             VALUES (:ref, :uid, :reason, :notes) RETURNING id"
        );
        $adjStmt->execute([
            'ref'    => $refNo,
            'uid'    => $session['user_id'],
            'reason' => $reason,
            'notes'  => trim($body['notes'] ?? ''),
        ]);
        $adjId = $adjStmt->fetchColumn();

        foreach ($lines as $line) {
            $productId = $line['product_id'];
            $qty       = (float) $line['quantity_change'];

            $ps = $pdo->prepare("SELECT id FROM products WHERE id = :id AND active = TRUE");
            $ps->execute(['id' => $productId]);
            if (!$ps->fetch()) Response::error("Product $productId not found", 422);

            $pdo->prepare(
                "INSERT INTO stock_adjustment_lines (adjustment_id, product_id, quantity_change, reason)
                 VALUES (:aid, :pid, :qty, :reason)"
            )->execute(['aid' => $adjId, 'pid' => $productId, 'qty' => $qty, 'reason' => $line['reason'] ?? null]);

            $pdo->prepare(
                "INSERT INTO stock_movements (product_id, movement_type, quantity, reference_id, reference_type, notes, user_id)
                 VALUES (:pid, 'adjustment', :qty, :ref, 'adjustment', :notes, :uid)"
            )->execute([
                'pid'   => $productId,
                'qty'   => $qty,
                'ref'   => $adjId,
                'notes' => $reason,
                'uid'   => $session['user_id'],
            ]);
        }

        $pdo->commit();
        Auth::audit($session['user_id'], 'stock_adjustment', 'adjustment', (string) $adjId, ['lines' => count($lines)], $session['branch_id']);
        Response::created(['id' => $adjId, 'reference_no' => $refNo], 'Adjustment saved');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});

// POST /inventory/import
route('POST', '/inventory/import', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'stock_controller'], true)) Response::forbidden();

    $csvText = (string) ($body['csv_text'] ?? '');
    if (trim($csvText) === '') Response::error('csv_text is required', 422);

    $rows = inv_parse_csv_rows($csvText);
    if (!$rows) Response::error('CSV is empty or invalid. Ensure it has a header row and data rows.', 422);
    if (count($rows) > 10000) Response::error('Maximum 10,000 rows per upload', 422);

    $pdo = Db::branch($session['branch_id']);
    $pdo->beginTransaction();

    try {
        $created = 0;
        $updated = 0;
        $stockAdjusted = 0;
        $skipped = 0;
        $errors = [];

        foreach ($rows as $index => $row) {
            $lineNo = $index + 2; // +2 to include CSV header line
            try {
                $sku  = trim((string) ($row['sku'] ?? ''));
                $name = trim((string) ($row['name'] ?? ''));
                if ($name === '' && $sku === '') {
                    // Ignore fully blank rows silently (common in Excel exports).
                    $skipped++;
                    continue;
                }

                $categoryName = trim((string) ($row['category'] ?? ''));
                $unit = trim((string) ($row['unit'] ?? '')) ?: 'pcs';
                $onHandTarget = inv_num($row['on_hand'] ?? null, 0.0);
                $minStock = inv_num($row['min_stock_level'] ?? null, 0.0);
                $costPrice = inv_num($row['cost_price'] ?? null, 0.0);
                $sellPrice = inv_num($row['selling_price'] ?? null, 0.0);

                $categoryId = null;
                if ($categoryName !== '') {
                    $pdo->prepare("INSERT INTO categories (name) VALUES (:n) ON CONFLICT (name) DO NOTHING")
                        ->execute(['n' => $categoryName]);
                    $c = $pdo->prepare("SELECT id FROM categories WHERE name = :n");
                    $c->execute(['n' => $categoryName]);
                    $categoryId = (int) $c->fetchColumn();
                }

                $product = null;
                if ($sku !== '') {
                    $s = $pdo->prepare("SELECT id, name, sku FROM products WHERE sku = :sku AND active = TRUE LIMIT 1");
                    $s->execute(['sku' => $sku]);
                    $product = $s->fetch(PDO::FETCH_ASSOC) ?: null;
                }
                if (!$product && $name !== '') {
                    $s = $pdo->prepare("SELECT id, name, sku FROM products WHERE LOWER(name) = LOWER(:n) AND active = TRUE LIMIT 1");
                    $s->execute(['n' => $name]);
                    $product = $s->fetch(PDO::FETCH_ASSOC) ?: null;
                }

                if (!$product) {
                    $finalSku = $sku !== '' ? $sku : ('IMP-' . strtoupper(bin2hex(random_bytes(4))));
                    $ins = $pdo->prepare(
                        "INSERT INTO products (sku, name, category_id, unit, cost_price, selling_price, min_stock_level, active)
                         VALUES (:sku, :name, :cat, :unit, :cost, :sell, :min, TRUE)
                         RETURNING id"
                    );
                    $ins->execute([
                        'sku' => $finalSku,
                        'name' => $name !== '' ? $name : $finalSku,
                        'cat' => $categoryId,
                        'unit' => $unit,
                        'cost' => $costPrice,
                        'sell' => $sellPrice,
                        'min' => $minStock,
                    ]);
                    $productId = (string) $ins->fetchColumn();
                    $created++;
                } else {
                    $productId = (string) $product['id'];
                    $up = $pdo->prepare(
                        "UPDATE products
                         SET name = :name,
                             sku = :sku,
                             category_id = :cat,
                             unit = :unit,
                             cost_price = :cost,
                             selling_price = :sell,
                             min_stock_level = :min,
                             active = TRUE,
                             updated_at = NOW()
                         WHERE id = :id"
                    );
                    $up->execute([
                        'id' => $productId,
                        'name' => $name !== '' ? $name : $product['name'],
                        'sku' => $sku !== '' ? $sku : $product['sku'],
                        'cat' => $categoryId,
                        'unit' => $unit,
                        'cost' => $costPrice,
                        'sell' => $sellPrice,
                        'min' => $minStock,
                    ]);
                    $updated++;
                }

                $cur = $pdo->prepare("SELECT COALESCE(on_hand, 0) AS on_hand FROM product_stock WHERE id = :id");
                $cur->execute(['id' => $productId]);
                $currentOnHand = (float) ($cur->fetchColumn() ?: 0.0);
                $delta = round($onHandTarget - $currentOnHand, 2);

                if (abs($delta) > 0.00001) {
                    $pdo->prepare(
                        "INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, reference_type, notes, user_id)
                         VALUES (:pid, 'adjustment', :qty, :cost, 'inventory_import', :notes, :uid)"
                    )->execute([
                        'pid' => $productId,
                        'qty' => $delta,
                        'cost' => $costPrice > 0 ? $costPrice : null,
                        'notes' => 'Inventory import sync',
                        'uid' => $session['user_id'],
                    ]);
                    $stockAdjusted++;
                }
            } catch (Throwable $rowErr) {
                $skipped++;
                $errors[] = "Line {$lineNo}: " . $rowErr->getMessage();
            }
        }

        $pdo->commit();
        Auth::audit($session['user_id'], 'inventory_import_csv', 'inventory', '', [
            'rows' => count($rows),
            'created' => $created,
            'updated' => $updated,
            'stock_adjusted' => $stockAdjusted,
            'skipped' => $skipped,
        ], $session['branch_id']);

        Response::success([
            'rows' => count($rows),
            'created' => $created,
            'updated' => $updated,
            'stock_adjusted' => $stockAdjusted,
            'skipped' => $skipped,
            'errors' => array_slice($errors, 0, 25),
        ], 'Inventory import completed');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});

// POST /inventory/transfer
route('POST', '/inventory/transfer', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!Auth::canTransferBetweenBranches($session['role'])) {
        Response::forbidden('Only managers, admins, and super cashiers can transfer stock between branches');
    }

    $fromBranch = inv_norm_branch_id((string) $session['branch_id']);
    $toBranch = inv_norm_branch_id((string) ($body['to_branch_id'] ?? ''));
    $requestedByUserId = trim((string) ($body['requested_by_user_id'] ?? ''));
    $lines = $body['lines'] ?? [];
    $notes = trim((string) ($body['notes'] ?? ''));

    if ($toBranch === '') Response::error('to_branch_id is required', 422);
    if ($toBranch === $fromBranch) Response::error('Destination branch must be different from source branch', 422);
    if (!in_array($toBranch, Db::branches(), true)) Response::error('Invalid destination branch', 422);
    if (!is_array($lines) || count($lines) === 0) Response::error('No transfer lines provided', 422);
    $allowedBranches = inv_transfer_allowed_branches();
    if (!in_array($fromBranch, $allowedBranches, true) || !in_array($toBranch, $allowedBranches, true)) {
        Response::error('Transfers are only allowed between KABUCHO GEE, T-WAKAS and T-TWO', 422);
    }

    // Restrict managers/stock controllers to branches explicitly assigned to them.
    if (in_array($session['role'], ['manager', 'stock_controller'], true)) {
        Auth::assertBranchAccess($session['user_id'], $toBranch);
    }

    // Requester is optional — cashiers doing quick POS transfers may omit it.
    $requestedBy = null;
    if ($requestedByUserId !== '') {
        $authPdo = Db::auth();
        $requestedByStmt = $authPdo->prepare(
            "SELECT u.id,
                    u.username,
                    COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) AS display_name,
                    r.name AS role
             FROM users u
             JOIN roles r ON r.id = u.role_id
             JOIN user_branches ub ON ub.user_id = u.id AND ub.branch_id = :bid
             WHERE u.id = :uid
               AND u.active = TRUE
               AND r.name <> 'admin'
             LIMIT 1"
        );
        $requestedByStmt->execute(['uid' => $requestedByUserId, 'bid' => $toBranch]);
        $requestedBy = $requestedByStmt->fetch(PDO::FETCH_ASSOC) ?: null;
        if (!$requestedBy) {
            Response::error('Requested-by user must be an active non-admin assigned to destination branch', 422);
        }
    }

    $fromPdo = Db::branch($fromBranch);
    $toPdo = Db::branch($toBranch);
    $transferId = inv_uuid4();
    $moved = 0;
    $totalQuantity = 0.0;
    $transferLineRows = [];

    $fromPdo->beginTransaction();
    $toPdo->beginTransaction();
    try {
        foreach ($lines as $line) {
            $productId = trim((string) ($line['product_id'] ?? ''));
            $qty = (float) ($line['quantity'] ?? 0);
            if ($productId === '') Response::error('product_id is required for each line', 422);
            if ($qty <= 0) Response::error('quantity must be greater than 0 for each line', 422);

            $srcStmt = $fromPdo->prepare(
                "SELECT id, sku, name, category_id, unit, cost_price, selling_price, min_stock_level, on_hand
                 FROM product_stock
                 WHERE id = :id AND active = TRUE"
            );
            $srcStmt->execute(['id' => $productId]);
            $src = $srcStmt->fetch(PDO::FETCH_ASSOC);
            if (!$src) Response::error("Product {$productId} not found in source branch", 422);
            if ((float) $src['on_hand'] < $qty) {
                Response::error("Insufficient stock for {$src['name']} in source branch. Available: {$src['on_hand']}", 422);
            }

            // Resolve or create destination product by SKU, then name.
            $dst = null;
            if (trim((string) ($src['sku'] ?? '')) !== '') {
                $dstBySku = $toPdo->prepare("SELECT id FROM products WHERE sku = :sku LIMIT 1");
                $dstBySku->execute(['sku' => $src['sku']]);
                $dst = $dstBySku->fetch(PDO::FETCH_ASSOC) ?: null;
            }
            if (!$dst) {
                $dstByName = $toPdo->prepare("SELECT id FROM products WHERE LOWER(name) = LOWER(:name) LIMIT 1");
                $dstByName->execute(['name' => $src['name']]);
                $dst = $dstByName->fetch(PDO::FETCH_ASSOC) ?: null;
            }

            if (!$dst) {
                $insDst = $toPdo->prepare(
                    "INSERT INTO products
                        (sku, name, category_id, unit, cost_price, selling_price, min_stock_level, active)
                     VALUES
                        (:sku, :name, :cat, :unit, :cost, :sell, :min, TRUE)
                     RETURNING id"
                );
                $insDst->execute([
                    'sku' => trim((string) ($src['sku'] ?? '')) !== '' ? $src['sku'] : ('TRF-' . strtoupper(bin2hex(random_bytes(4)))),
                    'name' => $src['name'],
                    'cat' => $src['category_id'] !== null ? (int) $src['category_id'] : null,
                    'unit' => $src['unit'] ?? 'pcs',
                    'cost' => (float) ($src['cost_price'] ?? 0),
                    'sell' => (float) ($src['selling_price'] ?? 0),
                    'min' => (float) ($src['min_stock_level'] ?? 0),
                ]);
                $dstProductId = (string) $insDst->fetchColumn();
            } else {
                $dstProductId = (string) $dst['id'];
            }

            $fromPdo->prepare(
                "INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, reference_id, reference_type, notes, user_id)
                 VALUES (:pid, 'transfer_out', :qty, :cost, :ref, 'transfer', :notes, :uid)"
            )->execute([
                'pid' => $productId,
                'qty' => -$qty,
                'cost' => (float) ($src['cost_price'] ?? 0),
                'ref' => $transferId,
                'notes' => "Transfer to {$toBranch}" . ($notes !== '' ? " - {$notes}" : ''),
                'uid' => $session['user_id'],
            ]);

            $toPdo->prepare(
                "INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, reference_id, reference_type, notes, user_id)
                 VALUES (:pid, 'transfer_in', :qty, :cost, :ref, 'transfer', :notes, :uid)"
            )->execute([
                'pid' => $dstProductId,
                'qty' => $qty,
                'cost' => (float) ($src['cost_price'] ?? 0),
                'ref' => $transferId,
                'notes' => "Transfer from {$fromBranch}" . ($notes !== '' ? " - {$notes}" : ''),
                'uid' => $session['user_id'],
            ]);

            $moved++;
            $totalQuantity += $qty;
            $transferLineRows[] = [
                'product_id' => $productId,
                'product_name' => (string) $src['name'],
                'sku' => $src['sku'] ?? null,
                'unit' => $src['unit'] ?? 'pcs',
                'quantity' => $qty,
            ];
        }

        $createdByName = trim((string) ($session['full_name'] ?? '')) !== ''
            ? trim((string) $session['full_name'])
            : (string) ($session['username'] ?? $session['user_id']);

        $transferMeta = [
            'tid' => $transferId,
            'from_branch' => $fromBranch,
            'to_branch' => $toBranch,
            'requested_by_user_id' => $requestedBy ? (string) $requestedBy['id'] : null,
            'requested_by_name'    => $requestedBy ? (string) $requestedBy['display_name'] : null,
            'requested_by_role'    => $requestedBy ? (string) $requestedBy['role'] : null,
            'requested_by_branch'  => $requestedBy ? $toBranch : null,
            'created_by_id' => $session['user_id'],
            'created_by_name' => $createdByName,
            'created_by_role' => $session['role'],
            'notes' => $notes !== '' ? $notes : null,
            'lines' => $moved,
            'total_quantity' => $totalQuantity,
        ];

        $transferMetaSql = "INSERT INTO stock_transfers
            (transfer_id, from_branch, to_branch, requested_by_user_id, requested_by_name, requested_by_role, requested_by_branch,
             created_by_id, created_by_name, created_by_role, notes, lines, total_quantity)
            VALUES
            (:tid, :from_branch, :to_branch, :requested_by_user_id, :requested_by_name, :requested_by_role, :requested_by_branch,
             :created_by_id, :created_by_name, :created_by_role, :notes, :lines, :total_quantity)";

        $fromPdo->prepare($transferMetaSql)->execute($transferMeta);
        $toPdo->prepare($transferMetaSql)->execute($transferMeta);
        inv_insert_transfer_lines($fromPdo, $transferId, $transferLineRows);
        inv_insert_transfer_lines($toPdo, $transferId, $transferLineRows);

        $toPdo->commit();
        $fromPdo->commit();

        Auth::audit($session['user_id'], 'inventory_transfer', 'stock_transfer', $transferId, [
            'from_branch' => $fromBranch,
            'to_branch' => $toBranch,
            'requested_by_user_id' => $requestedByUserId,
            'lines' => $moved,
            'total_quantity' => $totalQuantity,
        ], $fromBranch);

        Response::created([
            'transfer_id' => $transferId,
            'from_branch' => $fromBranch,
            'to_branch' => $toBranch,
            'requested_by' => $requestedBy ? [
                'id'   => $requestedBy['id'],
                'name' => $requestedBy['display_name'],
                'role' => $requestedBy['role'],
            ] : null,
            'lines' => $moved,
        ], 'Stock transfer completed');
    } catch (Throwable $e) {
        if ($toPdo->inTransaction()) $toPdo->rollBack();
        if ($fromPdo->inTransaction()) $fromPdo->rollBack();
        throw $e;
    }
});

// GET /inventory/transfer-requesters
route('GET', '/inventory/transfer-requesters', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'stock_controller', 'super_cashier'], true)) Response::forbidden();

    $branchId = inv_norm_branch_id((string) ($_GET['branch_id'] ?? $session['branch_id']));
    if ($branchId === '') Response::error('branch_id is required', 422);
    if (!in_array($branchId, Db::branches(), true)) Response::error('Invalid branch', 422);

    if (in_array($session['role'], ['manager', 'stock_controller'], true)) {
        Auth::assertBranchAccess($session['user_id'], $branchId);
    }

    $stmt = Db::auth()->prepare(
        "SELECT u.id,
                u.username,
                COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) AS full_name,
                r.name AS role,
                ub.branch_id
         FROM users u
         JOIN roles r ON r.id = u.role_id
         JOIN user_branches ub ON ub.user_id = u.id
         WHERE ub.branch_id = :branch_id
           AND u.active = TRUE
           AND r.name <> 'admin'
         ORDER BY full_name ASC"
    );
    $stmt->execute(['branch_id' => $branchId]);
    Response::success($stmt->fetchAll());
});

function inv_transfer_branch_where(string $branchId, string $direction, array &$params): string
{
    $params['branch_id'] = inv_norm_branch_id($branchId);
    $base = ' AND (st.from_branch = :branch_id OR st.to_branch = :branch_id)';
    $dir = strtolower(trim($direction));
    if ($dir === 'incoming') {
        return $base . ' AND st.to_branch = :branch_id';
    }
    if ($dir === 'outgoing') {
        return $base . ' AND st.from_branch = :branch_id';
    }
    return $base;
}

function inv_enrich_transfer_rows(array $rows, string $branchId, PDO $pdo): array
{
    $bid = inv_norm_branch_id($branchId);
    $transferIds = array_values(array_unique(array_map(static fn (array $r): string => (string) $r['transfer_id'], $rows)));
    $linesByTransfer = inv_fetch_transfer_lines_batch($pdo, $transferIds);
    foreach ($rows as &$row) {
        $tid = (string) $row['transfer_id'];
        $from = inv_norm_branch_id((string) ($row['from_branch'] ?? ''));
        $to = inv_norm_branch_id((string) ($row['to_branch'] ?? ''));
        if ($to === $bid && $from !== $bid) {
            $row['direction'] = 'incoming';
        } elseif ($from === $bid && $to !== $bid) {
            $row['direction'] = 'outgoing';
        } else {
            $row['direction'] = 'internal';
        }
        $row['items'] = $linesByTransfer[$tid] ?? [];
        $row['total_quantity'] = (float) $row['total_quantity'];
        $row['lines'] = (int) $row['lines'];
    }
    unset($row);
    return $rows;
}

// GET /inventory/transfers/recent — notification feed for current branch
route('GET', '/inventory/transfers/recent', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo = Db::branch($session['branch_id']);
    $branchId = inv_norm_branch_id((string) $session['branch_id']);
    $days = min(90, max(1, (int) ($_GET['days'] ?? 14)));
    $limit = min(50, max(5, (int) ($_GET['limit'] ?? 25)));
    $fromDate = (new DateTimeImmutable('now'))->modify('-' . $days . ' days')->format('Y-m-d');

    $params = ['from' => $fromDate, 'branch_id' => $branchId];
    $branchWhere = inv_transfer_branch_where($branchId, 'all', $params);

    $stmt = $pdo->prepare(
        "SELECT st.transfer_id,
                st.created_at,
                st.from_branch,
                st.to_branch,
                st.requested_by_name,
                st.requested_by_role,
                st.created_by_name,
                st.created_by_role,
                st.notes,
                st.lines,
                st.total_quantity
         FROM stock_transfers st
         WHERE DATE(st.created_at) >= :from
         {$branchWhere}
         ORDER BY st.created_at DESC
         LIMIT :lim"
    );
    foreach ($params as $k => $v) {
        $stmt->bindValue(":$k", $v);
    }
    $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
    $stmt->execute();
    $rows = inv_enrich_transfer_rows($stmt->fetchAll(PDO::FETCH_ASSOC), $branchId, $pdo);

    Response::success(['transfers' => $rows, 'days' => $days]);
});

// GET /inventory/transfers — branch transfer history (in/out of logged-in branch)
route('GET', '/inventory/transfers', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo = Db::branch($session['branch_id']);
    $branchId = inv_norm_branch_id((string) $session['branch_id']);

    $from = $_GET['from'] ?? date('Y-m-01');
    $to = $_GET['to'] ?? date('Y-m-d');
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $perPage = min(100, max(10, (int) ($_GET['per_page'] ?? 20)));
    $offset = ($page - 1) * $perPage;

    $direction = strtolower(trim((string) ($_GET['direction'] ?? 'all')));
    $where = 'WHERE DATE(st.created_at) BETWEEN :from AND :to';
    $params = ['from' => $from, 'to' => $to, 'branch_id' => $branchId];
    $where .= inv_transfer_branch_where($branchId, $direction, $params);
    $q = trim((string) ($_GET['q'] ?? ''));
    if ($q !== '') {
        $where .= " AND (
            st.transfer_id::text ILIKE :q OR
            COALESCE(st.notes, '') ILIKE :q OR
            COALESCE(st.created_by_name, '') ILIKE :q OR
            COALESCE(st.requested_by_name, '') ILIKE :q OR
            EXISTS (
                SELECT 1 FROM stock_transfer_lines stl
                WHERE stl.transfer_id = st.transfer_id
                  AND (
                    stl.product_name ILIKE :q OR
                    COALESCE(stl.sku, '') ILIKE :q
                  )
            )
        )";
        $params['q'] = '%' . $q . '%';
    }

    $countStmt = $pdo->prepare(
        "SELECT COUNT(*)
         FROM stock_transfers st
         $where"
    );
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();

    $stmt = $pdo->prepare(
        "SELECT st.transfer_id,
                st.created_at,
                st.from_branch,
                st.to_branch,
                st.requested_by_user_id,
                st.requested_by_name,
                st.requested_by_role,
                st.requested_by_branch,
                st.created_by_id,
                st.created_by_name,
                st.created_by_role,
                st.notes,
                st.lines,
                st.total_quantity
         FROM stock_transfers st
         $where
         ORDER BY st.created_at DESC
         LIMIT :lim OFFSET :off"
    );
    foreach ($params as $k => $v) {
        $stmt->bindValue(":$k", $v);
    }
    $stmt->bindValue(':lim', $perPage, PDO::PARAM_INT);
    $stmt->bindValue(':off', $offset, PDO::PARAM_INT);
    $stmt->execute();
    $rows = inv_enrich_transfer_rows($stmt->fetchAll(PDO::FETCH_ASSOC), $branchId, $pdo);

    Response::paginate($rows, $total, $page, $perPage);
});
