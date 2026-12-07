import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, Tx } from './prisma.service';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  log(entry: { actorId: string | null; action: string; entityType: string; entityId: string; data?: Prisma.InputJsonValue; ip?: string }, tx?: Tx) {
    return (tx ?? this.prisma).auditLog.create({ data: entry });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
