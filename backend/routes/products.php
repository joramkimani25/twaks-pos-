<?php
declare(strict_types=1);

// GET /products
route('GET', '/products', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $q       = trim($_GET['q']        ?? '');
    $catId   = trim($_GET['category'] ?? '');
    $page    = max(1, (int) ($_GET['page']     ?? 1));
    $perPage = min(200, max(10, (int) ($_GET['per_page'] ?? 50)));
    $offset  = ($page - 1) * $perPage;

    // Treat '1' or missing as active=true; '0' as active=false
    $activeRaw = $_GET['active'] ?? '1';
    $activeSQL = ($activeRaw === '0') ? 'FALSE' : 'TRUE';

    // Build dynamic WHERE (all using ps. alias from product_stock view)
    $where  = ["ps.active = $activeSQL"];
    $params = [];

    if ($q !== '') {
        $where[]     = '(ps.name ILIKE :q OR ps.sku ILIKE :q)';
        $params['q'] = "%$q%";
    }
    if ($catId !== '') {
        $where[]       = 'ps.category_id = :cat';
        $params['cat'] = (int) $catId;
    }

    $whereStr = 'WHERE ' . implode(' AND ', $where);

    // Count
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM product_stock ps $whereStr");
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();

    // Fetch page
    $stmt = $pdo->prepare(
        "SELECT ps.id, ps.sku, ps.name, ps.unit, ps.selling_price, ps.cost_price,
                ps.min_stock_level, ps.active, ps.on_hand,
                c.name AS category
         FROM   product_stock ps
         LEFT   JOIN categories c ON c.id = ps.category_id
         $whereStr
         ORDER  BY ps.name
         LIMIT  :lim OFFSET :off"
    );
    $stmt->bindValue(':lim', $perPage, PDO::PARAM_INT);
    $stmt->bindValue(':off', $offset,  PDO::PARAM_INT);
    foreach ($params as $key => $val) {
        $stmt->bindValue(":$key", $val);
    }
    $stmt->execute();

    Response::paginate($stmt->fetchAll(), $total, $page, $perPage);
});

// GET /products/categories
route('GET', '/products/categories', function (array $p, array $body): void {
    $session = Auth::require(true);
    $rows    = Db::branch($session['branch_id'])
        ->query("SELECT id, name FROM categories ORDER BY name")
        ->fetchAll();
    Response::success($rows);
});

// GET /products/{id}
route('GET', '/products/{id}', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $stmt = $pdo->prepare(
        "SELECT ps.*, c.name AS category
         FROM   product_stock ps
         LEFT   JOIN categories c ON c.id = ps.category_id
         WHERE  ps.id = :id"
    );
    $stmt->execute(['id' => $p['id']]);
    $product = $stmt->fetch();
    if (!$product) Response::notFound('Product not found');

    Response::success($product);
});

// POST /products
route('POST', '/products', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (in_array($session['role'], ['cashier', 'super_cashier'], true)) {
        Response::error('To add products, contact your manager or supervisor.', 403);
    }
    if (!in_array($session['role'], ['admin', 'manager', 'stock_controller'], true)) {
        Response::forbidden();
    }
    $pdo = Db::branch($session['branch_id']);

    $name  = trim($body['name'] ?? '');
    $price = (float) ($body['selling_price'] ?? 0);
    if (!$name) Response::error('name is required');
    if ($price <= 0) Response::error('selling_price must be greater than 0');

    // Auto-generate SKU
    $sku = trim($body['sku'] ?? '') ?: strtoupper(substr(preg_replace('/[^A-Z0-9]/i', '', $name), 0, 8)) . '-' . random_int(1000, 9999);

    // Category: by id or create by name
    $catId = null;
    if (!empty($body['category_id'])) {
        $catId = (int) $body['category_id'];
        $chk   = $pdo->prepare("SELECT id FROM categories WHERE id = :id");
        $chk->execute(['id' => $catId]);
        if (!$chk->fetch()) $catId = null;
    }
    if (!$catId && !empty($body['category_name'])) {
        $catName = trim($body['category_name']);
        $ins     = $pdo->prepare(
            "INSERT INTO categories (name) VALUES (:n) ON CONFLICT (name) DO UPDATE SET name=EXCLUDED.name RETURNING id"
        );
        $ins->execute(['n' => $catName]);
        $catId = (int) $ins->fetchColumn();
    }

    $openingQty = (float) ($body['on_hand'] ?? 0);

    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare(
            "INSERT INTO products (sku, name, description, category_id, unit, cost_price, selling_price, min_stock_level)
             VALUES (:sku, :name, :desc, :cat, :unit, :cost, :sell, :min)
             RETURNING id"
        );
        $stmt->execute([
            'sku'  => $sku,
            'name' => $name,
            'desc' => trim($body['description'] ?? ''),
            'cat'  => $catId,
            'unit' => trim($body['unit'] ?? 'pcs'),
            'cost' => (float) ($body['cost_price'] ?? 0),
            'sell' => $price,
            'min'  => (float) ($body['min_stock_level'] ?? 0),
        ]);
        $id = $stmt->fetchColumn();

        // If initial on-hand is provided, record it as an opening movement.
        if ($openingQty != 0.0) {
            $pdo->prepare(
                "INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, reference_type, notes, user_id)
                 VALUES (:pid, 'opening', :qty, :unit_cost, 'product_create', :notes, :uid)"
            )->execute([
                'pid' => $id,
                'qty' => $openingQty,
                'unit_cost' => (float) ($body['cost_price'] ?? 0),
                'notes' => 'Opening stock from product create',
                'uid' => $session['user_id'],
            ]);
        }

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    Auth::audit($session['user_id'], 'create_product', 'product', (string) $id, $body, $session['branch_id']);
    Response::created(['id' => $id], 'Product created');
});

// PUT /products/{id}
route('PUT', '/products/{id}', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'stock_controller'], true)) {
        Response::forbidden();
    }
    $pdo = Db::branch($session['branch_id']);

    $chk = $pdo->prepare("SELECT id FROM products WHERE id = :id");
    $chk->execute(['id' => $p['id']]);
    if (!$chk->fetch()) Response::notFound('Product not found');

    $fields = [];
    $params = ['id' => $p['id']];

    foreach (['name', 'description', 'unit', 'sku'] as $f) {
        if (array_key_exists($f, $body)) {
            $fields[]   = "$f = :$f";
            $params[$f] = trim((string) $body[$f]);
        }
    }
    foreach (['selling_price', 'cost_price', 'min_stock_level'] as $f) {
        if (array_key_exists($f, $body)) {
            $fields[]   = "$f = :$f";
            $params[$f] = (float) $body[$f];
        }
    }
    if (array_key_exists('active', $body)) {
        $fields[]         = 'active = :active';
        $params['active'] = $body['active'] ? 'TRUE' : 'FALSE';
    }
    if (array_key_exists('category_id', $body)) {
        $fields[]      = 'category_id = :cat';
        $params['cat'] = $body['category_id'] ? (int) $body['category_id'] : null;
    }
    if (array_key_exists('category_name', $body)) {
        $catName = trim((string) $body['category_name']);
        if ($catName === '') {
            $fields[] = 'category_id = NULL';
        } else {
            $ins = $pdo->prepare(
                "INSERT INTO categories (name) VALUES (:n) ON CONFLICT (name) DO UPDATE SET name=EXCLUDED.name RETURNING id"
            );
            $ins->execute(['n' => $catName]);
            $fields[]      = 'category_id = :cat';
            $params['cat'] = (int) $ins->fetchColumn();
        }
    }

    $pdo->beginTransaction();
    try {
        if ($fields) {
            $fields[] = 'updated_at = NOW()';
            $pdo->prepare("UPDATE products SET " . implode(', ', $fields) . " WHERE id = :id")
                ->execute($params);
        }

        if (array_key_exists('on_hand', $body)) {
            $target = (float) $body['on_hand'];
            $curStmt = $pdo->prepare("SELECT COALESCE(on_hand, 0) AS on_hand FROM product_stock WHERE id = :id");
            $curStmt->execute(['id' => $p['id']]);
            $current = (float) ($curStmt->fetchColumn() ?: 0.0);
            $delta   = round($target - $current, 2);
            if (abs($delta) > 0.00001) {
                $cost = array_key_exists('cost_price', $body) ? (float) $body['cost_price'] : null;
                if ($cost === null) {
                    $cStmt = $pdo->prepare("SELECT cost_price FROM products WHERE id = :id");
                    $cStmt->execute(['id' => $p['id']]);
                    $cost = (float) ($cStmt->fetchColumn() ?: 0);
                }
                $pdo->prepare(
                    "INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, reference_type, notes, user_id)
                     VALUES (:pid, 'adjustment', :qty, :cost, 'product_edit', :notes, :uid)"
                )->execute([
                    'pid'   => $p['id'],
                    'qty'   => $delta,
                    'cost'  => $cost > 0 ? $cost : null,
                    'notes' => 'Stock set from product edit',
                    'uid'   => $session['user_id'],
                ]);
            }
        }

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    Auth::audit($session['user_id'], 'update_product', 'product', $p['id'], $body, $session['branch_id']);
    Response::success(null, 'Product updated');
});

// DELETE /products/{id}
route('DELETE', '/products/{id}', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager'], true)) Response::forbidden();
    $pdo = Db::branch($session['branch_id']);

    $chk = $pdo->prepare("SELECT id, name FROM products WHERE id = :id");
    $chk->execute(['id' => $p['id']]);
    $product = $chk->fetch(PDO::FETCH_ASSOC);
    if (!$product) Response::notFound('Product not found');

    // Force-delete product and dependent history rows.
    $pdo->beginTransaction();
    try {
        $deletes = [
            "DELETE FROM stock_movements WHERE product_id = :id",
            "DELETE FROM sale_lines WHERE product_id = :id",
            "DELETE FROM purchase_lines WHERE product_id = :id",
            "DELETE FROM stock_adjustment_lines WHERE product_id = :id",
            "DELETE FROM products WHERE id = :id",
        ];
        foreach ($deletes as $sql) {
            $pdo->prepare($sql)->execute(['id' => $p['id']]);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    Auth::audit(
        $session['user_id'],
        'delete_product',
        'product',
        $p['id'],
        ['mode' => 'force_delete_with_history'],
        $session['branch_id']
    );
    Response::success(null, 'Product permanently deleted');
});
