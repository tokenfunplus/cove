// Stop only a child owned by this test. A delivered signal is not an exit.
export async function stopTestProcess(child, timeout = 10000) {
  if (!child || child.exitCode !== null || child.signalCode !== null || !child.pid) return false;
  let timer;
  const exited = new Promise(resolve => child.once("exit", resolve));
  child.kill("SIGTERM");
  try {
    const graceful = await Promise.race([exited.then(() => true), new Promise(resolve => { timer = setTimeout(() => resolve(false), timeout); })]);
    if (graceful) return false;
    child.kill("SIGKILL");
    await exited;
    return true;
  } finally { clearTimeout(timer); }
}
