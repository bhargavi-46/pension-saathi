"use client";

/**
 * Records her answer as 16 kHz mono WAV (what Wispr Flow and Sarvam expect),
 * shows a live loudness level so she can SEE she is being heard, and stops by
 * itself after a natural pause, so she never has to find a stop button.
 *
 * Also usable as a plain level meter (meterOnly) while the browser's own
 * speech recognition does the listening.
 */

import { useCallback, useEffect, useRef, useState } from "react";

const TARGET_RATE = 16000;
const SILENCE_MS = 1800; // pause after speech that ends her answer
const NO_SPEECH_MS = 9000; // nothing said at all: give up quietly
const MAX_MS = 60000;
const SPEECH_LEVEL = 0.035; // RMS above this counts as speaking

function encodeWav(samples: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

function downsample(chunks: Float32Array[], from: number): Float32Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const all = new Float32Array(total);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  if (from === TARGET_RATE) return all;
  const ratio = from / TARGET_RATE;
  const out = new Float32Array(Math.floor(total / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio), b = Math.min(total, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = a; j < b; j++) sum += all[j];
    out[i] = sum / Math.max(1, b - a); // average = simple low-pass, avoids aliasing hiss
  }
  return out;
}

export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [supported, setSupported] = useState(true);
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const rafRef = useRef<number>(0);
  const doneRef = useRef<((wav: Blob | null) => void) | null>(null);
  const timersRef = useRef({ start: 0, lastVoice: 0, spoke: false });
  const meterOnlyRef = useRef(false);

  useEffect(() => {
    setSupported(typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia);
  }, []);

  const cleanup = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    procRef.current?.disconnect();
    procRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    setRecording(false);
    setLevel(0);
  }, []);

  const finish = useCallback((keep: boolean) => {
    const ctx = ctxRef.current;
    const rate = ctx?.sampleRate || 48000;
    const chunks = chunksRef.current;
    chunksRef.current = [];
    const cb = doneRef.current;
    doneRef.current = null;
    const meterOnly = meterOnlyRef.current;
    cleanup();
    if (meterOnly || !cb) return;
    if (!keep || !timersRef.current.spoke || !chunks.length) return cb(null);
    cb(encodeWav(downsample(chunks, rate), TARGET_RATE));
  }, [cleanup]);

  /** Start recording. onDone gets the WAV (or null if she said nothing). */
  const start = useCallback(async (onDone: ((wav: Blob | null) => void) | null, meterOnly = false) => {
    if (ctxRef.current) return;
    meterOnlyRef.current = meterOnly;
    doneRef.current = onDone;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      src.connect(analyser);
      if (!meterOnly) {
        const proc = ctx.createScriptProcessor(4096, 1, 1);
        proc.onaudioprocess = (e) => chunksRef.current.push(new Float32Array(e.inputBuffer.getChannelData(0)));
        src.connect(proc);
        proc.connect(ctx.destination);
        procRef.current = proc;
      }
      streamRef.current = stream;
      ctxRef.current = ctx;
      chunksRef.current = [];
      const now = performance.now();
      timersRef.current = { start: now, lastVoice: now, spoke: false };
      setRecording(true);
      const data = new Float32Array(analyser.fftSize);
      const tick = () => {
        analyser.getFloatTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
        const rms = Math.sqrt(sum / data.length);
        setLevel(Math.min(1, rms * 6));
        const t = performance.now();
        const tm = timersRef.current;
        if (rms > SPEECH_LEVEL) { tm.lastVoice = t; tm.spoke = true; }
        if (!meterOnlyRef.current) {
          if (tm.spoke && t - tm.lastVoice > SILENCE_MS) return finish(true);
          if (!tm.spoke && t - tm.start > NO_SPEECH_MS) return finish(true);
          if (t - tm.start > MAX_MS) return finish(true);
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setSupported(false);
      cleanup();
      onDone?.(null);
    }
  }, [cleanup, finish]);

  /** Stop now and send what was recorded (she tapped the mic again). */
  const stop = useCallback(() => finish(true), [finish]);
  /** Stop and throw the recording away. */
  const cancel = useCallback(() => finish(false), [finish]);

  useEffect(() => () => cleanup(), [cleanup]);

  return { recording, level, supported, start, stop, cancel };
}
