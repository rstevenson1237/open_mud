// A small server for testing. It keeps the world in memory, has no logins,
// and accepts connections from this computer only.
import { startTestServer } from "./test-server.ts";

const { port } = await startTestServer(Number(process.env.PORT ?? 8787));
console.log(`Test server running. Start the site with "npm run dev", then add ?server=${port} to its address.`);
