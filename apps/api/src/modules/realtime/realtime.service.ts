import { Global, Injectable, Module } from '@nestjs/common';
import type { Server } from 'socket.io';

/**
 * Đẩy sự kiện realtime tới người dùng (phòng "user:<id>").
 * Trong process worker không có socket server: emit là no-op, client sẽ nhận qua polling.
 */
@Injectable()
export class RealtimeService {
  private server: Server | null = null;
  attach(server: Server) { this.server = server; }
  emitToUsers(userIds: string[], event: string, payload: unknown) {
    if (!this.server) return;
    for (const id of new Set(userIds)) this.server.to(`user:${id}`).emit(event, payload);
  }
}

@Global()
@Module({ providers: [RealtimeService], exports: [RealtimeService] })
export class RealtimeModule {}
