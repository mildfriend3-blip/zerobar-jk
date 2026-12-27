import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const databaseUrl =
    process.env.DATABASE_URL || 'postgres://zerobar:zerobar_dev_password@localhost:5432/zerobar_jk';
  const pool = new Pool({ connectionString: databaseUrl });

  const migrationSql = fs.readFileSync(
    path.resolve(__dirname, '../migrations/001_init_postgis.sql'),
    'utf-8'
  );
  const mvtSql = fs.readFileSync(
    path.resolve(__dirname, '../seed/001_mvt_functions.sql'),
    'utf-8'
  );

  const client = await pool.connect();
  try {
    console.log('[PostGIS Migrate] Running 001_init_postgis.sql...');
    await client.query(migrationSql);
    console.log('[PostGIS Migrate] Running 001_mvt_functions.sql...');
    await client.query(mvtSql);
    console.log('[PostGIS Migrate] Schema & spatial GiST indexes ready.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[PostGIS Migrate] Error:', err.message);
  process.exit(1);
});
