import { createApp } from './app.js';
import { geoStore } from './database/geoStore.js';

const PORT = Number(process.env.PORT ?? 4000);

async function start() {
  await geoStore.init();
  const app = createApp();
  app.listen(PORT, () => {
    console.log(
      `[ZeroBar Server] Listening on http://localhost:${PORT} (storage=${geoStore.getStorageMode()})`
    );
  });
}

start().catch((err) => {
  console.error('[ZeroBar Server] Failed to start:', err);
  process.exit(1);
});
