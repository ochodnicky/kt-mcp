/**
 * Entrypoint: load the configuration, build the app (app.ts) and listen.
 */

import { join } from 'node:path';
import { createApp, VERSION } from './app.js';
import { SingleUserAuthServer } from './auth/provider.js';
import { loadConfig } from './config.js';
import { KtClient } from './kt/client.js';

const config = loadConfig();
const mcpEndpoint = new URL('/mcp', config.publicUrl);

const kt = new KtClient({ email: config.ktEmail, password: config.ktPassword });
const auth = new SingleUserAuthServer(config.mcpAuthPassword, join(config.stateDir, 'oauth-state.json'), mcpEndpoint);

createApp({ kt, auth, publicUrl: config.publicUrl }).listen(config.port, () => {
  console.log(`kt-mcp ${VERSION} listening on :${config.port}`);
  console.log(`MCP endpoint (public): ${mcpEndpoint.href}`);
});
