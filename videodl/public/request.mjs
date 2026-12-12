export async function requestJSON(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  let timer, cancel;
  const stopped = new Promise((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => controller.abort(new Error('请求超时，请重试。')), timeoutMs);
    if (signal.aborted) cancel();
  });
  try {
    return await Promise.race([stopped, (async () => {
      signal.throwIfAborted();
      const response = await fetch(url, { ...options, signal });
      const data = await response.json();
      return { response, data };
    })()]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}
