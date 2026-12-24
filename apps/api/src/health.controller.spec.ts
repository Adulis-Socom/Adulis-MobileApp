import type { FastifyReply } from 'fastify';
import { createServer, type AddressInfo } from 'node:net';
import { createPool } from './db/client';
import { HealthController } from './health.controller';

// PostgreSQL's AuthenticationOk and ReadyForQuery, then silence: a database that accepts connections and never answers.
const HANDSHAKE = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]);

it('a readiness probe on a hung database gives its connection back', async () => {
  const server = createServer((socket) => {
    socket.on('error', () => undefined);
    socket.once('data', () => socket.write(HANDSHAKE));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const pool = createPool(`postgres://u:x@127.0.0.1:${(server.address() as AddressInfo).port}/d`, 'health-spec', 1);
  pool.on('error', () => undefined);
  try {
    const reply = { status: () => reply } as unknown as FastifyReply;
    expect(await new HealthController(pool).healthz(reply)).toEqual({ status: 'unavailable' });
    for (let i = 0; i < 40 && pool.totalCount > 0; i++) await new Promise((resolve) => setTimeout(resolve, 50));
    expect(pool.totalCount).toBe(0);
  } finally {
    server.close();
    await Promise.race([pool.end(), new Promise((resolve) => setTimeout(resolve, 250))]);
  }
});
