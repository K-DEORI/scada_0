import { EventEmitter } from 'node:events';

// Shared in-process event bus for the live monitoring layer.
// Events: 'tags' (batched tag snapshots), 'alarm' (alarm lifecycle), 'command' (command lifecycle).
export const bus = new EventEmitter();
bus.setMaxListeners(500);
