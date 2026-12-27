// Lightens a dark picture before the network looks for hands in it.
//
// A webcam in the evening delivers a picture in which the network misses every other hand. The same picture, made
// brighter first, loses almost none. Only the network sees the lighter version.

/** Mean brightness, 0 to 1, below which a picture counts as dark, and the one it is brought to. */
const DARK = 0.4;
const BRIGHT = 0.5;
const MOST = 2.2;
/** Brightness is measured on every so many pictures. */
const EVERY = 6;
const W = 32;
const H = 18;

export class Exposure {
  gain = 1;
  private readonly probe = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!;
  private readonly canvas = new OffscreenCanvas(1280, 720);
  private readonly pen = this.canvas.getContext('2d', { alpha: false })!;
  private count = 0;

  /** Draws once in advance, so the first dark picture is not a slow one. */
  warm(image: CanvasImageSource) {
    this.pen.filter = 'brightness(1.5) contrast(1.1)';
    this.pen.drawImage(image, 0, 0);
  }

  lighten(
    frame: VideoFrame | ImageBitmap,
    width: number,
    height: number,
  ): VideoFrame | ImageBitmap | OffscreenCanvas {
    if (this.count++ % EVERY === 0) {
      const mean = this.measure(frame);
      const wish = mean < DARK ? Math.min(MOST, BRIGHT / Math.max(0.05, mean)) : 1;
      this.gain = this.count === 1 ? wish : this.gain + (wish - this.gain) * 0.4;
    }
    if (this.gain < 1.08) return frame;
    const { canvas, pen } = this;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    pen.filter = `brightness(${this.gain.toFixed(2)}) contrast(1.12)`;
    pen.drawImage(frame, 0, 0, width, height);
    return canvas;
  }

  private measure(frame: CanvasImageSource) {
    this.probe.drawImage(frame, 0, 0, W, H);
    const { data } = this.probe.getImageData(0, 0, W, H);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4)
      sum += data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11;
    return sum / (W * H * 255);
  }
}
