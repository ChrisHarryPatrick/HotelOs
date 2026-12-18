import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor, createParamDecorator } from '@nestjs/common';
import { Observable, catchError, from, mergeMap, of, switchMap, throwError } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';

const MAX_AGE_MS = 72 * 3600_000;
const ABANDONED_MS = 3 * 60_000;

// How long ago the person did this, as reported by their phone. Sent as an age so a wrong phone clock does not matter.
export function actionAgeMs(header: unknown): number {
  const n = Number(header);
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_AGE_MS) : 0;
}

// True when the action waited on the phone, so the record can say so.
export const wasDelayed = (at: Date) => Date.now() - at.getTime() > 2 * 60_000;

export const ActionTime = createParamDecorator((_: unknown, ctx: ExecutionContext) => new Date(Date.now() - actionAgeMs(ctx.switchToHttp().getRequest().headers['x-action-age-ms'])));

// A phone that lost the connection cannot know whether its request arrived, so it sends it again with the same id.
// The id is claimed before the work runs and marked done after it; a repeat of a finished action does nothing.
@Injectable()
export class ClientActionInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();
    const id = String(req.headers['x-client-action'] ?? '');
    const userId: string | undefined = req.user?.userId;
    if (!userId || !/^[A-Za-z0-9-]{16,64}$/.test(id)) return next.handle();
    const key = { userId_id: { userId, id } };

    return from(this.claim(userId, id)).pipe(
      switchMap(alreadyDone => {
        if (alreadyDone) return of({ duplicate: true });
        return next.handle().pipe(
          mergeMap(async result => { await this.prisma.clientAction.update({ where: key, data: { done: true } }); return result; }),
          catchError(err => from(this.prisma.clientAction.deleteMany({ where: { userId, id, done: false } })).pipe(switchMap(() => throwError(() => err)))),
        );
      }),
    );
  }

  private async claim(userId: string, id: string): Promise<boolean> {
    const made = await this.prisma.clientAction.createMany({ data: [{ userId, id }], skipDuplicates: true });
    if (made.count) return false;
    const seen = await this.prisma.clientAction.findUnique({ where: { userId_id: { userId, id } } });
    if (seen?.done) return true;
    // Still being worked on, unless the server stopped half way through a while ago
    const takenOver = await this.prisma.clientAction.updateMany({ where: { userId, id, done: false, createdAt: { lt: new Date(Date.now() - ABANDONED_MS) } }, data: { createdAt: new Date() } });
    if (takenOver.count) return false;
    throw new HttpException('This is already being saved. It will be checked again shortly.', 425);
  }
}
