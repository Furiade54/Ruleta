import http from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app';
import { env } from './config/env';
import { initRealtime } from './realtime/hub';
import { registerSessionSocket } from './sockets/sessionSocket';

const app = createApp();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: env.CLIENT_ORIGIN,
  },
});

initRealtime(io);
registerSessionSocket(io);

server.listen(env.PORT, () => {
  console.log(`[server] escuchando en http://localhost:${env.PORT}`);
});
