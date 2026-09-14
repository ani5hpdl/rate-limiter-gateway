// src/tests/benchmark.ts
import autocannon from 'autocannon';
import app from '../server'; // Make sure your Express app is exported from server.ts
import http from 'http';

const PORT = 3001;
const server = http.createServer(app);

server.listen(PORT, async () => {
  console.log(`Benchmark server running on http://localhost:${PORT}`);

  const instance = autocannon({
    url: `http://localhost:${PORT}/api/data`, // Rate-limited route from dummyApi
    connections: 10, // Number of concurrent connections
    duration: 10,   // Run the test for 10 seconds
    headers: {
      'x-api-key': 'key-abc' // Your valid test API key
    }
  }, (err, result) => {
    if (err) {
      console.error('Benchmark error:', err);
    } else {
      console.log('\n--- AUTOCANNON BENCHMARK RESULTS ---');
      console.log(`Requests/sec: ${result.requests.average}`);
      console.log(`Latency (p50): ${result.latency.p50} ms`);
      console.log(`Latency (p99): ${result.latency.p99} ms`);
      console.log(`Total Requests: ${result.requests.total}`);
      console.log(`2xx: ${result['2xx']} | 4xx: ${result['4xx']} | 5xx: ${result['5xx']} | Errors: ${result.errors}`);
      console.log('----------------------------------------\n');
    }
    server.close();
    process.exit(0);
  });

  // Track progress optionally
  autocannon.track(instance, { renderProgressBar: true });
});