<?php
declare(strict_types=1);

/** Sum of open credit invoice balances for a customer (excludes voided). */
function credit_customer_outstanding(PDO $pdo, string $customerId): float
{
    $stmt = $pdo->prepare(
        "SELECT COALESCE(SUM(
            CASE
                WHEN cs.status = 'open' THEN GREATEST(0, cs.credit_amount - COALESCE(cs.paid_amount, 0))
                ELSE 0
            END
        ), 0) AS outstanding
         FROM credit_sales cs
         WHERE cs.customer_id = :cid AND COALESCE(cs.status, 'open') <> 'voided'"
    );
    $stmt->execute(['cid' => $customerId]);
    return round((float) ($stmt->fetchColumn() ?: 0), 2);
}
