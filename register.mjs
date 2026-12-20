// Generated from register.ts by bun run build:node. Do not edit.
import Module from "node:module";
import { readFileSync } from "node:fs";
if (typeof Bun === "undefined" && import.meta.url.includes("/node_modules/")) {
    const files = new Set(["interface", "generate", "proof", "runtime", "index"].map(name => new URL("./mapper/" + name + ".ts", import.meta.url).href));
    Module.registerHooks({
        load(url, context, next) {
            if (!files.has(url))
                return next(url, context);
            const source = Module.stripTypeScriptTypes(readFileSync(new URL(url), "utf8"), { sourceUrl: url });
            return { format: "module", shortCircuit: true, source };
        }
    });
}
export const { bind } = await import("./mapper/runtime.ts");
