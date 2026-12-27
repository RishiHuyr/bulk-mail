import { db } from './index.js';

try {
  await db.init();
  console.log(`Database initialized successfully using client: ${db.client}`);
  await db.close();
} catch (err) {
  console.error('Database initialization failed:', err.message);
  process.exit(1);
}
