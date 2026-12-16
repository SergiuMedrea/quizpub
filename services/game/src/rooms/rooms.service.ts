import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DEFAULT_QUESTIONS_PER_GAME,
  GameEventType,
  GameState,
  KafkaTopic,
  MAX_PLAYERS_PER_ROOM,
  Role,
  RoomCommand,
  type AuthUser,
  type CurrentQuestionDto,
  type RoomDto,
} from '@quizpub/contracts';
import { envelope } from '@quizpub/nest-common';
import { DataSource, IsNull, Not, QueryFailedError, Repository, type EntityManager } from 'typeorm';
import { OutboxService } from '../outbox/outbox.service';
import type { AddPlayerDto, CreateRoomDto } from './dto/room.dto';
import { Player } from './player.entity';
import { QuestionsClient } from './questions.client';
import { generateRoomCode, normalizeRoomCode } from './room-code';
import { RoomTimers } from './room-timers.service';
import { Room } from './room.entity';
import { Round } from './round.entity';

/** PostgreSQL error code for "duplicate key value violates unique constraint". */
const UNIQUE_VIOLATION = '23505';

/**
 * The game rules: creating rooms, joining, and moving through the questions.
 *
 * State changes use "compare and set" updates: UPDATE ... WHERE id = ? AND state = <what we
 * expect>. If the row was changed in the meantime (the timer closed the question at the same
 * moment the host pressed "next", or the host double-clicked), the WHERE matches nothing,
 * `affected` is 0, and we answer 409 instead of corrupting the game.
 *
 * Milestone 4: every state change also queues an event for the game.events Kafka topic
 * (RoomCreated, PlayerJoined, QuestionOpened, QuestionClosed, GameFinished) in the same
 * transaction, through the outbox (see outbox.service.ts). Scoring builds the scores from them.
 */
@Injectable()
export class RoomsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RoomsService.name);

  constructor(
    @InjectRepository(Room) private readonly rooms: Repository<Room>,
    @InjectRepository(Player) private readonly players: Repository<Player>,
    @InjectRepository(Round) private readonly rounds: Repository<Round>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly questions: QuestionsClient,
    private readonly timers: RoomTimers,
    private readonly outbox: OutboxService,
  ) {}

  /** After a restart the in-memory timers are gone: set them again for every open question. */
  async onApplicationBootstrap(): Promise<void> {
    const open = await this.rooms.findBy({ state: GameState.QuestionOpen });
    for (const room of open) {
      const round = await this.rounds.findOneBy({ roomId: room.id, index: room.currentRound });
      if (round?.closesAt) this.scheduleClose(room.id, room.currentRound, round.closesAt);
    }
    if (open.length > 0) this.logger.log(`Restored timers of ${open.length} open question(s)`);
  }

  // ------------------------------------------------------------- create, read

  async createRoom(dto: CreateRoomDto, host: AuthUser, hostAuthorization: string): Promise<RoomDto> {
    const pack = await this.questions.getPackAsHost(dto.packId, hostAuthorization);
    if (pack.questionCount === 0) {
      throw new BadRequestException('This pack has no questions yet');
    }
    const questionCount = Math.min(dto.questionCount ?? DEFAULT_QUESTIONS_PER_GAME, pack.questionCount);

    // Try a few codes in case of a clash with an existing room (very unlikely).
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const room = await this.dataSource.transaction(async (m) => {
          const saved = await m.save(
            m.create(Room, {
              code: generateRoomCode(),
              hostId: host.sub,
              packId: pack.id,
              packName: pack.name,
              questionCount,
            }),
          );
          await this.outbox.add(
            m,
            KafkaTopic.GameEvents,
            envelope(GameEventType.RoomCreated, saved.id, {
              code: saved.code,
              hostId: saved.hostId,
              packId: saved.packId,
              packName: saved.packName,
            }),
          );
          return saved;
        });
        this.outbox.flushSoon();
        this.logger.log(`Room ${room.code} created by host ${host.sub} with pack "${pack.name}"`);
        return this.view(room);
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    throw new ConflictException('Could not find a free room code, try again');
  }

  async getRoom(id: string, caller: AuthUser): Promise<RoomDto> {
    const room = await this.findVisibleRoom(id, caller);
    return this.view(await this.closeIfExpired(room));
  }

  // -------------------------------------------------------------------- join

  /** Called by the gateway (service role) when a player joins with the room code. */
  async addPlayer(code: string, dto: AddPlayerDto): Promise<RoomDto> {
    const room = await this.rooms.findOneBy({ code: normalizeRoomCode(code) });
    if (!room) throw new NotFoundException('No room with this code');
    if (room.state !== GameState.Lobby) {
      throw new ConflictException('This game has already started');
    }
    if ((await this.players.countBy({ roomId: room.id })) >= MAX_PLAYERS_PER_ROOM) {
      throw new ConflictException('This room is full');
    }

    try {
      await this.dataSource.transaction(async (m) => {
        await m.insert(Player, { id: dto.playerId, roomId: room.id, nickname: dto.nickname });
        await this.outbox.add(
          m,
          KafkaTopic.GameEvents,
          envelope(GameEventType.PlayerJoined, room.id, { playerId: dto.playerId, nickname: dto.nickname }),
        );
      });
      this.outbox.flushSoon();
    } catch (err) {
      // The unique index on (roomId, nickname) makes the database the referee, even if two
      // players send the same nickname at the same moment.
      if (isUniqueViolation(err)) throw new ConflictException('This nickname is already taken in this room');
      throw err;
    }
    this.logger.log(`${dto.nickname} joined room ${room.code}`);
    return this.view(room);
  }

  // ------------------------------------------------------------ host commands

  async runCommand(id: string, command: RoomCommand, host: AuthUser): Promise<RoomDto> {
    let room = await this.findVisibleRoom(id, host);
    room = await this.closeIfExpired(room);

    switch (command) {
      case RoomCommand.Start:
        await this.start(room);
        break;
      case RoomCommand.Next:
        await this.next(room);
        break;
      case RoomCommand.End:
        await this.end(room);
        break;
    }
    return this.view(await this.rooms.findOneByOrFail({ id }));
  }

  /** LOBBY -> QUESTION_OPEN: pick the questions, copy them into rounds, open the first one. */
  private async start(room: Room): Promise<void> {
    if (room.state !== GameState.Lobby) {
      throw new ConflictException(`The game was already started (state ${room.state})`);
    }
    if ((await this.players.countBy({ roomId: room.id })) === 0) {
      throw new ConflictException('Wait for at least one player to join');
    }

    const picked = await this.questions.pickQuestions(room.packId, room.questionCount);
    if (picked.length === 0) throw new ConflictException('The pack has no questions any more');

    const now = new Date();
    const first = picked[0]!;
    const closesAt = new Date(now.getTime() + first.timeLimitSeconds * 1000);

    // One transaction: either the room is started AND has its rounds, or nothing changed.
    await this.dataSource.transaction(async (m) => {
      const result = await m.update(
        Room,
        { id: room.id, state: GameState.Lobby },
        { state: GameState.QuestionOpen, currentRound: 0, questionCount: picked.length, startedAt: now },
      );
      if (result.affected !== 1) throw new ConflictException('The game was started at the same time, reload the room');

      await m.insert(
        Round,
        picked.map((q, index) => ({
          roomId: room.id,
          index,
          questionId: q.id,
          text: q.text,
          options: q.options,
          timeLimitSeconds: q.timeLimitSeconds,
          openedAt: index === 0 ? now : null,
          closesAt: index === 0 ? closesAt : null,
        })),
      );
      await this.queueQuestionOpened(m, room.id, 0, first.id, now, closesAt);
    });
    this.outbox.flushSoon();

    this.scheduleClose(room.id, 0, closesAt);
    this.logger.log(`Room ${room.code} started with ${picked.length} questions`);
  }

  /**
   * QUESTION_CLOSED -> next question, or FINISHED after the last one.
   * On an open question "next" means "skip": close it now, then move on.
   */
  private async next(room: Room): Promise<void> {
    if (room.state === GameState.Lobby) throw new ConflictException('Start the game first');
    if (room.state === GameState.Finished) throw new ConflictException('The game is over');

    if (room.state === GameState.QuestionOpen) {
      await this.closeRound(room.id, room.currentRound);
    }

    const nextIndex = room.currentRound + 1;
    if (nextIndex >= room.questionCount) {
      await this.finish(room.id);
      return;
    }

    const round = await this.rounds.findOneByOrFail({ roomId: room.id, index: nextIndex });
    const now = new Date();
    const closesAt = new Date(now.getTime() + round.timeLimitSeconds * 1000);

    await this.dataSource.transaction(async (m) => {
      const result = await m.update(
        Room,
        { id: room.id, state: GameState.QuestionClosed, currentRound: room.currentRound },
        { state: GameState.QuestionOpen, currentRound: nextIndex },
      );
      if (result.affected !== 1) throw new ConflictException('The room changed at the same time, reload it');
      await m.update(Round, { id: round.id }, { openedAt: now, closesAt });
      await this.queueQuestionOpened(m, room.id, nextIndex, round.questionId, now, closesAt);
    });
    this.outbox.flushSoon();

    this.scheduleClose(room.id, nextIndex, closesAt);
  }

  /** Any state but FINISHED -> FINISHED, e.g. the host stops early. */
  private async end(room: Room): Promise<void> {
    if (room.state === GameState.Finished) throw new ConflictException('The game is already over');
    await this.finish(room.id);
  }

  // ---------------------------------------------------------------- helpers

  /**
   * QUESTION_OPEN -> QUESTION_CLOSED for round `index`. Called by the timer, by "next" (skip)
   * and by closeIfExpired. Returns false if the question was not open any more (someone
   * else closed it first), which is fine: closing twice must not do anything twice.
   */
  private async closeRound(roomId: string, index: number): Promise<boolean> {
    const closed = await this.dataSource.transaction(async (m) => {
      const result = await m.update(
        Room,
        { id: roomId, state: GameState.QuestionOpen, currentRound: index },
        { state: GameState.QuestionClosed },
      );
      if (result.affected !== 1) return false;
      const closedAt = new Date();
      await m.update(Round, { roomId, index, closedAt: IsNull() }, { closedAt });
      const round = await m.findOneByOrFail(Round, { roomId, index });
      await this.queueQuestionClosed(m, roomId, round, closedAt);
      return true;
    });
    if (closed) this.outbox.flushSoon();
    // Only the call that really closed the question stops the timer. A late call must not
    // cancel the timer of the NEXT question, which may already be running.
    if (closed) this.timers.cancel(roomId);
    return closed;
  }

  private async finish(roomId: string): Promise<void> {
    const now = new Date();
    await this.dataSource.transaction(async (m) => {
      const result = await m.update(
        Room,
        { id: roomId, state: Not(GameState.Finished) },
        { state: GameState.Finished, finishedAt: now },
      );
      if (result.affected !== 1) throw new ConflictException('The game is already over');
      // A question still on screen ends with the game.
      const open = await m.findOneBy(Round, { roomId, openedAt: Not(IsNull()), closedAt: IsNull() });
      if (open) {
        await m.update(Round, { id: open.id }, { closedAt: now });
        await this.queueQuestionClosed(m, roomId, open, now);
      }
      const questionsPlayed = await m.countBy(Round, { roomId, openedAt: Not(IsNull()) });
      await this.outbox.add(
        m,
        KafkaTopic.GameEvents,
        envelope(GameEventType.GameFinished, roomId, { finishedAt: now.toISOString(), questionsPlayed }, now),
      );
    });
    this.outbox.flushSoon();
    this.timers.cancel(roomId);
    this.logger.log(`Room ${roomId} finished`);
  }

  private queueQuestionOpened(
    m: EntityManager,
    roomId: string,
    roundIndex: number,
    questionId: string,
    openedAt: Date,
    closesAt: Date,
  ): Promise<void> {
    return this.outbox.add(
      m,
      KafkaTopic.GameEvents,
      envelope(
        GameEventType.QuestionOpened,
        roomId,
        {
          questionId,
          roundIndex,
          openedAt: openedAt.toISOString(),
          closesAt: closesAt.toISOString(),
          durationMs: closesAt.getTime() - openedAt.getTime(),
        },
        openedAt,
      ),
    );
  }

  private queueQuestionClosed(m: EntityManager, roomId: string, round: Round, closedAt: Date): Promise<void> {
    return this.outbox.add(
      m,
      KafkaTopic.GameEvents,
      envelope(
        GameEventType.QuestionClosed,
        roomId,
        { questionId: round.questionId, roundIndex: round.index, closedAt: closedAt.toISOString() },
        closedAt,
      ),
    );
  }

  private scheduleClose(roomId: string, index: number, at: Date): void {
    this.timers.schedule(roomId, at, () => this.closeRound(roomId, index));
  }

  /** If the timer should already have fired (e.g. the service was restarted), close the question now. */
  private async closeIfExpired(room: Room): Promise<Room> {
    if (room.state !== GameState.QuestionOpen) return room;
    const round = await this.rounds.findOneBy({ roomId: room.id, index: room.currentRound });
    if (round?.closesAt && round.closesAt.getTime() <= Date.now()) {
      await this.closeRound(room.id, room.currentRound);
      return this.rooms.findOneByOrFail({ id: room.id });
    }
    return room;
  }

  /**
   * Who may see a room: the host who created it, the players who joined it (their token's
   * roomId claim), and services. Everyone else gets 404, not 403, so room ids don't leak.
   */
  private async findVisibleRoom(id: string, caller: AuthUser): Promise<Room> {
    const room = await this.rooms.findOneBy({ id });
    const visible =
      room &&
      (caller.role === Role.Service ||
        (caller.role === Role.Host && room.hostId === caller.sub) ||
        (caller.role === Role.Player && caller.roomId === room.id));
    if (!visible) throw new NotFoundException('Room not found');
    return room;
  }

  /** Builds the RoomDto from the database. Entities stay inside the service. */
  private async view(room: Room): Promise<RoomDto> {
    const players = await this.players.find({ where: { roomId: room.id }, order: { joinedAt: 'ASC' } });
    const round =
      room.currentRound >= 0 ? await this.rounds.findOneBy({ roomId: room.id, index: room.currentRound }) : null;

    return {
      id: room.id,
      code: room.code,
      state: room.state,
      hostId: room.hostId,
      packId: room.packId,
      packName: room.packName,
      questionCount: room.questionCount,
      currentQuestion: round ? toCurrentQuestion(round) : null,
      players: players.map((p) => ({ id: p.id, nickname: p.nickname, joinedAt: p.joinedAt.toISOString() })),
      createdAt: room.createdAt.toISOString(),
      startedAt: room.startedAt?.toISOString() ?? null,
      finishedAt: room.finishedAt?.toISOString() ?? null,
      serverTime: new Date().toISOString(),
    };
  }
}

function toCurrentQuestion(round: Round): CurrentQuestionDto | null {
  if (!round.openedAt || !round.closesAt) return null;
  return {
    number: round.index + 1,
    questionId: round.questionId,
    text: round.text,
    options: round.options,
    timeLimitSeconds: round.timeLimitSeconds,
    openedAt: round.openedAt.toISOString(),
    closesAt: round.closesAt.toISOString(),
    closed: round.closedAt !== null,
  };
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof QueryFailedError && (err.driverError as { code?: string }).code === UNIQUE_VIOLATION;
}
