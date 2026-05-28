<?php
declare(strict_types=1);

/**
 * STK push placeholder for Megapay (or compatible Daraja-style APIs).
 * When env vars are missing, returns a mock reference so the POS UI can be wired end-to-end.
 * Replace the stub block with real HTTP calls when credentials are available.
 */
route('POST', '/payments/stk-push', function (array $p, array $body): void {
    Auth::requireRole(['admin', 'manager', 'cashier', 'super_cashier'], true);

    $amount = (float) ($body['amount'] ?? 0);
    if ($amount <= 0) {
        Response::error('amount must be greater than 0');
        exit;
    }

    $phoneRaw = preg_replace('/\D/', '', (string) ($body['phone'] ?? ''));
    if (strlen($phoneRaw) < 9) {
        Response::error('Valid phone number required');
        exit;
    }

    // Normalize to 254XXXXXXXXX
    if (str_starts_with($phoneRaw, '254')) {
        $phone = $phoneRaw;
    } elseif (str_starts_with($phoneRaw, '0')) {
        $phone = '254' . substr($phoneRaw, 1);
    } elseif (strlen($phoneRaw) === 9) {
        $phone = '254' . $phoneRaw;
    } else {
        Response::error('Could not normalize phone to Kenya format');
        exit;
    }

    $key    = getenv('MEGAPAY_CONSUMER_KEY');
    $secret = getenv('MEGAPAY_CONSUMER_SECRET');
    $code   = getenv('MEGAPAY_SHORTCODE');
    $pass   = getenv('MEGAPAY_PASSKEY');

    $configured = $key && trim((string) $key) !== ''
        && $secret && trim((string) $secret) !== ''
        && $code && trim((string) $code) !== '';

    if (!$configured) {
        Response::success([
            'mock'                => true,
            'phone'               => $phone,
            'amount'              => $amount,
            'reference'           => 'MOCK-' . strtoupper(bin2hex(random_bytes(4))),
            'checkout_request_id' => null,
            'message'             => 'Megapay env vars not set — stub reference generated for UI testing.',
        ]);
        exit;
    }

    // Real integration: obtain OAuth token, call STK push endpoint, return checkout_request_id.
    // Poll status or receive webhook to populate transaction reference for reconciliation.
    Response::success([
        'mock'                => false,
        'configured'          => true,
        'phone'               => $phone,
        'amount'              => $amount,
        'reference'           => null,
        'checkout_request_id' => null,
        'passkey_configured'  => $pass && trim((string) $pass) !== '',
        'message'             => 'Megapay credentials detected but HTTP integration is not implemented yet. '
            . 'Add API calls here or point a webhook to confirm payments.',
    ]);
});
