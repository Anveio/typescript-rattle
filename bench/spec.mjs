// Name, parameter names, preconditions, postcondition, valid cases and invalid case.
export const specs = [
  ["frame_count", "first end", ["first < end"], "first + result ≡ end", [[0,1],[2,32],[0,4294967295]], [4,4]],
  ["last_frame", "end", ["0 < end"], "result + 1 ≡ end", [[1],[4294967295]], [0]],
  ["clip_offset", "first frame", ["first ≤ frame"], "first + result ≡ frame", [[0,0],[2,32],[1,4294967295]], [3,2]],
  ["place_clip", "start duration", ["start ≤ 2147483647","duration ≤ 2147483647"], "result ≡ start + duration", [[0,0],[23,17],[2147483647,2147483647]], [0,2147483648]],
  ["trim", "length head tail", ["100 ≤ length","head ≤ 50","tail ≤ 50"], "result + head + tail ≡ length", [[100,50,50],[150,12,4],[4294967295,0,0]], [100,51,0]],
  ["dissolve", "a b overlap", ["a ≤ 2147483647","b ≤ 2147483647","overlap ≤ a","overlap ≤ b"], "result + overlap ≡ a + b", [[0,0,0],[20,30,15],[2147483647,2147483647,7]], [4,2,3]],
  ["seconds_to_frames", "seconds", ["seconds ≤ 71582788"], "result ≡ seconds * 60", [[0],[12],[71582788]], [71582789]],
  ["audio_start", "frame", ["frame ≤ 5368709"], "result ≡ frame * 800", [[0],[5],[5368709]], [5368710]]
];
