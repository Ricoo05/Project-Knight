/** Milliseconds on a clock that the page and its workers share. */
export const now = () => performance.timeOrigin + performance.now();
