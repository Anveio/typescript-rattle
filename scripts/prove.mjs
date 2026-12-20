import {existsSync,readFileSync, readdirSync, mkdirSync, writeFileSync, rmSync} from "node:fs";
import {createHash} from "node:crypto";
import {join, basename} from "node:path";
import "../register.mjs";
const {prove} = await import("../mapper/proof.ts");

const hash = s => createHash("sha256").update(s).digest("hex");
try {
  const files = process.argv.slice(2);
  if (!files.length) {
    for (const dir of ["src","mapper"]) {
      if (!existsSync(dir)) continue;
      for (const path of readdirSync(dir,{recursive:true})) if (path.endsWith(".rt")) files.push(join(dir,path));
    }
  }
  if (!files.length) throw Error("No .rt files found. Pass a file or put it under src/.");
  for (const file of files) {
    if (!file.endsWith(".rt")) throw Error("Expected a .rt file");
    const out = join(".rattle-proofs",basename(file)+"-"+hash(file).slice(0,10));
    for (const name of ["check.json","antt-project.json","src/Lib.antt"]) rmSync(join(out,name),{force:true});
    const source = readFileSync(file,"utf8");
    const {proof,project,functions} = prove(source);
    if (readFileSync(file,"utf8") !== source) throw Error(file+" changed during verification");
    mkdirSync(join(out,"src"),{recursive:true});
    writeFileSync(join(out,"src/Lib.antt"),proof);
    writeFileSync(join(out,"antt-project.json"),project);
    writeFileSync(join(out,"check.json"),JSON.stringify({source:hash(source),modelAndProof:hash(proof),functions},null,2)+"\n");
    console.log("AnTT checked", file, functions.join(", "), "→", out);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
