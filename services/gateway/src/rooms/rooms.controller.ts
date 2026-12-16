import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import { Role, RoomCommand, type CreateRoomRequest } from '@quizpub/contracts';
import { Public, Roles } from '@quizpub/nest-common';
import { JoinRoomDto } from './join-room.dto';
import { RoomsService } from './rooms.service';

/**
 * Public /api/v1/rooms: the game flow over REST.
 *
 *   host:    POST /rooms                 -> room with a 6-character code
 *   players: POST /rooms/{code}/join     -> guest token scoped to the room
 *   host:    POST /rooms/{id}/start      -> first question opens, its timer starts
 *   host:    POST /rooms/{id}/next       -> next question (skips an open one), FINISHED after the last
 *   host:    POST /rooms/{id}/end        -> FINISHED now
 *   both:    GET  /rooms/{id}            -> current state, for drawing the screen and reconnecting
 *
 * The Game service owns rooms and validates the bodies; the gateway checks the token and
 * the role first, so obviously wrong calls never leave the gateway.
 */
@Controller('rooms')
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Post()
  @Roles(Role.Host)
  @ApiBody({ schema: { example: { packId: '<id from GET /packs>', questionCount: 5 } } })
  create(@Body() body: CreateRoomRequest, @Headers('authorization') auth: string) {
    return this.rooms.create(body, auth);
  }

  /** No token needed: this is where a player gets one. */
  @Public()
  @Post(':code/join')
  join(@Param('code') code: string, @Body() dto: JoinRoomDto) {
    return this.rooms.join(code, dto.nickname);
  }

  @Get(':id')
  @Roles(Role.Host, Role.Player)
  get(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') auth: string) {
    return this.rooms.get(id, auth);
  }

  @Post(':id/start')
  @HttpCode(200)
  @Roles(Role.Host)
  start(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') auth: string) {
    return this.rooms.command(id, RoomCommand.Start, auth);
  }

  @Post(':id/next')
  @HttpCode(200)
  @Roles(Role.Host)
  next(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') auth: string) {
    return this.rooms.command(id, RoomCommand.Next, auth);
  }

  @Post(':id/end')
  @HttpCode(200)
  @Roles(Role.Host)
  end(@Param('id', ParseUUIDPipe) id: string, @Headers('authorization') auth: string) {
    return this.rooms.command(id, RoomCommand.End, auth);
  }
}
