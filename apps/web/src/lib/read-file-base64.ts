export function readFileBase64(file: File, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const stopped = () => { reader.abort(); reject(new DOMException("File reading stopped.", "AbortError")); };
    const cleanup = () => signal.removeEventListener("abort", stopped);
    if (signal.aborted) { stopped(); return; }
    signal.addEventListener("abort", stopped, {once:true});
    reader.onload = () => { cleanup(); resolve(String(reader.result).split(",", 2)[1] ?? ""); };
    reader.onerror = () => { cleanup(); reject(new Error("The file could not be read.")); };
    reader.onabort = cleanup;
    reader.readAsDataURL(file);
  });
}
