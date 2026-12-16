import type { JoinRoomRequest } from '@quizpub/contracts';
import { GuestDto } from '../identity/dto/auth.dto';

/** Body of POST /rooms/{code}/join: just a nickname, with the same rules as a guest token. */
export class JoinRoomDto extends GuestDto implements JoinRoomRequest {}
