import pg from 'pg'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_SIZE || 4),
  connectionTimeoutMillis: 5000,
  statement_timeout: 10000,
})
export async function transaction(fn) {
  const db = await pool.connect()
  try {
    await db.query('begin')
    const value = await fn(db)
    await db.query('commit')
    return value
  } catch (error) {
    await db.query('rollback')
    throw error
  } finally {
    db.release()
  }
}
export async function migrate() {
  await transaction(async (db) => {
    await db.query('select pg_advisory_xact_lock(572001)')
    await db.query(
      'create table if not exists schema_versions (version integer primary key, checksum text not null)',
    )
    for (const version of [1, 2]) {
      const file = String(version).padStart(3, '0')
      const sql = await readFile(
        new URL('./migrations/' + file + '.sql', import.meta.url),
        'utf8',
      )
      const checksum = createHash('sha256').update(sql).digest('hex')
      const { rows } = await db.query(
        'select checksum from schema_versions where version=$1',
        [version],
      )
      if (rows.length) {
        if (rows[0].checksum !== checksum)
          throw new Error('Applied migration checksum mismatch')
        continue
      }
      await db.query(sql)
      await db.query('insert into schema_versions values($1,$2)', [
        version,
        checksum,
      ])
    }
  })
}
