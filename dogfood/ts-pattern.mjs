// ts-pattern v5.9.2. Run inside a fresh checkout. The parent supplies the
// pinned TypeScript compiler, the mapper package and ANTT.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from "node:fs";
import {createRequire, registerHooks} from "node:module";
import {dirname, join} from "node:path";
import {pathToFileURL} from "node:url";

const pin = "f11be73acb18e1d653d4f252e7d75981d873a2e6";
const source = readFileSync(new URL("./handler.rt",import.meta.url),"utf8");

export async function prepare({root}) {
  mkdirSync(root, {recursive:true});
  const require = createRequire(join(root,"fixture.cjs"));
  const ts = require.resolve("typescript/package.json");
  assert.equal(JSON.parse(readFileSync(ts)).version, "7.1.2");
  const compiler = join(dirname(ts),"bin/tsc");
  const invoke = (cmd,args,expectFailure) => {
    const result = spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:90000,
      env:{...process.env,GIT_TERMINAL_PROMPT:"0",RATTLE_PROVE:"1"}});
    if (result.error) throw result.error;
    const log = result.stdout + result.stderr;
    if (expectFailure) {
      assert.notEqual(result.status,0,"Invalid edit accepted");
      assert.match(log,expectFailure);
    } else assert.equal(result.status,0,log);
    return result.stdout.trim();
  };
  const git = (...args) => invoke("git",args);
  git("init","-q");
  git("fetch","-q","--depth=1","--no-tags","https://github.com/gvergnaud/ts-pattern.git",pin);
  git("checkout","-q","--detach","FETCH_HEAD");
  assert.equal(git("rev-parse","HEAD"),pin);
  const manifest=join(root,"package.json");
  const pkg=JSON.parse(readFileSync(manifest,"utf8"));
  assert.equal(pkg.devDependencies.typescript,"^5.9.2");
  pkg.devDependencies.typescript="7.1.2";
  writeFileSync(manifest,JSON.stringify(pkg,null,2)+"\n");
  const project = join(root,"tsconfig.json");
  const src = join(root,"src");
  const site = "src/match.ts · MatchExpression.with, handler lookup and multi-pattern slice";
  const files = readdirSync(src,{recursive:true}).filter(path=>path.endsWith(".ts")).length;
  assert.equal(files,20);
  const options = [compiler,"-p",project,"--pretty","false"];
  const check = [...options,"--noEmit","--runExternalCode"];
  const emit = dir => invoke(process.execPath,[...options,"--rootDir","src","--outDir",dir,"--declaration","false","--runExternalCode"]);
  const probe = dir => invoke(process.execPath,["--import",require.resolve("typescript-rattle/register"),import.meta.filename,"probe",join(root,dir)]);
  // The unmodified production configuration targets the entire src/ tree.
  invoke(process.execPath,[...options,"--noEmit"]);
  emit("before");
  const original = probe("before");

  const tsFile = join(src,"match.ts");
  const rtFile = join(src,"handler.rt");
  const match = readFileSync(tsFile,"utf8");
  assert.equal(match.split("args.length - 1").length,3);
  const integrated = "import {handler_index} from './handler.rt';\n" +
    match.replaceAll("args.length - 1","handler_index(args.length)");
  const config = JSON.parse(readFileSync(project));
  config.contentMappers = [{package:"typescript-rattle",extensions:[".rt"]}];
  config.compilerOptions.rootDir = "src"; // Explicit for 7.1 emit with outDir.
  writeFileSync(project,JSON.stringify(config,null,2)+"\n");
  writeFileSync(tsFile,integrated);
  writeFileSync(rtFile,source);
  invoke(process.execPath,check);
  emit("after");
  copyFileSync(rtFile,join(root,"after/handler.rt"));
  assert.equal(probe("after"), original);
  try {
    writeFileSync(tsFile,integrated+"\nhandler_index(0);\n");
    invoke(process.execPath,check,/TS2345[^\n]*requires \{ 0 < count \}/);
    writeFileSync(tsFile,integrated);
    writeFileSync(rtFile,source.replace("count - 1","count - 2"));
    invoke(process.execPath,check,/rattle102[^\n]*handler_index[^\n]*TacticRefused/);
  } finally {
    writeFileSync(tsFile,integrated);
    writeFileSync(rtFile,source);
  }
  invoke(process.execPath,check);
  return {project,src,extension:".js",files,site,name:"ts-pattern",pin};
}

// The production project normally bundles its extensionless imports.
// Resolve only emitted JS siblings to exercise these builds directly in Node.
if (import.meta.main && process.argv[2] === "probe") {
  registerHooks({resolve(specifier,context,next) {
    if (specifier.startsWith(".")) {
      const url = new URL(specifier+".js",context.parentURL);
      if (existsSync(url)) return next(url.href,context);
    }
    return next(specifier,context);
  }});
  const dir = process.argv[3];
  const {match,P} = await import(pathToFileURL(join(dir,"index.js")));
  const cases = [
    match(2).with(2,x=>x*2).otherwise(()=>0),
    match("b").with("a","b","c",x=>x.toUpperCase()).otherwise(()=>"fallback"),
    match("x").with("a","b",()=>"hit").otherwise(()=>"fallback"),
    match(7).with(P.number,n=>n>5,x=>x+1).otherwise(()=>0),
    match(3).with(P.number,n=>n>5,x=>x+1).otherwise(()=>0),
    match("a").with("a",()=>1).with("a",()=>2).exhaustive()
  ];
  assert.deepEqual(cases,[4,"B","fallback",8,0,1]);
  if (dir.endsWith("after")) {
    const {handler_index} = await import(pathToFileURL(join(dir,"handler.rt")));
    assert.throws(()=>handler_index(Number("0")),/requires/);
  }
  console.log(JSON.stringify(cases));
}
