<?php
declare(strict_types=1);

// GET /reports/sales
route('GET', '/reports/sales', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $from    = $_GET['from'] ?? date('Y-m-01');
    $to      = $_GET['to']   ?? date('Y-m-d');
    $groupBy = $_GET['group_by'] ?? 'day'; // day | week | month

    $trunc = match($groupBy) {
        'week'  => 'week',
        'month' => 'month',
        default => 'day',
    };

    // Summary totals
    $summaryStmt = $pdo->prepare(
        "SELECT
            COUNT(*)                     AS total_transactions,
            COALESCE(SUM(total), 0)      AS total_revenue,
            COALESCE(SUM(discount_amount), 0) AS total_discounts,
            COALESCE(AVG(total), 0)      AS avg_sale_value
         FROM sales
         WHERE DATE(created_at) BETWEEN :from AND :to
           AND status = 'completed'"
    );
    $summaryStmt->execute(['from' => $from, 'to' => $to]);
    $summary = $summaryStmt->fetch();

    // Daily/weekly/monthly breakdown — $trunc is already validated to 'day'|'week'|'month'
    $byPeriodStmt = $pdo->prepare(
        "SELECT DATE_TRUNC('$trunc', created_at)::DATE AS period,
                COUNT(*)                               AS transactions,
                COALESCE(SUM(total), 0)                AS revenue
         FROM   sales
         WHERE  DATE(created_at) BETWEEN :from AND :to
           AND  status = 'completed'
         GROUP  BY DATE_TRUNC('$trunc', created_at)
         ORDER  BY period"
    );
    $byPeriodStmt->execute(['from' => $from, 'to' => $to]);
    $byPeriod = $byPeriodStmt->fetchAll();

    // Payment method breakdown
    $byPaymentStmt = $pdo->prepare(
        "SELECT py.method, COUNT(*) AS count, COALESCE(SUM(py.amount), 0) AS total
         FROM   payments py
         JOIN   sales    s  ON s.id = py.sale_id
         WHERE  DATE(s.created_at) BETWEEN :from AND :to
           AND  s.status = 'completed'
         GROUP  BY py.method
         ORDER  BY total DESC"
    );
    $byPaymentStmt->execute(['from' => $from, 'to' => $to]);
    $byPayment = $byPaymentStmt->fetchAll();

    Response::success([
        'period'     => ['from' => $from, 'to' => $to],
        'summary'    => $summary,
        'by_period'  => $byPeriod,
        'by_payment' => $byPayment,
    ]);
});

// GET /reports/top-products
route('GET', '/reports/top-products', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $from  = $_GET['from']  ?? date('Y-m-01');
    $to    = $_GET['to']    ?? date('Y-m-d');
    $limit = min(50, max(5, (int) ($_GET['limit'] ?? 10)));

    $stmt = $pdo->prepare(
        "SELECT sl.product_id, sl.product_name,
                COALESCE(SUM(sl.quantity), 0)    AS qty_sold,
                COALESCE(SUM(sl.line_total), 0)  AS revenue
         FROM   sale_lines sl
         JOIN   sales s ON s.id = sl.sale_id
         WHERE  DATE(s.created_at) BETWEEN :from AND :to
           AND  s.status = 'completed'
         GROUP  BY sl.product_id, sl.product_name
         ORDER  BY revenue DESC
         LIMIT  :lim"
    );
    $stmt->execute(['from' => $from, 'to' => $to, 'lim' => $limit]);

    Response::success($stmt->fetchAll());
});

// GET /reports/stock
route('GET', '/reports/stock', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $catId = $_GET['category'] ?? '';
    $where  = ['ps.active = TRUE'];
    $params = [];

    if ($catId !== '') {
        $where[]         = 'ps.category_id = :cat';
        $params['cat']   = (int) $catId;
    }

    $whereStr = 'WHERE ' . implode(' AND ', $where);

    // Stock valuation
    $totalStmt = $pdo->prepare(
        "SELECT
            COUNT(*)                                        AS total_products,
            COALESCE(SUM(ps.on_hand * ps.cost_price), 0)   AS stock_value_cost,
            COALESCE(SUM(ps.on_hand * ps.selling_price), 0) AS stock_value_retail,
            COUNT(*) FILTER (WHERE ps.on_hand <= 0)         AS out_of_stock,
            COUNT(*) FILTER (WHERE ps.on_hand > 0 AND ps.on_hand <= ps.min_stock_level) AS low_stock
         FROM product_stock ps $whereStr"
    );
    $totalStmt->execute($params);
    $totals = $totalStmt->fetch();

    // Per-category breakdown
    $catStmt = $pdo->prepare(
        "SELECT c.name AS category,
                COUNT(ps.id)                                        AS products,
                COALESCE(SUM(ps.on_hand), 0)                       AS total_qty,
                COALESCE(SUM(ps.on_hand * ps.selling_price), 0)    AS retail_value
         FROM   product_stock ps
         LEFT   JOIN categories c ON c.id = ps.category_id
         WHERE  ps.active = TRUE
         GROUP  BY c.name
         ORDER  BY retail_value DESC"
    );
    $catStmt->execute();
    $byCategory = $catStmt->fetchAll();

    Response::success([
        'summary'     => $totals,
        'by_category' => $byCategory,
    ]);
});

// GET /reports/purchases
route('GET', '/reports/purchases', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $from = $_GET['from'] ?? date('Y-m-01');
    $to   = $_GET['to']   ?? date('Y-m-d');

    $stmt = $pdo->prepare(
        "SELECT
            COUNT(*)                    AS total_orders,
            COALESCE(SUM(total), 0)     AS total_spent
         FROM purchases
         WHERE DATE(created_at) BETWEEN :from AND :to
           AND status = 'received'"
    );
    $stmt->execute(['from' => $from, 'to' => $to]);

    Response::success($stmt->fetch());
});

// GET /reports/overview
route('GET', '/reports/overview', function (array $p, array $body): void {
    $session = Auth::require(true);
    $pdo     = Db::branch($session['branch_id']);

    $from    = trim((string) ($_GET['from'] ?? date('Y-m-01')));
    $to      = trim((string) ($_GET['to'] ?? date('Y-m-d')));
    $groupBy = strtolower(trim((string) ($_GET['group_by'] ?? 'day'))); // day | week | month

    $trunc = match($groupBy) {
        'week'  => 'week',
        'month' => 'month',
        default => 'day',
    };

    // Sales summary
    $salesStmt = $pdo->prepare(
        "SELECT
            COUNT(*)::int                        AS total_transactions,
            COALESCE(SUM(total), 0)              AS total_revenue,
            COALESCE(SUM(discount_amount), 0)    AS total_discounts,
            COALESCE(SUM(tax_amount), 0)         AS total_tax,
            COALESCE(AVG(total), 0)              AS avg_sale_value
         FROM sales
         WHERE DATE(created_at) BETWEEN :from AND :to
           AND status = 'completed'"
    );
    $salesStmt->execute(['from' => $from, 'to' => $to]);
    $salesSummary = $salesStmt->fetch();

    // Sales trend
    $trendStmt = $pdo->prepare(
        "SELECT DATE_TRUNC('$trunc', created_at)::DATE AS period,
                COUNT(*)::int                          AS transactions,
                COALESCE(SUM(total), 0)               AS revenue
         FROM sales
         WHERE DATE(created_at) BETWEEN :from AND :to
           AND status = 'completed'
         GROUP BY DATE_TRUNC('$trunc', created_at)
         ORDER BY period"
    );
    $trendStmt->execute(['from' => $from, 'to' => $to]);
    $salesTrend = $trendStmt->fetchAll();

    // Sales payment mix
    $salesPayStmt = $pdo->prepare(
        "SELECT py.method, COUNT(*)::int AS count, COALESCE(SUM(py.amount), 0) AS total
         FROM payments py
         JOIN sales s ON s.id = py.sale_id
         WHERE DATE(s.created_at) BETWEEN :from AND :to
           AND s.status = 'completed'
         GROUP BY py.method
         ORDER BY total DESC"
    );
    $salesPayStmt->execute(['from' => $from, 'to' => $to]);
    $salesByPayment = $salesPayStmt->fetchAll();

    // Purchases summary + method breakdown
    $purchaseSummaryStmt = $pdo->prepare(
        "SELECT COUNT(*)::int AS total_orders, COALESCE(SUM(total), 0) AS total_spent
         FROM purchases
         WHERE DATE(created_at) BETWEEN :from AND :to
           AND status = 'received'"
    );
    $purchaseSummaryStmt->execute(['from' => $from, 'to' => $to]);
    $purchaseSummary = $purchaseSummaryStmt->fetch();

    $purchaseMethodStmt = $pdo->prepare(
        "SELECT payment_method AS method, COUNT(*)::int AS count, COALESCE(SUM(total), 0) AS total
         FROM purchases
         WHERE DATE(created_at) BETWEEN :from AND :to
           AND status = 'received'
         GROUP BY payment_method
         ORDER BY total DESC"
    );
    $purchaseMethodStmt->execute(['from' => $from, 'to' => $to]);
    $purchasesByMethod = $purchaseMethodStmt->fetchAll();

    // Expenses summary + category/method breakdown
    $expenseSummaryStmt = $pdo->prepare(
        "SELECT COUNT(*)::int AS total_expenses, COALESCE(SUM(amount), 0) AS total_amount
         FROM expenses
         WHERE expense_date BETWEEN :from AND :to"
    );
    $expenseSummaryStmt->execute(['from' => $from, 'to' => $to]);
    $expenseSummary = $expenseSummaryStmt->fetch();

    $expenseCategoryStmt = $pdo->prepare(
        "SELECT category, COUNT(*)::int AS count, COALESCE(SUM(amount), 0) AS total
         FROM expenses
         WHERE expense_date BETWEEN :from AND :to
         GROUP BY category
         ORDER BY total DESC"
    );
    $expenseCategoryStmt->execute(['from' => $from, 'to' => $to]);
    $expensesByCategory = $expenseCategoryStmt->fetchAll();

    $expenseMethodStmt = $pdo->prepare(
        "SELECT payment_method AS method, COUNT(*)::int AS count, COALESCE(SUM(amount), 0) AS total
         FROM expenses
         WHERE expense_date BETWEEN :from AND :to
         GROUP BY payment_method
         ORDER BY total DESC"
    );
    $expenseMethodStmt->execute(['from' => $from, 'to' => $to]);
    $expensesByMethod = $expenseMethodStmt->fetchAll();

    // Top products
    $topProductsStmt = $pdo->prepare(
        "SELECT sl.product_id, sl.product_name,
                COALESCE(SUM(sl.quantity), 0)   AS qty_sold,
                COALESCE(SUM(sl.line_total), 0) AS revenue
         FROM sale_lines sl
         JOIN sales s ON s.id = sl.sale_id
         WHERE DATE(s.created_at) BETWEEN :from AND :to
           AND s.status = 'completed'
         GROUP BY sl.product_id, sl.product_name
         ORDER BY revenue DESC
         LIMIT 15"
    );
    $topProductsStmt->execute(['from' => $from, 'to' => $to]);
    $topProducts = $topProductsStmt->fetchAll();

    // P&L
    $cogsStmt = $pdo->prepare(
        "SELECT COALESCE(SUM(sl.quantity * COALESCE(p.cost_price, 0)), 0) AS estimated_cogs
         FROM sale_lines sl
         JOIN sales s ON s.id = sl.sale_id
         LEFT JOIN products p ON p.id = sl.product_id
         WHERE DATE(s.created_at) BETWEEN :from AND :to
           AND s.status = 'completed'"
    );
    $cogsStmt->execute(['from' => $from, 'to' => $to]);
    $estimatedCogs = (float) $cogsStmt->fetchColumn();

    $salesTotal = (float) ($salesSummary['total_revenue'] ?? 0);
    $purchaseTotal = (float) ($purchaseSummary['total_spent'] ?? 0);
    $expenseTotal = (float) ($expenseSummary['total_amount'] ?? 0);
    $grossProfit = round($salesTotal - $estimatedCogs, 2);
    $netProfit = round($grossProfit - $expenseTotal, 2);
    $expenseRatioPct = $salesTotal > 0 ? round(($expenseTotal / $salesTotal) * 100, 2) : 0.0;

    Response::success([
        'period' => ['from' => $from, 'to' => $to, 'group_by' => $trunc],
        'summary' => [
            'sales_total' => $salesTotal,
            'purchase_total' => $purchaseTotal,
            'expense_total' => $expenseTotal,
            'estimated_cogs' => $estimatedCogs,
            'gross_profit' => $grossProfit,
            'net_profit' => $netProfit,
            'expense_ratio_pct' => $expenseRatioPct,
        ],
        'sales' => [
            'summary' => $salesSummary,
            'by_period' => $salesTrend,
            'by_payment' => $salesByPayment,
        ],
        'purchases' => [
            'summary' => $purchaseSummary,
            'by_method' => $purchasesByMethod,
        ],
        'expenses' => [
            'summary' => $expenseSummary,
            'by_category' => $expensesByCategory,
            'by_method' => $expensesByMethod,
        ],
        'top_products' => $topProducts,
    ]);
});
