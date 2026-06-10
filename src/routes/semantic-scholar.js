const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 1800 }); // 30min cache

const BASE = 'https://api.semanticscholar.org/graph/v1';
const FIELDS = 'paperId,title,abstract,year,citationCount,authors,externalIds,openAccessPdf,venue,publicationTypes';

/**
 * GET /x402/ai/semantic-scholar
 * Query params:
 *   q        — search query (default: 'large language model')
 *   limit    — results (max 20, default 10)
 *   year_min — filter by min year (optional)
 *   fields   — 'search' (default) or 'citations' or 'references' (requires paper_id)
 *   paper_id — Semantic Scholar paper ID (for citations/references mode)
 */
router.get('/', async (req, res) => {
  try {
    const mode     = req.query.mode || 'search';
    const limit    = Math.min(parseInt(req.query.limit) || 10, 20);
    const year_min = parseInt(req.query.year_min) || null;

    // ── Citation/reference graph mode ─────────────────────────────────────
    if (mode === 'citations' || mode === 'references') {
      const paper_id = req.query.paper_id;
      if (!paper_id) return res.status(400).json({ error: 'paper_id required for citations/references mode' });

      const cacheKey = `s2:${mode}:${paper_id}:${limit}`;
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);

      const endpoint = mode === 'citations'
        ? `${BASE}/paper/${encodeURIComponent(paper_id)}/citations`
        : `${BASE}/paper/${encodeURIComponent(paper_id)}/references`;

      const { data } = await axios.get(endpoint, {
        params: { fields: 'title,year,authors,citationCount', limit },
        timeout: 12000
      });

      const papers = (data.data || []).map(item => {
        const p = item.citedPaper || item.citingPaper || item;
        return {
          paperId: p.paperId,
          title: p.title,
          year: p.year,
          authors: (p.authors || []).slice(0, 3).map(a => a.name),
          citationCount: p.citationCount || 0
        };
      });

      const result = { success: true, mode, paper_id, count: papers.length, papers, source: 'Semantic Scholar' };
      cache.set(cacheKey, result);
      return res.json(result);
    }

    // ── Search mode (default) ──────────────────────────────────────────────
    const q = (req.query.q || 'large language model').slice(0, 200);
    const cacheKey = `s2:search:${q}:${limit}:${year_min}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const params = { query: q, fields: FIELDS, limit };
    if (year_min) params.year = `${year_min}-`;

    const { data } = await axios.get(`${BASE}/paper/search`, { params, timeout: 12000 });

    const papers = (data.data || []).map(p => ({
      paperId: p.paperId,
      title: p.title || '',
      abstract: p.abstract ? (p.abstract.length > 400 ? p.abstract.slice(0, 397) + '...' : p.abstract) : null,
      year: p.year,
      citationCount: p.citationCount || 0,
      authors: (p.authors || []).slice(0, 3).map(a => a.name),
      venue: p.venue || null,
      openAccess: !!p.openAccessPdf,
      pdfUrl: p.openAccessPdf?.url || null,
      arxivId: p.externalIds?.ArXiv || null,
      doi: p.externalIds?.DOI || null,
      url: `https://www.semanticscholar.org/paper/${p.paperId}`
    }));

    const result = {
      success: true,
      query: q,
      count: papers.length,
      totalResults: data.total || papers.length,
      papers,
      source: 'Semantic Scholar (200M+ papers)'
    };
    cache.set(cacheKey, result);
    return res.json(result);

  } catch (err) {
    if (err.response?.status === 429) {
      return res.status(429).json({ success: false, error: 'Semantic Scholar rate limit — retry in 1 minute' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
