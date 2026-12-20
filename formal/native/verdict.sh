#!/bin/bash
# Input is a trusted, already-bootstrapped checkout at the pinned revision.
set -euo pipefail
cd "$(dirname "$0")/../.."
root="${RATTLE_ROOT:?Set RATTLE_ROOT to the upstream rattle/ compiler workspace}"
test "$(uname -m)" = x86_64 && test "$(uname -s)" = Linux || exit 2
test "$(git -C "$root" rev-parse HEAD)" = 3237c1496bb7566637d2bacf51c67d8c984d4e56
echo "f33002fbf311d44a0c1d4df229dbcbed5bdb06e401a992fb12f615fdc35747e0  $root/build/rattle" | sha256sum --check
dir=$(mktemp -d "$root/tsprogram_XXXXXXXX")
trap 'rm -rf -- "$dir"' EXIT
mkdir "$dir/src" "$dir/proofs"
cat mapper/*.rt formal/native/projections.rt formal/native/driver.rt > "$dir/src/main.rt"
cat > "$dir/BUILD.bazel" <<'BUILD'
load("//bazel:rules.bzl", "rattle_binary")
rattle_binary(name = "tsprogram", proved = True, axioms = [])
BUILD
cat > "$dir/proofs/Lib.antt" <<'ANTT'
from RattleGenerated.Prelude use ThisTarget
mod proofs ⦃this_target : ThisTarget⦄ where
pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic
ANTT
sha256sum "$dir/src/main.rt"
cd "$root"
target=$(basename "$dir")
bazel --ignore_all_rc_files build --@rules_rust//rust/toolchain/channel=nightly \
  --incompatible_strict_action_env --sandbox_default_allow_network=false \
  --lockfile_mode=error --run_validations "//$target:tsprogram"
program="bazel-bin/$target/tsprogram"
test -x "$program"
test ! -s "$program.verdict.axioms"
sha256sum "$program"
"$program"
echo "Verified native client exited with status zero."
