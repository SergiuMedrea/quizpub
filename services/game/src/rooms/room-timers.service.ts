import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';

/**
 * One countdown per room: "close the current question at this time".
 *
 * The timers live in this process's memory (setTimeout). That is enough while one Game
 * instance runs; RoomsService also closes overdue questions whenever a room is read and
 * when the service starts, so a restart can't leave a question open forever.
 * With several Game replicas the timers would move to Redis (see the walkthrough exercises).
 */
@Injectable()
export class RoomTimers implements OnApplicationShutdown {
  private readonly logger = new Logger(RoomTimers.name);
  private readonly timers = new Map<string, NodeJS.Timeout>();

  /** Runs `onFire` at `at`. Replaces the room's previous timer, if any. A time in the past fires right away. */
  schedule(roomId: string, at: Date, onFire: () => Promise<unknown>): void {
    this.cancel(roomId);
    const delay = Math.max(0, at.getTime() - Date.now());
    const timer = setTimeout(() => {
      this.timers.delete(roomId);
      onFire().catch((err: Error) => this.logger.error(`Timer of room ${roomId} failed: ${err.message}`));
    }, delay);
    this.timers.set(roomId, timer);
  }

  cancel(roomId: string): void {
    const timer = this.timers.get(roomId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(roomId);
    }
  }

  /** Don't keep the process alive (or fire into a closed database) during shutdown. */
  onApplicationShutdown(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}
