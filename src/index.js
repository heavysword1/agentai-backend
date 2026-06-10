require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), override: true });
const express = require('express');
const { x402Logger } = require('/root/x402-activity-monitor');
const cors = require('cors');
const { paymentMiddleware, x402ResourceServer } = require('@x402/express');
const { bazaarResourceServerExtension } = require('@x402/extensions');
const { ExactEvmScheme } = require('@x402/evm/exact/server');
const { HTTPFacilitatorClient } = require('@x402/core/server');

const papersRouter          = require('./routes/papers');
const arxivRouter           = require('./routes/arxiv');
const dblpRouter            = require('./routes/dblp');
const semanticScholarRouter = require('./routes/semantic-scholar');
const pubmedRouter          = require('./routes/pubmed');
const crossrefRouter        = require('./routes/crossref');
const mcpRouter = require('./routes/mcp');

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());
app.use(x402Logger('agentai-backend'));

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
      },

      'GET /x402/ai/semantic-scholar': {
        accepts: [{ scheme: 'exact', price: '$0.002', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Semantic Scholar — 200M+ papers with citation graphs, open-access PDFs, and author profiles.',
        extensions: { bazaar: { info: {
          description: 'Search 200M+ academic papers across all disciplines. Returns citation counts, open-access PDFs, and supports citation/reference graph traversal.',
          input: { type: 'http', method: 'GET',
            queryParams: { q: 'large language model', limit: '10' },
            schema: { properties: {
              q: { type: 'string', description: 'Search query' },
              limit: { type: 'string', description: 'Results (max 20)' },
              year_min: { type: 'string', description: 'Filter by minimum year' },
              mode: { type: 'string', description: 'search (default) | citations | references' },
              paper_id: { type: 'string', description: 'Paper ID for citations/references mode' }
            }, required: [] }
          },
          output: { example: { success: true, query: 'large language model', count: 5, papers: [{ title: 'GPT-4 Technical Report', year: 2023, citationCount: 4200, openAccess: true }], source: 'Semantic Scholar (200M+ papers)' } }
        }}}
      },

      'GET /x402/ai/pubmed': {
        accepts: [{ scheme: 'exact', price: '$0.002', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'PubMed/NCBI biomedical research — 34M+ citations with full abstracts.',
        extensions: { bazaar: { info: {
          description: 'Search PubMed for biomedical research. Returns titles, authors, journals. Add type=abstract&pmid=<id> for full abstract.',
          input: { type: 'http', method: 'GET',
            queryParams: { q: 'CRISPR gene editing', limit: '5' },
            schema: { properties: {
              q: { type: 'string', description: 'Biomedical search query' },
              limit: { type: 'string', description: 'Results (max 15)' },
              year: { type: 'string', description: 'Year filter e.g. 2024' },
              type: { type: 'string', description: 'search (default) | abstract (needs pmid)' },
              pmid: { type: 'string', description: 'PubMed ID for fetching single abstract' }
            }, required: [] }
          },
          output: { example: { success: true, query: 'CRISPR', count: 5, papers: [{ pmid: '37001234', title: 'CRISPR therapeutic applications', journal: 'Nature Medicine', year: '2024' }], source: 'PubMed/NCBI (34M+ citations)' } }
        }}}
      },

      'GET /x402/ai/crossref': {
        accepts: [{ scheme: 'exact', price: '$0.001', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'CrossRef DOI lookup and search — 150M+ DOIs with citation counts and journal metadata.',
        extensions: { bazaar: { info: {
          description: 'Look up any paper by DOI or search CrossRef. Returns citation counts, journal names, publisher info.',
          input: { type: 'http', method: 'GET',
            queryParams: { doi: '10.1038/nature12373' },
            schema: { properties: {
              doi: { type: 'string', description: 'DOI e.g. 10.1038/nature12373' },
              q: { type: 'string', description: 'Free-text search (alternative to doi)' },
              limit: { type: 'string', description: 'Results for search (max 20)' },
              type: { type: 'string', description: 'Filter: journal-article | conference-paper' },
              year: { type: 'string', description: 'Min publication year' }
            }, required: [] }
          },
          output: { example: { success: true, doi: '10.1038/nature12373', title: 'CRISPR-Cas9', citedByCount: 12500, year: 2013, source: 'CrossRef' } }
        }}}
      },

      'GET /x402/ai/arxiv/paper': {
        accepts: [{ scheme: 'exact', price: '$0.001', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Fetch full arXiv paper metadata — complete abstract, all authors, categories, DOI, and PDF link.',
        extensions: { bazaar: { info: {
          description: 'Get full metadata for a single arXiv paper: untruncated abstract, all authors, categories, DOI if published, and direct PDF URL.',
          input: { type: 'http', method: 'GET',
            queryParams: { arxiv_id: '2301.07041' },
            schema: { properties: {
              arxiv_id: { type: 'string', description: 'arXiv paper ID e.g. 2301.07041' }
            }, required: ['arxiv_id'] }
          },
          output: { example: { success: true, arxiv_id: '2301.07041', title: 'InstructBLIP', abstract: '...full abstract...', pdf_url: 'https://arxiv.org/pdf/2301.07041', source: 'arXiv.org' } }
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
app.use('/x402/ai/semantic-scholar', semanticScholarRouter);
app.use('/x402/ai/pubmed', pubmedRouter);
app.use('/x402/ai/crossref', crossrefRouter);

app.listen(PORT, () => console.log(`AgentAI running on port ${PORT}`));
