# A one-step reversal in Ky download progress

The [progress proof](../../ky/progress.antt.in) establishes that ordinary intermediate reports stay below 100%. A different question is whether successive percentages can ever decrease. They can under a malformed input.

In Bun 1.5.0, use a custom Fetch implementation returning a five-byte `Response` in chunks of 3, 1 and 1 bytes. Set its `Content-Length` to `3.0000000000000004`. This value is invalid for HTTP. [RFC 9110 section 8.6](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.6) requires digits. The example reaches the real public `ky.get` API through an in-process transport. It does not establish that an HTTP server can send this value through a conforming network stack.

| Bytes transferred | [Ky 2.3.0](https://github.com/sindresorhus/ky/blob/1feef4d0774c3704a5bf1e36f3c9f4e10367b72a/source/utils/body.ts#L81-L115) | Temporary candidate |
|---:|---:|---:|
| 3 | 0.9999999999999999 | 0.9999999999999998 |
| 4 | 0.9999999999999998 | 0.9999999999999998 |
| 5 | 1 | 1 |

After three bytes, the rounded ratio is the largest representable number below one. The fourth byte crosses the estimate and Ky caps the ratio at `1 - Number.EPSILON`, one representable step lower. The difference is too small to see in an ordinary progress bar. A caller comparing the raw numbers can observe it.

The candidate applies the same ceiling to every intermediate ratio by starting the cap at `1 - Number.EPSILON`. It runs only in a temporary copy. The integer control with a length of five produces `[0.6, 0.8, 1]` in both versions.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run setup:antt   # or set ANTT to an existing binary
bun examples/ky-progress/check.mjs
```

[The replay](check.mjs) checks the actual callback values in JavaScript. AnTT compares their observed binary64 ranks and checks the four order cases for the candidate's mathematical cap on nondecreasing inputs. Conversion to ranks, JavaScript division, and correspondence between the proposed change and that model are trusted. No upstream code was modified.
