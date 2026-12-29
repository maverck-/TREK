import { comparison } from '@trek/shared';
import { AddDto, SaveDto, VoteDto, JoinDto, ConvertDto } from './compare.dto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, OnModuleDestroy, Param, Post, Put, UseGuards } from '@nestjs/common';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { User } from '../../types';
import { DataPathsService } from '../app-config/data-paths.service';
import { RuntimeEnvService } from '../app-config/runtime-env.service';
import { CurrentUser } from '../auth-core/current-user.decorator';
import { JwtAuthGuard } from '../auth-core/jwt-auth.guard';
import { isDemoWriteBlocked } from '../common/demo-write';
import { TripWritesService } from '../trips/trip-writes.service';
import { readFileSync, existsSync } from 'node:fs';

type Row = { id: string; owner: number; version: number; data: string; trip: number | null; chosen: string | null };

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new BadRequestException('Revisa los montos, las fechas y los campos obligatorios.');
  return result.data;
}

@Controller('api/compare')
@UseGuards(JwtAuthGuard)
export class CompareController implements OnModuleDestroy {
  private readonly db: Database.Database;
  private readonly seed: z.infer<typeof comparison> | null;

  constructor(paths: DataPathsService, private readonly writes: TripWritesService, private readonly env: RuntimeEnvService) {
    const seedPath = join(paths.dataDir, 'compare-initial.json');
    this.seed = existsSync(seedPath) ? parse(comparison, JSON.parse(readFileSync(seedPath,'utf8'))) : null;
    this.db = new Database(paths.dbFile + '.comparisons.sqlite');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS comparisons(id TEXT PRIMARY KEY, owner INTEGER, version INTEGER DEFAULT 1, data TEXT, trip INTEGER, chosen TEXT);
      CREATE TABLE IF NOT EXISTS members(id TEXT, user INTEGER, name TEXT, PRIMARY KEY(id,user));
      CREATE TABLE IF NOT EXISTS votes(id TEXT, user INTEGER, optionId TEXT, favorite INTEGER, comment TEXT, PRIMARY KEY(id,user,optionId));
      CREATE TABLE IF NOT EXISTS invites(code TEXT PRIMARY KEY, id TEXT, expires INTEGER);
    `);
  }

  onModuleDestroy() { this.db.close(); }

  private create(user: User, data: z.infer<typeof comparison>) {
    const id = randomUUID();
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO comparisons(id,owner,data) VALUES(?,?,?)').run(id,user.id,JSON.stringify(data));
      this.db.prepare('INSERT INTO members VALUES(?,?,?)').run(id,user.id,user.username);
    })();
    return { id };
  }

  private get(id: string, user: User, owner = false): Row {
    const row = this.db.prepare('SELECT c.* FROM comparisons c JOIN members m ON m.id=c.id WHERE c.id=? AND m.user=?').get(id,user.id) as Row | undefined;
    if (!row) throw new ForbiddenException();
    if (owner && row.owner !== user.id) throw new ForbiddenException();
    return row;
  }

  private editable(user: User) {
    if (isDemoWriteBlocked(this.env,user.email)) throw new ForbiddenException();
  }

  @Get()
  list(@CurrentUser() user: User) {
    const rows = this.db.prepare('SELECT c.* FROM comparisons c JOIN members m ON m.id=c.id WHERE m.user=? ORDER BY c.rowid').all(user.id) as Row[];
    return { boards: rows.map(row => ({ id: row.id, title: JSON.parse(row.data).title })),
      sample: user.role === 'admin' && this.seed && !rows.length ? this.seed.title : null };
  }

  @Post()
  add(@CurrentUser() user: User, @Body() input: AddDto) {
    this.editable(user);
    const body = input;
    if (body.sample && (!this.seed || user.role !== 'admin' || this.list(user).boards.length)) throw new ConflictException();
    return this.create(user,parse(comparison,body.sample ? this.seed : {
      title:body.title, origin:'SCL', start:'', end:'', options:[], budget:6000, rate:1000, nights:13, buffer:10,
    }));
  }

  @Get(':id')
  read(@Param('id') id: string, @CurrentUser() user: User) {
    const row = this.get(id,user);
    return {
      ...row, data: JSON.parse(row.data),
      members: this.db.prepare('SELECT user,name FROM members WHERE id=?').all(id),
      votes: this.db.prepare('SELECT user,optionId,favorite,comment FROM votes WHERE id=?').all(id),
    };
  }

  @Put(':id')
  save(@Param('id') id: string, @CurrentUser() user: User, @Body() input: SaveDto) {
    this.editable(user);
    const row = this.get(id,user,true);
    const body = input;
    if (row.chosen || row.version !== body.version) throw new ConflictException();
    this.db.transaction(() => {
      this.db.prepare('UPDATE comparisons SET data=?,version=version+1 WHERE id=?').run(JSON.stringify(body.data),id);
      const ids = JSON.stringify(body.data.options.map(o => o.id));
      this.db.prepare('DELETE FROM votes WHERE id=? AND optionId NOT IN (SELECT value FROM json_each(?))').run(id,ids);
    })();
    return this.read(id,user);
  }

  @Post(':id/vote')
  vote(@Param('id') id: string, @CurrentUser() user: User, @Body() input: VoteDto) {
    this.editable(user);
    const row = this.get(id,user);
    const body = input;
    const data = parse(comparison,JSON.parse(row.data));
    if (row.chosen || !data.options.some(o => o.id === body.optionId)) throw new ConflictException();
    this.db.prepare('INSERT OR REPLACE INTO votes VALUES(?,?,?,?,?)').run(id,user.id,body.optionId,Number(body.favorite),body.comment);
    return this.read(id,user);
  }

  @Post(':id/invite')
  invite(@Param('id') id: string, @CurrentUser() user: User) {
    this.editable(user);
    this.get(id,user,true);
    const code = randomUUID();
    this.db.prepare('INSERT INTO invites VALUES(?,?,?)').run(code,id,Date.now()+86400000);
    return { code };
  }

  @Post('join')
  join(@CurrentUser() user: User, @Body() input: JoinDto) {
    this.editable(user);
    const { code } = input;
    return this.db.transaction(() => {
      const invite = this.db.prepare('DELETE FROM invites WHERE code=? AND expires>? RETURNING id').get(code,Date.now()) as {id:string} | undefined;
      if (!invite) throw new NotFoundException();
      this.db.prepare('INSERT OR IGNORE INTO members VALUES(?,?,?)').run(invite.id,user.id,user.username);
      return invite;
    })();
  }

  @Post(':id/convert')
  async convert(@Param('id') id: string, @CurrentUser() user: User, @Body() input: ConvertDto) {
    this.editable(user);
    const row = this.get(id,user,true);
    const body = input;
    const data = parse(comparison,JSON.parse(row.data));
    const selected = data.options.find(o => o.id === body.optionId);
    if (!selected || row.version !== body.version || row.chosen) throw new ConflictException();
    this.db.prepare('UPDATE comparisons SET chosen=? WHERE id=?').run(selected.id,id);
    const { tripId } = await this.writes.create({
      title: selected.title, description: [selected.route,selected.attractions,selected.notes].filter(Boolean).join('\n\n'),
      currency:'USD', day_count:data.nights+1, start_date:selected.start || null, end_date:selected.end || null,
    },{ userId:user.id, role:user.role, socketId:undefined });
    this.db.prepare('UPDATE comparisons SET trip=? WHERE id=?').run(tripId,id);
    return this.read(id,user);
  }
}
