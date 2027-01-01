import { z } from 'zod';
import { ToolDefinition, ToolCapabilityInfo } from './types.js';

// === READ GRAPH TOOL ===

const readGraphCapability: ToolCapabilityInfo = {
  description:
    'Read all entity names, types, active observations and directed typed relations. Output can be ' +
    'large. Use searchNodes or openNodes for a subset, exportGraph for a dump.',
  parameters: {
    type: 'object',
    properties: {},
    required: [],
  },
};

const readGraphSchema: z.ZodRawShape = {};

export const readGraphTool: ToolDefinition = {
  capability: readGraphCapability,
  description: () => readGraphCapability.description,
  schema: readGraphSchema,
  annotations: { readOnlyHint: true },
};

// === SEARCH NODES TOOL ===

const searchNodesCapability: ToolCapabilityInfo = {
  description:
    'Semantic search for entities before creation or when names are unknown. Returns active observations ' +
    'and relations among hits. Vector hits include similarity. FTS can supplement or replace vector ' +
    'search. Use openNodes for known names.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Natural language search query for semantic similarity matching'
      },
      limit: {
        type: 'number',
        description: 'Maximum number of results to return',
        default: 10
      },
      since: {
        type: 'string',
        description: 'Filter entities created on or after this date/time (ISO 8601)'
      },
      until: {
        type: 'string',
        description: 'Filter entities created on or before this date/time (ISO 8601)'
      }
    },
    required: ['query'],
  },
};

const searchNodesSchema: z.ZodRawShape = {
  query: z.string().describe('Natural language query'),
  limit: z.number().optional().default(10).describe('Maximum number of similar entities to return'),
  since: z.string().optional().describe('Inclusive lower bound on created_at (ISO 8601 text)'),
  until: z.string().optional().describe('Inclusive upper bound on created_at (ISO 8601 text)'),
};

export const searchNodesTool: ToolDefinition = {
  capability: searchNodesCapability,
  description: () => searchNodesCapability.description,
  schema: searchNodesSchema,
  annotations: { readOnlyHint: true },
};

// === OPEN NODES TOOL ===

const openNodesCapability: ToolCapabilityInfo = {
  description:
    'Fetch types, active observations and relations between the requested entities. Use searchNodes ' +
    'first if unsure of spelling.',
  parameters: {
    type: 'object',
    properties: {
      names: {
        type: 'array',
        description: 'Array of exact entity names to retrieve'
      }
    },
    required: ['names'],
  },
};

const openNodesSchema: z.ZodRawShape = {
  names: z.array(z.string()).describe('Exact entity names'),
};

export const openNodesTool: ToolDefinition = {
  capability: openNodesCapability,
  description: () => openNodesCapability.description,
  schema: openNodesSchema,
  annotations: { readOnlyHint: true },
};

// === DELETE ENTITIES TOOL ===

const deleteEntitiesCapability: ToolCapabilityInfo = {
  description:
    'Check names with searchNodes and back up first. Permanently removes entities, their relations, ' +
    'observation history, vectors, links and related graph chunks. Neighbors may become isolated. ' +
    'Individual deletions can fail silently. Verify with openNodes.',
  parameters: {
    type: 'object',
    properties: {
      entityNames: {
        type: 'array',
        description: 'Array of entity names to delete from the knowledge graph'
      }
    },
    required: ['entityNames'],
  },
};

const deleteEntitiesSchema: z.ZodRawShape = {
  entityNames: z.array(z.string()).describe('Exact entity names to delete'),
};

export const deleteEntitiesTool: ToolDefinition = {
  capability: deleteEntitiesCapability,
  description: () => deleteEntitiesCapability.description,
  schema: deleteEntitiesSchema,
  annotations: { destructiveHint: true },
};

// === DELETE RELATIONS TOOL ===

const deleteRelationsCapability: ToolCapabilityInfo = {
  description:
    'Verify exact directed triples with openNodes. Permanently removes matching relations and their ' +
    'chunks and vectors. Keeps both entities even if isolated. Missing triples are ignored.',
  parameters: {
    type: 'object',
    properties: {
      relations: {
        type: 'array',
        description: 'Edges to remove'
      }
    },
    required: ['relations'],
  },
};

const deleteRelationsSchema: z.ZodRawShape = {
  relations: z.array(z.object({
    from: z.string().describe('Exact source name'),
    to: z.string().describe('Exact target name'),
    relationType: z.string().describe('Type of relationship to delete'),
  })).describe('Edges to remove'),
};

export const deleteRelationsTool: ToolDefinition = {
  capability: deleteRelationsCapability,
  description: () => deleteRelationsCapability.description,
  schema: deleteRelationsSchema,
  annotations: { destructiveHint: true },
};

// === DELETE OBSERVATIONS TOOL ===

const deleteObservationsCapability: ToolCapabilityInfo = {
  description:
    'Deprecated. Retracts active lines by exact text, preserving entities, other observations and ' +
    'history. Missing matches are ignored. If any text matches multiple active lines of one entity, ' +
    'the whole call fails with no changes. Prefer retractObservation by ID.',
  parameters: {
    type: 'object',
    properties: {
      deletions: {
        type: 'array',
        description: 'Retractions grouped by entity'
      }
    },
    required: ['deletions'],
  },
};

const deleteObservationsSchema: z.ZodRawShape = {
  deletions: z.array(z.object({
    entityName: z.string().describe('Exact owner name'),
    observations: z.array(z.string()).describe('Full stored lines including dates'),
  })).describe('Retractions grouped by entity'),
};

export const deleteObservationsTool: ToolDefinition = {
  capability: deleteObservationsCapability,
  description: () => deleteObservationsCapability.description,
  schema: deleteObservationsSchema,
  annotations: { destructiveHint: true },
};

// === EXPORT GRAPH TOOL ===

const exportGraphCapability: ToolCapabilityInfo = {
  description:
    'Export JSON for importGraph with entities, relations and confidence, document bodies, metadata, ' +
    'observation history, sources, events, counts and timestamp. Excludes chunks and vectors. Reindex ' +
    'documents and re-embed after import. The full dump can exceed what an MCP client accepts.',
  parameters: {
    type: 'object',
    properties: {},
    required: [],
  },
};

const exportGraphSchema: z.ZodRawShape = {};

export const exportGraphTool: ToolDefinition = {
  capability: exportGraphCapability,
  description: () => exportGraphCapability.description,
  schema: exportGraphSchema,
  annotations: { readOnlyHint: true },
};

// === IMPORT GRAPH TOOL ===

const importGraphCapability: ToolCapabilityInfo = {
  description:
    'Import a full or partial exportGraph dump. Include original entity IDs and names for both endpoints ' +
    'and history owners, plus referenced roots and revisions. Identity conflicts can fail even on ' +
    'replacement. Check imported and skipped counts. Reindex each restored document from the database ' +
    'with chunkDocument then embedChunks. Using syncDocumentFromFile to reload from disk can overwrite ' +
    'the restored text. Refresh entities with embedAllEntities.',
  parameters: {
    type: 'object',
    properties: {
      data: {
        type: 'object',
        description: 'Object containing entities, relations, and/or documents arrays to import'
      },
      merge: {
        type: 'boolean',
        description: 'True merges and skips duplicate entity and relation rows. Without observation_roots, ' +
          'entities[].observations still append as active revisions, including duplicates. ' +
          'False clears the graph, history and documents first. Both modes overwrite same-ID documents ' +
          'and drop their chunks, vectors, entity links and citing evidence chunks. Back up first.',
        default: true
      }
    },
    required: ['data'],
  },
};

// dump 의 행은 객체다. z.any() 로 두면 광고 스키마에 type:'string' fallback 으로 나가
// listTools 계약이 실제 입력과 어긋난다. z.record 는 "문자열 키를 가진 객체"로 광고되고
// 비객체 입력을 거부한다(advisor beta r3 남은 P2).
const dumpRow = () => z.record(z.any());

const importGraphSchema: z.ZodRawShape = {
  data: z.object({
    entities: z.array(dumpRow()).optional().describe('Entity rows with name, id, entityType, observations, metadata and created_at'),
    relations: z.array(dumpRow()).optional().describe('Rows with id, source_entity, target_entity, relationType, confidence, metadata and created_at'),
    documents: z.array(dumpRow()).optional().describe('Rows with id, content, metadata and created_at'),
    // v13: 이 네 배열이 스키마에 없으면 z.object().parse() 가 조용히 버린다. 그러면
    // exportGraph 가 낸 완전한 dump 를 MCP 로 되돌릴 때 revision history·provenance·
    // event log 가 전부 사라지고 legacy 관찰로 재생성된다 — 백업/복원이 조용히
    // 손실 연산이 된다(advisor beta 발견 1, MCP 왕복으로 실측).
    observation_roots: z.array(dumpRow()).optional()
      .describe('Root rows required to restore history'),
    entity_observations: z.array(dumpRow()).optional()
      .describe('Revision rows'),
    observation_sources: z.array(dumpRow()).optional()
      .describe('Provenance rows'),
    observation_events: z.array(dumpRow()).optional()
      .describe('Event rows'),
    metadata: z.record(z.any()).optional()
      .describe('Export metadata (exportedAt, version, counts). Ignored on import'),
  // strict: dump 의 모든 정상 키를 위에 열거했으므로, 모르는 키는 **거부**한다.
  // 기본 strip 은 모르는 테이블을 조용히 버리고(그게 lifecycle 4배열에서 실제로
  // 일어난 일이다), passthrough 는 그것을 manager 까지 흘려보내 거기서 다시 조용히
  // 무시된다 — 둘 다 같은 미래 데이터 손실 경로다. 지원하지 않는 dump 는 크게 실패해야
  // 운영자가 엔진을 올린다(advisor beta r3).
  }).strict().describe('Export rows including v13 lifecycle tables'),
  merge: z.boolean().optional().default(true).describe(importGraphCapability.parameters.properties.merge.description),
};

export const importGraphTool: ToolDefinition = {
  capability: importGraphCapability,
  description: () => importGraphCapability.description,
  schema: importGraphSchema,
  annotations: { destructiveHint: true },
};

// === GET NEIGHBORS TOOL ===

const getNeighborsCapability: ToolCapabilityInfo = {
  description:
    'Find connected entities by following relations in both directions. Skips cycles within a path. ' +
    'Returns every active observation of each entity found, plus relations with depth and shortest ' +
    'discovered paths from seeds. There is no size limit, so a well-connected seed can overflow the ' +
    'response even at depth 1. Narrow with relationType or fewer seeds.',
  parameters: {
    type: 'object',
    properties: {
      entityNames: {
        type: 'array',
        description: 'Exact seed names'
      },
      depth: {
        type: 'number',
        description: 'Maximum traversal depth (1-5)',
        default: 1
      },
      relationType: {
        type: 'string',
        description: 'Optional relationship type filter'
      }
    },
    required: ['entityNames'],
  },
};

const getNeighborsSchema: z.ZodRawShape = {
  entityNames: z.array(z.string()).describe('Exact seed names'),
  depth: z.number().optional().default(1).describe('Hop limit clamped to 1-5'),
  relationType: z.string().optional().describe('Follow only this type'),
};

export const getNeighborsTool: ToolDefinition = {
  capability: getNeighborsCapability,
  description: () => getNeighborsCapability.description,
  schema: getNeighborsSchema,
  annotations: { readOnlyHint: true },
};

// Export all graph query tools
export const graphQueryTools = {
  readGraph: readGraphTool,
  searchNodes: searchNodesTool,
  openNodes: openNodesTool,
  getNeighbors: getNeighborsTool,
  deleteEntities: deleteEntitiesTool,
  deleteRelations: deleteRelationsTool,
  deleteObservations: deleteObservationsTool,
  exportGraph: exportGraphTool,
  importGraph: importGraphTool,
};