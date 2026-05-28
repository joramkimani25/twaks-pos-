<?php
declare(strict_types=1);

/** Settlement methods (cashier-collected, not invoicing). */
const PAYMENT_SETTLEMENT_METHODS = ['cash', 'mpesa', 'cheque', 'bank', 'card'];

/** All methods stored on sales.payments. */
const PAYMENT_ALL_METHODS = ['cash', 'mpesa', 'cheque', 'bank', 'card', 'credit', 'quotation', 'other'];

function payment_normalize_method(string $method): string
{
    $m = strtolower(trim($method));
    if ($m === 'm-pesa') {
        return 'mpesa';
    }
    if ($m === 'check') {
        return 'cheque';
    }
    if ($m === 'bank_transfer' || $m === 'transfer') {
        return 'bank';
    }
    return $m;
}

function payment_method_label(string $method): string
{
    return match (payment_normalize_method($method)) {
        'cash'      => 'Cash',
        'mpesa'     => 'M-Pesa',
        'cheque'    => 'Cheque',
        'bank'      => 'Bank Transfer',
        'card'      => 'Card',
        'credit'    => 'Credit (Invoice)',
        'quotation' => 'Quotation',
        default     => ucfirst(payment_normalize_method($method)),
    };
}

/** @return list<array{method:string,amount:float,reference:?string}> */
function payment_parse_settlement_lines(array $body, bool $requireExactTotal = false, ?float $exactTotal = null): array
{
    $raw = $body['payments'] ?? null;
    if (!is_array($raw) || $raw === []) {
        $method = payment_normalize_method((string) ($body['method'] ?? 'cash'));
        $amount = (float) ($body['amount'] ?? ($exactTotal ?? 0));
        if ($amount <= 0 && $exactTotal !== null && $exactTotal > 0) {
            $amount = $exactTotal;
        }
        if ($amount <= 0) {
            Response::error('Payment amount must be greater than 0', 422);
        }
        if (!in_array($method, PAYMENT_SETTLEMENT_METHODS, true)) {
            Response::error('Invalid payment method. Allowed: cash, mpesa, cheque, bank', 422);
        }
        $ref = trim((string) ($body['reference'] ?? ''));
        return [[
            'method'    => $method,
            'amount'    => round($amount, 2),
            'reference' => $ref !== '' ? $ref : null,
        ]];
    }

    $lines = [];
    $sum   = 0.0;
    foreach ($raw as $i => $row) {
        if (!is_array($row)) {
            Response::error('Invalid payments entry at index ' . $i, 422);
        }
        $method = payment_normalize_method((string) ($row['method'] ?? ''));
        $amount = round((float) ($row['amount'] ?? 0), 2);
        if (!in_array($method, PAYMENT_SETTLEMENT_METHODS, true)) {
            Response::error('Invalid payment method at line ' . ($i + 1) . '. Allowed: cash, mpesa, cheque, bank', 422);
        }
        if ($amount <= 0) {
            Response::error('Each payment line must have amount greater than 0', 422);
        }
        $ref = trim((string) ($row['reference'] ?? ''));
        $lines[] = [
            'method'    => $method,
            'amount'    => $amount,
            'reference' => $ref !== '' ? $ref : null,
        ];
        $sum += $amount;
    }

    if ($requireExactTotal && $exactTotal !== null) {
        if (abs($sum - round($exactTotal, 2)) > 0.02) {
            Response::error(
                'Payment total (' . number_format($sum, 2) . ') must equal amount due (' . number_format($exactTotal, 2) . ')',
                422
            );
        }
    }

    return $lines;
}

/** M-Pesa, bank, and cheque settlement lines must include a reference. */
function payment_validate_settlement_references(array $lines): void
{
    foreach ($lines as $i => $line) {
        $method = payment_normalize_method((string) ($line['method'] ?? ''));
        if (!in_array($method, ['mpesa', 'bank', 'cheque'], true)) {
            continue;
        }
        $ref = trim((string) ($line['reference'] ?? ''));
        if ($ref === '') {
            Response::error(
                'Reference is required for ' . payment_method_label($method) . ' (line ' . ($i + 1) . ')',
                422
            );
        }
    }
}

/** Validate checkout payment lines (may include credit / quotation). */
function payment_validate_checkout_lines(array $payments, float $saleTotal, bool $isQuotation): void
{
    if ($isQuotation) {
        return;
    }
    if ($payments === []) {
        Response::error('Payment is required');
    }

    $sum = 0.0;
    foreach ($payments as $i => $pay) {
        if (!is_array($pay)) {
            Response::error('Invalid payment at index ' . $i, 422);
        }
        $method = payment_normalize_method((string) ($pay['method'] ?? ''));
        if (!in_array($method, PAYMENT_ALL_METHODS, true)) {
            Response::error('Invalid payment method: ' . $method, 422);
        }
        $amount = (float) ($pay['amount'] ?? 0);
        if ($method !== 'credit' && $amount <= 0) {
            Response::error('Payment amount must be greater than 0', 422);
        }
        $sum += $amount;
    }

    if (round($sum, 2) + 0.0001 < round($saleTotal, 2)) {
        Response::error("Payment total ({$sum}) is less than amount due ({$saleTotal})", 422);
    }
}

function payment_shift_bucket(string $method): string
{
    $m = payment_normalize_method($method);
    if (in_array($m, ['cash', 'mpesa', 'credit', 'cheque', 'bank'], true)) {
        return $m;
    }
    return 'other';
}
