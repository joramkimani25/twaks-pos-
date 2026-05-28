<?php
declare(strict_types=1);

// GET /expenses
route('GET', '/expenses', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo = Db::branch($session['branch_id']);

    $page = max(1, (int) ($_GET['page'] ?? 1));
    $perPage = min(100, max(10, (int) ($_GET['per_page'] ?? 20)));
    $offset = ($page - 1) * $perPage;
    $from = trim((string) ($_GET['from'] ?? date('Y-m-01')));
    $to = trim((string) ($_GET['to'] ?? date('Y-m-d')));
    $q = trim((string) ($_GET['q'] ?? ''));

    $where = " WHERE expense_date BETWEEN :from AND :to ";
    $params = ['from' => $from, 'to' => $to];

    if ($q !== '') {
        $where .= " AND (category ILIKE :q OR description ILIKE :q OR COALESCE(reference_no, '') ILIKE :q) ";
        $params['q'] = '%' . $q . '%';
    }

    $count = $pdo->prepare("SELECT COUNT(*) FROM expenses" . $where);
    $count->execute($params);
    $total = (int) $count->fetchColumn();

    $stmt = $pdo->prepare(
        "SELECT id, expense_date, category, description, amount, payment_method, reference_no, created_by, created_at
         FROM expenses" . $where . "
         ORDER BY expense_date DESC, created_at DESC
         LIMIT :lim OFFSET :off"
    );
    foreach ($params as $key => $value) {
        $stmt->bindValue(':' . $key, $value);
    }
    $stmt->bindValue(':lim', $perPage, PDO::PARAM_INT);
    $stmt->bindValue(':off', $offset, PDO::PARAM_INT);
    $stmt->execute();

    Response::paginate($stmt->fetchAll(), $total, $page, $perPage);
});

// POST /expenses
route('POST', '/expenses', function (array $p, array $body): void {
    $session = Auth::require(true);
    if (!in_array($session['role'], ['admin', 'manager', 'cashier', 'super_cashier'], true)) {
        Response::forbidden();
    }

    $expenseDate = trim((string) ($body['expense_date'] ?? date('Y-m-d')));
    $category = trim((string) ($body['category'] ?? 'General'));
    $description = trim((string) ($body['description'] ?? ''));
    $amount = (float) ($body['amount'] ?? 0);
    $paymentMethod = strtolower(trim((string) ($body['payment_method'] ?? 'cash')));
    $referenceNo = trim((string) ($body['reference_no'] ?? ''));

    if ($description === '') Response::error('description is required', 422);
    if ($amount <= 0) Response::error('amount must be greater than 0', 422);
    if (!in_array($paymentMethod, ['cash', 'mpesa', 'bank', 'credit', 'other'], true)) {
        Response::error('payment_method must be cash, mpesa, bank, credit or other', 422);
    }

    $pdo = Db::branch($session['branch_id']);
    $stmt = $pdo->prepare(
        "INSERT INTO expenses (expense_date, category, description, amount, payment_method, reference_no, created_by)
         VALUES (:d, :c, :desc, :amt, :pm, :ref, :uid)
         RETURNING id, expense_date, category, description, amount, payment_method, reference_no, created_by, created_at"
    );
    $stmt->execute([
        'd' => $expenseDate,
        'c' => $category,
        'desc' => $description,
        'amt' => $amount,
        'pm' => $paymentMethod,
        'ref' => $referenceNo !== '' ? $referenceNo : null,
        'uid' => $session['user_id'],
    ]);
    $expense = $stmt->fetch();

    Auth::audit(
        $session['user_id'],
        'create_expense',
        'expense',
        (string) ($expense['id'] ?? ''),
        ['amount' => $amount, 'category' => $category, 'payment_method' => $paymentMethod],
        $session['branch_id']
    );

    Response::created($expense, 'Expense recorded');
});
