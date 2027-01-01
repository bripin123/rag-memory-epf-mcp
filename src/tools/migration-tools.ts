import { z } from 'zod';
import { ToolDefinition } from './types.js';

const getMigrationStatusDescription =
  'Read-only check of schema version, applied and pending migrations and pending count. Opening the ' +
  'database can automatically apply migrations before this check.';

const runMigrationsDescription =
  'Changes the database by applying pending migrations in order as one transaction. Failure rolls back ' +
  'the batch. Returns applied count, migration details and current version.';

const rollbackMigrationDescription =
  'Reverse supported migrations newest first, one transaction per step. Risk of permanent data loss or ' +
  'partial rollback. Back up first. Undoing v14 drops chunking_signature without restoring old chunk ' +
  'boundaries. Undoing v13 drops observation history. Returns count, details and current version.';

export const migrationTools: Record<string, ToolDefinition> = {
  getMigrationStatus: {
    capability: {
      description: getMigrationStatusDescription,
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
    annotations: { readOnlyHint: true },
    description: () => getMigrationStatusDescription,
    schema: {},
  },

  runMigrations: {
    capability: {
      description: runMigrationsDescription,
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
    annotations: { idempotentHint: true },
    description: () => runMigrationsDescription,
    schema: {},
  },

  rollbackMigration: {
    capability: {
      description: rollbackMigrationDescription,
      parameters: {
        type: 'object',
        properties: {
          targetVersion: {
            type: 'number',
            description: 'Nonnegative target schema version. At or above current is a no-op.',
          },
        },
        required: ['targetVersion'],
      },
    },
    annotations: { destructiveHint: true },
    description: () => rollbackMigrationDescription,
    schema: {
      targetVersion: z.number().min(0).describe('Nonnegative target schema version. At or above current is a no-op.'),
    },
  },
}; 