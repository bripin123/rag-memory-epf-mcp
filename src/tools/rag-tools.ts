import { z } from 'zod';
import { ToolDefinition, ToolCapabilityInfo } from './types.js';

// === STORE DOCUMENT TOOL ===

const storeDocumentCapability: ToolCapabilityInfo = {
  description:
    'Store text and metadata. Overwrites the same ID and removes old chunks, vectors, entity links and ' +
    'citing evidence chunks. No chunking or embedding. Follow with chunkDocument or extractTerms.',
  parameters: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        description: 'Unique document ID'
      },
      content: {
        type: 'string',
        description: 'Full text'
      },
      metadata: {
        type: 'object',
        description: 'Additional metadata for the document (optional)',
        additionalProperties: true,
        optional: true
      }
    },
    required: ['id', 'content'],
  },
};

const storeDocumentSchema: z.ZodRawShape = {
  id: z.string().describe('Unique document ID'),
  content: z.string().describe('Full text'),
  metadata: z.record(z.any()).optional().describe('Document metadata'),
};

export const storeDocumentTool: ToolDefinition = {
  capability: storeDocumentCapability,
  description: () => storeDocumentCapability.description,
  schema: storeDocumentSchema,
  annotations: { idempotentHint: true },
};

// === CHUNK DOCUMENT TOOL ===

const chunkDocumentCapability: ToolCapabilityInfo = {
  description:
    'Split an already stored document (storeDocument) and replace existing chunks, clearing old ' +
    'vectors, entity links and citing evidence chunks. The chunker favors ' +
    'Markdown boundaries and can merge sections under half the token budget. The overlap option is deprecated.',
  parameters: {
    type: 'object',
    properties: {
      documentId: {
        type: 'string',
        description: 'ID of the stored document to chunk'
      },
      maxTokens: {
        type: 'number',
        description: 'Maximum tokens per chunk (default: 800, positive integer)',
        optional: true
      },
      overlap: {
        type: 'number',
        description: 'Deprecated since v5.0.0: chunker c1 has no overlap. Omit or pass exactly 0 — any other value is rejected.',
        optional: true
      }
    },
    required: ['documentId'],
  },
};

const chunkDocumentSchema: z.ZodRawShape = {
  documentId: z.string().describe('ID of the stored document to chunk'),
  maxTokens: z.number().optional().default(800).describe('Maximum tokens per chunk (positive integer)'),
  overlap: z.number().optional().default(0).describe('Omit or pass exactly 0. Other values fail.'),
};

export const chunkDocumentTool: ToolDefinition = {
  capability: chunkDocumentCapability,
  description: () => chunkDocumentCapability.description,
  schema: chunkDocumentSchema,
};

// === EMBED CHUNKS TOOL ===

const embedChunksCapability: ToolCapabilityInfo = {
  description:
    'Run after chunkDocument to embed all chunks for vector search and auto-link entities. Check counts ' +
    'and errors. hybridSearch can also find lexical matches without vectors.',
  parameters: {
    type: 'object',
    properties: {
      documentId: {
        type: 'string',
        description: 'ID of the document whose chunks to embed'
      }
    },
    required: ['documentId'],
  },
};

const embedChunksSchema: z.ZodRawShape = {
  documentId: z.string().describe('ID of the document whose chunks to embed'),
};

export const embedChunksTool: ToolDefinition = {
  capability: embedChunksCapability,
  description: () => embedChunksCapability.description,
  schema: embedChunksSchema,
  annotations: { idempotentHint: true },
};

// === EXTRACT TERMS TOOL ===

const extractTermsCapability: ToolCapabilityInfo = {
  description:
    'Find candidate terms in a stored document, including Korean words of two or more syllables. Review ' +
    'them before calling createEntities. Creates no entities.',
  parameters: {
    type: 'object',
    properties: {
      documentId: {
        type: 'string',
        description: 'ID of the document to extract terms from'
      },
      minLength: {
        type: 'number',
        description: 'Minimum term length (default: 3)',
        optional: true
      },
      includeCapitalized: {
        type: 'boolean',
        description: 'Include capitalized words as potential entities (default: true)',
        optional: true
      },
      customPatterns: {
        type: 'array',
        description: 'Custom regex patterns for domain-specific terms (optional)',
        items: { type: 'string' },
        optional: true
      }
    },
    required: ['documentId'],
  },
};

const extractTermsSchema: z.ZodRawShape = {
  documentId: z.string().describe('ID of the document to extract terms from'),
  minLength: z.number().default(3).optional().describe('Minimum length for capitalized phrases and custom matches'),
  includeCapitalized: z.boolean().default(true).optional().describe('Include capitalized words and acronyms'),
  customPatterns: z.array(z.string()).optional().describe('Case-insensitive regexes. Invalid patterns are skipped.'),
};

export const extractTermsTool: ToolDefinition = {
  capability: extractTermsCapability,
  description: () => extractTermsCapability.description,
  schema: extractTermsSchema,
};

// === LINK ENTITIES TO DOCUMENT TOOL ===

const linkEntitiesToDocumentCapability: ToolCapabilityInfo = {
  description:
    'Link existing entities only to chunks containing their names for graph reranking. Store and chunk ' +
    'the document first. Missing entities are skipped.',
  parameters: {
    type: 'object',
    properties: {
      documentId: {
        type: 'string',
        description: 'ID of the document to link entities to'
      },
      entityNames: {
        type: 'array',
        description: 'Names of entities to link to the document',
        items: { type: 'string' }
      }
    },
    required: ['documentId', 'entityNames'],
  },
};

const linkEntitiesToDocumentSchema: z.ZodRawShape = {
  documentId: z.string().describe('ID of the document to link entities to'),
  entityNames: z.array(z.string()).describe('Names of entities to link to the document'),
};

export const linkEntitiesToDocumentTool: ToolDefinition = {
  capability: linkEntitiesToDocumentCapability,
  description: () => linkEntitiesToDocumentCapability.description,
  schema: linkEntitiesToDocumentSchema,
  annotations: { idempotentHint: true },
};

// === GET KNOWLEDGE GRAPH STATS TOOL ===

const getStatsCapability: ToolCapabilityInfo = {
  description:
    'Inspect entity and relation counts by type, document and chunk totals, server.version, ' +
    'server.model_state and server.calendar_timezone. Under server.coverage check chunk.missing and entity.missing for vector gaps ' +
    '(null on error).',
  parameters: {
    type: 'object',
    properties: {},
    required: [],
  },
};

const getStatsSchema: z.ZodRawShape = {};

export const getKnowledgeGraphStatsTool: ToolDefinition = {
  capability: getStatsCapability,
  description: () => getStatsCapability.description,
  schema: getStatsSchema,
  annotations: { readOnlyHint: true },
};

// === DELETE DOCUMENT(S) TOOL ===

const deleteDocumentsCapability: ToolCapabilityInfo = {
  description:
    'Verify IDs with listDocuments. Permanently deletes documents, chunks, vectors, entity links and ' +
    'citing evidence chunks. Continues on errors. Check per-ID results and summary counts.',
  parameters: {
    type: 'object',
    properties: {
      documentIds: {
        type: 'array',
        description: 'One ID or a list of IDs',
        items: { type: 'string' }
      }
    },
    required: ['documentIds'],
  },
};

const deleteDocumentsSchema: z.ZodRawShape = {
  documentIds: z.union([
    z.string().describe('Single document ID to delete'),
    z.array(z.string()).describe('IDs for bulk deletion')
  ]).describe('One ID or a list of IDs'),
};

export const deleteDocumentsTool: ToolDefinition = {
  capability: deleteDocumentsCapability,
  description: () => deleteDocumentsCapability.description,
  schema: deleteDocumentsSchema,
  annotations: { destructiveHint: true },
};

// === LIST DOCUMENTS TOOL ===

const listDocumentsCapability: ToolCapabilityInfo = {
  description:
    'List all stored IDs and creation times, newest first, even before chunking or embedding. Omits ' +
    'bodies. Check IDs before deletion.',
  parameters: {
    type: 'object',
    properties: {
      includeMetadata: {
        type: 'boolean',
        description: 'Include document metadata in results (default: true)',
        optional: true
      }
    },
    required: [],
  },
};

const listDocumentsSchema: z.ZodRawShape = {
  includeMetadata: z.boolean().default(true).optional().describe('Include document metadata in results'),
};

export const listDocumentsTool: ToolDefinition = {
  capability: listDocumentsCapability,
  description: () => listDocumentsCapability.description,
  schema: listDocumentsSchema,
  annotations: { readOnlyHint: true },
};

// === SYNC DOCUMENT FROM FILE TOOL ===

const syncDocumentFromFileCapability: ToolCapabilityInfo = {
  description:
    'The server reads the UTF-8 file outside the calling model context. One call handles delete, store, chunk, ' +
    'embed and link. A full sync recreates the document and auto-links entities. Custom metadata ' +
    'not passed again is lost. If content_hash is ' +
    'unchanged and chunks exist, this call skips replacement even if metadata, entityNames or chunkParams ' +
    'change. It repairs or queues missing vectors in place unless embedding is disabled. Returns byte, ' +
    'chunk, embedding and link counts without chunk text. Check embedding_status and zero-link warnings. After a ' +
    'client timeout the server may still finish. Repeat the same call later. It returns unchanged if done.',
  parameters: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Absolute path of the file to sync. Content is read server-side and never routed through the model context.'
      },
      documentId: {
        type: 'string',
        description: 'RAG document ID to (re)create from the file'
      },
      metadata: {
        type: 'object',
        description: 'Defaults source to path and updated to today. Caller values override both. The server always overwrites content_hash.',
        additionalProperties: true,
        optional: true
      },
      content: {
        type: 'string',
        description: 'Optional content override; if provided, this is stored instead of reading the file',
        optional: true
      },
      entityNames: {
        type: 'array',
        description: 'Link existing entities explicitly only to chunks where each name appears. A nonempty list suppresses the zero-link warning.',
        items: { type: 'string' },
        optional: true
      },
      chunkParams: {
        type: 'object',
        description: 'Positive integer maxTokens. Omit overlap or pass 0. Other values fail.',
        additionalProperties: true,
        optional: true
      }
    },
    required: ['path', 'documentId'],
  },
};

const syncDocumentFromFileSchema: z.ZodRawShape = {
  path: z.string().describe('Absolute file path'),
  documentId: z.string().describe('RAG document ID to (re)create from the file'),
  metadata: z.record(z.any()).optional().describe(syncDocumentFromFileCapability.parameters.properties.metadata.description),
  content: z.string().optional().describe('Override file text and skip reading path'),
  excludePattern: z.union([z.string(), z.array(z.string())]).optional().describe('Strip regex matches from file or content before hashing, byte counts and chunking. Global dotAll spans lines. Invalid patterns fail the call.'),
  entityNames: z.array(z.string()).optional().describe(syncDocumentFromFileCapability.parameters.properties.entityNames.description),
  chunkParams: z.record(z.any()).optional().describe(syncDocumentFromFileCapability.parameters.properties.chunkParams.description),
};

export const syncDocumentFromFileTool: ToolDefinition = {
  capability: syncDocumentFromFileCapability,
  description: () => syncDocumentFromFileCapability.description,
  schema: syncDocumentFromFileSchema,
  annotations: { idempotentHint: true },
};

// Export all RAG tools
export const ragTools = {
  storeDocument: storeDocumentTool,
  chunkDocument: chunkDocumentTool,
  embedChunks: embedChunksTool,
  extractTerms: extractTermsTool,
  linkEntitiesToDocument: linkEntitiesToDocumentTool,
  getKnowledgeGraphStats: getKnowledgeGraphStatsTool,
  deleteDocuments: deleteDocumentsTool,
  listDocuments: listDocumentsTool,
  syncDocumentFromFile: syncDocumentFromFileTool,
};