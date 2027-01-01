import { z } from 'zod';
import { searchScopeCapability, searchScopeSchema } from '../searchScope.js';
import { OLD_TEXT_REQUIRED } from '../observations/lifecycle.js';
import { ToolDefinition, ToolCapabilityInfo } from './types.js';

// === CREATE ENTITIES TOOL ===

const createEntitiesCapability: ToolCapabilityInfo = {
  description:
    'Run searchNodes first. IDs derive from names. For an existing name, the server adds new ' +
    'observations and updates the type for any nonempty value except CONCEPT. ID collisions fail. Returns ' +
    'created and aligned observation_ids. Duplicate active text links new sources and returns null ' +
    'in that observation_ids slot.',
  parameters: {
    type: 'object',
    properties: {
      entities: {
        type: 'array',
        description: 'Entities to create or extend',
        items: {
          type: 'object'
        }
      }
    },
    required: ['entities'],
  },
};

const createEntitiesSchema: z.ZodRawShape = {
  entities: z.array(z.object({
    name: z.string().describe('Unique exact name'),
    entityType: z.string().describe('Custom category'),
    observations: z.array(z.string()).describe('Facts about this entity'),
    // v13: 아래 두 필드는 addObservations 와 같은 의미다. 스키마에 없으면 전달되지 않는다.
    status: z.enum(['active', 'provisional']).optional()
      .describe('Defaults to active. Use provisional to hide new lines from search pending approveObservation.'),
    sources: z.array(z.object({
      source_kind: z.enum(['document', 'conversation', 'decision', 'import'])
        .describe('Source category'),
      source_ref: z.string().describe('Source ID'),
      source_hash: z.string().optional().describe('Source content hash'),
    })).optional().describe('Record provenance here. Omit unknown sources.'),
  })).describe('Entities to create or extend'),
};

export const createEntitiesTool: ToolDefinition = {
  capability: createEntitiesCapability,
  description: () => createEntitiesCapability.description,
  schema: createEntitiesSchema,
  annotations: { idempotentHint: true },
};

// === CREATE RELATIONS TOOL ===

const createRelationsCapability: ToolCapabilityInfo = {
  description:
    'Add directed relations from → to. Creates missing endpoints as CONCEPT entities. Returns only new ' +
    'edges. In endpoint_embedding_status, n/a means that endpoint already existed. Any other value means a ' +
    'new entity, so check the spelling. Use updateRelations for confidence and metadata.',
  parameters: {
    type: 'object',
    properties: {
      relations: {
        type: 'array',
        description: 'Directed links to create',
        items: {
          type: 'object'
        }
      }
    },
    required: ['relations'],
  },
};

const createRelationsSchema: z.ZodRawShape = {
  relations: z.array(z.object({
    from: z.string().describe('Source entity name'),
    to: z.string().describe('Target entity name'),
    relationType: z.string().describe('Custom relation label'),
  })).describe('Directed links to create'),
};

export const createRelationsTool: ToolDefinition = {
  capability: createRelationsCapability,
  description: () => createRelationsCapability.description,
  schema: createRelationsSchema,
  annotations: { idempotentHint: true },
};

// === ADD OBSERVATIONS TOOL ===

const addObservationsCapability: ToolCapabilityInfo = {
  description:
    'Append only. Requires existing entities. Conflicting active facts remain searchable. Use correctObservation ' +
    'to replace or retractObservation to withdraw. The server prefixes [YYYY-MM-DD] unless a valid date ' +
    'prefix is present (RAG_MEMORY_CALENDAR_TZ, default UTC). Duplicate matching ignores the prefix ' +
    'including any note in [YYYY-MM-DD note]. The same active text only links new sources and returns null in the ' +
    'matching observation_ids slot. Use getObservationHistory for revisions.',
  parameters: {
    type: 'object',
    properties: {
      observations: {
        type: 'array',
        description: 'Additions grouped by entity',
        items: {
          type: 'object'
        }
      }
    },
    required: ['observations'],
  },
};

// v13: provenance 와 status 는 스키마에 있어야 실제로 전달된다. validateToolArgs 가
// z.object(...).parse() 로 검증하므로 스키마에 없는 키는 조용히 버려진다.
const sourceInputSchema = z.object({
  source_kind: z.enum(['document', 'conversation', 'decision', 'import'])
    .describe('Source category'),
  source_ref: z.string().describe('Document, decision or other source ID'),
  source_hash: z.string().optional().describe('Source content hash'),
}).describe('Where this observation came from');

const addObservationsSchema: z.ZodRawShape = {
  observations: z.array(z.object({
    entityName: z.string().describe('Exact stored name'),
    contents: z.array(z.string()).describe('New lines. Returns one observation_ids entry per line.'),
    status: z.enum(['active', 'provisional']).optional()
      .describe('Defaults to active. Use provisional to hide new lines from search pending approveObservation.'),
    sources: z.array(sourceInputSchema).optional()
      .describe('Record provenance here. Omit unknown sources.'),
  })).describe('Additions grouped by entity'),
};

export const addObservationsTool: ToolDefinition = {
  capability: addObservationsCapability,
  description: () => addObservationsCapability.description,
  schema: addObservationsSchema,
  annotations: { idempotentHint: true },
};

// === HYBRID SEARCH TOOL ===

const hybridSearchCapability: ToolCapabilityInfo = {
  description:
    'Search document and graph chunks. Default relevance_score is a rank score comparable only within ' +
    'one call. Vector and FTS5 BM25 ranks each contribute 1/(60 + rank) when present. FTS-only hits ' +
    'can rank first. Results include linked entities, vector_similarity and optional fts_boost. Graph ' +
    'reranking is opt-in, off by default. It reranks by entity links and adds no candidates. Graph or ' +
    'summary mode uses legacy scoring. For connections use openNodes then getNeighbors. Previews are not ' +
    'evidence. Use getDetailedContext for full text when full_context_available is true. Check ' +
    'evidence_status there for relationships.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Natural language question or exact identifier'
      },
      limit: {
        type: 'number',
        description: 'Result cap and retrieval depth. Each variant requests up to 3 times limit per index. Changing it can change the top hit. Hold it fixed for comparisons.',
        default: 5
      },
      scope: searchScopeCapability,
      useGraph: {
        type: 'boolean',
        description: 'This legacy option can degrade ranking. For compatibility or evaluation only. Leave false for normal search.',
        default: false
      }
    },
    required: ['query'],
  },
};

const hybridSearchSchema: z.ZodRawShape = {
  scope: searchScopeSchema.optional(),
  query: z.string().describe(hybridSearchCapability.parameters.properties.query.description),
  limit: z.number().optional().default(5).describe(hybridSearchCapability.parameters.properties.limit.description),
  useGraph: z.boolean().optional().default(false).describe(hybridSearchCapability.parameters.properties.useGraph.description),
};

export const hybridSearchTool: ToolDefinition = {
  capability: hybridSearchCapability,
  description: () => hybridSearchCapability.description,
  schema: hybridSearchSchema,
  annotations: { readOnlyHint: true },
};

// === EMBED ALL ENTITIES TOOL ===

const embedAllEntitiesCapability: ToolCapabilityInfo = {
  description:
    'Rebuild vectors for semantic entity search in batches from names, types and selected active ' +
    'observations. New entities normally embed automatically. Use after import to refresh all. Returns ' +
    'embedded and total counts.',
  parameters: {
    type: 'object',
    properties: {},
    required: [],
  },
};

const embedAllEntitiesSchema: z.ZodRawShape = {
  // No parameters needed
};

export const embedAllEntitiesTool: ToolDefinition = {
  capability: embedAllEntitiesCapability,
  description: () => embedAllEntitiesCapability.description,
  schema: embedAllEntitiesSchema,
  annotations: { idempotentHint: true },
};

// === GET DETAILED CONTEXT TOOL ===

const getDetailedContextCapability: ToolCapabilityInfo = {
  description:
    'Pass chunkId from hybridSearch (chunk_id) for full text and linked entities. Documents include ' +
    'title and metadata. Graph chunks have null document_id and document_title, plus source_kind and ' +
    'source_id. Entity chunks include active observations. For relationship chunks check evidence_status ' +
    '(claim_only, refs_available or refs_unavailable) and evidence_refs (available, missing or ' +
    'mismatch). refs_available means all cited ranges or active revisions still match. It does not ' +
    'establish truth.',
  parameters: {
    type: 'object',
    properties: {
      chunkId: {
        type: 'string',
        description: 'Search result chunk_id'
      },
      includeSurrounding: {
        type: 'boolean',
        description: 'Include adjacent document chunks',
        default: true
      }
    },
    required: ['chunkId'],
  },
};

const getDetailedContextSchema: z.ZodRawShape = {
  chunkId: z.string().describe('Search result chunk_id'),
  includeSurrounding: z.boolean().optional().default(true).describe('Include adjacent document chunks'),
};

export const getDetailedContextTool: ToolDefinition = {
  capability: getDetailedContextCapability,
  description: () => getDetailedContextCapability.description,
  schema: getDetailedContextSchema,
  annotations: { readOnlyHint: true },
};

// === UPDATE RELATIONS TOOL ===

const updateRelationsCapability: ToolCapabilityInfo = {
  description:
    'Match an existing relation by exact from, to and relationType. Only supplied fields change. Returns ' +
    'updated and notFound counts.',
  parameters: {
    type: 'object',
    properties: {
      updates: {
        type: 'array',
        description: 'Array of relation updates',
        items: {
          type: 'object'
        }
      }
    },
    required: ['updates'],
  },
};

const updateRelationsSchema: z.ZodRawShape = {
  updates: z.array(z.object({
    from: z.string().describe('Name of the source entity'),
    to: z.string().describe('Name of the target entity'),
    relationType: z.string().describe('Type of the relationship to update'),
    confidence: z.number().min(0).max(1).optional().describe('New confidence score (0.0-1.0)'),
    metadata: z.record(z.any()).optional().describe('Replaces the entire metadata object'),
  })).describe('Edits to existing edges'),
};

export const updateRelationsTool: ToolDefinition = {
  capability: updateRelationsCapability,
  description: () => updateRelationsCapability.description,
  schema: updateRelationsSchema,
  annotations: { idempotentHint: true },
};

// === OBSERVATION LIFECYCLE TOOLS (v13, spec §6.1 / §6.2) ===

// correct · retract · purge take the same proof that observation_id is the line the caller means (assertMeantLine).
const meantLineCapability = (kind: string) => ({
  old_text: {
    type: 'string',
    description: 'Quote words you know from the intended line. Blindly copying a lookup result can let the wrong ' +
      'line pass the check and be changed. Unless whole_line is true, include a letter and use text ' +
      `unique among ${kind} of this entity (NFC/NFD match). Case, spaces and line breaks matter. ` +
      'A mismatch, or shared text without whole_line, fails without changes.',
  },
  whole_line: {
    type: 'boolean',
    description: 'Default false. Set true for wordless lines or lines identical to or contained in another. ' +
      'Then old_text must be the entire line, exactly as stored, including date, spacing, line breaks ' +
      'and Unicode form. observation_id selects among identical lines.',
  },
});
const meantLineSchema = (required: string, kind: string) => {
  const fields = meantLineCapability(kind);
  return {
    old_text: z.string({ required_error: required, invalid_type_error: required }).describe(fields.old_text.description),
    whole_line: z.boolean().describe(fields.whole_line.description).optional(),
  };
};

// 상태 전이 4종은 인자와 형태가 같다. 같은 문장을 네 번 복사하면 한 곳만 고치는
// drift 가 생기므로 팩토리로 만든다.
const transitionTool = (a: {
  description: string; reasonRequired: boolean; meantLine?: boolean;
}): ToolDefinition => ({
  capability: {
    description: a.description,
    parameters: {
      type: 'object',
      properties: {
        observation_id: { type: 'string', description: 'The revision to transition' },
        ...(a.meantLine && meantLineCapability('active lines')),
        reason: { type: 'string', description: 'Reason for the change' },
      },
      required: ['observation_id', ...(a.meantLine ? ['old_text'] : []), ...(a.reasonRequired ? ['reason'] : [])],
    },
  },
  description: () => a.description,
  schema: {
    observation_id: z.string().describe('Revision ID from creation, addition or getObservationHistory'),
    ...(a.meantLine && meantLineSchema(OLD_TEXT_REQUIRED.retract, 'active lines')),
    ...(a.reasonRequired
      ? { reason: z.string().describe('Reason for the change') }
      : { reason: z.string().optional().describe('Reason for the change') }),
  } as z.ZodRawShape,
});

export const retractObservationTool = transitionTool({
  reasonRequired: false, meantLine: true,
  description: 'Withdraw only an active revision without replacement. It becomes retracted, hidden from search but ' +
    'kept in getObservationHistory. Returns observation_id, status and content. Check content against the ' +
    'intended line. Use restoreObservation to undo.',
});
export const restoreObservationTool = transitionTool({
  reasonRequired: false,
  description: 'Restore only a retracted revision to active search results while preserving history.',
});
export const approveObservationTool = transitionTool({
  reasonRequired: false,
  description: 'Accept only a provisional revision as active so it appears in search. History is preserved.',
});
export const declineObservationTool = transitionTool({
  reasonRequired: true,
  description: 'Mark only a provisional revision as retracted. It stays out of search and remains in history with the ' +
    'required reason.',
});

const correctObservationDescription =
  'Correct only an active revision. The old line becomes superseded in getObservationHistory. A new ' +
  'active revision keeps its list position and replaces it in search. Returns the new ' +
  'observation_id. Check replaced (old ID and content) against the intended line.';

export const correctObservationTool: ToolDefinition = {
  capability: {
    description: correctObservationDescription,
    parameters: {
      type: 'object',
      properties: {
        observation_id: { type: 'string', description: 'The active revision to correct' },
        ...meantLineCapability('active lines'),
        content: { type: 'string', description: 'The corrected text' },
        change_kind: { type: 'string', description: "'correction' or 'world_change'" },
        reason: { type: 'string', description: 'Why this correction happened' },
      },
      required: ['observation_id', 'old_text', 'content'],
    },
  },
  description: () => correctObservationDescription,
  schema: {
    observation_id: z.string().describe('Revision ID to correct'),
    ...meantLineSchema(OLD_TEXT_REQUIRED.correct, 'active lines'),
    content: z.string().describe('The corrected observation text'),
    change_kind: z.enum(['correction', 'world_change']).optional()
      .describe('Use correction (default) for an error or world_change for a fact that stopped being true.'),
    reason: z.string().optional().describe('Why this correction happened'),
  },
};

const purgeObservationDescription =
  'Prefer retractObservation to hide a fact while keeping history. For privacy erasure, irreversibly ' +
  'delete this revision and every later revision of the same root, including sources and events. The ' +
  'root retains its position. Do not repeat the personal data being erased in old_text, even with ' +
  'whole_line. Use non-sensitive words to avoid logging it. Returns purged count and revisions ' +
  '(number and status, oldest first) without text or IDs.';

export const purgeObservationTool: ToolDefinition = {
  capability: {
    description: purgeObservationDescription,
    parameters: {
      type: 'object',
      properties: {
        observation_id: { type: 'string', description: 'The revision to purge from' },
        ...meantLineCapability('all revisions'),
        confirm: { type: 'string', description: "Must be exactly 'PURGE'" },
      },
      required: ['observation_id', 'old_text', 'confirm'],
    },
  },
  description: () => purgeObservationDescription,
  schema: {
    observation_id: z.string().describe('The observation revision to purge from'),
    ...meantLineSchema(OLD_TEXT_REQUIRED.purge, 'all revisions'),
    confirm: z.literal('PURGE').describe("Must be exactly 'PURGE' - this destroys history"),
  },
  annotations: { destructiveHint: true },
};

const getObservationHistoryDescription =
  'The only targeted lookup for past revisions. Ordinary search shows active lines only. Supply ' +
  'exactly one of entity_name, observation_id or root_id. Returns roots with revisions oldest first, ' +
  'status, sources and events. Narrow large results with status, contains or limit. matched_roots ' +
  'counts matches before limiting. Use active plus a text fragment to find an ID to correct or ' +
  'retract.';

export const getObservationHistoryTool: ToolDefinition = {
  capability: {
    description: getObservationHistoryDescription,
    parameters: {
      type: 'object',
      properties: {
        entity_name: { type: 'string', description: 'All observations of this entity' },
        observation_id: { type: 'string', description: 'The root this revision belongs to' },
        root_id: { type: 'string', description: 'One specific logical observation' },
        status: { type: 'string', description: 'Only revisions in this state' },
        contains: { type: 'string', description: 'Only revisions whose text contains exactly this' },
        limit: { type: 'number', description: 'Roots with the most recently recorded matches' },
      },
      required: [],
    },
  },
  description: () => getObservationHistoryDescription,
  schema: {
    entity_name: z.string().optional().describe('All observations of this entity'),
    observation_id: z.string().optional().describe('The root that this revision belongs to'),
    root_id: z.string().optional().describe('One specific logical observation'),
    status: z.enum(['active', 'provisional', 'superseded', 'retracted']).optional()
      .describe('Only revisions in this state'),
    contains: z.string().min(1).optional()
      .describe('Nonempty case-sensitive substring'),
    limit: z.number().int().positive().optional()
      .describe('Positive integer. Limits roots, each with potentially many revisions. Keeps the most recent matches by root.'),
  },
  annotations: { readOnlyHint: true },
};

// Export all knowledge graph tools
export const knowledgeGraphTools = {
  createEntities: createEntitiesTool,
  createRelations: createRelationsTool,
  addObservations: addObservationsTool,
  updateRelations: updateRelationsTool,
  hybridSearch: hybridSearchTool,
  embedAllEntities: embedAllEntitiesTool,
  getDetailedContext: getDetailedContextTool,
  // v13 observation lifecycle
  correctObservation: correctObservationTool,
  retractObservation: retractObservationTool,
  restoreObservation: restoreObservationTool,
  approveObservation: approveObservationTool,
  declineObservation: declineObservationTool,
  purgeObservation: purgeObservationTool,
  getObservationHistory: getObservationHistoryTool,
};