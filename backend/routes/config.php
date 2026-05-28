<?php
declare(strict_types=1);

// GET /config/site — public site profile for SPA (no auth)
route('GET', '/config/site', function (array $p, array $body): void {
    Response::success([
        'site' => Db::site(),
        'is_hardwood' => Db::isHardwoodSite(),
        'default_branch_id' => Db::isHardwoodSite() ? 'hardwood_junior' : null,
    ]);
});
