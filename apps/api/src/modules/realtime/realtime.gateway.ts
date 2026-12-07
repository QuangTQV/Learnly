import { OnGatewayConnection, OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { AuthGuard } from '../../common/auth';
import { config } from '../../common/config';
import { RealtimeService } from './realtime.service';

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

@WebSocketGateway({ path: '/api/socket.io', cors: { origin: true, credentials: true } })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  constructor(private readonly realtime: RealtimeService, private readonly auth: AuthGuard) {}

  afterInit(server: Server) { this.realtime.attach(server); }

  async handleConnection(client: Socket) {
    const token = readCookie(client.handshake.headers.cookie, config.sessionCookie);
    const user = await this.auth.resolveUser(token);
    if (!user) return client.disconnect(true);
    await client.join(`user:${user.id}`);
  }
}
