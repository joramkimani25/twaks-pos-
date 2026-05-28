<?php
declare(strict_types=1);
function purchase_payment_status(float $total, float $paid, ?string $dueDate): string
{
    if ($total <= 0.0001 || $paid + 0.0001 >= $total) {
        return 'paid';
    }
    if ($paid > 0.0001) {
        return 'partial';
    }
    if ($dueDate !== null && $dueDate !== '' && $dueDate < date('Y-m-d')) {
        return 'overdue';
    }
    return 'unpaid';
}
function purchase_outstanding(float $total, float $paid): float
{
    return max(0, round($total - $paid, 2));
}
function purchase_append_payment(PDO $pdo, string $purchaseId, array $line, string $userId, ?string $note = null): void
{
    $pdo->prepare(
        "INSERT INTO purchase_payments (purchase_id, method, amount, reference, note, paid_by)
         VALUES (:pid, :method, :amount, :ref, :note, :uid)"
    )->execute([
        'pid'    => $purchaseId,
        'method' => payment_normalize_method((string) $line['method']),
        'amount' => $line['amount'],
        'ref'    => $line['reference'],
        'note'   => $note,
        'uid'    => $userId,
    ]);
}
function purchase_row_payload(array $row): array
{
    $total = (float) ($row['total'] ?? 0);
    $paid  = (float) ($row['paid_amount'] ?? 0);
    $due   = $row['due_date'] ?? null;
    $row['outstanding_amount'] = purchase_outstanding($total, $paid);
    $row['supplier_payment_status'] = purchase_payment_status($total, $paid, $due ? (string) $due : null);
    return $row;
}
// GET /purchases
route('GET', '/purchases', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);
    $page    = max(1, (int) ($_GET['page']     ?? 1));
    $perPage = min(100, max(10, (int) ($_GET['per_page'] ?? 20)));
    $offset  = ($page - 1) * $perPage;
    $from    = $_GET['from'] ?? date('Y-m-01');
    $to      = $_GET['to']   ?? date('Y-m-d');
    $fromJoin = "FROM purchases pu LEFT JOIN suppliers s ON s.id = pu.supplier_id";
    $where = "WHERE DATE(pu.created_at) BETWEEN :from AND :to";
    $params = ['from' => $from, 'to' => $to];
    $q = trim((string) ($_GET['q'] ?? ''));
    if ($q !== '') {
        $where .= " AND (
            pu.reference_no ILIKE :q OR
            COALESCE(s.name, '') ILIKE :q OR
            COALESCE(pu.notes, '') ILIKE :q
        )";
        $params['q'] = '%' . $q . '%';
    }
    $payFilter = strtolower(trim((string) ($_GET['payment_status'] ?? '')));
    if ($payFilter === 'unpaid') {
        $where .= " AND COALESCE(pu.paid_amount, 0) + 0.0001 < pu.total";
    } elseif ($payFilter === 'overdue') {
        $where .= " AND COALESCE(pu.paid_amount, 0) + 0.0001 < pu.total
                    AND pu.due_date IS NOT NULL AND pu.due_date < CURRENT_DATE";
    }
    $countStmt = $pdo->prepare("SELECT COUNT(*) $fromJoin $where");
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();
    $stmt = $pdo->prepare(
        "SELECT pu.id, pu.reference_no, pu.total, pu.paid_amount, pu.due_date, pu.payment_terms_days,
                pu.payment_method, pu.status, pu.created_at, pu.notes,
                s.name AS supplier_name,
                (SELECT COUNT(*)::int FROM purchase_lines pl WHERE pl.purchase_id = pu.id) AS line_count
         $fromJoin
         $where
         ORDER  BY pu.created_at DESC
         LIMIT  :lim OFFSET :off"
    );
    foreach ($params as $k => $v) {
        $stmt->bindValue(":$k", $v);
    }
    $stmt->bindValue(':lim',  $perPage, PDO::PARAM_INT);
    $stmt->bindValue(':off',  $offset,  PDO::PARAM_INT);
    $stmt->execute();
    $rows = array_map('purchase_row_payload', $stmt->fetchAll(PDO::FETCH_ASSOC));
    Response::paginate($rows, $total, $page, $perPage);
});
// GET /purchases/{id}
route('GET', '/purchases/{id}', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);
    $stmt = $pdo->prepare(
        "SELECT pu.*, s.name AS supplier_name, s.phone AS supplier_phone
         FROM   purchases pu
         LEFT   JOIN suppliers s ON s.id = pu.supplier_id
         WHERE  pu.id = :id"
    );
    $stmt->execute(['id' => $p['id']]);
    $purchase = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$purchase) Response::notFound('Purchase not found');
    $purchase = purchase_row_payload($purchase);
    $lines = $pdo->prepare(
        "SELECT pl.*, prod.sku,
                COALESCE(ps.on_hand, 0) AS on_hand,
                prod.cost_price AS current_cost_price,
                prod.selling_price AS current_selling_price
         FROM   purchase_lines pl
         LEFT   JOIN products prod ON prod.id = pl.product_id
         LEFT   JOIN product_stock ps ON ps.id = pl.product_id
         WHERE  pl.purchase_id = :pid"
    );
    $lines->execute(['pid' => $p['id']]);
    $purchase['lines'] = $lines->fetchAll();
    $payments = $pdo->prepare(
        "SELECT pp.id, pp.method, pp.amount, pp.reference, pp.note, pp.paid_by, pp.created_at
         FROM purchase_payments pp
         WHERE pp.purchase_id = :pid
         ORDER BY pp.created_at ASC"
    );
    $payments->execute(['pid' => $p['id']]);
    $purchase['payments'] = $payments->fetchAll();
    Response::success($purchase);
});
// POST /purchases/{id}/pay — settle supplier balance on a credit GRN
route('POST', '/purchases/{id}/pay', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'stock_controller'], true)) {
        Response::forbidden();
    }
    $pdo = Db::branch($session['branch_id']);
    $pdo->beginTransaction();
    try {
        $st = $pdo->prepare(
            "SELECT id, reference_no, total, COALESCE(paid_amount, 0) AS paid_amount, status
             FROM purchases WHERE id = :id FOR UPDATE"
        );
        $st->execute(['id' => $p['id']]);
        $purchase = $st->fetch(PDO::FETCH_ASSOC);
        if (!$purchase) {
            $pdo->rollBack();
            Response::notFound('Purchase not found');
        }
        if (($purchase['status'] ?? '') === 'cancelled') {
            $pdo->rollBack();
            Response::error('Cannot pay a cancelled GRN', 422);
        }
        $outstanding = purchase_outstanding((float) $purchase['total'], (float) $purchase['paid_amount']);
        if ($outstanding <= 0.0001) {
            $pdo->rollBack();
            Response::error('This GRN is already fully paid', 422);
        }
        $paymentLines = payment_parse_settlement_lines($body, false, null);
        payment_validate_settlement_references($paymentLines);
        $payTotal = round(array_sum(array_column($paymentLines, 'amount')), 2);
        if ($payTotal <= 0) {
            $pdo->rollBack();
            Response::error('Payment amount must be greater than 0', 422);
        }
        if ($payTotal - $outstanding > 0.02) {
            $pdo->rollBack();
            Response::error(
                'Payment total (' . number_format($payTotal, 2) . ') exceeds amount due (' . number_format($outstanding, 2) . ')',
                422
            );
        }
        $note = trim((string) ($body['note'] ?? ''));
        foreach ($paymentLines as $line) {
            purchase_append_payment($pdo, (string) $purchase['id'], $line, (string) $session['user_id'], $note !== '' ? $note : null);
        }
        $newPaid = round((float) $purchase['paid_amount'] + $payTotal, 2);
        $pdo->prepare('UPDATE purchases SET paid_amount = :paid WHERE id = :id')->execute([
            'paid' => $newPaid,
            'id'   => $purchase['id'],
        ]);
        $dueStmt = $pdo->prepare('SELECT due_date FROM purchases WHERE id = :id');
        $dueStmt->execute(['id' => $purchase['id']]);
        $dueDate = $dueStmt->fetchColumn();
        $dueDate = $dueDate ? (string) $dueDate : null;
        $pdo->commit();
        Auth::audit(
            $session['user_id'],
            'pay_purchase',
            'purchase',
            (string) $purchase['id'],
            ['amount' => $payTotal, 'reference_no' => $purchase['reference_no']],
            $session['branch_id']
        );
        Response::success([
            'paid_amount'          => $newPaid,
            'outstanding_amount'   => purchase_outstanding((float) $purchase['total'], $newPaid),
            'supplier_payment_status' => purchase_payment_status((float) $purchase['total'], $newPaid, $dueDate),
        ], 'Supplier payment recorded');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});
// POST /purchases
route('POST', '/purchases', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'stock_controller'], true)) Response::forbidden();
    $lines = $body['lines'] ?? [];
    if (empty($lines)) Response::error('No purchase lines');
    $targetBranchId = strtolower(trim((string) ($body['branch_id'] ?? '')));
    if ($targetBranchId === '' || $targetBranchId === strtolower((string) $session['branch_id'])) {
        $targetBranchId = (string) $session['branch_id'];
    } else {
        if (!in_array($targetBranchId, Db::branches(), true)) {
            Response::error('Invalid branch', 422);
        }
        if ($session['role'] !== 'admin') {
            Auth::assertBranchAccess((string) $session['user_id'], $targetBranchId);
        }
    }
    $paymentMethod = strtolower(trim((string) ($body['payment_method'] ?? 'credit')));
    if (!in_array($paymentMethod, ['credit', 'cash', 'mpesa', 'bank'], true)) {
        Response::error('payment_method must be credit, cash, mpesa or bank');
    }
    $paymentReference = trim((string) ($body['payment_reference'] ?? ''));
    if (in_array($paymentMethod, ['mpesa', 'bank'], true) && $paymentReference === '') {
        Response::error('Reference is required for ' . payment_method_label($paymentMethod), 422);
    }
    $termsDays = max(1, (int) ($body['payment_terms_days'] ?? 30));
    $dueDate = null;
    if ($paymentMethod === 'credit') {
        if (!empty($body['due_date'])) {
            $dueDate = (string) $body['due_date'];
        } else {
            $dueDate = (new DateTimeImmutable('now'))->modify('+' . $termsDays . ' days')->format('Y-m-d');
        }
    }
    $pdo = Db::branch($targetBranchId);
    $pdo->beginTransaction();
    try {
        // Resolve supplier
        $supplierId = null;
        if (!empty($body['supplier_name'])) {
            $ss = $pdo->prepare(
                "INSERT INTO suppliers (name, phone) VALUES (:n, :ph) ON CONFLICT DO NOTHING RETURNING id"
            );
            $ss->execute(['n' => trim($body['supplier_name']), 'ph' => trim($body['supplier_phone'] ?? '')]);
            $row = $ss->fetch();
            if (!$row) {
                $ss2 = $pdo->prepare("SELECT id FROM suppliers WHERE name = :n");
                $ss2->execute(['n' => trim($body['supplier_name'])]);
                $row = $ss2->fetch();
            }
            $supplierId = $row['id'] ?? null;
        }
        $refNo     = trim($body['reference_no'] ?? '') ?: ('GRN-' . date('Ymd') . '-' . random_int(1000, 9999));
        $subtotal  = 0.0;
        $procLines = [];
        foreach ($lines as $line) {
            $productId = trim((string) ($line['product_id'] ?? ''));
            $lineName  = trim((string) ($line['product_name'] ?? ''));
            $qty       = (float) $line['quantity'];
            $unitCost  = array_key_exists('unit_cost', $line) ? (float) $line['unit_cost'] : 0.0;
            $sellPrice = array_key_exists('selling_price', $line) ? (float) $line['selling_price'] : 0.0;
            if ($qty <= 0) Response::error('quantity must be greater than 0', 422);
            if ($unitCost < 0 || $sellPrice < 0) Response::error('Prices cannot be negative', 422);
            if ($unitCost > 0 && $sellPrice > 0 && $sellPrice < $unitCost) {
                Response::error('Selling price cannot be below buy price', 422);
            }
            $product = null;
            if ($productId !== '') {
                $ps = $pdo->prepare(
                    "SELECT id, name, cost_price, selling_price FROM products WHERE id = :id AND active = TRUE"
                );
                $ps->execute(['id' => $productId]);
                $product = $ps->fetch();
                if (!$product) Response::error("Product $productId not found", 422);
                if ($unitCost <= 0) $unitCost = (float) ($product['cost_price'] ?? 0);
                if ($sellPrice <= 0) $sellPrice = (float) ($product['selling_price'] ?? 0);
            } else {
                if ($lineName === '') Response::error('product_name is required when product_id is missing', 422);
                $byName = $pdo->prepare("SELECT id, name FROM products WHERE LOWER(name) = LOWER(:n) AND active = TRUE LIMIT 1");
                $byName->execute(['n' => $lineName]);
                $product = $byName->fetch();
                if (!$product) {
                    if ($unitCost <= 0) Response::error("Buy price required for new product: {$lineName}", 422);
                    if ($sellPrice <= 0) Response::error("Sell price required for new product: {$lineName}", 422);
                    $sku = 'NEW-' . strtoupper(substr(preg_replace('/[^A-Z0-9]/i', '', $lineName), 0, 8)) . '-' . random_int(1000, 9999);
                    $ins = $pdo->prepare(
                        "INSERT INTO products (sku, name, unit, cost_price, selling_price, min_stock_level, active)
                         VALUES (:sku, :name, :unit, :cost, :sell, 0, TRUE)
                         RETURNING id, name"
                    );
                    $ins->execute([
                        'sku'  => $sku,
                        'name' => $lineName,
                        'unit' => trim((string) ($line['unit'] ?? 'pcs')) ?: 'pcs',
                        'cost' => max(0, $unitCost),
                        'sell' => max(0, $sellPrice),
                    ]);
                    $product = $ins->fetch();
                }
                $productId = (string) $product['id'];
            }
            if ($sellPrice <= 0 && $unitCost > 0) {
                Response::error("Selling price required for {$product['name']}", 422);
            }
            $lineTotal = round($qty * $unitCost, 2);
            $subtotal += $lineTotal;
            $procLines[] = [
                'product_id'    => $productId,
                'product_name'  => $product['name'],
                'quantity'      => $qty,
                'unit_cost'     => $unitCost,
                'selling_price' => $sellPrice,
                'line_total'    => $lineTotal,
            ];
        }
        $paidAtReceipt = $paymentMethod !== 'credit';
        $initialPaid   = $paidAtReceipt ? $subtotal : 0.0;
        $purchaseStmt = $pdo->prepare(
            "INSERT INTO purchases
                (reference_no, supplier_id, received_by, payment_method, subtotal, total, paid_amount, due_date, payment_terms_days, notes)
             VALUES (:ref, :sid, :uid, :pm, :sub, :total, :paid, :due, :terms, :notes)
             RETURNING id"
        );
        $purchaseStmt->execute([
            'ref'   => $refNo,
            'sid'   => $supplierId,
            'uid'   => $session['user_id'],
            'pm'    => $paymentMethod,
            'sub'   => $subtotal,
            'total' => $subtotal,
            'paid'  => $initialPaid,
            'due'   => $dueDate,
            'terms' => $paymentMethod === 'credit' ? $termsDays : null,
            'notes' => trim($body['notes'] ?? ''),
        ]);
        $purchaseId = $purchaseStmt->fetchColumn();
        if ($paidAtReceipt && $subtotal > 0) {
            purchase_append_payment($pdo, (string) $purchaseId, [
                'method'    => $paymentMethod,
                'amount'    => $subtotal,
                'reference' => $paymentReference !== '' ? $paymentReference : null,
            ], (string) $session['user_id'], 'Paid at GRN receipt');
        }
        foreach ($procLines as $line) {
            $pdo->prepare(
                "INSERT INTO purchase_lines (purchase_id, product_id, product_name, quantity, unit_cost, selling_price, line_total)
                 VALUES (:pid, :prodid, :pname, :qty, :cost, :sell, :total)"
            )->execute([
                'pid'   => $purchaseId,
                'prodid'=> $line['product_id'],
                'pname' => $line['product_name'],
                'qty'   => $line['quantity'],
                'cost'  => $line['unit_cost'],
                'sell'  => $line['selling_price'],
                'total' => $line['line_total'],
            ]);
            $pdo->prepare(
                "INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, reference_id, reference_type, user_id)
                 VALUES (:pid, 'purchase', :qty, :cost, :ref, 'purchase', :uid)"
            )->execute([
                'pid'  => $line['product_id'],
                'qty'  => $line['quantity'],
                'cost' => $line['unit_cost'],
                'ref'  => $purchaseId,
                'uid'  => $session['user_id'],
            ]);
            $pdo->prepare(
                "UPDATE products SET cost_price = :cost, selling_price = :sell, updated_at = NOW() WHERE id = :id"
            )->execute([
                'cost' => $line['unit_cost'],
                'sell' => $line['selling_price'],
                'id'   => $line['product_id'],
            ]);
        }
        $pdo->commit();
        Auth::audit(
            $session['user_id'],
            'create_purchase',
            'purchase',
            (string) $purchaseId,
            ['total' => $subtotal, 'branch_id' => $targetBranchId],
            $targetBranchId
        );
        Response::created([
            'id'                      => $purchaseId,
            'reference_no'            => $refNo,
            'total'                   => $subtotal,
            'paid_amount'             => $initialPaid,
            'due_date'                => $dueDate,
            'branch_id'               => $targetBranchId,
            'supplier_payment_status' => purchase_payment_status($subtotal, $initialPaid, $dueDate),
        ], 'Purchase/GRN recorded');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});
