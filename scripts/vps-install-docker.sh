#!/usr/bin/env bash
# Run on the VPS as root once: installs Docker Engine + Compose plugin (get.docker.com).
set -eu

docker_bin="$(command -v docker || true)"

docker_usable() {
  [[ -n "$docker_bin" ]] && [[ -x "$docker_bin" ]] && "$docker_bin" version >/dev/null 2>&1
}

if docker_usable; then
  echo "Docker already usable: $($docker_bin --version)"
else
  echo "Docker missing or not executable — installing/repairing via get.docker.com ..."
  curl -fsSL https://get.docker.com | sh
  docker_bin="$(command -v docker || true)"
fi

if ! docker_usable; then
  echo ""
  echo "Docker still not working. Run diagnostics:"
  echo "  ls -la /usr/bin/docker /usr/bin/docker-compose /usr/local/bin/docker 2>/dev/null"
  echo "  mount | grep noexec; getenforce"
  echo "Try: chmod +x /usr/bin/docker /usr/bin/docker-compose 2>/dev/null || true"
  exit 1
fi

systemctl enable docker 2>/dev/null || true
systemctl start docker 2>/dev/null || true

"$docker_bin" compose version || true
echo "Done. Log out and back in if your user was added to the docker group (not needed when using root)."
