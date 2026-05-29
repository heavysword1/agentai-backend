require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), override: true });
const express = require('express');
const cors = require('cors');
const { paymentMiddleware, x402ResourceServer } = require('@x402/express');
const { bazaarResourceServerExtension } = require('@x402/extensions');
const { ExactEvmScheme } = require('@x402/evm/exact/server');
const { HTTPFacilitatorClient } = require('@x402/core/server');

const papersRouter = require('./routes/papers');
const arxivRouter = require('./routes/arxiv');
const dblpRouter = require('./routes/dblp');
const mcpRouter = require('./routes/mcp');

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3024;
const PAY_TO = process.env.PAY_TO_ADDRESS || '0x24FAcafEB49b4e3FACF0B3e69604A2F4640c9bf2';
const X402_NETWORK = process.env.X402_NETWORK || 'eip155:8453';
const FACILITATOR_URL = process.env.FACILITATOR_URL || 'https://x402.org/facilitator';

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'agentai', port: PORT }));
app.get('/.well-known/oauth-protected-resource', (req, res) => {
  res.json({ resource: 'https://ai.memoryapi.org/mcp', authorization_servers: [], bearer_methods_supported: [], resource_documentation: 'https://memoryapi.org' });
});
app.get('/.well-known/oauth-authorization-server', (req, res) => {
  res.status(404).json({ error: 'No OAuth required.' });
});
app.get('/openapi.json', (req, res) => res.sendFile(require('path').join(__dirname, 'openapi.json')));

app.use('/mcp', mcpRouter);

try {
  const { createFacilitatorConfig } = require('@coinbase/x402');
  const rawConfig = createFacilitatorConfig(process.env.CDP_API_KEY_NAME, process.env.CDP_API_KEY_PRIVATE_KEY);
  const facilitatorClient = new HTTPFacilitatorClient({ url: rawConfig.url, createAuthHeaders: rawConfig.createAuthHeaders });
  const x402Server = new x402ResourceServer(facilitatorClient)
    .register(X402_NETWORK, new ExactEvmScheme())
    .registerExtension(bazaarResourceServerExtension);

  app.use(paymentMiddleware(
    {
      'GET /x402/ai/papers': {
        accepts: [{ scheme: 'exact', price: '$0.001', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'AI/ML research papers from HuggingFace — trending daily papers or keyword search. Filter by date or query.',
        extensions: { bazaar: { info: {
          description: 'HuggingFace daily AI/ML papers. Get trending papers for any date or search by keyword. Returns upvotes, authors, and arxiv links.',
          input: { type: 'http', method: 'GET',
            queryParams: { type: 'trending', date: '2025-05-28', limit: '10' },
            schema: { properties: {
              type: { type: 'string', description: 'trending or search (default: trending)' },
              q: { type: 'string', description: 'Search query (for type=search)' },
              date: { type: 'string', description: 'Date for trending papers (YYYY-MM-DD)' },
              limit: { type: 'string', description: 'Results count (max 25)' }
            }, required: [] }
          },
          output: { example: { success: true, type: 'trending', date_or_query: '2025-05-28', count: 10, papers: [{ id: '2505.12345', title: 'Example Paper', upvotes: 42, authors: ['Alice', 'Bob'], url: 'https://huggingface.co/papers/2505.12345' }], source: 'HuggingFace Papers' } }
        }}}
      },

      'GET /x402/ai/arxiv': {
        accepts: [{ scheme: 'exact', price: '$0.001', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'arXiv AI/ML paper search — recent submissions by keyword and category (cs.AI, cs.LG, cs.CL, cs.CV, cs.RO, stat.ML).',
        extensions: { bazaar: { info: {
          description: 'Search arXiv for the latest AI/ML research papers. Filter by keyword and category. Returns abstracts, authors, and links.',
          input: { type: 'http', method: 'GET',
            queryParams: { q: 'large language model', category: 'cs.LG', limit: '10' },
            schema: { properties: {
              q: { type: 'string', description: 'Keyword search query' },
              category: { type: 'string', description: 'cs.AI, cs.LG, cs.CL, cs.CV, cs.RO, stat.ML' },
              limit: { type: 'string', description: 'Results count (max 20)' }
            }, required: [] }
          },
          output: { example: { success: true, query: 'large language model', category: 'cs.LG', count: 10, papers: [{ arxiv_id: '2505.12345', title: 'LLM Paper', summary: 'Abstract...', published: '2025-05-28', authors: ['Alice', 'Bob'], url: 'https://arxiv.org/abs/2505.12345' }], source: 'arXiv.org' } }
        }}}
      },

      'GET /x402/ai/dblp': {
        accepts: [{ scheme: 'exact', price: '$0.001', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'DBLP computer science bibliography search — find publications or researchers by name.',
        extensions: { bazaar: { info: {
          description: 'Search DBLP CS bibliography for publications or authors. Find papers by topic or look up a researcher\'s publication record.',
          input: { type: 'http', method: 'GET',
            queryParams: { q: 'transformer attention', limit: '10' },
            schema: { properties: {
              q: { type: 'string', description: 'Publication search query' },
              author: { type: 'string', description: 'Search by author name (overrides q)' },
              limit: { type: 'string', description: 'Results count (max 25)' }
            }, required: [] }
          },
          output: { example: { success: true, query: 'transformer attention', type: 'publications', count: 10, results: [{ title: 'Attention is All You Need', year: '2017', venue: 'NeurIPS', authors: ['Vaswani', 'Shazeer'], url: 'https://dblp.org/rec/conf/nips/VaswaniSPUJGKP17' }], source: 'DBLP Computer Science Bibliography' } }
        }}}
      }
    },
    x402Server,
    { afterSettle: (req, res, next, s) => { const e = s?.extensionResponses; if (e) console.log('[CDP] EXTENSION-RESPONSES:', JSON.stringify(e)); next(); } },
    null, true
  ));

  console.log('✅ x402 payment middleware registered');
} catch (err) {
  console.warn('⚠️  x402 middleware skipped:', err.message);
}

app.use('/x402/ai/papers', papersRouter);
app.use('/x402/ai/arxiv', arxivRouter);
app.use('/x402/ai/dblp', dblpRouter);

app.listen(PORT, () => console.log(`AgentAI running on port ${PORT}`));
