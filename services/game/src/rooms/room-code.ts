import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@quizpub/contracts';
import { randomInt } from 'node:crypto';

/**
 * A random room code like "K7QX2M". 31 characters and 6 positions give about 887 million
 * codes, so a clash is rare; the unique column catches it and we simply try again.
 * randomInt comes from the crypto module, so codes can't be guessed from earlier ones.
 */
export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

/** Players may type the code in lower case or with spaces around it. */
export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}
