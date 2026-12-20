// A deliberately narrow recognizer for a single signature, not a Rattle parser.
// No interpretation of the function body or of 'ensures'.
export function readInterface(source) {
  const match = /^\s*(?:#\[total\]\s*)?pub\s+fn\s+(\w+)\s*\(\s*(\w+)\s*:\s*u32\s*,\s*(\w+)\s*:\s*u32\s*\)\s*->\s*u32\s+requires\s*\{\s*\2\s*(<|≤)\s*\3\s*\}\s*(?:ensures\s*\{[^{}]*\}\s*)?\{[^{}]*\}\s*$/du.exec(source);
  if (!match || match[2] === match[3] || match.slice(1,4).some(s => !/^[a-z_][a-z_0-9]*$/i.test(s))) {
    throw new Error("Expected one public (u32, u32) -> u32 function with 'requires { a < b }' or 'requires { a ≤ b }' in argument order. Other forms are unsupported.");
  }
  const [,name,a,b,op] = match;
  return {name, a, b, op, condition: a+" "+op+" "+b, offsets: match.indices.slice(1,4).map(([i]) => i)};
}
