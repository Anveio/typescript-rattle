// A 60 fps editing timeline with 48 kHz audio. Arithmetic inputs are u32.
export function frame_count(first: number, end: number) { return end - first; }
export function last_frame(end: number) { return end - 1; }
export function clip_offset(first: number, frame: number) { return frame - first; }
export function place_clip(start: number, duration: number) { return start + duration; }
export function trim(length: number, head: number, tail: number) { return length - head - tail; }
export function dissolve(a: number, b: number, overlap: number) { return a + b - overlap; }
export function seconds_to_frames(seconds: number) { return seconds * 60; }
export function audio_start(frame: number) { return frame * 800; }
