// Keep the deadline referenced while work is pending: even a promise without
// an active I/O handle must reach the bounded-exit decision. Once work settles,
// the losing timer must not keep an otherwise idle stdio server alive.
export async function settleUntil(work: Promise<unknown>, deadline: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work,
      new Promise<void>(resolve => { timer = setTimeout(resolve, Math.max(0, deadline - Date.now())); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
