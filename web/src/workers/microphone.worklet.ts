// Passes the sound of the microphone on in blocks of 32 ms, as 16 bit numbers.

const BLOCK = 512;

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class Microphone extends AudioWorkletProcessor {
  private block = new Int16Array(BLOCK);
  private filled = 0;

  process([input]: Float32Array[][]) {
    const sound = input?.[0];
    if (!sound) return true;
    for (const v of sound) {
      this.block[this.filled++] = Math.max(-1, Math.min(1, v)) * 32767;
      if (this.filled === BLOCK) {
        this.port.postMessage(this.block, [this.block.buffer]);
        this.block = new Int16Array(BLOCK);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor('microphone', Microphone);
