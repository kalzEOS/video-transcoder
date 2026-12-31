// Counts work still under way, such as files being added and analyzed, so the
// end of a batch can wait for it.
function createPendingWork() {
  const running = new Set();
  let started = 0;
  return {
    track(work) {
      started++;
      running.add(work);
      const done = () => running.delete(work);
      work.then(done, done);
      return work;
    },
    async idle() {
      while (running.size) await Promise.allSettled([...running]);
    },
    // Reads once nothing is under way, and again if more started meanwhile.
    async settled(read) {
      let before;
      do {
        await this.idle();
        before = started;
        await read();
      } while (started !== before);
    },
  };
}

if (typeof module !== 'undefined') module.exports = { createPendingWork };
