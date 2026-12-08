// Seeds a temp database with tests/seed.ts through core's own migrations: ORACLE_DB_PATH=<file> ARRA_DIR=<arra> bun scripts/seed-db.ts
import { arra } from '../tests/helpers.ts';
import { seed } from '../tests/seed.ts';

const dbModule = await arra('db/index.ts');
dbModule.resetDefaultDatabaseForTests(process.env.ORACLE_DB_PATH);
seed(dbModule.sqlite, 'default');
seed(dbModule.sqlite, 'ask-golden');
dbModule.closeDb();
