<?php
declare(strict_types=1);

/** ── Helpers ──────────────────────────────────────────────────────────────── */

function bo_period_bounds(?string $fromRaw, ?string $toRaw): array
{
    $fromRaw = trim($fromRaw ?? '') ?: date('Y-m-d', strtotime('-30 days'));
    $toRaw   = trim($toRaw ?? '') ?: date('Y-m-d');

    try {
        $from = new DateTimeImmutable($fromRaw . ' 00:00:00');
        $to   = new DateTimeImmutable($toRaw . ' 23:59:59');
    } catch (Throwable $e) {
        Response::error('Invalid date range');
        exit;
    }

    if ($from > $to) {
        Response::error('from must be before or equal to to');
        exit;
    }

    return [$from->format('Y-m-d H:i:s'), $to->format('Y-m-d H:i:s'), $from->format('Y-m-d'), $to->format('Y-m-d')];
}

/** @return array<string,string> id => display name */
function bo_branch_labels(): array
{
    $map = [];
    foreach (Db::branchRows() as $r) {
        $map[$r['id']] = $r['name'];
    }
    return $map;
}

/** @return string[] branch keys */
function bo_resolve_branch_keys_from_query(?string $param): array
{
    $keys   = Db::branches();
    $branch = strtolower(trim($param ?? 'all'));
    if ($branch === '' || $branch === 'all') {
        return $keys;
    }
    if (!in_array($branch, $keys, true)) {
        Response::error('Invalid branch_id');
        exit;
    }
    return [$branch];
}

/** @param mixed[] $ids */
function bo_resolve_branch_keys_from_body(array $ids): array
{
    $keys = Db::branches();
    if (!$ids) {
        Response::error('branch_ids is required');
        exit;
    }
    foreach ($ids as $id) {
        if (strtolower(trim((string) $id)) === 'all') {
            return $keys;
        }
    }
    $out = [];
    foreach ($ids as $id) {
        $id = trim((string) $id);
        if (!in_array($id, $keys, true)) {
            Response::error('Invalid branch id: ' . $id);
            exit;
        }
        $out[] = $id;
    }
    return array_values(array_unique($out));
}

function bo_megapay_configured(): bool
{
    $k = getenv('MEGAPAY_CONSUMER_KEY');
    $s = getenv('MEGAPAY_CONSUMER_SECRET');
    $c = getenv('MEGAPAY_SHORTCODE');
    return ($k !== false && trim((string) $k) !== '')
        && ($s !== false && trim((string) $s) !== '')
        && ($c !== false && trim((string) $c) !== '');
}

function bo_ensure_category(PDO $pdo, string $name): int
{
    $name = trim($name) !== '' ? trim($name) : 'Imported';
    $pdo->prepare('INSERT INTO categories (name) VALUES (:n) ON CONFLICT (name) DO NOTHING')
        ->execute(['n' => $name]);
    $st = $pdo->prepare('SELECT id FROM categories WHERE name = :n');
    $st->execute(['n' => $name]);
    return (int) $st->fetchColumn();
}

/**
 * @param array<string,mixed> $row
 * @return array{created:bool,updated:bool,stock_added:bool,sku:string}
 */
function bo_import_product_row(PDO $pdo, array $row): array
{
    $name = trim((string) ($row['name'] ?? ''));
    if ($name === '') {
        Response::error('Each row must include a non-empty name');
        exit;
    }

    $skuIn = trim((string) ($row['sku'] ?? ''));
    $sell  = (float) ($row['selling_price'] ?? 0);
    $cost  = (float) ($row['cost_price'] ?? 0);
    if ($sell <= 0 && $cost <= 0) {
        Response::error("Invalid prices for product: {$name}");
        exit;
    }
    if ($cost <= 0 && $sell > 0) {
        $cost = round($sell * 0.70, 2);
    }
    if ($sell <= 0 && $cost > 0) {
        $sell = round($cost / 0.70, 2);
    }

    $qty  = max(0, (float) ($row['quantity'] ?? 0));
    $unit = trim((string) ($row['unit'] ?? '')) ?: 'pcs';
    $cat  = bo_ensure_category($pdo, trim((string) ($row['category'] ?? '')));

    $productId = null;
    $sku       = $skuIn;
    if ($sku !== '') {
        $chk = $pdo->prepare('SELECT id FROM products WHERE sku = :sku');
        $chk->execute(['sku' => $sku]);
        $productId = $chk->fetchColumn() ?: null;
    }

    $created = false;
    $updated = false;

    if (!$productId) {
        if ($sku === '') {
            $sku = 'BO-' . bin2hex(random_bytes(6));
        }
        $ins = $pdo->prepare(
            'INSERT INTO products (sku, name, category_id, unit, cost_price, selling_price, min_stock_level)
             VALUES (:sku, :name, :cat, :unit, :cost, :sell, 0)
             RETURNING id'
        );
        $ins->execute([
            'sku'  => $sku,
            'name' => $name,
            'cat'  => $cat,
            'unit' => $unit,
            'cost' => $cost,
            'sell' => $sell,
        ]);
        $productId = $ins->fetchColumn();
        $created   = true;
    } else {
        if ($unit !== '') {
            $pdo->prepare(
                'UPDATE products SET selling_price = :sell, cost_price = :cost, unit = :unit, updated_at = NOW() WHERE id = :id'
            )->execute([
                'sell' => $sell,
                'cost' => $cost,
                'unit' => $unit,
                'id'   => $productId,
            ]);
        } else {
            $pdo->prepare(
                'UPDATE products SET selling_price = :sell, cost_price = :cost, updated_at = NOW() WHERE id = :id'
            )->execute([
                'sell' => $sell,
                'cost' => $cost,
                'id'   => $productId,
            ]);
        }
        $updated = true;
    }

    $stockAdded = false;
    if ($qty > 0) {
        $pdo->prepare(
            "INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, notes)
             VALUES (:pid, 'adjustment', :qty, :cost, 'Back office bulk import')"
        )->execute([
            'pid'  => $productId,
            'qty'  => $qty,
            'cost' => $cost,
        ]);
        $stockAdded = true;
    }

    return [
        'created'     => $created,
        'updated'     => $updated,
        'stock_added' => $stockAdded,
        'sku'         => $sku,
    ];
}

/** Parse CSV text into associative rows using first line as headers. */
function bo_parse_csv_rows(string $text): array
{
    $text = trim($text);
    if ($text === '') {
        return [];
    }
    $lines = preg_split('/\r\n|\r|\n/', $text);
    if (!$lines || count($lines) < 2) {
        return [];
    }

    $headers = str_getcsv(array_shift($lines));
    $headers = array_map(static fn ($h) => strtolower(trim((string) $h)), $headers);

    $aliases = [
        'product'        => 'name',
        'product_name'   => 'name',
        'item'           => 'name',
        'sell'           => 'selling_price',
        'price'          => 'selling_price',
        'retail'         => 'selling_price',
        'cost'           => 'cost_price',
        'qty'            => 'quantity',
        'stock'          => 'quantity',
        'on_hand'        => 'quantity',
        'uom'            => 'unit',
    ];

    $rows = [];
    foreach ($lines as $line) {
        $line = trim($line);
        if ($line === '') {
            continue;
        }
        $cols = str_getcsv($line);
        $row  = [];
        foreach ($headers as $i => $key) {
            if ($key === '') {
                continue;
            }
            if (isset($aliases[$key])) {
                $key = $aliases[$key];
            }
            $row[$key] = $cols[$i] ?? '';
        }
        if ($row) {
            $rows[] = $row;
        }
    }

    return $rows;
}

/** ── Routes ───────────────────────────────────────────────────────────────── */

route('GET', '/backoffice/meta', function (array $p, array $body): void {
    Auth::requireRole(['admin'], false);
    $labels = bo_branch_labels();
    $list    = [];
    foreach (Db::branches() as $id) {
        $list[] = ['id' => $id, 'name' => $labels[$id] ?? $id];
    }
    Response::success([
        'branches' => $list,
        'integrations' => [
            'megapay_configured' => bo_megapay_configured(),
        ],
    ]);
});

route('GET', '/backoffice/dashboard', function (array $p, array $body): void {
    Auth::requireRole(['admin'], false);
    [$fromTs, $toTs] = bo_period_bounds($_GET['from'] ?? null, $_GET['to'] ?? null);
    $branchKeys      = bo_resolve_branch_keys_from_query($_GET['branch_id'] ?? null);
    $labels          = bo_branch_labels();

    $byBranch = [];
    $totals   = [
        'sales_total'        => 0.0,
        'completed_sales'    => 0,
        'mpesa_total'        => 0.0,
        'credit_total'       => 0.0,
        'purchase_total'     => 0.0,
        'expense_total'      => 0.0,
        'revenue_lines'      => 0.0,
        'estimated_cogs'     => 0.0,
    ];

    foreach ($branchKeys as $bk) {
        $pdo = Db::branch($bk);

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(total), 0) AS s, COUNT(*)::int AS c
             FROM sales WHERE status = \'completed\'
               AND created_at >= :f AND created_at <= :t'
        );
        $st->execute(['f' => $fromTs, 't' => $toTs]);
        $saleRow = $st->fetch(PDO::FETCH_ASSOC);

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(CASE WHEN py.method = \'mpesa\' THEN py.amount ELSE 0 END), 0) AS mpesa,
                    COALESCE(SUM(CASE WHEN py.method = \'credit\' THEN py.amount ELSE 0 END), 0) AS credit
             FROM payments py
             JOIN sales s ON s.id = py.sale_id
             WHERE s.status = \'completed\'
               AND py.created_at >= :f AND py.created_at <= :t'
        );
        $st->execute(['f' => $fromTs, 't' => $toTs]);
        $payRow = $st->fetch(PDO::FETCH_ASSOC);

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(total), 0) FROM purchases
             WHERE status = \'received\'
               AND created_at >= :f AND created_at <= :t'
        );
        $st->execute(['f' => $fromTs, 't' => $toTs]);
        $purchaseTotal = (float) $st->fetchColumn();

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(amount), 0) FROM expenses
             WHERE expense_date >= :fd AND expense_date <= :td'
        );
        $st->execute(['fd' => substr($fromTs, 0, 10), 'td' => substr($toTs, 0, 10)]);
        $expenseTotal = (float) $st->fetchColumn();

        // Line subtotal (before sale-level discount/tax); always sums lines without requiring products row
        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(sl.line_total), 0)
             FROM sale_lines sl
             JOIN sales s ON s.id = sl.sale_id
             WHERE s.status = \'completed\'
               AND s.created_at >= :f AND s.created_at <= :t'
        );
        $st->execute(['f' => $fromTs, 't' => $toTs]);
        $revLines = (float) $st->fetchColumn();

        // COGS: LEFT JOIN so lines still count even if product was removed or join fails
        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(sl.quantity * COALESCE(p.cost_price, 0)), 0)
             FROM sale_lines sl
             JOIN sales s ON s.id = sl.sale_id
             LEFT JOIN products p ON p.id = sl.product_id
             WHERE s.status = \'completed\'
               AND s.created_at >= :f AND s.created_at <= :t'
        );
        $st->execute(['f' => $fromTs, 't' => $toTs]);
        $cogs = (float) $st->fetchColumn();

        $salesTotal = (float) $saleRow['s'];
        $count      = (int) $saleRow['c'];
        $mpesa      = (float) $payRow['mpesa'];
        $credit     = (float) $payRow['credit'];

        $byBranch[] = [
            'branch_id'       => $bk,
            'branch_name'     => $labels[$bk] ?? $bk,
            'sales_total'     => $salesTotal,
            'completed_sales' => $count,
            'mpesa_total'     => $mpesa,
            'credit_total'    => $credit,
            'purchase_total'  => $purchaseTotal,
            'expense_total'   => $expenseTotal,
            // Sum of line totals (≈ sale subtotal before receipt-level discount/tax)
            'revenue_lines'   => $revLines,
            'estimated_cogs'  => $cogs,
            // Gross profit uses receipt totals so it matches cash/card/M-Pesa sales
            'gross_profit_est'=> round($salesTotal - $cogs, 2),
            'net_profit_est'  => round(($salesTotal - $cogs) - $expenseTotal, 2),
        ];

        $totals['sales_total']     += $salesTotal;
        $totals['completed_sales'] += $count;
        $totals['mpesa_total']     += $mpesa;
        $totals['credit_total']    += $credit;
        $totals['purchase_total']  += $purchaseTotal;
        $totals['expense_total']   += $expenseTotal;
        $totals['revenue_lines']   += $revLines;
        $totals['estimated_cogs']  += $cogs;
    }

    $totals['gross_profit_est'] = round($totals['sales_total'] - $totals['estimated_cogs'], 2);
    $totals['net_profit_est'] = round($totals['gross_profit_est'] - $totals['expense_total'], 2);

    Response::success([
        'period'    => ['from' => $fromTs, 'to' => $toTs],
        'branch_id' => $_GET['branch_id'] ?? 'all',
        'by_branch' => $byBranch,
        'totals'    => $totals,
    ]);
});

route('GET', '/backoffice/reports/payments', function (array $p, array $body): void {
    Auth::requireRole(['admin'], false);
    [$fromTs, $toTs] = bo_period_bounds($_GET['from'] ?? null, $_GET['to'] ?? null);
    $method          = strtolower(trim($_GET['method'] ?? 'mpesa'));
    if (!in_array($method, ['mpesa', 'credit'], true)) {
        Response::error('method must be mpesa or credit');
        exit;
    }
    $branchKeys = bo_resolve_branch_keys_from_query($_GET['branch_id'] ?? null);
    $labels     = bo_branch_labels();

    $byBranch = [];
    $payments = [];
    $sumAmt   = 0.0;
    $sumCnt   = 0;

    foreach ($branchKeys as $bk) {
        $pdo = Db::branch($bk);
        $st  = $pdo->prepare(
            'SELECT COALESCE(SUM(py.amount), 0), COUNT(*)::int
             FROM payments py
             JOIN sales s ON s.id = py.sale_id
             WHERE s.status = \'completed\' AND py.method = :m
               AND py.created_at >= :f AND py.created_at <= :t'
        );
        $st->execute(['m' => $method, 'f' => $fromTs, 't' => $toTs]);
        [$amt, $cnt] = array_map(static fn ($x) => is_numeric($x) ? (float) $x : (int) $x, $st->fetch(PDO::FETCH_NUM));

        $byBranch[] = [
            'branch_id'   => $bk,
            'branch_name' => $labels[$bk] ?? $bk,
            'amount'      => $amt,
            'count'       => (int) $cnt,
        ];
        $sumAmt += $amt;
        $sumCnt += (int) $cnt;

        $st = $pdo->prepare(
            'SELECT py.id, py.amount, py.reference, py.created_at,
                    s.receipt_no, s.total AS sale_total
             FROM payments py
             JOIN sales s ON s.id = py.sale_id
             WHERE s.status = \'completed\' AND py.method = :m
               AND py.created_at >= :f AND py.created_at <= :t
             ORDER BY py.created_at DESC
             LIMIT 80'
        );
        $st->execute(['m' => $method, 'f' => $fromTs, 't' => $toTs]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $row['branch_id']   = $bk;
            $row['branch_name'] = $labels[$bk] ?? $bk;
            $payments[]         = $row;
        }
    }

    usort($payments, static fn ($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
    $payments = array_slice($payments, 0, 150);

    Response::success([
        'method'    => $method,
        'period'    => ['from' => $fromTs, 'to' => $toTs],
        'branch_id' => $_GET['branch_id'] ?? 'all',
        'totals'    => ['amount' => $sumAmt, 'count' => $sumCnt],
        'by_branch' => $byBranch,
        'payments'  => $payments,
    ]);
});

route('GET', '/backoffice/credits', function (array $p, array $body): void {
    Auth::requireRole(['admin'], false);
    [$fromTs, $toTs] = bo_period_bounds($_GET['from'] ?? null, $_GET['to'] ?? null);
    $branchKeys      = bo_resolve_branch_keys_from_query($_GET['branch_id'] ?? null);
    $labels          = bo_branch_labels();
    $status          = strtolower(trim((string) ($_GET['status'] ?? 'open')));
    if (!in_array($status, ['all', 'open', 'paid', 'voided'], true)) {
        Response::error('status must be all, open, paid, or voided');
        exit;
    }

    $credits = [];
    $totals = [
        'open_amount' => 0.0,
        'paid_amount' => 0.0,
        'open_count'  => 0,
        'paid_count'  => 0,
    ];

    foreach ($branchKeys as $bk) {
        $pdo = Db::branch($bk);
        $whereStatus = $status === 'all' ? '' : 'AND cs.status = :status';
        $st = $pdo->prepare(
            "SELECT cs.id, cs.sale_id, s.receipt_no, cs.customer_name, cs.customer_phone,
                    cs.credit_amount, cs.status, cs.created_at, cs.paid_at, cs.paid_note
             FROM credit_sales cs
             JOIN sales s ON s.id = cs.sale_id
             WHERE cs.created_at >= :f AND cs.created_at <= :t
               $whereStatus
             ORDER BY cs.created_at DESC
             LIMIT 300"
        );
        $params = ['f' => $fromTs, 't' => $toTs];
        if ($status !== 'all') {
            $params['status'] = $status;
        }
        $st->execute($params);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $row['branch_id'] = $bk;
            $row['branch_name'] = $labels[$bk] ?? $bk;
            $credits[] = $row;

            $amount = (float) ($row['credit_amount'] ?? 0);
            if (($row['status'] ?? '') === 'open') {
                $totals['open_amount'] += $amount;
                $totals['open_count'] += 1;
            } elseif (($row['status'] ?? '') === 'paid') {
                $totals['paid_amount'] += $amount;
                $totals['paid_count'] += 1;
            }
        }
    }

    usort($credits, static fn ($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
    $credits = array_slice($credits, 0, 500);

    Response::success([
        'period'    => ['from' => $fromTs, 'to' => $toTs],
        'branch_id' => $_GET['branch_id'] ?? 'all',
        'status'    => $status,
        'totals'    => $totals,
        'credits'   => $credits,
    ]);
});

route('POST', '/backoffice/credits/{id}/mark-paid', function (array $p, array $body): void {
    $session = Auth::requireRole(['admin'], false);
    $branchId = trim((string) ($body['branch_id'] ?? ''));
    if ($branchId === '' || !in_array($branchId, Db::branches(), true)) {
        Response::error('branch_id is required and must be valid');
        return;
    }

    $pdo = Db::branch($branchId);
    $st = $pdo->prepare('SELECT id, status FROM credit_sales WHERE id = :id');
    $st->execute(['id' => $p['id']]);
    $credit = $st->fetch(PDO::FETCH_ASSOC);
    if (!$credit) {
        Response::notFound('Credit record not found');
        return;
    }
    if (($credit['status'] ?? '') !== 'open') {
        Response::error('Only open credit records can be marked paid');
        return;
    }

    $note = trim((string) ($body['note'] ?? ''));
    $pdo->prepare(
        "UPDATE credit_sales
         SET status = 'paid', paid_at = NOW(), paid_by = :uid, paid_note = :note
         WHERE id = :id"
    )->execute([
        'uid'  => $session['user_id'],
        'note' => $note !== '' ? $note : null,
        'id'   => $p['id'],
    ]);

    Response::success(null, 'Credit marked as paid');
});

route('GET', '/backoffice/reports/pnl', function (array $p, array $body): void {
    Auth::requireRole(['admin'], false);
    [$fromTs, $toTs] = bo_period_bounds($_GET['from'] ?? null, $_GET['to'] ?? null);
    $branchKeys      = bo_resolve_branch_keys_from_query($_GET['branch_id'] ?? null);
    $labels          = bo_branch_labels();

    $rows    = [];
    $rollup  = [
        'net_sales'       => 0.0,
        'revenue_lines'   => 0.0,
        'estimated_cogs'  => 0.0,
        'purchase_total'  => 0.0,
        'expense_total'   => 0.0,
    ];

    foreach ($branchKeys as $bk) {
        $pdo = Db::branch($bk);

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(s.total), 0)
             FROM sales s
             WHERE s.status = \'completed\'
               AND s.created_at >= :f AND s.created_at <= :t'
        );
        $st->execute(['f' => $fromTs, 't' => $toTs]);
        $netSales = (float) $st->fetchColumn();

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(sl.line_total), 0)
             FROM sale_lines sl
             JOIN sales s ON s.id = sl.sale_id
             WHERE s.status = \'completed\'
               AND s.created_at >= :f AND s.created_at <= :t'
        );
        $st->execute(['f' => $fromTs, 't' => $toTs]);
        $lineRev = (float) $st->fetchColumn();

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(sl.quantity * COALESCE(p.cost_price, 0)), 0)
             FROM sale_lines sl
             JOIN sales s ON s.id = sl.sale_id
             LEFT JOIN products p ON p.id = sl.product_id
             WHERE s.status = \'completed\'
               AND s.created_at >= :f AND s.created_at <= :t'
        );
        $st->execute(['f' => $fromTs, 't' => $toTs]);
        $cogs = (float) $st->fetchColumn();

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(total), 0) FROM purchases
             WHERE status = \'received\'
               AND created_at >= :f AND created_at <= :t'
        );
        $st->execute(['f' => $fromTs, 't' => $toTs]);
        $purchases = (float) $st->fetchColumn();

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(amount), 0) FROM expenses
             WHERE expense_date >= :fd AND expense_date <= :td'
        );
        $st->execute(['fd' => substr($fromTs, 0, 10), 'td' => substr($toTs, 0, 10)]);
        $expenses = (float) $st->fetchColumn();

        $gp = round($netSales - $cogs, 2);
        $np = round($gp - $expenses, 2);

        $rows[] = [
            'branch_id'        => $bk,
            'branch_name'      => $labels[$bk] ?? $bk,
            'net_sales'        => $netSales,
            'revenue_lines'    => $lineRev,
            'estimated_cogs'   => $cogs,
            'gross_profit_est' => $gp,
            'purchase_total'   => $purchases,
            'expense_total'    => $expenses,
            'net_profit_est'   => $np,
            'note'             => 'Net sales = sum of completed sale totals (receipts). COGS = qty × current cost_price.',
        ];

        $rollup['net_sales']       += $netSales;
        $rollup['revenue_lines']   += $lineRev;
        $rollup['estimated_cogs']  += $cogs;
        $rollup['purchase_total']  += $purchases;
        $rollup['expense_total']   += $expenses;
    }

    $rollup['gross_profit_est'] = round($rollup['net_sales'] - $rollup['estimated_cogs'], 2);
    $rollup['net_profit_est'] = round($rollup['gross_profit_est'] - $rollup['expense_total'], 2);

    Response::success([
        'period'    => ['from' => $fromTs, 'to' => $toTs],
        'branch_id' => $_GET['branch_id'] ?? 'all',
        'by_branch' => $rows,
        'totals'    => $rollup,
    ]);
});

route('GET', '/backoffice/reports/expenses', function (array $p, array $body): void {
    Auth::requireRole(['admin'], false);
    [$fromTs, $toTs] = bo_period_bounds($_GET['from'] ?? null, $_GET['to'] ?? null);
    $branchKeys      = bo_resolve_branch_keys_from_query($_GET['branch_id'] ?? null);
    $labels          = bo_branch_labels();

    $byBranch = [];
    $categoryMap = [];
    $totalAmount = 0.0;
    $totalCount = 0;

    foreach ($branchKeys as $bk) {
        $pdo = Db::branch($bk);

        $st = $pdo->prepare(
            'SELECT COALESCE(SUM(amount), 0) AS amount, COUNT(*)::int AS cnt
             FROM expenses
             WHERE expense_date >= :fd AND expense_date <= :td'
        );
        $st->execute(['fd' => substr($fromTs, 0, 10), 'td' => substr($toTs, 0, 10)]);
        $sum = $st->fetch(PDO::FETCH_ASSOC);
        $branchAmount = (float) ($sum['amount'] ?? 0);
        $branchCount = (int) ($sum['cnt'] ?? 0);

        $byBranch[] = [
            'branch_id' => $bk,
            'branch_name' => $labels[$bk] ?? $bk,
            'amount' => $branchAmount,
            'count' => $branchCount,
        ];
        $totalAmount += $branchAmount;
        $totalCount += $branchCount;

        $st = $pdo->prepare(
            'SELECT COALESCE(category, \'Uncategorized\') AS category, COALESCE(SUM(amount), 0) AS total, COUNT(*)::int AS cnt
             FROM expenses
             WHERE expense_date >= :fd AND expense_date <= :td
             GROUP BY COALESCE(category, \'Uncategorized\')'
        );
        $st->execute(['fd' => substr($fromTs, 0, 10), 'td' => substr($toTs, 0, 10)]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $cat = (string) ($row['category'] ?? 'Uncategorized');
            if (!isset($categoryMap[$cat])) {
                $categoryMap[$cat] = ['category' => $cat, 'total' => 0.0, 'count' => 0];
            }
            $categoryMap[$cat]['total'] += (float) ($row['total'] ?? 0);
            $categoryMap[$cat]['count'] += (int) ($row['cnt'] ?? 0);
        }
    }

    $byCategory = array_values($categoryMap);
    usort($byCategory, static fn ($a, $b) => ($b['total'] <=> $a['total']));

    Response::success([
        'period' => ['from' => $fromTs, 'to' => $toTs],
        'branch_id' => $_GET['branch_id'] ?? 'all',
        'totals' => ['amount' => $totalAmount, 'count' => $totalCount],
        'by_branch' => $byBranch,
        'by_category' => $byCategory,
    ]);
});

/** ── Receipt Settings ─────────────────────────────────────────────────────── */

route('GET', '/backoffice/receipt-settings', function (array $p, array $body): void {
    Auth::requireRole(['admin'], false);
    $pdo  = Db::auth();
    $rows = $pdo->query("SELECT * FROM branch_receipt_settings ORDER BY branch_id")->fetchAll(PDO::FETCH_ASSOC);
    $byId = [];
    foreach ($rows as $r) {
        $byId[$r['branch_id']] = $r;
    }
    $allowed = array_flip(Db::branches());
    $result = [];
    foreach ($rows as $r) {
        $bid = (string) ($r['branch_id'] ?? '');
        if ($bid !== '' && isset($allowed[$bid])) {
            $result[$bid] = $r;
        }
    }
    foreach (Db::branches() as $bk) {
        if (!isset($result[$bk])) {
            $result[$bk] = ['branch_id' => $bk];
        }
    }
    Response::success($result);
});

route('GET', '/backoffice/receipt-settings/{branch_id}', function (array $p, array $body): void {
    Auth::requireRole(['admin'], false);
    $branchId = strtolower(trim($p['branch_id']));
    if (!in_array($branchId, Db::branches(), true)) Response::error('Invalid branch', 422);
    $pdo  = Db::auth();
    $stmt = $pdo->prepare("SELECT * FROM branch_receipt_settings WHERE branch_id = :bid");
    $stmt->execute(['bid' => $branchId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    Response::success($row ?: ['branch_id' => $branchId]);
});

route('POST', '/backoffice/receipt-settings/{branch_id}', function (array $p, array $body): void {
    $session  = Auth::requireRole(['admin'], false);
    $branchId = strtolower(trim($p['branch_id']));
    if (!in_array($branchId, Db::branches(), true)) Response::error('Invalid branch', 422);

    $textFields = ['display_name', 'address', 'phone', 'payment_info', 'kra_pin',
                   'footer_main', 'footer_policy', 'footer_note', 'footer_tagline'];

    $params = ['branch_id' => $branchId];
    foreach ($textFields as $f) {
        if (array_key_exists($f, $body)) {
            $v = trim((string) ($body[$f] ?? ''));
            $params[$f] = $v !== '' ? $v : null;
        }
    }

    if (array_key_exists('logo_data_url', $body)) {
        $logo = trim((string) ($body['logo_data_url'] ?? ''));
        if ($logo !== '' && !preg_match('/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/', $logo)) {
            Response::error('logo_data_url must be a valid image data URL', 422);
        }
        if (strlen($logo) > 3 * 1024 * 1024) {
            Response::error('Logo image must be smaller than 3 MB', 422);
        }
        $params['logo_data_url'] = $logo !== '' ? $logo : null;
    }

    $pdo  = Db::auth();
    $chk  = $pdo->prepare("SELECT 1 FROM branch_receipt_settings WHERE branch_id = :bid");
    $chk->execute(['bid' => $branchId]);

    $writableParams = $params;
    unset($writableParams['branch_id']);
    $writableParams['updated_at'] = date('Y-m-d H:i:s');

    if ($chk->fetch()) {
        if ($writableParams) {
            $sets = array_map(fn($k) => $k === 'updated_at' ? "updated_at = NOW()" : "$k = :$k", array_keys($writableParams));
            $bindParams = $writableParams;
            unset($bindParams['updated_at']);
            $bindParams['branch_id'] = $branchId;
            $pdo->prepare("UPDATE branch_receipt_settings SET " . implode(', ', $sets) . " WHERE branch_id = :branch_id")
                ->execute($bindParams);
        }
    } else {
        $colsList = array_keys($params);
        $valsList = array_map(fn($k) => ":$k", $colsList);
        $pdo->prepare(
            "INSERT INTO branch_receipt_settings (" . implode(', ', $colsList) . ", updated_at) VALUES (" . implode(', ', $valsList) . ", NOW())"
        )->execute($params);
    }

    Auth::audit($session['user_id'], 'update_receipt_settings', 'branch', $branchId);
    Response::success(null, 'Receipt settings saved');
});

route('POST', '/backoffice/inventory/bulk-import', function (array $p, array $body): void {
    Auth::requireRole(['admin'], false);

    $branchIds = bo_resolve_branch_keys_from_body($body['branch_ids'] ?? []);

    $rows = $body['rows'] ?? null;
    if (!is_array($rows)) {
        $csvText = trim((string) ($body['csv_text'] ?? ''));
        if ($csvText === '') {
            Response::error('Provide rows array or csv_text');
            exit;
        }
        if (strlen($csvText) > 15 * 1024 * 1024) {
            Response::error('csv_text exceeds 15 MB limit; split into batches');
            exit;
        }
        $rows = bo_parse_csv_rows($csvText);
        if (!$rows) {
            Response::error('Could not parse CSV (need header row + data rows)');
            exit;
        }
    }

    if (count($rows) > 10000) {
        Response::error('Maximum 10 000 rows per request');
        exit;
    }

    $results = [];
    foreach ($branchIds as $bk) {
        $pdo = Db::branch($bk);
        $pdo->beginTransaction();
        try {
            $created = 0;
            $updated = 0;
            $stock   = 0;
            foreach ($rows as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $r = bo_import_product_row($pdo, $row);
                if ($r['created']) {
                    $created++;
                }
                if ($r['updated']) {
                    $updated++;
                }
                if ($r['stock_added']) {
                    $stock++;
                }
            }
            $pdo->commit();
            $results[$bk] = [
                'products_created' => $created,
                'products_updated' => $updated,
                'stock_lines_added'=> $stock,
                'rows_processed'   => count($rows),
            ];
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
    }

    Response::success([
        'branches' => $results,
        'note'     => 'Quantity column adds stock via adjustment movements; SKU matches existing items.',
    ], 'Import completed');
});
