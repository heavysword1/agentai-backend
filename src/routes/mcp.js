const express = require('express');
const axios = require('axios');
const router = express.Router();

const TOOLS = [
  {
    name: 'get_ai_papers',
    description: 'Get trending or searched AI/ML research papers from HuggingFace Papers. Returns trending papers for a given date or search results by keyword.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', description: 'trending or search (default: trending)', default: 'trending' },
        q: { type: 'string', description: 'Search query (for type=search)' },
        date: { type: 'string', description: 'Date for trending papers (YYYY-MM-DD, default: yesterday)' },
        limit: { type: 'number', description: 'Number of results (max 25)', default: 10 }
      }
    }
  },
  {
    name: 'search_arxiv_ai',
    description: 'Search arXiv for AI/ML papers by keyword and category. Returns recent submissions sorted by date.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Keyword search query', default: 'large language model' },
        category: { type: 'string', description: 'arXiv category: cs.AI, cs.LG, cs.CL, cs.CV, cs.RO, stat.ML (default: cs.LG)', default: 'cs.LG' },
        limit: { type: 'number', description: 'Number of results (max 20)', default: 10 }
      }
    }
  },
  {
    name: 'search_dblp',
    description: 'Search DBLP computer science bibliography for publications or authors. Free, no key required.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Publication search query', default: 'transformer attention' },
        author: { type: 'string', description: 'Search by author name instead of publication title' },
        limit: { type: 'number', description: 'Number of results (max 25)', default: 10 }
      }
    }
  }
];

async function executeTool(name, args) {
  const base = `http://localhost:${process.env.PORT || 3024}`;

  switch (name) {
    case 'get_ai_papers': {
      const { type = 'trending', q = '', date, limit = 10 } = args;
      const params = { type, limit };
      if (q) params.q = q;
      if (date) params.date = date;
      const { data } = await axios.get(`${base}/x402/ai/papers`, { params, timeout: 20000 });
      return data;
    }
    case 'search_arxiv_ai': {
      const { q = 'large language model', category = 'cs.LG', limit = 10 } = args;
      const { data } = await axios.get(`${base}/x402/ai/arxiv`, { params: { q, category, limit }, timeout: 20000 });
      return data;
    }
    case 'search_dblp': {
      const { q = 'transformer attention', author, limit = 10 } = args;
      const params = { q, limit };
      if (author) params.author = author;
      const { data } = await axios.get(`${base}/x402/ai/dblp`, { params, timeout: 20000 });
      return data;
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

router.get('/', (req, res) => {
  res.json({ name: 'AgentAI', version: '1.0.0', transport: 'http', protocol: 'mcp', tools: TOOLS.map(t => t.name) });
});

router.post('/', async (req, res) => {
  const { method, params, id } = req.body;
  try {
    let result;
    switch (method) {
      case 'initialize':
        result = { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'AgentAI', version: '1.0.0' } };
        break;
      case 'tools/list':
        result = { tools: TOOLS };
        break;
      case 'tools/call': {
        const { name, arguments: args = {} } = params;
        const toolResult = await executeTool(name, args);
        result = { content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }] };
        break;
      }
      default:
        return res.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
    }
    res.json({ jsonrpc: '2.0', id, result });
  } catch (err) {
    res.json({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message } });
  }
});

module.exports = router;
