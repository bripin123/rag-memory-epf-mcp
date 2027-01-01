import { z } from 'zod';
import { ToolDefinition, ToolCapabilityInfo } from './types.js';

// === GET GRAPH METRICS TOOL ===

const getGraphMetricsCapability: ToolCapabilityInfo = {
  description:
    'Compute centrality on the undirected relationship graph in memory. Find hubs by degree, bridges by ' +
    'betweenness, nearby nodes by closeness and influential nodes by PageRank.',
  parameters: {
    type: 'object',
    properties: {
      entityNames: {
        type: 'array',
        description: 'Entity names to calculate metrics for. If empty, returns top entities by each metric.',
        items: { type: 'string' },
      },
      metrics: {
        type: 'array',
        description: 'Which metrics to compute: degree, betweenness, closeness, pagerank',
        items: { type: 'string' },
      },
      limit: {
        type: 'number',
        description: 'Max entities to return when entityNames is empty (default 10)',
        default: 10,
      },
    },
    required: [],
  },
};

const getGraphMetricsSchema: z.ZodRawShape = {
  entityNames: z.array(z.string().describe('Entity name')).optional().describe('Exact names. Omit or pass an empty list for top entities per metric.'),
  metrics: z.array(z.string().describe('Metric name')).optional().describe('Choose degree, betweenness, closeness or pagerank. Omit for all four.'),
  limit: z.number().optional().default(10).describe('Top results per metric without named targets'),
};

export const getGraphMetricsTool: ToolDefinition = {
  capability: getGraphMetricsCapability,
  description: () => getGraphMetricsCapability.description,
  schema: getGraphMetricsSchema,
  annotations: { readOnlyHint: true },
};

// === DETECT COMMUNITIES TOOL ===

const detectCommunitiesCapability: ToolCapabilityInfo = {
  description:
    'Group entities by undirected relationships using Louvain. Returns numbered groups by size with ' +
    'member names and types, modularity and a cross-community edge count.',
  parameters: {
    type: 'object',
    properties: {
      resolution: {
        type: 'number',
        description: 'Resolution parameter for Louvain (higher = more communities). Default: 1.0',
        default: 1.0,
      },
    },
    required: [],
  },
};

const detectCommunitiesSchema: z.ZodRawShape = {
  resolution: z.number().optional().default(1.0).describe('Louvain resolution. Higher values favor smaller groups.'),
};

export const detectCommunitiesTool: ToolDefinition = {
  capability: detectCommunitiesCapability,
  description: () => detectCommunitiesCapability.description,
  schema: detectCommunitiesSchema,
  annotations: { readOnlyHint: true },
};

// === ANALYZE GRAPH STRUCTURE TOOL ===

const analyzeGraphStructureCapability: ToolCapabilityInfo = {
  description:
    'Inspect undirected relationships for fragmentation. Returns density, component sizes, isolated ' +
    'nodes, average clustering, degree statistics and relation type counts. Use getKnowledgeGraphStats ' +
    'for basic counts.',
  parameters: {
    type: 'object',
    properties: {},
    required: [],
  },
};

const analyzeGraphStructureSchema: z.ZodRawShape = {};

export const analyzeGraphStructureTool: ToolDefinition = {
  capability: analyzeGraphStructureCapability,
  description: () => analyzeGraphStructureCapability.description,
  schema: analyzeGraphStructureSchema,
  annotations: { readOnlyHint: true },
};

// === EXPORT ===

export const graphAnalyticsTools = {
  getGraphMetrics: getGraphMetricsTool,
  detectCommunities: detectCommunitiesTool,
  analyzeGraphStructure: analyzeGraphStructureTool,
};
