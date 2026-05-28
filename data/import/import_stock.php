<?php
declare(strict_types=1);

/**
 * T-WAKAS HARDWARE – Stock Import Script
 * Parses stock summary.txt and seeds products + opening stock into one or all branch DBs.
 *
 * Usage (from project root):
 *   php data/import/import_stock.php [branch_key]
 *
 * branch_key options:
 *   kabucho_gee | t_wakas | t_two | hardwood_junior | all (default)
 *
 * Example:
 *   php data/import/import_stock.php all
 *   php data/import/import_stock.php t_wakas
 */

chdir(dirname(__DIR__, 2));

$config = require __DIR__ . '/../../backend/config/config.php';
require_once __DIR__ . '/../../backend/lib/Db.php';
require_once __DIR__ . '/../../backend/lib/Response.php';
require_once __DIR__ . '/../../backend/lib/Auth.php';

Db::init($config);

$targetBranch = $argv[1] ?? 'all';

if ($targetBranch !== 'all' && !array_key_exists($targetBranch, $config['branches'])) {
    echo "ERROR: Unknown branch '$targetBranch'\n";
    echo "Valid options: all, " . implode(', ', array_keys($config['branches'])) . "\n";
    exit(1);
}

$stockFile = __DIR__ . '/../../stock summary.txt';
if (!file_exists($stockFile)) {
    echo "ERROR: Cannot find 'stock summary.txt' at $stockFile\n";
    exit(1);
}

// ── Parse stock file ──────────────────────────────────────────────────────────

function parseStockFile(string $path): array
{
    $lines    = file($path, FILE_IGNORE_NEW_LINES);
    $products = [];

    foreach ($lines as $line) {
        $line = trim($line);
        if (!$line) continue;

        // Skip header lines (no leading number)
        if (!preg_match('/^(\d+)\s+(.+)/', $line, $m)) continue;

        $rowNo = (int) $m[1];
        $rest  = trim($m[2]);

        // Extract product name: all text before the first standalone number
        // Numbers are separated by whitespace; name ends before first numeric token
        if (!preg_match('/^(.*?)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+([\-\d,]+\.?\d*)/', $rest, $cols)) {
            // Try shorter pattern (fewer columns)
            if (!preg_match('/^(.*?)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+([\-\d,]+\.?\d*)/', $rest, $cols)) {
                continue;
            }
        }

        $name = trim($cols[1]);
        if (strlen($name) < 2) continue;

        $nums = [];
        for ($i = 2; $i < count($cols); $i++) {
            $nums[] = (float) str_replace(',', '', $cols[$i]);
        }

        // Column mapping (0-indexed from $nums):
        // 0: Sales_R Adj (qty sold with adjustments)
        // 1: Sales price (selling price per unit)
        // 2: P/r (purchase/reference price)
        // 3: Pur (qty purchased)
        // 4: R.Cost
        // 5: C.Price (cost price)
        // 6: some column
        // 7: On_Hand (last column = current stock)

        $sellingPrice = $nums[1] ?? 0;
        $priceAlt     = $nums[2] ?? 0;
        $costPrice    = $nums[5] ?? 0;
        $onHand       = end($nums) ?: 0;       // last value = on_hand

        // Sanity: if selling price is 0, try alternative
        if ($sellingPrice <= 0 && $priceAlt > 0) $sellingPrice = $priceAlt;

        // If cost > selling, swap (data inconsistency)
        if ($costPrice > $sellingPrice && $sellingPrice > 0) {
            [$costPrice, $sellingPrice] = [$sellingPrice, $costPrice];
        }

        // If cost is 0 but selling > 0, estimate cost at 70%
        if ($costPrice <= 0 && $sellingPrice > 0) {
            $costPrice = round($sellingPrice * 0.70, 2);
        }

        // Skip products with no meaningful price
        if ($sellingPrice <= 0) continue;

        $products[] = [
            'no'            => $rowNo,
            'name'          => $name,
            'selling_price' => $sellingPrice,
            'cost_price'    => $costPrice,
            'on_hand'       => max(0, (float) $onHand),  // no negative opening stock
        ];
    }

    return $products;
}

// ── Seed branch DB ────────────────────────────────────────────────────────────

function seedBranch(string $branchKey, array $products): void
{
    $pdo = Db::branch($branchKey);
    echo "  Seeding branch: $branchKey...\n";

    // Ensure the migration has run
    $pdo->exec(file_get_contents(__DIR__ . '/../../backend/migrations/002_branch_db.sql'));

    // Get or create "Imported" category
    $pdo->prepare("INSERT INTO categories (name) VALUES ('Imported') ON CONFLICT DO NOTHING")->execute();
    $catStmt = $pdo->prepare("SELECT id FROM categories WHERE name = 'Imported'");
    $catStmt->execute();
    $catId = (int) $catStmt->fetchColumn();

    $inserted   = 0;
    $skipped    = 0;
    $stockAdded = 0;

    foreach ($products as $p) {
        // Generate SKU
        $sku = 'IMP-' . str_pad((string) $p['no'], 4, '0', STR_PAD_LEFT);

        // Check if product exists by SKU
        $chk = $pdo->prepare("SELECT id FROM products WHERE sku = :sku");
        $chk->execute(['sku' => $sku]);
        $existing = $chk->fetchColumn();

        if ($existing) {
            $skipped++;
            continue;
        }

        // Insert product
        $ins = $pdo->prepare(
            "INSERT INTO products (sku, name, category_id, unit, cost_price, selling_price, min_stock_level)
             VALUES (:sku, :name, :cat, 'pcs', :cost, :sell, 0)
             RETURNING id"
        );
        $ins->execute([
            'sku'  => $sku,
            'name' => $p['name'],
            'cat'  => $catId,
            'cost' => $p['cost_price'],
            'sell' => $p['selling_price'],
        ]);
        $productId = $ins->fetchColumn();
        $inserted++;

        // Add opening stock movement if on_hand > 0
        if ($p['on_hand'] > 0) {
            $pdo->prepare(
                "INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, notes)
                 VALUES (:pid, 'opening', :qty, :cost, 'Opening stock from import')"
            )->execute([
                'pid'  => $productId,
                'qty'  => $p['on_hand'],
                'cost' => $p['cost_price'],
            ]);
            $stockAdded++;
        }
    }

    echo "    Products inserted: $inserted\n";
    echo "    Products skipped (already exist): $skipped\n";
    echo "    Opening stock entries added: $stockAdded\n";
}

// ── Main ──────────────────────────────────────────────────────────────────────

echo "=== T-WAKAS HARDWARE – Stock Import ===\n";
echo "Parsing: $stockFile\n";

$products = parseStockFile($stockFile);
echo "Parsed " . count($products) . " products\n\n";

if ($targetBranch === 'all') {
    foreach (array_keys($config['branches']) as $branchKey) {
        seedBranch($branchKey, $products);
    }
} else {
    seedBranch($targetBranch, $products);
}

echo "\n=== Import complete ===\n";
