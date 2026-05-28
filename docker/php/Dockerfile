FROM php:8.2-fpm-alpine

RUN apk add --no-cache postgresql-libs \
    && apk add --no-cache --virtual .build-deps postgresql-dev \
    && docker-php-ext-install pdo_pgsql \
    && apk del .build-deps

# Allow Docker Compose / orchestrator env vars into PHP workers (default pool clears them).
COPY docker/php/zz-www-override.conf /usr/local/etc/php-fpm.d/zz-www-override.conf

WORKDIR /var/www/html
