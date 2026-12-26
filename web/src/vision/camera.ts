export interface CameraFeed {
  stream: MediaStream;
  track: MediaStreamTrack;
  label: string;
  width: number;
  height: number;
}

type FrameSource = new (init: {
  track: MediaStreamTrack;
  maxBufferSize: number;
}) => { readable: ReadableStream<VideoFrame> };

/** Frames straight from the camera, without going through a video element. Null where unsupported. */
export function rawFrames(track: MediaStreamTrack): ReadableStream<VideoFrame> | null {
  // Chromium offers this in the page; the type library only knows it in workers.
  const Source = Reflect.get(globalThis, 'MediaStreamTrackProcessor') as FrameSource | undefined;
  return Source ? new Source({ track, maxBufferSize: 1 }).readable : null;
}

export async function openCamera(deviceId?: string): Promise<CameraFeed> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 60 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
    },
  });
  const track = stream.getVideoTracks()[0]!;
  const { width = 1280, height = 720 } = track.getSettings();
  return { stream, track, label: track.label, width, height };
}

export async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
}

/** Horizontal field of view in degrees. Browsers do not tell, so known wide cameras are listed. */
export function guessFieldOfView(label: string) {
  if (/wide vision/i.test(label)) return 78;
  if (/c920|c922|c930|brio|streamcam/i.test(label)) return 70;
  return 66;
}
