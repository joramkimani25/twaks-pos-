<?php
declare(strict_types=1);

// GET /branches
route('GET', '/branches', function (array $p, array $body): void {
    Auth::require();
    Response::success(Db::branchRows());
});

// GET /receipt-settings  –  returns settings for the caller's current branch (no logo for speed; logo fetched separately)
route('GET', '/receipt-settings', function (array $p, array $body): void {
    $session  = Auth::require(true);
    $branchId = strtolower(trim((string) $session['branch_id']));
    $pdo      = Db::auth();
    $stmt     = $pdo->prepare(
        "SELECT branch_id, display_name, address, phone, payment_info, kra_pin,
                logo_data_url, footer_main, footer_policy, footer_note, footer_tagline, updated_at
         FROM branch_receipt_settings
         WHERE branch_id = :bid"
    );
    $stmt->execute(['bid' => $branchId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    Response::success($row ?: ['branch_id' => $branchId]);
});
