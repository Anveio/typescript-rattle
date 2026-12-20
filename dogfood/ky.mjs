// Ky 2.3.0. Only the FormData boundary prefix arithmetic moves to Rattle.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';

const pin = '1feef4d0774c3704a5bf1e36f3c9f4e10367b72a';
const boundary = readFileSync(new URL("./boundary.rt",import.meta.url),"utf8");

// Test the actual emitted production function with and without the mapper.
const compare = `
import assert from 'node:assert/strict';
import {getBodySize as original} from './baseline/utils/body.js';
import {getBodySize as mapped} from './mapped/utils/body.js';
import {part_boundary} from './mapped/utils/boundary.rt';
for (const count of [0,1,2,10,100]) {
  const form = new FormData();
  for (let i = 0; i < count; ++i) {
    if (i % 2) form.append('file',new Blob(['a'.repeat(i)]),'photo.txt');
    else form.append('field'+i,'α\\n'+i);
  }
  assert.equal(mapped(form),original(form));
}
assert.equal(part_boundary(4294967291),4294967295);
assert.throws(()=>part_boundary(Number('4294967292')), RangeError);
`;

export async function prepare({root}) {
  mkdirSync(root,{recursive:true});
  const repo = join(root,'repo');
  const src = join(repo,'source');
  const project = join(repo,'tsconfig.mapper.json');
  const runtime = createRequire(join(root,'package.json'));
  const ts = runtime.resolve('typescript/package.json');
  const tsc = join(dirname(ts),'bin/tsc');
  assert.equal(JSON.parse(readFileSync(ts,'utf8')).version,'7.1.2');
  function run(command, args, cwd=root, prove=false, expected=null) {
    const result = spawnSync(command,args,{
      cwd,encoding:'utf8',timeout:120000,
      env:{...process.env,RATTLE_PROVE:prove?'1':'0',GIT_TERMINAL_PROMPT:'0'},
    });
    if (result.error) throw result.error;
    const output = result.stdout+result.stderr;
    if (expected) {
      assert.notEqual(result.status,0,'A deliberate mutation passed');
      assert.match(output,expected);
    } else assert.equal(result.status,0,output);
    return result.stdout.trim();
  }
  // Keep the real tsconfigs and install only their production-check dependencies.
  writeFileSync(join(root,'package.json'),JSON.stringify({private:true,type:'module'}));
  run('npm',['install','--ignore-scripts','--no-save','--no-audit','--no-fund',
    '@sindresorhus/tsconfig@8.1.0','@type-challenges/utils@0.1.1']);
  run('git',['init','-q','repo']);
  run('git',['fetch','--quiet','--depth=1','https://github.com/sindresorhus/ky.git',pin],repo);
  run('git',['checkout','--quiet','--detach',pin],repo);
  assert.equal(run('git',['rev-parse','HEAD'],repo),pin);
  const manifest=join(repo,'package.json');
  const pkg=JSON.parse(readFileSync(manifest,'utf8'));
  assert.equal(pkg.devDependencies.typescript,'^5.9.3');
  pkg.devDependencies.typescript='7.1.2';
  writeFileSync(manifest,JSON.stringify(pkg,null,'\t')+'\n');
  const files = readdirSync(src,{recursive:true}).filter(p=>p.endsWith('.ts')).length;
  assert.equal(files,31);
  const typecheck = (config,options=[],prove=false,expected=null) =>
    run(process.execPath,[tsc,'-p',config,'--pretty','false',...options],repo,prove,expected);
  typecheck('tsconfig.json',['--noEmit']);
  typecheck('tsconfig.dist.json',['--outDir',join(root,'baseline')]);
  function mappedConfig(path,base) {
    writeFileSync(path,JSON.stringify({
      extends:'./'+base,
      contentMappers:[{package:'typescript-rattle',extensions:['.rt']}],
    },null,2)+'\n');
  }
  mappedConfig(project,'tsconfig.json');
  const dist = join(repo,'tsconfig.mapper-dist.json');
  mappedConfig(dist,'tsconfig.dist.json');
  const file = join(src,'utils/body.ts');
  const rt = join(src,'utils/boundary.rt');
  const text = readFileSync(file,'utf8');
  const expr = 'usualFormBoundarySize + 4';
  assert.equal(text.split(expr).length,2);
  const edited = "import {part_boundary} from './boundary.rt';\n" +
    text.replace(expr,'part_boundary(usualFormBoundarySize)');
  writeFileSync(file,edited);
  writeFileSync(rt,boundary);
  const flags = ['--noEmit','--runExternalCode'];
  typecheck(project,flags,true);
  typecheck(dist,['--runExternalCode','--outDir',join(root,'mapped')],true);
  copyFileSync(rt,join(root,'mapped/utils/boundary.rt'));
  run(process.execPath,['--import','typescript-rattle/register','--input-type=module','-e',compare]);
  try {
    writeFileSync(file,edited.replace('part_boundary(usualFormBoundarySize)','part_boundary(4294967292)'));
    typecheck(project,flags,false,/TS2345.*4294967292/);
    writeFileSync(file,edited);
    writeFileSync(rt,boundary.replace('    size + 4','    size + 3'));
    typecheck(project,flags); // Same types, wrong arithmetic.
    typecheck(project,flags,true,/rattle102.*part_boundary.*TacticRefused/);
  } finally {
    writeFileSync(file,edited);
    writeFileSync(rt,boundary);
  }
  return {project,src,extension:'.js',files,site:'source/utils/body.ts getBodySize FormData prefix length',name:'ky',pin};
}
