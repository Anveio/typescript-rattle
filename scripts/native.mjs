// Verify each standalone source as a library inside a trusted, bootstrapped
// Rattle checkout. This is separate from the TypeScript and Node adapters.
import { spawnSync } from "node:child_process";
import { accessSync, constants, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

function verify(root, file) {
  if (!file.endsWith(".rt")) throw new Error(`Expected a .rt source file, got ${file}`);
  const source = readFileSync(file);
  const dir = mkdtempSync(join(root, "tsmapper_"));
  try {
    mkdirSync(join(dir, "src"));
    mkdirSync(join(dir, "proofs"));
    writeFileSync(join(dir, "src/lib.rt"), source);
    writeFileSync(join(dir, "BUILD.bazel"), [
      'load("//bazel:rules.bzl", "rattle_library")',
      'rattle_library(name = "tsmapper", proved = True)',
      ""
    ].join("\n"));
    writeFileSync(join(dir, "proofs/Lib.antt"), [
      "from RattleGenerated.Prelude use ThisTarget",
      "mod proofs ⦃this_target : ThisTarget⦄ where",
      "pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic",
      ""
    ].join("\n"));

    // Keep the normal proof-bearing output group. Ignore ambient options
    // such as --nobuild or --output_groups=code and use upstream's toolchain.
    const result = spawnSync("bazel", [
      "--ignore_all_rc_files", "build",
      "--@rules_rust//rust/toolchain/channel=nightly",
      "--incompatible_strict_action_env",
      "--sandbox_default_allow_network=false",
      "--experimental_convenience_symlinks=ignore",
      "--lockfile_mode=error",
      `//${basename(dir)}:tsmapper`
    ], { cwd: root, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Rattle build failed for ${file} (${result.signal ?? result.status})`);
    if (!source.equals(readFileSync(file))) throw new Error(`${file} changed during verification. Run again.`);
    console.log(`Rattle library proof passed for ${file}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

try {
  const files = process.argv.slice(2);
  if (!files.length) throw new Error("Usage: node scripts/native.mjs src/cuts.rt [other.rt ...]");
  if (process.platform !== "linux" || process.arch !== "x64") {
    throw new Error("The native Rattle compiler requires x86-64 Linux with AVX2.");
  }
  if (!process.env.RATTLE_ROOT) throw new Error("Set RATTLE_ROOT to the bootstrapped rattle/ directory containing build/rattle.");
  const root = realpathSync(process.env.RATTLE_ROOT);
  accessSync(join(root, "build/rattle"), constants.X_OK);
  accessSync(join(root, "bazel/rules.bzl"), constants.R_OK);
  for (const file of files) verify(root, file);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
