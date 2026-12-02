import { registerIntegration } from './integrations-registry.js';
import integrations from './integrations/index.js';

// Full entry: the core plus every built-in vendor integration. Each still only runs
// when enabled in `ConsentOptions.integrations`.
integrations.forEach(registerIntegration);

export * from './core.js';
export { default } from './core.js';
