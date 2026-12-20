import { frame_count } from "./cuts.rt";

const cut = frame_count.check(2, 32);
console.log("Validated [first, end) for a native worker", cut);
