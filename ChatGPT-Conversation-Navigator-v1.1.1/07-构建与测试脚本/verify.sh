#!/usr/bin/env bash
set -euo pipefail
ccn_wrapper_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec bash -- "$ccn_wrapper_dir/../03-完整源代码/scripts/verify.sh" "$@"
