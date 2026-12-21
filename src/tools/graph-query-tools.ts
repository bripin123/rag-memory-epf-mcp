import { z } from 'zod';
import { ToolDefinition, ToolCapabilityInfo, ToolRegistrationDescription } from './types.js';

// === READ GRAPH TOOL ===

const readGraphCapability: ToolCapabilityInfo = {
  description: 'Read and retrieve the entire knowledge graph structure',
  parameters: {
    type: 'object',
    properties: {},
    required: [],
  },
};

const readGraphDescription: ToolRegistrationDescription = () => `<description>
Read and retrieve the complete knowledge graph structure including all entities and relationships.
**Provides comprehensive view of your entire knowledge base structure.**
Essential for understanding graph composition, debugging, and exporting knowledge.
</description>

<importantNotes>
- (!important!) **Returns complete graph** - may be large for extensive knowledge bases
- (!important!) Includes all entities with their observations and metadata
- (!important!) Shows all relationships with their types and directions
- (!important!) **Use with caution** on very large graphs - consider search_nodes for targeted queries
</importantNotes>

<whenToUseThisTool>
- When you need a complete overview of your knowledge graph
- For debugging relationship structures and entity compositions
- **Before major restructuring** - to understand current state
- When exporting knowledge graph data to other systems
- For generating comprehensive reports or visualizations
- When validating graph integrity and completeness
</whenToUseThisTool>

<features>
- Complete entity enumeration with full details
- Comprehensive relationship mapping with types
- Structured output suitable for processing or visualization
- Includes entity observations and metadata
- Shows relationship directionality and semantics
- Real-time reflection of current graph state
</features>

<bestPractices>
- Use search_nodes or open_nodes for large graphs to avoid overwhelming output
- Consider filtering results post-retrieval for specific analysis needs
- Cache results if doing multiple operations on static graph state
- Use for periodic backup or version control of knowledge structure
- Combine with statistics tools for comprehensive analysis
- Consider performance impact on very large graphs
</bestPractices>

<parameters>
- None required - returns complete knowledge graph structure
</parameters>

<examples>
- Complete export: {} (no parameters needed)
- Pre-analysis snapshot: {} (capture current state before modifications)
- Debug investigation: {} (understand full graph structure for troubleshooting)
</examples>`;

const readGraphSchema: z.ZodRawShape = {};

export const readGraphTool: ToolDefinition = {
  capability: readGraphCapability,
  description: readGraphDescription,
  schema: readGraphSchema,
  annotations: { readOnlyHint: true },
};

// === SEARCH NODES TOOL ===

const searchNodesCapability: ToolCapabilityInfo = {
  description: 'Search for entities in the knowledge graph using semantic vector similarity with optional temporal filtering',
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

const searchNodesDescription: ToolRegistrationDescription = () => `<description>
Search for specific nodes (entities) in the knowledge graph using semantic vector similarity.
**Perfect for intelligent entity discovery using natural language queries.**
Uses semantic embeddings to find conceptually similar entities, even without exact keyword matches.
</description>

<importantNotes>
- (!important!) **Semantic vector search** - finds conceptually similar entities, not just keyword matches
- (!important!) **Requires entity embeddings** - run embedAllEntities first for existing entities
- (!important!) **Returns similarity scores** with matching entities and their relationships
- (!important!) More intelligent than traditional pattern matching - understands context and meaning
</importantNotes>

<whenToUseThisTool>
- When looking for entities conceptually related to your query
- **Before creating new entities** - to discover existing similar concepts
- When exploring knowledge domains using natural language
- For intelligent entity discovery without knowing exact names
- When building semantic subgraphs around particular concepts
- For content-aware entity exploration and research
</whenToUseThisTool>

<features>
- Semantic similarity search using sentence transformers
- Natural language query processing for entity discovery
- Similarity scoring for result ranking and relevance
- Returns complete entity information including observations
- Includes relationships between semantically similar entities
- Configurable result limits for focused or broad exploration
</features>

<bestPractices>
- Use natural language descriptions rather than exact keywords
- Try conceptual queries like "artificial intelligence frameworks" or "database technologies"
- Start with broader queries, then refine based on similarity scores
- Ensure entities have embeddings (use embedAllEntities for existing entities)
- Review similarity scores to understand conceptual relevance
- Combine with openNodes for detailed analysis of interesting findings
</bestPractices>

<parameters>
- query: Natural language search query for semantic entity discovery (string, required)
- limit: Maximum number of similar entities to return, default 10 (number, optional)
- since: Filter entities created on or after this date/time in ISO 8601 format (string, optional)
- until: Filter entities created on or before this date/time in ISO 8601 format (string, optional)
</parameters>

<examples>
- Conceptual search: {"query": "machine learning frameworks", "limit": 5}
- Technology discovery: {"query": "web development tools"}
- Domain exploration: {"query": "quantum physics concepts", "limit": 15}
- Semantic similarity: {"query": "data visualization libraries"}
- Research queries: {"query": "renewable energy technologies"}
</examples>`;

const searchNodesSchema: z.ZodRawShape = {
  query: z.string().describe('Natural language search query for semantic entity discovery'),
  limit: z.number().optional().default(10).describe('Maximum number of similar entities to return'),
  since: z.string().optional().describe('Filter entities created on or after this date/time (ISO 8601 format, e.g. "2025-01-01")'),
  until: z.string().optional().describe('Filter entities created on or before this date/time (ISO 8601 format, e.g. "2025-12-31")'),
};

export const searchNodesTool: ToolDefinition = {
  capability: searchNodesCapability,
  description: searchNodesDescription,
  schema: searchNodesSchema,
  annotations: { readOnlyHint: true },
};

// === OPEN NODES TOOL ===

const openNodesCapability: ToolCapabilityInfo = {
  description: 'Retrieve specific entities and their relationships by exact names',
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

const openNodesDescription: ToolRegistrationDescription = () => `<description>
Retrieve specific entities and their interconnected relationships by providing exact entity names.
**Ideal for focused analysis of known entities and their connection patterns.**
Returns detailed subgraph showing how specified entities relate to each other.
</description>

<importantNotes>
- (!important!) **Requires exact entity names** - use search_nodes first if uncertain
- (!important!) Returns entities with full details and observations
- (!important!) **Shows relationships between specified entities** - perfect for connection analysis
- (!important!) More precise than search - use when you know exactly what you want
</importantNotes>

<whenToUseThisTool>
- When you have specific entity names and want detailed information
- **For analyzing relationships** between known entities
- When building focused subgraphs around particular entities
- For validating specific entity data and connections
- When following up on search results with detailed exploration
- For debugging specific entity or relationship issues
</whenToUseThisTool>

<features>
- Exact entity retrieval by name
- Complete entity details including all observations
- Relationship mapping between specified entities
- Structured output showing entity interconnections
- Efficient lookup for known entity names
- Suitable for building focused knowledge subsets
</features>

<bestPractices>
- Use exact entity names as they appear in your knowledge graph
- Combine related entities in single request for relationship analysis
- Use after search_nodes to explore interesting findings in detail
- Verify entity names if you get empty results
- Group logically related entities for coherent subgraph analysis
- Use for validating entity relationships and data quality
</bestPractices>

<parameters>
- names: Array of exact entity names to retrieve with relationships (string[], required)
</parameters>

<examples>
- Single entity: {"names": ["Albert Einstein"]}
- Related entities: {"names": ["React", "JavaScript", "Facebook"]}
- Research analysis: {"names": ["Machine Learning", "Neural Networks", "Deep Learning"]}
- Validation check: {"names": ["Entity1", "Entity2", "Entity3"]}
</examples>`;

const openNodesSchema: z.ZodRawShape = {
  names: z.array(z.string()).describe('Array of exact entity names to retrieve with their relationships'),
};

export const openNodesTool: ToolDefinition = {
  capability: openNodesCapability,
  description: openNodesDescription,
  schema: openNodesSchema,
  annotations: { readOnlyHint: true },
};

// === DELETE ENTITIES TOOL ===

const deleteEntitiesCapability: ToolCapabilityInfo = {
  description: 'Delete multiple entities and their associated relationships from the knowledge graph',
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

const deleteEntitiesDescription: ToolRegistrationDescription = () => `<description>
Delete multiple entities and their associated relationships from the knowledge graph.
**Permanent operation that removes entities and all their connections.**
Use with caution as this operation cannot be undone and affects graph structure.
</description>

<importantNotes>
- (!important!) **Permanent deletion** - cannot be undone without backup
- (!important!) **Removes all relationships** involving the deleted entities
- (!important!) Affects graph connectivity - may orphan related entities
- (!important!) **Use search_nodes first** to verify entities before deletion
</importantNotes>

<whenToUseThisTool>
- When removing obsolete or incorrect entities from your graph
- **After careful verification** of entities to be deleted
- When cleaning up duplicate or redundant entities
- When restructuring knowledge domains
- When removing entities that are no longer relevant
- For knowledge base maintenance and cleanup operations
</whenToUseThisTool>

<features>
- Batch deletion of multiple entities
- Automatic cleanup of associated relationships
- Maintains graph integrity after deletion
- Cascading removal of entity references
- Safe handling of dependencies and connections
- Efficient bulk deletion operations
</features>

<bestPractices>
- ALWAYS verify entity names and impact before deletion
- Use search_nodes to understand entity connections first
- Consider archiving instead of deleting for important historical data
- Backup your knowledge graph before major deletion operations
- Delete in small batches for large cleanup operations
- Review relationship impacts on remaining entities
</bestPractices>

<parameters>
- entityNames: Array of exact entity names to delete (string[], required)
</parameters>

<examples>
- Remove duplicates: {"entityNames": ["Duplicate Entity 1", "Duplicate Entity 2"]}
- Clean obsolete: {"entityNames": ["Old Technology", "Deprecated Framework"]}
- Single removal: {"entityNames": ["Incorrect Entity"]}
</examples>`;

const deleteEntitiesSchema: z.ZodRawShape = {
  entityNames: z.array(z.string()).describe('Array of exact entity names to permanently delete'),
};

export const deleteEntitiesTool: ToolDefinition = {
  capability: deleteEntitiesCapability,
  description: deleteEntitiesDescription,
  schema: deleteEntitiesSchema,
  annotations: { destructiveHint: true },
};

// === DELETE RELATIONS TOOL ===

const deleteRelationsCapability: ToolCapabilityInfo = {
  description: 'Delete specific relationships from the knowledge graph while preserving entities',
  parameters: {
    type: 'object',
    properties: {
      relations: {
        type: 'array',
        description: 'Array of specific relationships to delete'
      }
    },
    required: ['relations'],
  },
};

const deleteRelationsDescription: ToolRegistrationDescription = () => `<description>
Delete specific relationships from the knowledge graph while preserving the entities themselves.
**Precise operation for removing incorrect or obsolete connections.**
Allows fine-tuned graph structure modification without losing entity information.
</description>

<importantNotes>
- (!important!) **Entities remain intact** - only relationships are removed
- (!important!) Requires exact relationship specification (from, to, type)
- (!important!) **May affect graph connectivity** - could isolate entities
- (!important!) Permanent operation - verify relationships before deletion
</importantNotes>

<whenToUseThisTool>
- When correcting incorrect relationships between entities
- **For fine-tuning graph structure** without losing entities
- When relationships become obsolete but entities remain valid
- When restructuring relationship types or semantics
- For removing duplicate or redundant relationships
- When debugging relationship connectivity issues
</whenToUseThisTool>

<features>
- Precise relationship removal by exact specification
- Preserves entities while modifying connections
- Batch deletion of multiple relationships
- Maintains entity integrity during relationship removal
- Supports complex relationship cleanup operations
- Safe handling of graph structure modifications
</features>

<bestPractices>
- Verify relationship details before deletion using search tools
- Consider impact on graph connectivity and traversal paths
- Use read_graph or open_nodes to understand relationship context
- Delete relationships in logical groups for coherent operations
- Test relationship queries after deletion to verify expected behavior
- Document reasons for relationship removal for future reference
</bestPractices>

<parameters>
- relations: Array of relationship objects to delete, each containing:
  - from: Name of the source entity (string, required)
  - to: Name of the target entity (string, required)  
  - relationType: Type of relationship to delete (string, required)
</parameters>

<examples>
- Remove incorrect: {"relations": [{"from": "Entity A", "to": "Entity B", "relationType": "INCORRECT_RELATION"}]}
- Clean duplicates: {"relations": [{"from": "React", "to": "JavaScript", "relationType": "DUPLICATE_USES"}]}
- Restructure: {"relations": [{"from": "Old Connection", "to": "Target", "relationType": "OBSOLETE"}]}
</examples>`;

const deleteRelationsSchema: z.ZodRawShape = {
  relations: z.array(z.object({
    from: z.string().describe('Name of the source entity in the relationship to delete'),
    to: z.string().describe('Name of the target entity in the relationship to delete'),
    relationType: z.string().describe('Type of relationship to delete'),
  })).describe('Array of specific relationships to delete'),
};

export const deleteRelationsTool: ToolDefinition = {
  capability: deleteRelationsCapability,
  description: deleteRelationsDescription,
  schema: deleteRelationsSchema,
  annotations: { destructiveHint: true },
};

// === DELETE OBSERVATIONS TOOL ===

const deleteObservationsCapability: ToolCapabilityInfo = {
  description: 'Delete specific observations from entities while preserving the entities themselves',
  parameters: {
    type: 'object',
    properties: {
      deletions: {
        type: 'array',
        description: 'Array of observation deletions for specific entities'
      }
    },
    required: ['deletions'],
  },
};

const deleteObservationsDescription: ToolRegistrationDescription = () => `<description>
Delete specific observations from entities while preserving the entities and other observations.
**Precise content management for refining entity information.**
Allows selective removal of outdated, incorrect, or redundant observations.
</description>

<importantNotes>
- (!important!) **Entities remain intact** - only specified observations are removed
- (!important!) Requires exact observation text matching
- (!important!) **Other observations preserved** - selective removal only
- (!important!) Use carefully - observations provide entity context and evidence
</importantNotes>

<whenToUseThisTool>
- When removing outdated or incorrect observations from entities
- **For content quality management** and information accuracy
- When observations become irrelevant or superseded
- When correcting entity information without full rebuilding
- For removing duplicate or redundant observations
- When refining entity descriptions for clarity
</whenToUseThisTool>

<features>
- Selective observation removal by exact text matching
- Preserves entities and other observations
- Batch processing of multiple observation deletions
- Maintains entity integrity during content updates
- Supports precise information management
- Safe handling of entity content modifications
</features>

<bestPractices>
- Verify exact observation text before deletion using search or open tools
- Consider whether updating is better than deleting observations
- Remove observations that are clearly incorrect or outdated
- Maintain enough observations to preserve entity context
- Group related observation deletions for coherent operations
- Document reasons for observation removal when significant
</bestPractices>

<parameters>
- deletions: Array of observation deletion objects, each containing:
  - entityName: Name of the entity containing observations to delete (string, required)
  - observations: Array of exact observation texts to remove (string[], required)
</parameters>

<examples>
- Remove outdated: {"deletions": [{"entityName": "Technology X", "observations": ["Discontinued in 2020", "No longer supported"]}]}
- Fix errors: {"deletions": [{"entityName": "Person Y", "observations": ["Incorrect birth year 1980"]}]}
- Clean duplicates: {"deletions": [{"entityName": "Concept Z", "observations": ["Duplicate description text"]}]}
</examples>`;

const deleteObservationsSchema: z.ZodRawShape = {
  deletions: z.array(z.object({
    entityName: z.string().describe('Name of the entity containing observations to delete'),
    observations: z.array(z.string()).describe('Array of exact observation texts to remove'),
  })).describe('Array of observation deletion specifications'),
};

export const deleteObservationsTool: ToolDefinition = {
  capability: deleteObservationsCapability,
  description: deleteObservationsDescription,
  schema: deleteObservationsSchema,
  annotations: { destructiveHint: true },
};

// === EXPORT GRAPH TOOL ===

const exportGraphCapability: ToolCapabilityInfo = {
  description: 'Export the entire knowledge graph including entities, relations, and documents',
  parameters: {
    type: 'object',
    properties: {},
    required: [],
  },
};

const exportGraphDescription: ToolRegistrationDescription = () => `<description>
Export the complete knowledge graph including all entities, relationships, and documents with full metadata.
**Creates a portable snapshot of your entire knowledge base for backup or transfer.**
Returns structured data suitable for importing into another instance.
</description>

<importantNotes>
- (!important!) **Exports all data** - entities, relations, and documents with full details
- (!important!) Includes metadata summary with counts and export timestamp
- (!important!) Output can be used directly with importGraph for restoration
- (!important!) Does NOT include vector embeddings - re-embed after import
</importantNotes>

<whenToUseThisTool>
- When creating backups of your knowledge graph
- Before major restructuring or migration operations
- When transferring knowledge between instances
- For version control of knowledge graph state
- When sharing knowledge bases between projects
</whenToUseThisTool>

<features>
- Complete entity export with observations and metadata
- Full relationship export with confidence scores
- Document export with content and metadata
- Export metadata with timestamp and counts
- Structured JSON output for easy processing
</features>

<bestPractices>
- Export before making destructive changes
- Store exports in version control for history tracking
- Use for periodic backup snapshots
- Verify export completeness using metadata counts
</bestPractices>

<parameters>
- None required - exports complete knowledge graph
</parameters>

<examples>
- Full export: {} (no parameters needed)
- Backup snapshot: {} (capture current state)
</examples>`;

const exportGraphSchema: z.ZodRawShape = {};

export const exportGraphTool: ToolDefinition = {
  capability: exportGraphCapability,
  description: exportGraphDescription,
  schema: exportGraphSchema,
  annotations: { readOnlyHint: true },
};

// === IMPORT GRAPH TOOL ===

const importGraphCapability: ToolCapabilityInfo = {
  description: 'Import entities, relations, and documents into the knowledge graph',
  parameters: {
    type: 'object',
    properties: {
      data: {
        type: 'object',
        description: 'Object containing entities, relations, and/or documents arrays to import'
      },
      merge: {
        type: 'boolean',
        description: 'If true (default), merge with existing data. If false, clear existing data first.',
        default: true
      }
    },
    required: ['data'],
  },
};

const importGraphDescription: ToolRegistrationDescription = () => `<description>
Import entities, relationships, and documents into the knowledge graph from exported data.
**Restores or merges knowledge graph data from a previous export or external source.**
Supports both merge (additive) and replace (clear + import) modes.
</description>

<importantNotes>
- (!important!) **merge=true (default)**: adds new data, skips duplicates (INSERT OR IGNORE for entities/relations)
- (!important!) **merge=false**: clears ALL existing data before importing
- (!important!) Documents use INSERT OR REPLACE - existing documents with same ID will be overwritten
- (!important!) **Re-embed after import** - vector embeddings are not included in exports
</importantNotes>

<whenToUseThisTool>
- When restoring from a backup export
- When merging knowledge from another instance
- When bootstrapping a new knowledge graph with existing data
- When migrating between database versions
- For batch loading pre-structured knowledge
</whenToUseThisTool>

<features>
- Merge mode preserves existing data while adding new entries
- Replace mode provides clean import without conflicts
- Supports partial imports. For relations and observation history, include original entity rows with IDs and names, and all referenced roots and revisions.
- Reports imported and skipped counts for verification
- Supports the full exportGraph format, including the v13 observation lifecycle tables
  (revision history, provenance and events survive a round-trip)
</features>

<bestPractices>
- Always export current data before importing with merge=false
- Verify import counts match expected data
- Run embedAllEntities after import to generate embeddings
- Use merge=true for incremental knowledge addition
- Use merge=false only for full restoration from backup
</bestPractices>

<parameters>
- data: Object containing arrays to import (object, required):
  - entities: Array of entity objects with id, name, entityType, observations, metadata, created_at
  - relations: Array of relation objects with id, source_entity, target_entity, relationType, confidence, metadata, created_at
  - documents: Array of document objects with id, content, metadata, created_at
- merge: If true (default), merge with existing data. If false, clear existing data first (boolean, optional)
</parameters>

<examples>
- Merge import: {"data": {"entities": [...], "relations": [...]}, "merge": true}
- Full replace: {"data": {"entities": [...], "relations": [...], "documents": [...]}, "merge": false}
- Entities only: {"data": {"entities": [{"id": "abc", "name": "Test", "entityType": "CONCEPT", "observations": ["fact1"]}]}}
</examples>`;

// dump 의 행은 객체다. z.any() 로 두면 광고 스키마에 type:'string' fallback 으로 나가
// listTools 계약이 실제 입력과 어긋난다. z.record 는 "문자열 키를 가진 객체"로 광고되고
// 비객체 입력을 거부한다(advisor beta r3 남은 P2).
const dumpRow = () => z.record(z.any());

const importGraphSchema: z.ZodRawShape = {
  data: z.object({
    entities: z.array(dumpRow()).optional().describe('Array of entity objects to import'),
    relations: z.array(dumpRow()).optional().describe('Array of relation objects to import'),
    documents: z.array(dumpRow()).optional().describe('Array of document objects to import'),
    // v13: 이 네 배열이 스키마에 없으면 z.object().parse() 가 조용히 버린다. 그러면
    // exportGraph 가 낸 완전한 dump 를 MCP 로 되돌릴 때 revision history·provenance·
    // event log 가 전부 사라지고 legacy 관찰로 재생성된다 — 백업/복원이 조용히
    // 손실 연산이 된다(advisor beta 발견 1, MCP 왕복으로 실측).
    observation_roots: z.array(dumpRow()).optional()
      .describe('Array of observation root rows (v13 lifecycle). Required to preserve history on restore'),
    entity_observations: z.array(dumpRow()).optional()
      .describe('Array of observation revision rows (v13 lifecycle)'),
    observation_sources: z.array(dumpRow()).optional()
      .describe('Array of observation provenance rows (v13 lifecycle)'),
    observation_events: z.array(dumpRow()).optional()
      .describe('Array of observation event rows (v13 lifecycle)'),
    metadata: z.record(z.any()).optional()
      .describe('Export metadata (exportedAt, version, counts). Ignored on import'),
  // strict: dump 의 모든 정상 키를 위에 열거했으므로, 모르는 키는 **거부**한다.
  // 기본 strip 은 모르는 테이블을 조용히 버리고(그게 lifecycle 4배열에서 실제로
  // 일어난 일이다), passthrough 는 그것을 manager 까지 흘려보내 거기서 다시 조용히
  // 무시된다 — 둘 다 같은 미래 데이터 손실 경로다. 지원하지 않는 dump 는 크게 실패해야
  // 운영자가 엔진을 올린다(advisor beta r3).
  }).strict().describe('A graph dump as produced by exportGraph, including the v13 observation lifecycle tables'),
  merge: z.boolean().optional().default(true).describe('If true (default), merge with existing data. If false, clear existing data first.'),
};

export const importGraphTool: ToolDefinition = {
  capability: importGraphCapability,
  description: importGraphDescription,
  schema: importGraphSchema,
  annotations: { destructiveHint: true },
};

// === GET NEIGHBORS TOOL ===

const getNeighborsCapability: ToolCapabilityInfo = {
  description: 'Multi-hop graph traversal from seed entities with cycle detection and path tracking',
  parameters: {
    type: 'object',
    properties: {
      entityNames: {
        type: 'array',
        description: 'Array of entity names to start traversal from'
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

const getNeighborsDescription: ToolRegistrationDescription = () => `<description>
Perform multi-hop graph traversal starting from one or more seed entities.
**Discovers connected entities, relationships, and shortest paths up to a configurable depth.**
Uses recursive CTE with cycle detection for efficient and safe graph exploration.
</description>

<importantNotes>
- (!important!) **Multi-hop traversal** - follows relationships bidirectionally up to the specified depth
- (!important!) **Cycle detection** built-in - will not revisit entities already in the traversal path
- (!important!) **Depth capped at 5** to prevent runaway queries on large graphs
- (!important!) Returns entities with discovery depth, relations with depth, and shortest paths
</importantNotes>

<whenToUseThisTool>
- When exploring the neighborhood around specific entities
- **For discovering indirect connections** between entities (2+ hops away)
- When building local subgraphs for context around known entities
- For finding shortest paths between related concepts
- When analyzing relationship chains and dependency graphs
- For impact analysis - understanding what entities are connected within N hops
</whenToUseThisTool>

<features>
- Bidirectional relationship traversal (follows both incoming and outgoing edges)
- Configurable traversal depth (1-5 hops)
- Optional relationship type filtering for focused traversal
- Cycle detection prevents infinite loops
- Returns discovery depth for each entity and relation
- Shortest path tracking from seed entities to discovered entities
- Efficient recursive CTE-based implementation
</features>

<bestPractices>
- Start with depth=1 and increase if more context is needed
- Use relationType filter to follow only specific relationship types
- Combine with openNodes for detailed information on discovered entities
- Use for impact analysis before making changes to key entities
- Review paths to understand how distant entities are connected
- For large graphs, keep depth low (1-2) to limit result size
</bestPractices>

<parameters>
- entityNames: Array of entity names to start traversal from (string[], required)
- depth: Maximum traversal depth, 1-5, default 1 (number, optional)
- relationType: Filter to only follow relationships of this type (string, optional)
</parameters>

<examples>
- Direct neighbors: {"entityNames": ["Machine Learning"], "depth": 1}
- Extended network: {"entityNames": ["React", "Vue"], "depth": 2}
- Filtered traversal: {"entityNames": ["Database"], "depth": 3, "relationType": "depends_on"}
- Multi-seed: {"entityNames": ["Entity A", "Entity B", "Entity C"], "depth": 2}
</examples>`;

const getNeighborsSchema: z.ZodRawShape = {
  entityNames: z.array(z.string()).describe('Array of entity names to start traversal from'),
  depth: z.number().optional().default(1).describe('Maximum traversal depth (1-5, default 1)'),
  relationType: z.string().optional().describe('Optional relationship type filter - only follow relationships of this type'),
};

export const getNeighborsTool: ToolDefinition = {
  capability: getNeighborsCapability,
  description: getNeighborsDescription,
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