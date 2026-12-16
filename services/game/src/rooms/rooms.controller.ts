import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Role, type AuthUser } from '@quizpub/contracts';
import { CurrentUser, Roles } from '@quizpub/nest-common';
import { AddPlayerDto, CreateRoomDto, RoomCommandDto } from './dto/room.dto';
import { RoomsService } from './rooms.service';

/**
 * /api/v1/rooms on the Game service. Only the gateway can reach it (it is not published
 * outside Docker), but it still checks every token and role itself: never trust the
 * network alone ("zero trust").
 */
@Controller('rooms')
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  /** A host opens a room with one of the packs they may read. */
  @Post()
  @Roles(Role.Host)
  create(@Body() dto: CreateRoomDto, @CurrentUser() host: AuthUser, @Headers('authorization') authorization: string) {
    return this.rooms.createRoom(dto, host, authorization);
  }

  /** Room state for the host screen and the phones (and for reconnecting). */
  @Get(':id')
  @Roles(Role.Host, Role.Player, Role.Service)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() caller: AuthUser) {
    return this.rooms.getRoom(id, caller);
  }

  /** Only the gateway adds players: it also mints the player's guest token. */
  @Post(':code/players')
  @Roles(Role.Service)
  addPlayer(@Param('code') code: string, @Body() dto: AddPlayerDto) {
    return this.rooms.addPlayer(code, dto);
  }

  /** start, next or end. */
  @Post(':id/commands')
  @HttpCode(200)
  @Roles(Role.Host)
  command(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RoomCommandDto, @CurrentUser() host: AuthUser) {
    return this.rooms.runCommand(id, dto.command, host);
  }
}
