// Synthetic neighbour. One fixed-size JSON response, a small CPU task and I/O delay.
// Run the driver within the same Docker network, never against an external URL.
import http from 'node:http'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
if (process.argv[2] === 'serve') {
  const body = Buffer.alloc(128 * 1024, 'a')
  http
    .createServer((req, res) => {
      const checksum = createHash('sha256').update(body).digest('hex')
      setTimeout(() => res.end(JSON.stringify({ checksum })), 20)
    })
    .listen(8090)
} else {
  const results = []
  for (const scale of [1, 2]) {
    const count = 6913 * scale
    const measurements = []
    const start = performance.now()
    const running = []
    for (let i = 0; i < count; i++) {
      await wait(Math.max(0, start + (300000 * i) / count - performance.now()))
      running.push(
        (async () => {
          const t = performance.now()
          const response = await fetch('http://neighbour:8090/', {
            signal: AbortSignal.timeout(3000),
          })
          assert.equal(response.status, 200)
          assert.equal((await response.json()).checksum.length, 64)
          measurements.push(performance.now() - t)
        })(),
      )
    }
    await Promise.all(running)
    results.push({
      count,
      p95: measurements.sort((a, b) => a - b)[Math.floor(count * 0.95)],
      ms: performance.now() - start,
    })
  }
  console.log(JSON.stringify(results))
}
