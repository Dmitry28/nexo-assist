import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * A Telegram account. Profile fields are refreshed from ctx.from on every subscribe
 * (absent → null).
 */
@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // NOTE: bigint (Telegram ids exceed int4) transformed to number — safe: Telegram keeps ids
  // within 52 bits, inside Number's exact-integer range.
  @Column({
    type: 'bigint',
    unique: true,
    transformer: { to: (v: number) => v, from: (v: string) => Number(v) },
  })
  telegramId: number;

  // `| null`, not `?`: Telegram omits these, but Postgres hands back null — `?` would promise
  // undefined and quietly diverge from what a loaded row actually holds.
  @Column({ type: 'varchar', nullable: true })
  username: string | null;

  @Column({ type: 'varchar', nullable: true })
  firstName: string | null;

  @Column({ type: 'varchar', nullable: true })
  lastName: string | null;

  @Column({ type: 'varchar', nullable: true })
  language: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  /** Last time the user was sent anything about their searches — listings or the quiet report.
   * Drives the weekly «нового нет» (watch.scheduler.ts § reportQuiet). null = never, since signup. */
  @Column({ type: 'timestamptz', nullable: true })
  lastNotifiedAt: Date | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
