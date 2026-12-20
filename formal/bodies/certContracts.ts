// Independent effect specifications. They use ordered requests to a host
// rather than TypeScript source or a digest of a parse tree. A caller may
// observe state, returned object identities, arguments and exceptions.
// No source AST is available to this module.
import type {Plan,Step} from "./certMachine.ts";
const ref=(path:string):Plan=>path.split(".").map((key,i)=>(i?".":"$")+key);
const lit=(s:string):Plan=>[JSON.stringify(s)];
const bin=(x:Plan,op:string,y:Plan):Plan=>[...x,...y,op];
const sum=(...values:Plan[])=>values.reduce((x,y)=>bin(x,"+",y));
const bind=(name:string,x:Plan):Plan=>[...x,"const:"+name];
const effect=(x:Plan):Plan=>[...x,"pop"];
const give=(x:Plan):Plan=>[...x,{kind:"give"}];
const conditional=(test:Plan,yes:Plan,no:Plan=[]):Plan=>
  [...test,{kind:"truth",left:effectThen(yes),right:effectThen(no)}];
const effectThen=(x:Plan):Plan=>["pop",...x];
const whenMissing=(name:string,fallback:Plan):Plan=>
  ["$"+name,{kind:"undefinedOnly",left:["pop",...fallback,"default:"+name],right:["pop"]}];
const or=(...values:Plan[])=>values.reduce((x,y)=>[...x,{kind:"truth",left:[],right:effectThen(y)}]);
const and=(...values:Plan[])=>values.reduce((x,y)=>[...x,{kind:"truth",left:effectThen(y),right:[]}]);
const fallback=(x:Plan,y:Plan):Plan=>[...x,{kind:"nullish",left:effectThen(y),right:[]}];
const optional=(x:Plan,y:Plan):Plan=>[...x,{kind:"nullish",left:["pop","undefined"],right:y}];
const not=(x:Plan):Plan=>[...x,"!"];
const array=(...values:Plan[]):Plan=>["array",...values.flatMap(v=>[...v,"push"])];
const fields=(record:Record<string,Plan>):Plan=>Object.entries(record).flatMap(([key,v])=>[...v,"field:"+key]);
const obj=(record:Record<string,Plan>):Plan=>["object",...fields(record)];
const pass=(args:Plan[])=>args.flatMap(a=>[...a,"arg"]);
const call=(fn:string,...args:Plan[]):Plan=>["$"+fn,"args",...pass(args),"call"];
const construct=(fn:string,...args:Plan[]):Plan=>["$"+fn,"args",...pass(args),"construct"];
const send=(recv:Plan,method:string,...args:Plan[]):Plan=>[...recv,":"+method,"args",...pass(args),"call"];
const method=(object:string,name:string,...args:Plan[])=>send(ref(object),name,...args);
const each=(key:string,source:Plan,...actions:Plan[]):Plan=>[
  ...source,"iter",{kind:"loop",left:["next"],right:[key,...actions.flat()]},"end"
];
const copy=(x:Plan):Plan=>["array",...x,"extend"];
const pos=(x:Plan,n:number):Plan=>[...x,String(n),"[]"];
const mapped=(object:string,target:string)=>method(object,"map",["closure:"+target]);
const join=(list:Plan,sep:string)=>send(list,"join",lit(sep));

function domain():Plan{
  const constraints=each("pluck:left,right,op",ref("fn.requires"),
    effect(call("lowerBounds",ref("left"),ref("right"),ref("op"),ref("bound"))));
  const round:Step={
    kind:"loop",left:bin(ref("round"),"<=",ref("fn.params.length")),right:[
      "hoist:bound","false","let:changed",...constraints,
      ...conditional(not(ref("changed")),give(mapped("fn.params","witness"))),
      "inc:round","pop"
    ]};
  return [
    ...bind("minimum",construct("Map",mapped("fn.params","seed"))),
    "closure:atom","const:value","0","let:round",round,
    ...give(call("empty"))
  ];
}

function update():Plan{
  return [
    ...bind("lower",call("value",ref("a"))),
    ...bind("current",call("value",ref("b"))),
    ...bind("next",call("relax_bound",ref("lower"),ref("current"),ref("gap"))),
    ...conditional(bin(ref("next"),"<",ref("lower")),give(call("empty"))),
    ...conditional(bin(ref("next"),"===",ref("current")),give(["undefined"])),
    ...conditional(bin(ref("b.type"),"===",lit("num")),give(call("empty"))),
    ...effect(method("minimum","set",ref("b.name"),ref("next"))),
    "true","set:changed","pop"
  ];
}
function statement():Plan{
  const parameters=join(mapped("names","binders")," × ");
  const preconditions=join(mapped("hypotheses","domain")," × ");
  const conclusions=sum(lit("\npub "),ref("witness"),lit(" : "),ref("binders"),lit(" × ("),ref("domain"),lit(")\n"),
    ref("witness"),lit(" = ("),join(ref("assignment"),", "),lit(", omega)\n"),join(ref("pieces"),""));
  return [
    "hoist:expr","hoist:comparison","hoist:goal","hoist:obligation","hoist:visit",
    ...bind("vars",construct("Map",mapped("fn.params","binder"))),
    ...bind("names",copy(method("vars","values"))),
    ...bind("goals",array()),
    ...bind("hypotheses",[...copy(mapped("names","cap")),...method("fn.requires","map",ref("comparison")),"extend"]),
    ...bind("assignment",call("checkDomain",ref("fn"),["closure:empty"])),
    ...bind("pieces",array()),
    ...effect(call("visit",ref("fn.body"),ref("hypotheses"))),
    ...bind("witness",sum(lit("witness"),ref("index"))),
    ...bind("binders",parameters),...bind("domain",preconditions),
    ...give(conclusions)
  ];
}
function expression():Plan{
  const numeric=bin(ref("e.type"),"===",lit("num"));
  const variable=bin(ref("e.type"),"===",lit("var"));
  const subtraction=bin(ref("e.op"),"===",lit("-"));
  const emit=(...parts:Plan[])=>effect(method("goals","push",sum(...parts)));
  return [
    ...whenMissing("body",["false"]),
    ...conditional(numeric,give(call("String",ref("e.value")))),
    ...conditional(variable,give(call("lookup",ref("vars"),ref("e.name"),ref("e.start")))),
    ...bind("a",call("expr",ref("e.left"),ref("body"))),
    ...bind("b",call("expr",ref("e.right"),ref("body"))),
    ...bind("term",sum(lit("("),ref("a"),lit(" "),ref("e.op"),lit(" "),ref("b"),lit(")"))),
    ...conditional(ref("body"),[
      ...conditional(subtraction,emit(ref("b"),lit(" ≤ "),ref("a"))),
      ...emit(ref("term"),lit(" ≤ "),ref("maximum"))
    ]),
    ...give(ref("term"))
  ];
}

function impossible():Plan{
  const proof=sum(ref("prelude"),call("goal",lit("impossible0"),ref("hypotheses"),lit("0 < 0")));
  const error=construct("Error",sum(ref("fn.name"),lit(" has no valid u32 inputs")));
  const details=obj({start:ref("fn.start"),proof:ref("proof"),project:ref("project")});
  return [
    ...bind("proof",proof),
    ...effect(call("checkAnTT",ref("proof"),array(ref("fn")))),
    ...method("Object","assign",error,details),{kind:"abort"}
  ];
}

function obligation():Plan{
  const suffix=conditional(ref("pieces.length"),sum(lit("part"),ref("pieces.length")),lit(""));
  const name=sum(lit("obligation"),ref("index"),suffix);
  const goals=join(mapped("claims","parenthesize")," × ");
  return [...bind("name",name),...effect(method("pieces","push",call("goal",ref("name"),ref("assumptions"),goals)))];
}
function visit():Plan{
  const noTest=conditional(bin(ref("c.op"),"===",lit("<")),lit("≥"),lit("≤"));
  const negate:Plan=["object","$c","copy",...fields({op:noTest})];
  const child=(arm:string,c:Plan)=>effect(call("visit",ref("node."+arm),[...copy(ref("path")),...call("comparison",c),"push"]));
  const direct=send(method("fn.ensures","filter",["closure:unconditional"]),"map",ref("comparison"));
  const guards:Plan=[...copy(ref("path")),...method("c.when","map",ref("comparison")),"extend"];
  const guarded=effect(call("obligation",guards,array(call("comparison",ref("c")))));
  return [
    ...conditional(bin(ref("node.type"),"===",lit("if")),[
      ...bind("c",ref("node.condition")),...child("yes",ref("c")),...child("no",negate),...give(["undefined"])
    ]),
    "$goals","0","write:length","pop",
    ...bind("result",call("expr",ref("node"),["true"])),
    ...effect(method("vars","set",lit("result"),ref("result"))),
    ...conditional(not(ref("goals.length")),effect(method("goals","push",sum(ref("result"),lit(" ≤ "),ref("maximum"))))),
    "$goals",":push","args",...direct,"expand","call","pop",
    ...effect(call("obligation",ref("path"),ref("goals"))),
    ...each("bind:c",ref("fn.ensures"),conditional(ref("c.when.length"),guarded))
  ];
}
function prove():Plan{
  return [
    ...bind("functions",call("readModule",ref("source"))),
    ...bind("proof",sum(ref("prelude"),join(method("functions","map",ref("theorem")),""))),
    ...effect(call("checkAnTT",ref("proof"),ref("functions"))),
    ...give(obj({proof:ref("proof"),project:ref("project"),functions:mapped("functions","name")}))
  ];
}
function invoke():Plan{
  const args=array(lit("check"),lit("--no-cache"),lit("src"));
  const options=obj({cwd:ref("dir"),encoding:lit("utf8"),timeout:["30000"]});
  const location=call("fileURLToPath",construct("URL",lit("../.tools/rattle/antt/target/debug/antt"),["import.meta",".url"]));
  const missing=and(ref("r.error"),bin(lit("code"),"in",ref("r.error")),bin(ref("r.error.code"),"===",lit("ENOENT")));
  const successLine=String.raw`/^src\/Lib\.antt: ([1-9][0-9]*) declaration\(s\) admitted, 0 rejected, 0 with holes\s*$/m`;
  const summaryLine=String.raw`/^antt-project\.json: 1 library checked together: 1 module\(s\), ([1-9][0-9]*) declaration\(s\) admitted, 0 not,/m`;
  const failLine=String.raw`/in .(obligation|witness|impossible)(\d+)/`;
  const bad=or(bin(ref("r.status"),"!==",["0"]),not(ref("checked")),not(ref("summary")),
    bin(pos(ref("checked"),1),"!==",pos(ref("summary"),1)));
  const diagnostic=(index:number)=>optional(ref("failure"),[String(index),"[]"]);
  const fnIndex=call("Number",fallback(diagnostic(2),["0"]));
  const category=conditional(bin(diagnostic(1),"===",lit("impossible")),lit("an empty input domain"),
    conditional(bin(diagnostic(1),"===",lit("witness")),lit("a valid input witness"),lit("arithmetic safety and postconditions")));
  const start=fallback(optional(ref("fn"),[".start"]),["0"]);
  const label=fallback(optional(ref("fn"),[".name"]),lit("this module"));
  const info=send(fallback(ref("detail"),ref("log")),"slice",["0"],["360"]);
  const message=sum(lit("AnTT could not prove "),ref("goal"),lit(" for "),label,lit(". "),info);
  const reject:Plan=[
    ...bind("failure",method("log","match",[failLine])),
    ...bind("fn",fallback(["$functions",...fnIndex,"[]"],pos(ref("functions"),0))),
    ...bind("goal",category),
    ...bind("detail",send(method("log","split",lit("\n")),"find",["closure:detail"])),
    ...effect(call("fail",start,message))
  ];
  const path=(name:string)=>call("join",ref("dir"),lit(name));
  const run:Plan=[
    ...effect(call("mkdirSync",path("src"))),
    ...effect(call("writeFileSync",path("antt-project.json"),ref("project"))),
    ...effect(call("writeFileSync",path("src/Lib.antt"),ref("proof"))),
    ...bind("bin",conditional(ref("process.env.ANTT"),call("resolve",ref("process.env.ANTT")),location)),
    ...bind("r",call("spawnSync",ref("bin"),args,options)),
    ...conditional(missing,effect(call("fail",["0"],lit("AnTT missing. Run bun run setup:antt or set ANTT to its executable.")))),
    ...conditional(ref("r.error"),["$r",".error",{kind:"abort"}]),
    ...bind("log",sum(ref("r.stdout"),ref("r.stderr"))),
    ...bind("checked",method("log","match",[successLine])),...bind("summary",method("log","match",[summaryLine])),
    ...conditional(bad,reject)
  ];
  const cleanup=effect(call("rmSync",ref("dir"),obj({recursive:["true"],force:["true"]})));
  return [
    ...whenMissing("functions",array()),
    ...bind("dir",call("mkdtempSync",call("join",call("tmpdir"),lit("ts-rattle-")))),
    {kind:"finally",left:run,right:cleanup}
  ];
}
export const contracts=new Map<number,Plan>([
  [48,domain()],[53,update()],[72,statement()],[76,expression()],[100,impossible()],
  [106,obligation()],[110,visit()],[140,prove()],[148,invoke()]
]);
