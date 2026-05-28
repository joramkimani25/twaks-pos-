<?php
declare(strict_types=1);

/**
 * POS-specific routes.
 *
 * GET  /pos/products            – merged product list across the 3 transfer branches
 * POST /inventory/pull-transfer – pull stock from another branch into the current one
 *
 * Note: inv_uuid4() and inv_transfer_allowed_branches() are defined in inventory.php
 *       which is loaded before this file.
 */

// GET /pos/products
route('GET', '/pos/products', function (array $p, array $body): void {
    $session   = Auth::require(true);
    $currentId = strtolower(trim((string) $session['branch_id']));
    $allowed   = ['kabucho_gee', 't_wakas', 't_two'];
    $names     = [
        'kabucho_gee' => 'Kabucho Gee',
        't_wakas'     => 'T-Wakas',
        't_two'       => 'T-Two',
    ];

    $q = trim((string) ($_GET['q'] ?? ''));

    // Helper: fetch products from one branch DB.
    // Own branch: all active products (including zero stock — e.g. just imported).
    // Other branches (transfer sources): in-stock only when not searching.
    $fetchFromBranch = static function (string $branchId, bool $isCurrentBranch) use ($q): array {
        $pdo    = Db::branch($branchId);
        $where  = ['ps.active = TRUE'];
        $params = [];
        if ($q !== '') {
            $where[]     = "(ps.name ILIKE :q OR ps.sku ILIKE :q)";
            $params['q'] = "%$q%";
        } elseif (!$isCurrentBranch) {
            $where[] = 'ps.on_hand > 0';
        }
        $whereStr = 'WHERE ' . implode(' AND ', $where);
        $limit    = $isCurrentBranch ? 500 : 150;
        $stmt = $pdo->prepare(
            "SELECT ps.id, ps.sku, ps.name, ps.unit,
                    ps.selling_price, ps.cost_price,
                    ps.min_stock_level, ps.on_hand, ps.active
             FROM   product_stock ps
             $whereStr
             ORDER  BY (ps.on_hand > 0) DESC, ps.name
             LIMIT  :lim"
        );
        $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
        foreach ($params as $k => $v) $stmt->bindValue(":$k", $v);
        $stmt->execute();
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    };

    // If the current branch is NOT one of the 3, just return own products.
    if (!in_array($currentId, $allowed, true)) {
        try {
            $rows = $fetchFromBranch($currentId, true);
        } catch (Throwable) {
            $rows = [];
        }
        foreach ($rows as &$r) {
            $r['branch_id']         = $currentId;
            $r['branch_name']       = $currentId;
            $r['is_current_branch'] = true;
        }
        unset($r);
        Response::success($rows);
        return;
    }

    // Merge products from all 3 branches
    $all = [];
    foreach ($allowed as $branchId) {
        try {
            foreach ($fetchFromBranch($branchId, $branchId === $currentId) as $row) {
                $row['branch_id']         = $branchId;
                $row['branch_name']       = $names[$branchId] ?? $branchId;
                $row['is_current_branch'] = ($branchId === $currentId);
                $all[] = $row;
            }
        } catch (Throwable) {
            // Skip unavailable branch
        }
    }

    // Current branch products first; within each group, alphabetical by name
    usort($all, static function (array $a, array $b) use ($currentId): int {
        $aCur = $a['is_current_branch'] ? 0 : 1;
        $bCur = $b['is_current_branch'] ? 0 : 1;
        if ($aCur !== $bCur) return $aCur <=> $bCur;
        return strcmp((string) $a['name'], (string) $b['name']);
    });

    Response::success($all);
});


// POST /inventory/pull-transfer
// Pulls stock from ANOTHER branch into the caller's current branch.
// Used by POS cashiers when selecting an item from a different shop.
route('POST', '/inventory/pull-transfer', function (array $p, array $body): void {
    $session  = Auth::require(true);
    if (!Auth::canTransferBetweenBranches($session['role'])) {
        Response::forbidden('Only managers, admins, and super cashiers can transfer stock between branches');
    }

    $toBranch   = strtolower(trim((string) $session['branch_id']));
    $fromBranch = strtolower(trim((string) ($body['from_branch_id'] ?? '')));
    $lines      = $body['lines'] ?? [];
    $notes      = trim((string) ($body['notes'] ?? ''));

    if ($fromBranch === '') Response::error('from_branch_id is required', 422);
    if ($fromBranch === $toBranch) Response::error('Source and destination must be different', 422);
    if (!in_array($fromBranch, Db::branches(), true)) Response::error('Invalid source branch', 422);
    if (!is_array($lines) || count($lines) === 0) Response::error('No lines provided', 422);

    $allowed = ['kabucho_gee', 't_wakas', 't_two'];
    if (!in_array($fromBranch, $allowed, true) || !in_array($toBranch, $allowed, true)) {
        Response::error('Pull transfers are only allowed between KABUCHO GEE, T-WAKAS and T-TWO', 422);
    }

    $fromPdo    = Db::branch($fromBranch);
    $toPdo      = Db::branch($toBranch);
    $transferId = inv_uuid4();
    $moved       = 0;
    $totalQty    = 0.0;
    $linesDetail = [];

    $fromPdo->beginTransaction();
    $toPdo->beginTransaction();

    try {
        foreach ($lines as $line) {
            $productId = trim((string) ($line['product_id'] ?? ''));
            $qty       = (float) ($line['quantity'] ?? 0);

            if ($productId === '') Response::error('product_id required', 422);
            if ($qty <= 0)         Response::error('quantity must be > 0', 422);

            $srcStmt = $fromPdo->prepare(
                "SELECT id, sku, name, category_id, unit, cost_price, selling_price,
                        min_stock_level, on_hand
                 FROM   product_stock
                 WHERE  id = :id AND active = TRUE"
            );
            $srcStmt->execute(['id' => $productId]);
            $src = $srcStmt->fetch(PDO::FETCH_ASSOC);
            if (!$src) Response::error("Product not found in source branch", 422);
            if ((float) $src['on_hand'] < $qty) {
                Response::error("Insufficient stock for {$src['name']}. Available: {$src['on_hand']}", 422);
            }

            // Resolve or create product in destination branch
            $dst = null;
            if (trim((string) ($src['sku'] ?? '')) !== '') {
                $bySkuStmt = $toPdo->prepare("SELECT id FROM products WHERE sku = :sku LIMIT 1");
                $bySkuStmt->execute(['sku' => $src['sku']]);
                $dst = $bySkuStmt->fetch(PDO::FETCH_ASSOC) ?: null;
            }
            if (!$dst) {
                $byNameStmt = $toPdo->prepare("SELECT id FROM products WHERE LOWER(name) = LOWER(:n) LIMIT 1");
                $byNameStmt->execute(['n' => $src['name']]);
                $dst = $byNameStmt->fetch(PDO::FETCH_ASSOC) ?: null;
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
                    'sku'  => trim((string) ($src['sku'] ?? '')) ?: ('POS-' . strtoupper(bin2hex(random_bytes(4)))),
                    'name' => $src['name'],
                    'cat'  => $src['category_id'] !== null ? (int) $src['category_id'] : null,
                    'unit' => $src['unit'] ?? 'pcs',
                    'cost' => (float) ($src['cost_price']     ?? 0),
                    'sell' => (float) ($src['selling_price']  ?? 0),
                    'min'  => (float) ($src['min_stock_level'] ?? 0),
                ]);
                $dstProductId = (string) $insDst->fetchColumn();
            } else {
                $dstProductId = (string) $dst['id'];
            }

            $fromPdo->prepare(
                "INSERT INTO stock_movements
                    (product_id, movement_type, quantity, unit_cost, reference_id, reference_type, notes, user_id)
                 VALUES (:pid, 'transfer_out', :qty, :cost, :ref, 'transfer', :notes, :uid)"
            )->execute([
                'pid'   => $productId,
                'qty'   => -$qty,
                'cost'  => (float) ($src['cost_price'] ?? 0),
                'ref'   => $transferId,
                'notes' => "POS pull → {$toBranch}" . ($notes !== '' ? " – {$notes}" : ''),
                'uid'   => $session['user_id'],
            ]);

            $toPdo->prepare(
                "INSERT INTO stock_movements
                    (product_id, movement_type, quantity, unit_cost, reference_id, reference_type, notes, user_id)
                 VALUES (:pid, 'transfer_in', :qty, :cost, :ref, 'transfer', :notes, :uid)"
            )->execute([
                'pid'   => $dstProductId,
                'qty'   => $qty,
                'cost'  => (float) ($src['cost_price'] ?? 0),
                'ref'   => $transferId,
                'notes' => "POS pull ← {$fromBranch}" . ($notes !== '' ? " – {$notes}" : ''),
                'uid'   => $session['user_id'],
            ]);

            $moved++;
            $totalQty += $qty;
            $linesDetail[] = [
                'dst_product_id' => $dstProductId,
                'src_product_id' => $productId,
                'name'           => $src['name'],
                'sku'            => $src['sku'] ?? null,
                'unit'           => $src['unit'] ?? 'pcs',
                'selling_price'  => (float) ($src['selling_price'] ?? 0),
                'cost_price'     => (float) ($src['cost_price'] ?? 0),
                'quantity'       => $qty,
            ];
        }

        $createdByName = trim((string) ($session['full_name'] ?? '')) !== ''
            ? trim((string) $session['full_name'])
            : (string) ($session['username'] ?? $session['user_id']);

        $meta = [
            'tid'                  => $transferId,
            'from_branch'          => $fromBranch,
            'to_branch'            => $toBranch,
            'requested_by_user_id' => null,
            'requested_by_name'    => null,
            'requested_by_role'    => null,
            'requested_by_branch'  => null,
            'created_by_id'        => $session['user_id'],
            'created_by_name'      => $createdByName,
            'created_by_role'      => $session['role'],
            'notes'                => ($notes !== '' ? $notes . ' ' : '') . '[POS pull]',
            'lines'                => $moved,
            'total_quantity'       => $totalQty,
        ];
        $metaSql =
            "INSERT INTO stock_transfers
                (transfer_id, from_branch, to_branch, requested_by_user_id, requested_by_name,
                 requested_by_role, requested_by_branch, created_by_id, created_by_name,
                 created_by_role, notes, lines, total_quantity)
             VALUES
                (:tid, :from_branch, :to_branch, :requested_by_user_id, :requested_by_name,
                 :requested_by_role, :requested_by_branch, :created_by_id, :created_by_name,
                 :created_by_role, :notes, :lines, :total_quantity)";
        $fromPdo->prepare($metaSql)->execute($meta);
        $toPdo->prepare($metaSql)->execute($meta);

        $transferLineRows = array_map(static fn (array $d): array => [
            'product_id' => (string) ($d['src_product_id'] ?? ''),
            'product_name' => (string) ($d['name'] ?? ''),
            'sku' => $d['sku'] ?? null,
            'unit' => (string) ($d['unit'] ?? 'pcs'),
            'quantity' => (float) ($d['quantity'] ?? 0),
        ], $linesDetail);
        inv_insert_transfer_lines($fromPdo, $transferId, $transferLineRows);
        inv_insert_transfer_lines($toPdo, $transferId, $transferLineRows);

        $toPdo->commit();
        $fromPdo->commit();

        Auth::audit($session['user_id'], 'pos_pull_transfer', 'stock_transfer', $transferId, [
            'from_branch' => $fromBranch,
            'to_branch'   => $toBranch,
            'lines'       => $moved,
            'total_qty'   => $totalQty,
        ], $toBranch);

        Response::created([
            'transfer_id'  => $transferId,
            'from_branch'  => $fromBranch,
            'to_branch'    => $toBranch,
            'lines'        => $moved,
            'lines_detail' => $linesDetail,
        ], 'Stock pulled successfully');

    } catch (Throwable $e) {
        if ($toPdo->inTransaction())   $toPdo->rollBack();
        if ($fromPdo->inTransaction()) $fromPdo->rollBack();
        throw $e;
    }
});
