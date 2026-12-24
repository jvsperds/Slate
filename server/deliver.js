/* Hands notifications to the channels outside Slate, and tries again when one is down. What is waiting is kept in the database. */
const MIN = 6e4;
const RETRY = [1, 5, 30, 120, 720].map(n => n * MIN);

/* `channels` is { name: { delay, wants(member, notif), send(member, notifs) } }. `send` gets everything that is due for one person. */
export function createDelivery(db, channels) {
  const busy = new Set();
  let closed = false;
  async function sendTo(name, user, now) {
    const at = `${name} ${user}`;
    if (busy.has(at)) return;
    // Also what came in since: one message is enough. What failed before keeps its own pace.
    const due = db.all(
      `SELECT d.id AS did, d.tries, d.at AS sendAt, n.* FROM deliveries d JOIN notifs n ON n.id = d.notif
       WHERE d.channel = ? AND n.user = ? AND (d.at <= ? OR d.tries = 0) ORDER BY n.at, n.rowid`,
      name,
      user,
      now,
    );
    if (!due.some(d => d.sendAt <= now)) return;
    busy.add(at);
    let error;
    try {
      await channels[name].send(
        db.row('members', user),
        due.map(({ did, tries, sendAt, ...n }) => n),
      );
    } catch (e) {
      error = e;
    }
    busy.delete(at);
    if (closed) return; // sent again after the restart at worst
    db.tx(() => {
      for (const { did, tries } of due)
        if (error && tries < RETRY.length) db.run('UPDATE deliveries SET at = ?, tries = tries + 1 WHERE id = ?', now + RETRY[tries], did);
        else db.run('DELETE FROM deliveries WHERE id = ?', did);
    });
    if (!error) return sendTo(name, user, Date.now()); // more may have come in meanwhile
    console.error(`Could not send notifications by ${name} to ${user}: ${error.message}`);
  }
  async function run(now = Date.now()) {
    const due = db.all('SELECT DISTINCT d.channel, n.user FROM deliveries d JOIN notifs n ON n.id = d.notif WHERE d.at <= ?', now);
    await Promise.all(due.filter(d => channels[d.channel]).map(d => sendTo(d.channel, d.user, now)));
  }
  const start = () => run().catch(e => console.error('Sending notifications failed:', e));
  const timer = setInterval(start, MIN / 2).unref();
  return {
    run,
    queue(notifs) {
      const now = Date.now();
      db.tx(() => {
        for (const n of notifs) {
          const m = db.row('members', n.user);
          for (const [name, c] of Object.entries(channels))
            if (c.wants(m, n)) db.run('INSERT INTO deliveries (notif, channel, at) VALUES (?, ?, ?)', n.id, name, now + c.delay);
        }
      });
      start();
    },
    close() {
      closed = true;
      clearInterval(timer);
    },
  };
}
