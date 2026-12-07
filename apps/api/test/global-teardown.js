const { PrismaClient } = require('@prisma/client');

const BASE = process.env.TEST_DATABASE_BASE || 'postgresql://learnly:learnly@localhost:5442';

module.exports = async () => {
  const name = process.env.E2E_DB_NAME;
  if (!name || !name.startsWith('learnly_e2e_')) return;
  const admin = new PrismaClient({ datasources: { db: { url: `${BASE}/learnly` } } });
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.$disconnect();
};
