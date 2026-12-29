import { compareAddSchema, compareSaveSchema, compareVoteSchema, compareJoinSchema, compareConvertSchema } from '@trek/shared';
import { createZodDto } from 'nestjs-zod';
export class AddDto extends createZodDto(compareAddSchema) {}
export class SaveDto extends createZodDto(compareSaveSchema) {}
export class VoteDto extends createZodDto(compareVoteSchema) {}
export class JoinDto extends createZodDto(compareJoinSchema) {}
export class ConvertDto extends createZodDto(compareConvertSchema) {}
