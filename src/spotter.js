import { fileURLToPath } from 'node:url';
import sherpa from 'sherpa-onnx-node';
import OpusScript from 'opusscript';

const SAMPLE_RATE = 16000;
const FLUSH_AFTER_MS = 250;
const TAIL = new Float32Array(SAMPLE_RATE * 0.6);
const LEAD = new Float32Array(SAMPLE_RATE * 0.3);

const file = (name) => fileURLToPath(new URL(`../model/${name}`, import.meta.url));

/** The phrase model. Loaded once and shared by everyone in the call. */
export function loadSpotter(keywordsFile = file('keywords.txt')) {
  return new sherpa.KeywordSpotter({
    featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: file('encoder.int8.onnx'),
        decoder: file('decoder.int8.onnx'),
        joiner: file('joiner.int8.onnx'),
      },
      tokens: file('tokens.txt'),
      numThreads: 1,
    },
    maxActivePaths: 8,
    keywordsFile,
  });
}

/**
 * Listens to one person. Feed it their Opus packets; it calls onPhrase with a
 * label from model/keywords.txt. Discord sends no packets while someone is
 * quiet, so a silent person costs no CPU.
 */
export class Listener {
  #spotter;
  #onPhrase;
  #opus = new OpusScript(SAMPLE_RATE, 1, OpusScript.Application.VOIP);
  #stream = null;
  #flushTimer = null;

  constructor(spotter, onPhrase) {
    this.#spotter = spotter;
    this.#onPhrase = onPhrase;
  }

  packet(opusPacket) {
    let pcm;
    try {
      pcm = this.#opus.decode(opusPacket);
    } catch {
      return; // one damaged packet is 20 ms of audio; skip it
    }
    const samples = new Float32Array(pcm.length / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;

    if (!this.#stream) {
      this.#stream = this.#spotter.createStream();
      this.#feed(LEAD);
    }
    this.#feed(samples);

    if (this.#flushTimer) this.#flushTimer.refresh();
    else this.#flushTimer = setTimeout(() => this.flush(), FLUSH_AFTER_MS);
  }

  /** The person paused: push the last word through the model, then go idle. */
  flush() {
    clearTimeout(this.#flushTimer);
    this.#flushTimer = null;
    if (!this.#stream) return;
    this.#feed(TAIL);
    this.#stream = null;
  }

  close() {
    clearTimeout(this.#flushTimer);
    this.#flushTimer = null;
    this.#stream = null;
    this.#opus.delete();
  }

  #feed(samples) {
    const stream = this.#stream;
    stream.acceptWaveform({ samples, sampleRate: SAMPLE_RATE });
    while (this.#spotter.isReady(stream)) {
      this.#spotter.decode(stream);
      const { keyword } = this.#spotter.getResult(stream);
      if (keyword) {
        this.#spotter.reset(stream);
        this.#onPhrase(keyword);
      }
    }
  }
}
