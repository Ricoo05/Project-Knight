// Knight's vision never talks to the internet. The MediaPipe library reports usage statistics to Google by
// default; this closes every way out of a worker except the app's own files, before the library loads.

const local = (url: string | URL) => new URL(url, self.location.href).origin === self.location.origin;

export function sealNetwork() {
  const load = self.fetch.bind(self);
  self.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input;
    return local(url) ? load(input, init) : Promise.reject(new TypeError('Blocked: Knight works offline'));
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL) {
    // Outside addresses are pointed at nothing, so the caller sees an ordinary failed request.
    open.call(this, method, local(url) ? url : 'data:,', true);
  };
  for (const name of ['WebSocket', 'EventSource', 'WebTransport'] as const)
    Reflect.deleteProperty(self, name);
}
