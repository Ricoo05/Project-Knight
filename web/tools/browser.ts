// Opens the interface in a hidden Chrome that uses the real graphics card and a video file as its webcam.
import { type Browser, chromium, type Page } from 'playwright-core';

export interface Session {
  browser: Browser;
  page: Page;
  /** Console errors, warnings and page errors so far. */
  problems: string[];
  /** Every address outside `url` that the page tried to reach. */
  outside: string[];
}

export async function open(
  url: string,
  options: {
    feed?: string;
    audio?: string;
    width?: number;
    height?: number;
    /** Pixels of the display per pixel of the page. */
    ratio?: number;
    visible?: boolean;
    /** The time zone the page believes to be in, such as "UTC". */
    zone?: string;
    args?: string[];
  } = {},
): Promise<Session> {
  const { feed, audio, width = 1920, height = 1080, ratio = 1, visible = false, zone, args = [] } = options;
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !visible,
    args: [
      '--use-angle=d3d11',
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      ...(feed ? [`--use-file-for-fake-video-capture=${feed}`] : []),
      ...(audio ? [`--use-file-for-fake-audio-capture=${audio}`] : []),
      ...args,
    ],
  });
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: ratio,
    permissions: ['camera', 'microphone'],
    timezoneId: zone,
  });
  const page = await context.newPage();
  const problems: string[] = [];
  const outside: string[] = [];
  const origin = new URL(url).origin;
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    // TensorFlow Lite writes its start-up notice to the error stream.
    if ((m.type() === 'error' || m.type() === 'warning') && !/^INFO:/.test(m.text()))
      problems.push(`${m.type()}: ${m.text()}`);
  });
  context.on('request', (r) => {
    if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url());
  });
  await page.goto(url);
  return { browser, page, problems, outside };
}
