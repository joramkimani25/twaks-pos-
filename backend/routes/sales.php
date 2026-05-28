<?php
declare(strict_types=1);

// GET /sales
route('GET', '/sales', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $page    = max(1, (int) ($_GET['page']     ?? 1));
    $perPage = min(100, max(10, (int) ($_GET['per_page'] ?? 20)));
    $offset  = ($page - 1) * $perPage;
    $from    = $_GET['from'] ?? date('Y-m-01');
    $to      = $_GET['to']   ?? date('Y-m-d');

    $fromJoin = "FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         LEFT JOIN payments py ON py.sale_id = s.id
         LEFT JOIN credit_sales cs ON cs.sale_id = s.id";
    $where  = "WHERE DATE(s.created_at) BETWEEN :from AND :to";
    $params = ['from' => $from, 'to' => $to];

    if (Auth::isCashierTier($session['role'])) {
        $where         .= " AND s.cashier_id = :cashier";
        $params['cashier'] = $session['user_id'];
    }

    $q = trim((string) ($_GET['q'] ?? ''));
    if ($q !== '') {
        $where .= " AND (
            s.receipt_no ILIKE :q OR
            COALESCE(c.name, '') ILIKE :q OR
            COALESCE(c.phone, '') ILIKE :q
        )";
        $params['q'] = '%' . $q . '%';
    }

    $countStmt = $pdo->prepare("SELECT COUNT(DISTINCT s.id) $fromJoin $where");
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();

    $stmt = $pdo->prepare(
        "SELECT s.id, s.receipt_no, s.subtotal, s.discount_amount, s.tax_amount, s.total,
                s.status, s.created_at, s.notes, s.cashier_id,
                c.name AS customer_name, c.phone AS customer_phone,
                COALESCE(array_remove(array_agg(DISTINCT py.method), NULL), ARRAY[]::varchar[]) AS payment_methods,
                COALESCE((array_remove(array_agg(DISTINCT py.method), NULL))[1], 'unknown') AS primary_payment_method,
                CASE
                    WHEN s.status = 'quotation' THEN 'quotation'
                    WHEN s.status = 'voided' THEN 'voided'
                    WHEN cs.status = 'open' AND COALESCE(cs.paid_amount, 0) > 0 THEN 'partially_paid'
                    WHEN cs.status = 'open' THEN 'waiting_payment'
                    ELSE 'paid'
                END AS payment_status
         $fromJoin
         $where
         GROUP  BY s.id, c.name, c.phone, cs.status, cs.paid_amount
         ORDER  BY s.created_at DESC
         LIMIT  :lim OFFSET :off"
    );
    $stmt->bindValue(':lim', $perPage, PDO::PARAM_INT);
    $stmt->bindValue(':off', $offset,  PDO::PARAM_INT);
    foreach ($params as $k => $v) $stmt->bindValue(":$k", $v);
    $stmt->execute();
    $items = $stmt->fetchAll();

    $cashierIds = [];
    foreach ($items as $item) {
        $cid = (string) ($item['cashier_id'] ?? '');
        if ($cid !== '' && !in_array($cid, $cashierIds, true)) {
            $cashierIds[] = $cid;
        }
    }
    if ($cashierIds) {
        $authPdo = Db::auth();
        $paramsMap = [];
        $bind = [];
        foreach ($cashierIds as $idx => $id) {
            $key = ":id{$idx}";
            $paramsMap[] = $key;
            $bind["id{$idx}"] = $id;
        }
        $uStmt = $authPdo->prepare(
            "SELECT u.id, COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) AS display_name
             FROM users u
             WHERE u.id IN (" . implode(', ', $paramsMap) . ")"
        );
        $uStmt->execute($bind);
        $nameById = [];
        foreach ($uStmt->fetchAll() as $u) {
            $nameById[(string) $u['id']] = (string) $u['display_name'];
        }
        foreach ($items as &$item) {
            $item['served_by'] = $nameById[(string) ($item['cashier_id'] ?? '')] ?? null;
        }
        unset($item);
    }

    Response::paginate($items, $total, $page, $perPage);
});

function shift_report_payment_bucket(string $method): string
{
    $m = strtolower(trim($method));
    if (in_array($m, ['m-pesa', 'mpesa'], true)) {
        return 'mpesa';
    }
    if ($m === 'cash') {
        return 'cash';
    }
    if ($m === 'credit') {
        return 'credit';
    }
    return 'other';
}

function shift_report_payment_label(string $bucket): string
{
    return match ($bucket) {
        'cash'   => 'Cash',
        'mpesa'  => 'M-Pesa',
        'credit' => 'Credit (Invoice)',
        default  => 'Other',
    };
}

// GET /sales/shift-cashiers — list cashiers with sales on a given date (admin/manager)
route('GET', '/sales/shift-cashiers', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager'], true)) Response::forbidden();

    $date = trim((string) ($_GET['date'] ?? date('Y-m-d')));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        Response::error('Invalid date (use YYYY-MM-DD)', 422);
    }

    $pdo = Db::branch($session['branch_id']);
    $stmt = $pdo->prepare(
        "SELECT s.cashier_id,
                COUNT(*) AS transaction_count,
                COALESCE(SUM(s.total), 0) AS sales_total
         FROM sales s
         WHERE DATE(s.created_at) = :d
           AND s.status NOT IN ('voided', 'quotation')
           AND s.cashier_id IS NOT NULL
         GROUP BY s.cashier_id
         ORDER BY sales_total DESC"
    );
    $stmt->execute(['d' => $date]);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $ids = array_values(array_filter(array_map(static fn ($r) => (string) ($r['cashier_id'] ?? ''), $rows)));
    $namesById = [];
    if (!empty($ids)) {
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $uStmt = Db::auth()->prepare(
            "SELECT u.id,
                    COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) AS display_name,
                    r.name AS role
             FROM users u
             LEFT JOIN roles r ON r.id = u.role_id
             WHERE u.id::text IN ($placeholders)"
        );
        $uStmt->execute($ids);
        foreach ($uStmt->fetchAll(PDO::FETCH_ASSOC) as $u) {
            $namesById[(string) $u['id']] = $u;
        }
    }

    $cashiers = array_map(static function (array $r) use ($namesById) {
        $id = (string) ($r['cashier_id'] ?? '');
        $user = $namesById[$id] ?? null;
        return [
            'cashier_id'        => $id,
            'cashier_name'      => $user['display_name'] ?? 'Unknown user',
            'role'              => $user['role'] ?? null,
            'transaction_count' => (int) ($r['transaction_count'] ?? 0),
            'sales_total'       => round((float) ($r['sales_total'] ?? 0), 2),
        ];
    }, $rows);

    Response::success([
        'date'     => $date,
        'cashiers' => $cashiers,
    ]);
});

// GET /sales/shift-report — end-of-shift summary for cashiers (thermal print)
route('GET', '/sales/shift-report', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) {
        Response::forbidden();
    }

    $pdo  = Db::branch($session['branch_id']);
    $date = trim((string) ($_GET['date'] ?? date('Y-m-d')));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        Response::error('Invalid date (use YYYY-MM-DD)', 422);
    }

    $where  = "WHERE DATE(s.created_at) = :d AND s.status NOT IN ('voided', 'quotation')";
    $params = ['d' => $date];

    $scopeParam = strtolower(trim((string) ($_GET['scope'] ?? '')));
    $cashierParam = trim((string) ($_GET['cashier_id'] ?? ''));
    $filterCashierId = null;
    if (Auth::isCashierTier($session['role'])) {
        $filterCashierId = $session['user_id'];
        $reportScope     = 'mine';
    } elseif ($cashierParam !== '') {
        $filterCashierId = $cashierParam;
        $reportScope     = 'cashier';
    } elseif (in_array($scopeParam, ['mine', 'my', 'cashier', 'self'], true)) {
        $filterCashierId = $session['user_id'];
        $reportScope     = 'mine';
    } else {
        $reportScope = 'branch';
    }

    if ($filterCashierId !== null) {
        $where .= ' AND s.cashier_id = :cid';
        $params['cid'] = $filterCashierId;
    }

    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM sales s $where");
    $countStmt->execute($params);
    $transactionCount = (int) $countStmt->fetchColumn();

    $totalStmt = $pdo->prepare("SELECT COALESCE(SUM(s.total), 0) FROM sales s $where");
    $totalStmt->execute($params);
    $salesTotal = round((float) $totalStmt->fetchColumn(), 2);

    $payStmt = $pdo->prepare(
        "SELECT py.method,
                COUNT(DISTINCT s.id) AS transaction_count,
                COALESCE(SUM(py.amount), 0) AS amount
         FROM payments py
         JOIN sales s ON s.id = py.sale_id
         $where
         GROUP BY py.method
         ORDER BY py.method"
    );
    $payStmt->execute($params);

    $buckets = [
        'cash'   => ['method' => 'cash',   'label' => 'Cash',               'transaction_count' => 0, 'amount' => 0.0],
        'mpesa'  => ['method' => 'mpesa',  'label' => 'M-Pesa',             'transaction_count' => 0, 'amount' => 0.0],
        'cheque' => ['method' => 'cheque', 'label' => 'Cheque',             'transaction_count' => 0, 'amount' => 0.0],
        'bank'   => ['method' => 'bank',   'label' => 'Bank Transfer',    'transaction_count' => 0, 'amount' => 0.0],
        'credit' => ['method' => 'credit', 'label' => 'Credit (Invoice)',   'transaction_count' => 0, 'amount' => 0.0],
        'other'  => ['method' => 'other',  'label' => 'Other',              'transaction_count' => 0, 'amount' => 0.0],
    ];
    foreach ($payStmt->fetchAll() as $row) {
        $key = payment_shift_bucket((string) ($row['method'] ?? ''));
        $buckets[$key]['transaction_count'] += (int) ($row['transaction_count'] ?? 0);
        $buckets[$key]['amount'] += (float) ($row['amount'] ?? 0);
    }
    foreach ($buckets as &$b) {
        $b['amount'] = round($b['amount'], 2);
    }
    unset($b);

    $payments = [];
    foreach (['cash', 'mpesa', 'cheque', 'bank', 'credit', 'other'] as $key) {
        if ($key === 'other' && $buckets['other']['transaction_count'] === 0 && $buckets['other']['amount'] <= 0) {
            continue;
        }
        $payments[] = $buckets[$key];
    }

    $txStmt = $pdo->prepare(
        "SELECT s.receipt_no, s.created_at, s.total,
                COALESCE(
                    array_remove(array_agg(DISTINCT py.method ORDER BY py.method), NULL),
                    ARRAY[]::varchar[]
                ) AS payment_methods
         FROM sales s
         LEFT JOIN payments py ON py.sale_id = s.id
         $where
         GROUP BY s.id
         ORDER BY s.created_at ASC"
    );
    $txStmt->execute($params);
    $transactions = [];
    foreach ($txStmt->fetchAll() as $row) {
        $methods = $row['payment_methods'] ?? [];
        if (is_string($methods)) {
            $methods = trim($methods, '{}');
            $methods = $methods === '' ? [] : explode(',', $methods);
        }
        $transactions[] = [
            'receipt_no'       => (string) ($row['receipt_no'] ?? ''),
            'created_at'       => (string) ($row['created_at'] ?? ''),
            'total'            => round((float) ($row['total'] ?? 0), 2),
            'payment_methods'  => array_values(array_map('strval', (array) $methods)),
        ];
    }

    $authPdo = Db::auth();
    $bStmt   = $authPdo->prepare('SELECT name FROM branches WHERE id = :id');
    $bStmt->execute(['id' => $session['branch_id']]);
    $branchName = (string) ($bStmt->fetchColumn() ?: $session['branch_id']);

    $cashierId   = $filterCashierId;
    $cashierName = null;
    if ($reportScope === 'branch') {
        $cashierName = 'All cashiers';
    } elseif ($cashierId) {
        $uStmt = $authPdo->prepare(
            "SELECT COALESCE(NULLIF(TRIM(full_name), ''), username) FROM users WHERE id = :id"
        );
        $uStmt->execute(['id' => $cashierId]);
        $cashierName = (string) ($uStmt->fetchColumn() ?: '');
    }
    $reportScopeOut = $reportScope === 'cashier' ? 'mine' : $reportScope;

    Response::success([
        'date'               => $date,
        'branch_id'          => $session['branch_id'],
        'branch_name'        => $branchName,
        'cashier_id'         => $cashierId,
        'cashier_name'       => $cashierName,
        'scope'              => $reportScopeOut,
        'transaction_count'  => $transactionCount,
        'sales_total'        => $salesTotal,
        'payments'           => $payments,
        'transactions'       => $transactions,
        'generated_at'       => date('c'),
    ]);
});

// GET /sales/credit-customers
route('GET', '/sales/credit-customers', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) Response::forbidden();

    $pdo = Db::branch($session['branch_id']);
    $q = trim((string) ($_GET['q'] ?? ''));
    if ($q === '') {
        Response::success([]);
    }

    $limit = min(30, max(5, (int) ($_GET['limit'] ?? 15)));
    $needle = '%' . $q . '%';

    $stmt = $pdo->prepare(
        "SELECT c.id, c.name, c.phone, c.location, c.id_number,
                MAX(cs.created_at) AS last_credit_at,
                COALESCE(SUM(
                    CASE
                        WHEN cs.status = 'open' THEN GREATEST(0, cs.credit_amount - COALESCE(cs.paid_amount, 0))
                        ELSE 0
                    END
                ), 0) AS outstanding_balance
         FROM customers c
         LEFT JOIN credit_sales cs ON cs.customer_id = c.id AND COALESCE(cs.status, 'open') <> 'voided'
         WHERE c.name ILIKE :q OR c.phone ILIKE :q OR COALESCE(c.id_number, '') ILIKE :q
         GROUP BY c.id, c.name, c.phone, c.location, c.id_number
         ORDER BY last_credit_at DESC NULLS LAST, c.created_at DESC
         LIMIT :lim"
    );
    $stmt->bindValue(':q', $needle, PDO::PARAM_STR);
    $stmt->bindValue(':lim', $limit, PDO::PARAM_INT);
    $stmt->execute();

    Response::success($stmt->fetchAll());
});

// GET /sales/credits/customers
route('GET', '/sales/credits/customers', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) Response::forbidden();

    $pdo = Db::branch($session['branch_id']);
    $q = trim((string) ($_GET['q'] ?? ''));
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $perPage = min(100, max(10, (int) ($_GET['per_page'] ?? 30)));
    $offset = ($page - 1) * $perPage;

    $params = [];
    if ($q !== '') {
        $params['q'] = '%' . $q . '%';
    }

    $eligibleWhere = 'WHERE (ca.id IS NOT NULL OR cs.id IS NOT NULL)';
    $searchWhere = '';
    if ($q !== '') {
        $searchWhere = ' AND (c.name ILIKE :q OR c.phone ILIKE :q OR COALESCE(c.id_number, \'\') ILIKE :q)';
    }

    $countStmt = $pdo->prepare(
        "SELECT COUNT(*) FROM (
            SELECT c.id
            FROM customers c
            LEFT JOIN credit_accounts ca ON ca.customer_id = c.id
            LEFT JOIN credit_sales cs ON cs.customer_id = c.id AND COALESCE(cs.status, 'open') <> 'voided'
            $eligibleWhere
            $searchWhere
            GROUP BY c.id
        ) t"
    );
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();

    $sql = "SELECT
                c.id,
                c.name,
                c.phone,
                c.location,
                c.id_number,
                ca.account_no,
                COALESCE(ca.credit_limit, 0) AS credit_limit,
                COALESCE(ca.payment_terms_days, 30) AS payment_terms_days,
                COALESCE(ca.status, 'active') AS account_status,
                COUNT(cs.id) FILTER (WHERE cs.status = 'open') AS open_invoices,
                COALESCE(SUM(
                    CASE
                        WHEN cs.status = 'open' THEN GREATEST(0, cs.credit_amount - COALESCE(cs.paid_amount, 0))
                        ELSE 0
                    END
                ), 0) AS outstanding_balance,
                MAX(cs.created_at) AS last_credit_at,
                MIN(cs.due_date) FILTER (WHERE cs.status = 'open' AND cs.due_date IS NOT NULL) AS next_due_date
            FROM customers c
            LEFT JOIN credit_accounts ca ON ca.customer_id = c.id
            LEFT JOIN credit_sales cs ON cs.customer_id = c.id AND COALESCE(cs.status, 'open') <> 'voided'
            $eligibleWhere
            $searchWhere
            GROUP BY c.id, c.name, c.phone, c.location, c.id_number, ca.account_no, ca.credit_limit, ca.payment_terms_days, ca.status
            ORDER BY outstanding_balance DESC, last_credit_at DESC NULLS LAST, c.name ASC
            LIMIT :lim OFFSET :off";
    $stmt = $pdo->prepare($sql);
    $stmt->bindValue(':lim', $perPage, PDO::PARAM_INT);
    $stmt->bindValue(':off', $offset, PDO::PARAM_INT);
    foreach ($params as $k => $v) $stmt->bindValue(":$k", $v);
    $stmt->execute();

    Response::paginate($stmt->fetchAll(), $total, $page, $perPage);
});

// POST /sales/credits/customers — register a credit customer (profile + account)
route('POST', '/sales/credits/customers', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) Response::forbidden();

    $name = trim((string) ($body['name'] ?? ''));
    $phone = trim((string) ($body['phone'] ?? ''));
    $location = trim((string) ($body['location'] ?? ''));
    $idNumber = trim((string) ($body['id_number'] ?? ''));
    $creditLimit = max(0, (float) ($body['credit_limit'] ?? 0));
    $creditAmount = max(0, (float) ($body['credit_amount'] ?? 0));
    $termsDays = max(1, (int) ($body['payment_terms_days'] ?? 30));
    $notes = trim((string) ($body['notes'] ?? ''));

    if ($name === '') Response::error('Customer name is required');
    $phoneDb = $phone !== '' ? $phone : null;
    if ($creditLimit > 0 && $creditAmount > $creditLimit + 0.0001) {
        Response::error('Credit amount cannot exceed credit limit', 422);
    }

    $pdo = Db::branch($session['branch_id']);
    $pdo->beginTransaction();

    $existing = null;
    if ($phoneDb !== null) {
        $lookup = $pdo->prepare("SELECT c.id, ca.id AS account_id FROM customers c LEFT JOIN credit_accounts ca ON ca.customer_id = c.id WHERE c.phone = :ph ORDER BY c.created_at DESC LIMIT 1");
        $lookup->execute(['ph' => $phoneDb]);
        $existing = $lookup->fetch(PDO::FETCH_ASSOC);
    }
    if ($existing) {
        if (!empty($existing['account_id'])) {
            $pdo->rollBack();
            Response::error('A credit customer with this phone number already exists', 422);
        }
        $customerId = $existing['id'];
        $pdo->prepare(
            "UPDATE customers SET name = :n, location = :loc, id_number = :idno WHERE id = :id"
        )->execute([
            'n' => $name,
            'loc' => $location !== '' ? $location : null,
            'idno' => $idNumber !== '' ? $idNumber : null,
            'id' => $customerId,
        ]);
    } else {
        $ins = $pdo->prepare(
            "INSERT INTO customers (name, phone, location, id_number)
             VALUES (:n, :ph, :loc, :idno)
             RETURNING id"
        );
        $ins->execute([
            'n' => $name,
            'ph' => $phoneDb,
            'loc' => $location !== '' ? $location : null,
            'idno' => $idNumber !== '' ? $idNumber : null,
        ]);
        $customerId = $ins->fetchColumn();
        if (!$customerId) {
            $pdo->rollBack();
            Response::error('Failed to create customer');
        }
    }

    $accountNo = 'CR-' . strtoupper(substr(str_replace('-', '', (string) $customerId), 0, 8));
    $pdo->prepare(
        "INSERT INTO credit_accounts (customer_id, account_no, credit_limit, payment_terms_days, status, notes)
         VALUES (:cid, :acc, :limit, :terms, 'active', :notes)"
    )->execute([
        'cid' => $customerId,
        'acc' => $accountNo,
        'limit' => $creditLimit,
        'terms' => $termsDays,
        'notes' => $notes !== '' ? $notes : null,
    ]);

    $accStmt = $pdo->prepare('SELECT id FROM credit_accounts WHERE customer_id = :cid');
    $accStmt->execute(['cid' => $customerId]);
    $creditAccountId = $accStmt->fetchColumn();
    if (!$creditAccountId) {
        $pdo->rollBack();
        Response::error('Failed to create credit account');
    }

    $outstanding = 0.0;
    $openInvoices = 0;
    $openingReceiptNo = null;

    if ($creditAmount > 0) {
        $openingReceiptNo = 'INV-' . strtoupper($session['branch_id']) . '-' . date('Ymd') . '-'
            . str_pad((string) random_int(1, 9999), 4, '0', STR_PAD_LEFT);
        $regNote = 'Opening credit registered on customer signup';

        $saleStmt = $pdo->prepare(
            "INSERT INTO sales (receipt_no, customer_id, cashier_id, subtotal, discount_amount, tax_amount, total, status, notes)
             VALUES (:rno, :cid, :cashier, :sub, 0, 0, :total, 'completed', :notes)
             RETURNING id"
        );
        $saleStmt->execute([
            'rno'     => $openingReceiptNo,
            'cid'     => $customerId,
            'cashier' => $session['user_id'],
            'sub'     => $creditAmount,
            'total'   => $creditAmount,
            'notes'   => $regNote,
        ]);
        $saleId = $saleStmt->fetchColumn();
        if (!$saleId) {
            $pdo->rollBack();
            Response::error('Failed to record opening credit sale');
        }

        $pdo->prepare(
            "INSERT INTO payments (sale_id, method, amount, reference)
             VALUES (:sid, 'credit', :amount, :ref)"
        )->execute([
            'sid'    => $saleId,
            'amount' => $creditAmount,
            'ref'    => $openingReceiptNo,
        ]);

        $dueDate = (new DateTimeImmutable('now'))->modify('+' . $termsDays . ' days')->format('Y-m-d');
        $pdo->prepare(
            "INSERT INTO credit_sales
                (sale_id, account_id, customer_id, customer_name, customer_phone, credit_amount, paid_amount, due_date, status)
             VALUES
                (:sid, :aid, :cid, :cname, :cphone, :amount, 0, :due_date, 'open')"
        )->execute([
            'sid'      => $saleId,
            'aid'      => $creditAccountId,
            'cid'      => $customerId,
            'cname'    => $name,
            'cphone'   => $phone,
            'amount'   => $creditAmount,
            'due_date' => $dueDate,
        ]);

        $outstanding = $creditAmount;
        $openInvoices = 1;
    }

    $pdo->commit();

    Auth::audit($session['user_id'], 'create_credit_customer', 'customer', (string) $customerId, [
        'name' => $name,
        'phone' => $phone,
        'account_no' => $accountNo,
        'credit_amount' => $creditAmount,
        'opening_receipt' => $openingReceiptNo,
    ]);

    Response::success([
        'id' => $customerId,
        'name' => $name,
        'phone' => $phone,
        'location' => $location !== '' ? $location : null,
        'id_number' => $idNumber !== '' ? $idNumber : null,
        'account_no' => $accountNo,
        'credit_limit' => $creditLimit,
        'payment_terms_days' => $termsDays,
        'account_status' => 'active',
        'open_invoices' => $openInvoices,
        'outstanding_balance' => $outstanding,
        'opening_credit_amount' => $creditAmount,
        'opening_receipt_no' => $openingReceiptNo,
    ], 'Credit customer added');
});

// POST /sales/credits/customer/{id}/account
route('POST', '/sales/credits/customer/{id}/account', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) Response::forbidden();

    $pdo = Db::branch($session['branch_id']);
    $customerId = $p['id'];

    $customerStmt = $pdo->prepare("SELECT id FROM customers WHERE id = :id");
    $customerStmt->execute(['id' => $customerId]);
    if (!$customerStmt->fetch()) Response::notFound('Customer not found');

    $creditLimit = max(0, (float) ($body['credit_limit'] ?? 0));
    $termsDays = max(1, (int) ($body['payment_terms_days'] ?? 30));
    $status = strtolower(trim((string) ($body['status'] ?? 'active')));
    if (!in_array($status, ['active', 'suspended', 'closed'], true)) {
        Response::error('status must be active, suspended or closed');
    }
    $notes = trim((string) ($body['notes'] ?? ''));

    $existing = $pdo->prepare("SELECT id, account_no FROM credit_accounts WHERE customer_id = :cid");
    $existing->execute(['cid' => $customerId]);
    $row = $existing->fetch(PDO::FETCH_ASSOC);

    if ($row) {
        $pdo->prepare(
            "UPDATE credit_accounts
             SET credit_limit = :limit,
                 payment_terms_days = :terms,
                 status = :status,
                 notes = :notes,
                 updated_at = NOW()
             WHERE customer_id = :cid"
        )->execute([
            'limit' => $creditLimit,
            'terms' => $termsDays,
            'status' => $status,
            'notes' => $notes !== '' ? $notes : null,
            'cid' => $customerId,
        ]);
        $accountNo = $row['account_no'];
    } else {
        $accountNo = 'CR-' . strtoupper(substr(str_replace('-', '', (string) $customerId), 0, 8));
        $pdo->prepare(
            "INSERT INTO credit_accounts (customer_id, account_no, credit_limit, payment_terms_days, status, notes)
             VALUES (:cid, :acc, :limit, :terms, :status, :notes)"
        )->execute([
            'cid' => $customerId,
            'acc' => $accountNo,
            'limit' => $creditLimit,
            'terms' => $termsDays,
            'status' => $status,
            'notes' => $notes !== '' ? $notes : null,
        ]);
    }

    Response::success([
        'customer_id' => $customerId,
        'account_no' => $accountNo,
        'credit_limit' => $creditLimit,
        'payment_terms_days' => $termsDays,
        'status' => $status,
    ], 'Credit account saved');
});

// POST /sales/credits/customer/{id}/add-credit — manager/admin adds credit with reason (on statement)
route('POST', '/sales/credits/customer/{id}/add-credit', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager'], true)) {
        Response::forbidden('Only managers and admins can add credit to a customer');
    }

    $amount = max(0, (float) ($body['credit_amount'] ?? $body['amount'] ?? 0));
    $reason = trim((string) ($body['reason'] ?? ''));
    if ($amount <= 0) {
        Response::error('Credit amount must be greater than 0', 422);
    }
    if ($reason === '') {
        Response::error('Reason is required', 422);
    }

    $pdo = Db::branch($session['branch_id']);
    $customerId = $p['id'];
    $pdo->beginTransaction();

    try {
        $customerStmt = $pdo->prepare(
            "SELECT c.id, c.name, c.phone,
                    ca.id AS account_id,
                    COALESCE(ca.credit_limit, 0) AS credit_limit,
                    COALESCE(ca.payment_terms_days, 30) AS payment_terms_days,
                    COALESCE(ca.status, 'active') AS account_status
             FROM customers c
             LEFT JOIN credit_accounts ca ON ca.customer_id = c.id
             WHERE c.id = :id"
        );
        $customerStmt->execute(['id' => $customerId]);
        $customer = $customerStmt->fetch(PDO::FETCH_ASSOC);
        if (!$customer) {
            $pdo->rollBack();
            Response::notFound('Customer not found');
        }
        if (($customer['account_status'] ?? '') === 'closed') {
            $pdo->rollBack();
            Response::error('Credit account is closed', 422);
        }

        $creditAccountId = $customer['account_id'] ?? null;
        if (!$creditAccountId) {
            $accountNo = 'CR-' . strtoupper(substr(str_replace('-', '', (string) $customerId), 0, 8));
            $pdo->prepare(
                "INSERT INTO credit_accounts (customer_id, account_no, credit_limit, payment_terms_days, status)
                 VALUES (:cid, :acc, 0, 30, 'active')"
            )->execute(['cid' => $customerId, 'acc' => $accountNo]);
            $accStmt = $pdo->prepare('SELECT id FROM credit_accounts WHERE customer_id = :cid');
            $accStmt->execute(['cid' => $customerId]);
            $creditAccountId = $accStmt->fetchColumn();
        }

        $creditLimit = (float) ($customer['credit_limit'] ?? 0);
        $termsDays = max(1, (int) ($customer['payment_terms_days'] ?? 30));

        $outStmt = $pdo->prepare(
            "SELECT COALESCE(SUM(GREATEST(0, cs.credit_amount - COALESCE(cs.paid_amount, 0))), 0)
             FROM credit_sales cs
             WHERE cs.customer_id = :cid AND cs.status = 'open'"
        );
        $outStmt->execute(['cid' => $customerId]);
        $currentOutstanding = (float) $outStmt->fetchColumn();

        if ($creditLimit > 0 && $currentOutstanding + $amount > $creditLimit + 0.0001) {
            $pdo->rollBack();
            Response::error('Credit amount would exceed customer credit limit', 422);
        }

        $receiptNo = 'INV-' . strtoupper($session['branch_id']) . '-' . date('Ymd') . '-'
            . str_pad((string) random_int(1, 9999), 4, '0', STR_PAD_LEFT);
        $saleNote = 'Credit added: ' . $reason;
        $addedBy = trim((string) ($session['full_name'] ?? $session['username'] ?? 'Staff'));
        if ($addedBy !== '') {
            $saleNote .= ' (by ' . $addedBy . ')';
        }

        $saleStmt = $pdo->prepare(
            "INSERT INTO sales (receipt_no, customer_id, cashier_id, subtotal, discount_amount, tax_amount, total, status, notes)
             VALUES (:rno, :cid, :cashier, :sub, 0, 0, :total, 'completed', :notes)
             RETURNING id"
        );
        $saleStmt->execute([
            'rno'     => $receiptNo,
            'cid'     => $customerId,
            'cashier' => $session['user_id'],
            'sub'     => $amount,
            'total'   => $amount,
            'notes'   => $saleNote,
        ]);
        $saleId = $saleStmt->fetchColumn();
        if (!$saleId) {
            $pdo->rollBack();
            Response::error('Failed to record credit');
        }

        $pdo->prepare(
            "INSERT INTO payments (sale_id, method, amount, reference)
             VALUES (:sid, 'credit', :amount, :ref)"
        )->execute([
            'sid'    => $saleId,
            'amount' => $amount,
            'ref'    => $receiptNo,
        ]);

        $dueDate = (new DateTimeImmutable('now'))->modify('+' . $termsDays . ' days')->format('Y-m-d');
        $pdo->prepare(
            "INSERT INTO credit_sales
                (sale_id, account_id, customer_id, customer_name, customer_phone, credit_amount, paid_amount, due_date, status)
             VALUES
                (:sid, :aid, :cid, :cname, :cphone, :amount, 0, :due_date, 'open')"
        )->execute([
            'sid'      => $saleId,
            'aid'      => $creditAccountId,
            'cid'      => $customerId,
            'cname'    => $customer['name'],
            'cphone'   => $customer['phone'] ?? '',
            'amount'   => $amount,
            'due_date' => $dueDate,
        ]);

        $pdo->commit();

        Auth::audit($session['user_id'], 'add_credit_to_customer', 'customer', (string) $customerId, [
            'amount' => $amount,
            'reason' => $reason,
            'receipt_no' => $receiptNo,
            'sale_id' => $saleId,
        ], $session['branch_id']);

        Response::success([
            'sale_id' => $saleId,
            'receipt_no' => $receiptNo,
            'credit_amount' => $amount,
            'reason' => $reason,
            'due_date' => $dueDate,
            'outstanding_balance' => round($currentOutstanding + $amount, 2),
        ], 'Credit added to customer');
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
});

// PUT /sales/credits/customer/{id} — manager/admin update credit customer profile + account
route('PUT', '/sales/credits/customer/{id}', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager'], true)) {
        Response::forbidden('Only managers and admins can edit credit customers');
    }

    $customerId = $p['id'];
    $name = trim((string) ($body['name'] ?? ''));
    $phone = trim((string) ($body['phone'] ?? ''));
    $location = trim((string) ($body['location'] ?? ''));
    $idNumber = trim((string) ($body['id_number'] ?? ''));
    $creditLimit = max(0, (float) ($body['credit_limit'] ?? 0));
    $termsDays = max(1, (int) ($body['payment_terms_days'] ?? 30));
    $status = strtolower(trim((string) ($body['status'] ?? 'active')));
    $notes = trim((string) ($body['notes'] ?? ''));

    if ($name === '') {
        Response::error('Customer name is required', 422);
    }
    if (!in_array($status, ['active', 'suspended', 'closed'], true)) {
        Response::error('status must be active, suspended or closed', 422);
    }

    $phoneDb = $phone !== '' ? $phone : null;
    $pdo = Db::branch($session['branch_id']);

    $customerStmt = $pdo->prepare('SELECT id FROM customers WHERE id = :id');
    $customerStmt->execute(['id' => $customerId]);
    if (!$customerStmt->fetch()) {
        Response::notFound('Customer not found');
    }

    if ($phoneDb !== null) {
        $dup = $pdo->prepare('SELECT id FROM customers WHERE phone = :ph AND id <> :id LIMIT 1');
        $dup->execute(['ph' => $phoneDb, 'id' => $customerId]);
        if ($dup->fetch()) {
            Response::error('Another customer already uses this phone number', 422);
        }
    }

    $pdo->beginTransaction();
    try {
        $pdo->prepare(
            'UPDATE customers SET name = :n, phone = :ph, location = :loc, id_number = :idno WHERE id = :id'
        )->execute([
            'n' => $name,
            'ph' => $phoneDb,
            'loc' => $location !== '' ? $location : null,
            'idno' => $idNumber !== '' ? $idNumber : null,
            'id' => $customerId,
        ]);

        $accStmt = $pdo->prepare('SELECT id, account_no FROM credit_accounts WHERE customer_id = :cid');
        $accStmt->execute(['cid' => $customerId]);
        $acc = $accStmt->fetch(PDO::FETCH_ASSOC);

        if ($acc) {
            $pdo->prepare(
                'UPDATE credit_accounts
                 SET credit_limit = :limit,
                     payment_terms_days = :terms,
                     status = :status,
                     notes = :notes,
                     updated_at = NOW()
                 WHERE customer_id = :cid'
            )->execute([
                'limit' => $creditLimit,
                'terms' => $termsDays,
                'status' => $status,
                'notes' => $notes !== '' ? $notes : null,
                'cid' => $customerId,
            ]);
        } else {
            $accountNo = 'CR-' . strtoupper(substr(str_replace('-', '', (string) $customerId), 0, 8));
            $pdo->prepare(
                'INSERT INTO credit_accounts (customer_id, account_no, credit_limit, payment_terms_days, status, notes)
                 VALUES (:cid, :acc, :limit, :terms, :status, :notes)'
            )->execute([
                'cid' => $customerId,
                'acc' => $accountNo,
                'limit' => $creditLimit,
                'terms' => $termsDays,
                'status' => $status,
                'notes' => $notes !== '' ? $notes : null,
            ]);
        }

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    $summaryStmt = $pdo->prepare(
        "SELECT
                c.id,
                c.name,
                c.phone,
                c.location,
                c.id_number,
                ca.account_no,
                COALESCE(ca.credit_limit, 0) AS credit_limit,
                COALESCE(ca.payment_terms_days, 30) AS payment_terms_days,
                COALESCE(ca.status, 'active') AS account_status,
                ca.notes AS account_notes,
                COUNT(cs.id) FILTER (WHERE cs.status = 'open') AS open_invoices,
                COALESCE(SUM(
                    CASE
                        WHEN cs.status = 'open' THEN GREATEST(0, cs.credit_amount - COALESCE(cs.paid_amount, 0))
                        ELSE 0
                    END
                ), 0) AS outstanding_balance,
                MAX(cs.created_at) AS last_credit_at,
                MIN(cs.due_date) FILTER (WHERE cs.status = 'open' AND cs.due_date IS NOT NULL) AS next_due_date
         FROM customers c
         LEFT JOIN credit_accounts ca ON ca.customer_id = c.id
         LEFT JOIN credit_sales cs ON cs.customer_id = c.id AND COALESCE(cs.status, 'open') <> 'voided'
         WHERE c.id = :id
         GROUP BY c.id, c.name, c.phone, c.location, c.id_number, ca.account_no, ca.credit_limit, ca.payment_terms_days, ca.status, ca.notes"
    );
    $summaryStmt->execute(['id' => $customerId]);
    $row = $summaryStmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        Response::notFound('Customer not found');
    }

    Auth::audit($session['user_id'], 'update_credit_customer', 'customer', (string) $customerId, [
        'name' => $name,
        'phone' => $phone,
        'status' => $status,
    ], $session['branch_id']);

    Response::success($row, 'Credit customer updated');
});

// GET /sales/credits/customer/{id}
route('GET', '/sales/credits/customer/{id}', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) Response::forbidden();

    $pdo = Db::branch($session['branch_id']);

    $customerStmt = $pdo->prepare(
        "SELECT c.id, c.name, c.phone, c.location, c.id_number,
                ca.account_no,
                COALESCE(ca.credit_limit, 0) AS credit_limit,
                COALESCE(ca.payment_terms_days, 30) AS payment_terms_days,
                COALESCE(ca.status, 'active') AS account_status,
                ca.notes AS account_notes
         FROM customers c
         LEFT JOIN credit_accounts ca ON ca.customer_id = c.id
         WHERE c.id = :id"
    );
    $customerStmt->execute(['id' => $p['id']]);
    $customer = $customerStmt->fetch(PDO::FETCH_ASSOC);
    if (!$customer) Response::notFound('Customer not found');

    $invStmt = $pdo->prepare(
        "SELECT
            cs.id,
            cs.sale_id,
            s.receipt_no,
            s.created_at,
            cs.credit_amount,
            COALESCE(cs.paid_amount, 0) AS paid_amount,
            GREATEST(0, cs.credit_amount - COALESCE(cs.paid_amount, 0)) AS outstanding_amount,
            cs.due_date,
            cs.status
         FROM credit_sales cs
         JOIN sales s ON s.id = cs.sale_id
         WHERE cs.customer_id = :id
           AND cs.status IN ('open', 'paid')
         ORDER BY s.created_at ASC"
    );
    $invStmt->execute(['id' => $p['id']]);
    $invoices = $invStmt->fetchAll();

    // Full statement (credits + payments) with running balance support.
    $statementStmt = $pdo->prepare(
        "SELECT *
         FROM (
            SELECT
                s.created_at AS event_time,
                'credit'::text AS event_type,
                s.receipt_no,
                cs.sale_id,
                cs.credit_amount AS amount,
                NULL::text AS method,
                NULL::text AS reference,
                s.notes AS reason,
                cs.status
            FROM credit_sales cs
            JOIN sales s ON s.id = cs.sale_id
            WHERE cs.customer_id = :id
              AND cs.status IN ('open', 'paid')

            UNION ALL

            SELECT
                py.created_at AS event_time,
                'payment'::text AS event_type,
                s.receipt_no,
                py.sale_id,
                py.amount AS amount,
                py.method AS method,
                py.reference AS reference,
                NULL::text AS reason,
                cs.status
            FROM payments py
            JOIN sales s ON s.id = py.sale_id
            JOIN credit_sales cs ON cs.sale_id = py.sale_id
            WHERE cs.customer_id = :id
              AND py.method IN ('cash', 'mpesa', 'cheque', 'bank', 'card')
         ) ev
         ORDER BY ev.event_time ASC, ev.event_type DESC"
    );
    $statementStmt->execute(['id' => $p['id']]);
    $statement = $statementStmt->fetchAll();

    Response::success([
        'customer' => $customer,
        'invoices' => $invoices,
        'statement' => $statement,
    ]);
});

// POST /sales/credits/customer/{id}/pay
route('POST', '/sales/credits/customer/{id}/pay', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) Response::forbidden();

    $paymentLines = payment_parse_settlement_lines($body, false, null);
    $amount = round(array_sum(array_column($paymentLines, 'amount')), 2);
    if ($amount <= 0) {
        Response::error('amount must be greater than 0');
    }
    $note = trim((string) ($body['note'] ?? ''));

    $pdo = Db::branch($session['branch_id']);
    $pdo->beginTransaction();
    try {
        $customerStmt = $pdo->prepare("SELECT id, name FROM customers WHERE id = :id");
        $customerStmt->execute(['id' => $p['id']]);
        $customer = $customerStmt->fetch(PDO::FETCH_ASSOC);
        if (!$customer) {
            $pdo->rollBack();
            Response::notFound('Customer not found');
        }

        $openStmt = $pdo->prepare(
            "SELECT cs.id, cs.sale_id, cs.credit_amount, COALESCE(cs.paid_amount, 0) AS paid_amount
             FROM credit_sales cs
             JOIN sales s ON s.id = cs.sale_id
             WHERE cs.customer_id = :cid
               AND cs.status = 'open'
               AND s.status = 'completed'
             ORDER BY s.created_at ASC"
        );
        $openStmt->execute(['cid' => $p['id']]);
        $openRows = $openStmt->fetchAll(PDO::FETCH_ASSOC);
        if (!$openRows) {
            $pdo->rollBack();
            Response::error('Customer has no open credit balance');
        }

        $poolRemaining = $amount;
        $applied = 0.0;
        $allocations = [];
        $rowIndex = 0;
        $rowCount = count($openRows);

        foreach ($paymentLines as $line) {
            $lineRemaining = (float) $line['amount'];
            $method = $line['method'];
            $reference = $line['reference'];

            while ($lineRemaining > 0.0001 && $rowIndex < $rowCount) {
                $row = $openRows[$rowIndex];
                $due = (float) $row['credit_amount'] - (float) $row['paid_amount'];
                if ($due <= 0.0001) {
                    $rowIndex++;
                    continue;
                }

                $payPart = min($due, $lineRemaining);
                if ($payPart <= 0) {
                    $rowIndex++;
                    continue;
                }

                $newPaid = (float) $row['paid_amount'] + $payPart;
                $newStatus = ($newPaid + 0.0001 >= (float) $row['credit_amount']) ? 'paid' : 'open';
                $payNote = $note !== '' ? $note : ('Payment via ' . payment_method_label($method));

                $pdo->prepare(
                    "UPDATE credit_sales
                     SET paid_amount = :paid,
                         status = CAST(:status AS VARCHAR(20)),
                         paid_at = CASE WHEN CAST(:status AS VARCHAR(20)) = 'paid' THEN NOW() ELSE paid_at END,
                         paid_by = :uid,
                         paid_note = :note
                     WHERE id = :id"
                )->execute([
                    'paid'   => $newPaid,
                    'status' => $newStatus,
                    'uid'    => $session['user_id'],
                    'note'   => $payNote,
                    'id'     => $row['id'],
                ]);

                $pdo->prepare(
                    "INSERT INTO payments (sale_id, method, amount, reference)
                     VALUES (:sid, :method, :amount, :ref)"
                )->execute([
                    'sid'    => $row['sale_id'],
                    'method' => $method,
                    'amount' => $payPart,
                    'ref'    => $reference,
                ]);

                $openRows[$rowIndex]['paid_amount'] = $newPaid;
                if ($newStatus === 'paid') {
                    $rowIndex++;
                }

                $lineRemaining -= $payPart;
                $poolRemaining -= $payPart;
                $applied += $payPart;
                $allocations[] = [
                    'sale_id' => $row['sale_id'],
                    'amount'  => $payPart,
                    'method'  => $method,
                ];
            }
        }

        if ($applied <= 0) {
            $pdo->rollBack();
            Response::error('No amount was applied to open credit balances');
        }

        $pdo->commit();
        Auth::audit($session['user_id'], 'pay_credit_customer', 'customer', $p['id'], [
            'requested_amount' => $amount,
            'applied_amount'   => $applied,
            'unapplied_amount' => max(0, $poolRemaining),
            'payments'         => $paymentLines,
            'allocations'      => $allocations,
        ], $session['branch_id']);

        Response::success([
            'applied_amount'   => round($applied, 2),
            'unapplied_amount' => round(max(0, $poolRemaining), 2),
            'allocations'      => $allocations,
        ], 'Credit payment applied');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});

// GET /sales/{id}
route('GET', '/sales/{id}', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $stmt = $pdo->prepare(
        "SELECT s.*, c.name AS customer_name, c.phone AS customer_phone,
                CASE
                    WHEN s.status = 'quotation' THEN 'quotation'
                    WHEN s.status = 'voided' THEN 'voided'
                    WHEN cs.status = 'open' AND COALESCE(cs.paid_amount, 0) > 0 THEN 'partially_paid'
                    WHEN cs.status = 'open' THEN 'waiting_payment'
                    ELSE 'paid'
                END AS payment_status,
                cs.status AS credit_status,
                cs.credit_amount,
                COALESCE(cs.paid_amount, 0) AS paid_amount,
                GREATEST(0, cs.credit_amount - COALESCE(cs.paid_amount, 0)) AS outstanding_amount,
                cs.paid_at
         FROM   sales s
         LEFT   JOIN customers c ON c.id = s.customer_id
         LEFT   JOIN credit_sales cs ON cs.sale_id = s.id
         WHERE  s.id = :id"
    );
    $stmt->execute(['id' => $p['id']]);
    $sale = $stmt->fetch();
    if (!$sale) Response::notFound('Sale not found');

    $sale['served_by'] = null;
    $cashierId = (string) ($sale['cashier_id'] ?? '');
    if ($cashierId !== '') {
        $cashierStmt = Db::auth()->prepare(
            "SELECT COALESCE(NULLIF(TRIM(full_name), ''), username) AS display_name
             FROM users
             WHERE id = :id
             LIMIT 1"
        );
        $cashierStmt->execute(['id' => $cashierId]);
        $sale['served_by'] = $cashierStmt->fetchColumn() ?: null;
    }

    $lines = $pdo->prepare(
        "SELECT sl.*, p.sku FROM sale_lines sl LEFT JOIN products p ON p.id = sl.product_id WHERE sl.sale_id = :sid"
    );
    $lines->execute(['sid' => $p['id']]);
    $sale['lines'] = $lines->fetchAll();

    $payments = $pdo->prepare("SELECT * FROM payments WHERE sale_id = :sid ORDER BY created_at");
    $payments->execute(['sid' => $p['id']]);
    $sale['payments'] = $payments->fetchAll();
    $methods = [];
    foreach ($sale['payments'] as $py) {
        $m = (string) ($py['method'] ?? '');
        if ($m !== '' && !in_array($m, $methods, true)) {
            $methods[] = $m;
        }
    }
    $sale['payment_methods'] = $methods;
    $sale['primary_payment_method'] = $methods[0] ?? 'unknown';

    $customerId = (string) ($sale['customer_id'] ?? '');
    $hasCredit = in_array('credit', $methods, true);
    if ($customerId !== '' && ($hasCredit || ($sale['credit_amount'] ?? null) !== null)) {
        $sale['customer_outstanding_balance'] = credit_customer_outstanding($pdo, $customerId);
    }

    Response::success($sale);
});

// POST /sales/{id}/mark-paid
route('POST', '/sales/{id}/mark-paid', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) Response::forbidden();

    $pdo = Db::branch($session['branch_id']);

    $st = $pdo->prepare(
        "SELECT cs.id, cs.sale_id, cs.credit_amount, COALESCE(cs.paid_amount, 0) AS paid_amount, cs.status, s.status AS sale_status
         FROM credit_sales cs
         JOIN sales s ON s.id = cs.sale_id
         WHERE cs.sale_id = :sid"
    );
    $st->execute(['sid' => $p['id']]);
    $credit = $st->fetch(PDO::FETCH_ASSOC);
    if (!$credit) Response::notFound('No credit record for this sale');
    if (($credit['sale_status'] ?? '') !== 'completed') Response::error('Only completed sales can be settled');
    if (($credit['status'] ?? '') !== 'open') Response::error('Credit is already settled or voided');

    $pdo->beginTransaction();
    try {
        $outstanding = max(0, (float) $credit['credit_amount'] - (float) $credit['paid_amount']);
        if ($outstanding <= 0) {
            $pdo->rollBack();
            Response::error('Credit is already fully settled');
        }

        $paymentLines = payment_parse_settlement_lines($body, true, $outstanding);
        foreach ($paymentLines as $line) {
            $pdo->prepare(
                "INSERT INTO payments (sale_id, method, amount, reference)
                 VALUES (:sid, :method, :amount, :ref)"
            )->execute([
                'sid'    => $p['id'],
                'method' => $line['method'],
                'amount' => $line['amount'],
                'ref'    => $line['reference'],
            ]);
        }

        $methodsLabel = implode(' + ', array_map(
            static fn ($l) => payment_method_label($l['method']),
            $paymentLines
        ));
        $note = trim((string) ($body['note'] ?? ''));
        $paidNote = $note !== '' ? $note : ('Settled via ' . $methodsLabel);
        $pdo->prepare(
            "UPDATE credit_sales
             SET status = 'paid',
                 paid_amount = credit_amount,
                 paid_at = NOW(),
                 paid_by = :uid,
                 paid_note = :note
             WHERE sale_id = :sid"
        )->execute([
            'uid' => $session['user_id'],
            'note' => $paidNote,
            'sid' => $p['id'],
        ]);

        $pdo->commit();
        Auth::audit($session['user_id'], 'mark_credit_paid', 'sale', $p['id'], ['payments' => $paymentLines], $session['branch_id']);
        Response::success(null, 'Credit marked as paid');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});

// POST /sales  – create a sale (checkout)
route('POST', '/sales', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) Response::forbidden();

    $lines    = $body['lines']    ?? [];
    $payments = $body['payments'] ?? [];
    $isQuotation = (bool) ($body['is_quotation'] ?? false);
    $fromQuotationId = trim((string) ($body['from_quotation_id'] ?? ''));

    if (empty($lines))    Response::error('Cart is empty');
    if ($fromQuotationId !== '' && $isQuotation) {
        Response::error('Cannot create a quotation from another quotation', 422);
    }
    if (!$isQuotation && empty($payments)) Response::error('Payment is required');

    foreach ($payments as $pay) {
        if (($pay['method'] ?? '') === 'credit') {
            if (trim((string) ($body['customer_name'] ?? '')) === '') {
                Response::error('Customer name is required for credit payment');
            }
            if (trim((string) ($body['customer_phone'] ?? '')) === '') {
                Response::error('Customer phone is required for credit payment');
            }
            break;
        }
    }

    $pdo = Db::branch($session['branch_id']);
    $pdo->beginTransaction();

    try {
        $sourceQuotation = null;
        if ($fromQuotationId !== '') {
            $qStmt = $pdo->prepare("SELECT id, status, receipt_no FROM sales WHERE id = :id FOR UPDATE");
            $qStmt->execute(['id' => $fromQuotationId]);
            $sourceQuotation = $qStmt->fetch(PDO::FETCH_ASSOC) ?: null;
            if (!$sourceQuotation || ($sourceQuotation['status'] ?? '') !== 'quotation') {
                Response::error('Quotation not found or already converted', 422);
            }
        }

        // Resolve customer
        $customerId = null;
        $creditAccountId = null;
        $creditTermsDays = 30;
        $customerName = trim((string) ($body['customer_name'] ?? ''));
        $customerPhone = trim((string) ($body['customer_phone'] ?? ''));
        $customerLocation = trim((string) ($body['customer_location'] ?? ''));
        $customerIdNumber = trim((string) ($body['customer_id_number'] ?? ''));

        if ($customerName !== '' || $customerPhone !== '') {
            // Prefer existing customer by phone for repeat credit customers.
            $row = null;
            if ($customerPhone !== '') {
                $lookup = $pdo->prepare("SELECT id FROM customers WHERE phone = :ph ORDER BY created_at DESC LIMIT 1");
                $lookup->execute(['ph' => $customerPhone]);
                $row = $lookup->fetch();
            }

            if ($row) {
                $customerId = $row['id'];
                $pdo->prepare(
                    "UPDATE customers
                     SET name = :n,
                         phone = :ph,
                         location = :loc,
                         id_number = :idno
                     WHERE id = :id"
                )->execute([
                    'n' => $customerName !== '' ? $customerName : 'Credit Customer',
                    'ph' => $customerPhone !== '' ? $customerPhone : null,
                    'loc' => $customerLocation !== '' ? $customerLocation : null,
                    'idno' => $customerIdNumber !== '' ? $customerIdNumber : null,
                    'id' => $customerId,
                ]);
            } else {
                $ins = $pdo->prepare(
                    "INSERT INTO customers (name, phone, location, id_number)
                     VALUES (:n, :ph, :loc, :idno)
                     RETURNING id"
                );
                $ins->execute([
                    'n' => $customerName !== '' ? $customerName : 'Credit Customer',
                    'ph' => $customerPhone !== '' ? $customerPhone : null,
                    'loc' => $customerLocation !== '' ? $customerLocation : null,
                    'idno' => $customerIdNumber !== '' ? $customerIdNumber : null,
                ]);
                $customerId = $ins->fetchColumn() ?: null;
            }
        }

        // Generate document number
        $prefix = $isQuotation ? 'QTN' : 'RCT';
        $receiptNo = $prefix . '-' . strtoupper($session['branch_id']) . '-' . date('Ymd') . '-' . str_pad((string) random_int(1, 9999), 4, '0', STR_PAD_LEFT);

        $subtotal       = 0.0;
        $discountAmount = (float) ($body['discount_amount'] ?? 0);
        $taxAmount      = (float) ($body['tax_amount']      ?? 0);
        $processedLines = [];

        foreach ($lines as $line) {
            $productId = $line['product_id'];
            $qty       = (float) $line['quantity'];
            $unitPrice = (float) $line['unit_price'];
            $gross     = $qty * $unitPrice;
            $discPct   = (float) ($line['discount_pct'] ?? 0);
            $lineDiscountAmount = (float) ($line['line_discount_amount'] ?? 0);
            $lineNote  = trim((string) ($line['line_note'] ?? ''));

            if (array_key_exists('line_discount_amount', $line)) {
                if ($lineDiscountAmount < 0) {
                    $lineDiscountAmount = 0;
                }
                if ($lineDiscountAmount > $gross) {
                    $lineDiscountAmount = $gross;
                }
                $discPct = $gross > 0 ? ($lineDiscountAmount / $gross) * 100 : 0;
            } else {
                if ($discPct < 0) {
                    $discPct = 0;
                }
                if ($discPct > 100) {
                    $discPct = 100;
                }
                $lineDiscountAmount = $gross * ($discPct / 100);
            }

            // Verify product + stock
            $ps = $pdo->prepare("SELECT id, name, selling_price, on_hand FROM product_stock WHERE id = :id AND active = TRUE");
            $ps->execute(['id' => $productId]);
            $product = $ps->fetch();

            if (!$product) Response::error("Product $productId not found", 422);
            if (!$isQuotation && $product['on_hand'] < $qty) {
                Response::error("Insufficient stock for '{$product['name']}'. Available: {$product['on_hand']}", 422);
            }

            $lineTotal       = round($gross - $lineDiscountAmount, 2);
            $subtotal       += $lineTotal;
            $processedLines[] = [
                'product_id'   => $productId,
                'product_name' => $product['name'],
                'quantity'     => $qty,
                'unit_price'   => $unitPrice,
                'discount_pct' => $discPct,
                'discount_amount' => round($lineDiscountAmount, 2),
                'line_note'    => $lineNote !== '' ? $lineNote : null,
                'line_total'   => $lineTotal,
            ];
        }

        $total = round($subtotal - $discountAmount + $taxAmount, 2);

        payment_validate_checkout_lines($payments, $total, $isQuotation);

        // Insert sale
        $saleStmt = $pdo->prepare(
            "INSERT INTO sales (receipt_no, customer_id, cashier_id, subtotal, discount_amount, tax_amount, total, status, notes)
             VALUES (:rno, :cid, :cashier, :sub, :disc, :tax, :total, :status, :notes)
             RETURNING id"
        );
        $saleStmt->execute([
            'rno'    => $receiptNo,
            'cid'    => $customerId,
            'cashier'=> $session['user_id'],
            'sub'    => $subtotal,
            'disc'   => $discountAmount,
            'tax'    => $taxAmount,
            'total'  => $total,
            'status' => $isQuotation ? 'quotation' : 'completed',
            'notes'  => trim($body['notes'] ?? ($isQuotation ? 'Quotation generated' : '')),
        ]);
        $saleId = $saleStmt->fetchColumn();

        // Insert lines + decrement stock
        foreach ($processedLines as $line) {
            $pdo->prepare(
                "INSERT INTO sale_lines (sale_id, product_id, product_name, quantity, unit_price, discount_pct, discount_amount, line_note, line_total)
                 VALUES (:sid, :pid, :pname, :qty, :price, :disc, :disc_amt, :note, :total)"
            )->execute([
                'sid'   => $saleId,
                'pid'   => $line['product_id'],
                'pname' => $line['product_name'],
                'qty'   => $line['quantity'],
                'price' => $line['unit_price'],
                'disc'  => $line['discount_pct'],
                'disc_amt' => $line['discount_amount'],
                'note'  => $line['line_note'],
                'total' => $line['line_total'],
            ]);

            if (!$isQuotation) {
                // Stock movement: sale (negative qty)
                $pdo->prepare(
                    "INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, reference_id, reference_type, user_id)
                     VALUES (:pid, 'sale', :qty, :cost, :ref, 'sale', :uid)"
                )->execute([
                    'pid'  => $line['product_id'],
                    'qty'  => -$line['quantity'],
                    'cost' => $line['unit_price'],
                    'ref'  => $saleId,
                    'uid'  => $session['user_id'],
                ]);
            }
        }

        // Insert payments
        $creditTotal = 0.0;
        if ($isQuotation) {
            $pdo->prepare(
                "INSERT INTO payments (sale_id, method, amount, reference)
                 VALUES (:sid, 'quotation', 0, :ref)"
            )->execute([
                'sid' => $saleId,
                'ref' => $receiptNo,
            ]);
        } else {
            foreach ($payments as $payment) {
                $method = payment_normalize_method((string) ($payment['method'] ?? ''));
                $payAmount = (float) ($payment['amount'] ?? 0);
                $ref = trim((string) ($payment['reference'] ?? ''));
                $pdo->prepare(
                    "INSERT INTO payments (sale_id, method, amount, reference)
                     VALUES (:sid, :method, :amount, :ref)"
                )->execute([
                    'sid'    => $saleId,
                    'method' => $method,
                    'amount' => $payAmount,
                    'ref'    => $ref !== '' ? $ref : null,
                ]);
                if ($method === 'credit') {
                    $creditTotal += $payAmount;
                }
            }
        }

        if (!$isQuotation && $creditTotal > 0) {
            if (!$customerId) {
                Response::error('Credit sale must have a valid customer profile');
            }
            // Ensure credit account exists for the customer.
            $accStmt = $pdo->prepare("SELECT id, payment_terms_days, status FROM credit_accounts WHERE customer_id = :cid");
            $accStmt->execute(['cid' => $customerId]);
            $acc = $accStmt->fetch(PDO::FETCH_ASSOC);
            if ($acc) {
                if (($acc['status'] ?? 'active') !== 'active') {
                    Response::error('Customer credit account is not active');
                }
                $creditAccountId = $acc['id'];
                $creditTermsDays = max(1, (int) ($acc['payment_terms_days'] ?? 30));
            } else {
                $accountNo = 'CR-' . strtoupper(substr(str_replace('-', '', (string) $customerId), 0, 8));
                $pdo->prepare(
                    "INSERT INTO credit_accounts (customer_id, account_no, credit_limit, payment_terms_days, status)
                     VALUES (:cid, :acc, 0, 30, 'active')"
                )->execute([
                    'cid' => $customerId,
                    'acc' => $accountNo,
                ]);
                $accStmt = $pdo->prepare("SELECT id, payment_terms_days FROM credit_accounts WHERE customer_id = :cid");
                $accStmt->execute(['cid' => $customerId]);
                $acc = $accStmt->fetch(PDO::FETCH_ASSOC);
                $creditAccountId = $acc['id'] ?? null;
                $creditTermsDays = max(1, (int) ($acc['payment_terms_days'] ?? 30));
            }

            $dueDate = (new DateTimeImmutable('now'))->modify('+' . $creditTermsDays . ' days')->format('Y-m-d');
            $pdo->prepare(
                "INSERT INTO credit_sales
                    (sale_id, account_id, customer_id, customer_name, customer_phone, credit_amount, paid_amount, due_date, status)
                 VALUES
                    (:sid, :aid, :cid, :cname, :cphone, :amount, 0, :due_date, 'open')
                 ON CONFLICT (sale_id) DO NOTHING"
            )->execute([
                'sid'    => $saleId,
                'aid'    => $creditAccountId,
                'cid'    => $customerId,
                'cname'  => $customerName,
                'cphone' => $customerPhone,
                'amount' => $creditTotal,
                'due_date' => $dueDate,
            ]);
        }

        if ($sourceQuotation) {
            $pdo->prepare(
                "UPDATE sales
                 SET status = 'converted',
                     notes = TRIM(BOTH ' ' FROM COALESCE(notes, '') || ' -> Sold as ' || CAST(:rno AS TEXT))
                 WHERE id = CAST(:id AS UUID)"
            )->execute([
                'rno' => $receiptNo,
                'id'  => $fromQuotationId,
            ]);
        }

        $pdo->commit();

        Auth::audit(
            $session['user_id'],
            $isQuotation ? 'create_quotation' : 'create_sale',
            'sale',
            (string) $saleId,
            ['total' => $total, 'receipt' => $receiptNo],
            $session['branch_id']
        );

        $response = [
            'id'         => $saleId,
            'receipt_no' => $receiptNo,
            'total'      => $total,
            'change'     => $isQuotation ? 0 : round($paidTotal - $total, 2),
            'document_type' => $isQuotation ? 'quotation' : 'sale',
        ];
        if (!$isQuotation && $creditTotal > 0 && $customerId) {
            $response['outstanding_balance'] = credit_customer_outstanding($pdo, (string) $customerId);
            $response['credit_amount'] = round($creditTotal, 2);
        }

        Response::created($response, $isQuotation ? 'Quotation created' : 'Sale created');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});

// POST /sales/{id}/void
route('POST', '/sales/{id}/void', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager'], true)) Response::forbidden();

    $pdo  = Db::branch($session['branch_id']);
    $stmt = $pdo->prepare("SELECT id, status FROM sales WHERE id = :id");
    $stmt->execute(['id' => $p['id']]);
    $sale = $stmt->fetch();
    if (!$sale) Response::notFound('Sale not found');
    if ($sale['status'] !== 'completed') Response::error('Sale is already voided or refunded');

    $pdo->beginTransaction();
    try {
        $pdo->prepare("UPDATE sales SET status = 'voided' WHERE id = :id")->execute(['id' => $p['id']]);
        $pdo->prepare("UPDATE credit_sales SET status = 'voided' WHERE sale_id = :id AND status = 'open'")
            ->execute(['id' => $p['id']]);

        // Reverse stock movements
        $lines = $pdo->prepare("SELECT product_id, quantity FROM sale_lines WHERE sale_id = :sid");
        $lines->execute(['sid' => $p['id']]);
        foreach ($lines->fetchAll() as $line) {
            $pdo->prepare(
                "INSERT INTO stock_movements (product_id, movement_type, quantity, reference_id, reference_type, user_id)
                 VALUES (:pid, 'return', :qty, :ref, 'sale_void', :uid)"
            )->execute([
                'pid' => $line['product_id'],
                'qty' => $line['quantity'],  // positive = restore
                'ref' => $p['id'],
                'uid' => $session['user_id'],
            ]);
        }

        $pdo->commit();
        Auth::audit($session['user_id'], 'void_sale', 'sale', $p['id'], [], $session['branch_id']);
        Response::success(null, 'Sale voided and stock restored');
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
});
