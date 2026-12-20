// One shared generator keeps the native proof target and tsc panel in sync.
export function input(i){
  const k=Math.floor(i/3)+2;
  if(i%3===0)return {name:"add_"+k,req:"x ≤ "+(4294967295-k),body:"x + "+k,bad:4294967296-k,answer:100+k};
  if(i%3===1)return {name:"sub_"+k,req:k+" ≤ x",body:"x - "+k,bad:k-1,answer:100-k};
  const max=Math.floor(4294967295/k);
  return {name:"mul_"+k,req:"x ≤ "+max,body:"x * "+k,bad:max+1,answer:100*k};
}
export function definition({name,req,body}){
  return "#[total]\npub fn "+name+"(x: u32) -> u32\n requires { "+req+" }\n ensures { result ≡ "+body+" }\n{ "+body+" }";
}
if (import.meta.main) {
  const all=Array.from({length:99},(_,i)=>definition(input(i)));
  console.log(all.join("\n\n"));
}
