const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 86400 }); // 24h — metadata very stable

const BASE    = 'https://api.crossref.org/works';
const MAILTO  = 'admin@memoryapi.org'; // polite pool — faster responses

/**
 * GET /x402/ai/crossref
 * DOI lookup, citation counts, journal metadata via CrossRef (150M+ DOIs, no key needed)
 * Query params:
 *   mode    — 'doi' | 'search' (default: 'doi' if doi param present, else 'search')
 *   doi     — DOI to look up e.g. '10.1038/nature12373'
 *   q       — free-text search query
 *   limit   — results for search (max 20, default 10)
 *   type    — filter by type: 'journal-article' | 'conference-paper' | 'book-chapter' etc.
 *   year    — publication year filter
 */
router.get('/', async (req, res) => {
  try {
    const mode = req.query.doi ? 'doi' : (req.query.mode || 'search');

    // ── DOI Lookup ────────────────────────────────────────────────────────
    if (mode === 'doi') {
      const doi = req.query.doi;
      if (!doi) return res.status(400).json({ error: 'doi parameter required' });

      const cacheKey = `crossref:doi:${doi}`;
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);

      const { data } = await axios.get(`${BASE}/${encodeURIComponent(doi)}`, {
        params: { mailto: MAILTO },
        timeout: 12000
      });

      const w = data?.message;
      if (!w) return res.status(404).json({ error: 'DOI not found' });

      const result = {
        success: true,
        mode: 'doi',
        doi: w.DOI,
        title: (w.title || [])[0] || '',
        authors: (w.author || []).slice(0, 5).map(a => [a.given, a.family].filter(Boolean).join(' ')),
        journal: (w['container-title'] || [])[0] || '',
        publisher: w.publisher || '',
        year: w.published?.['date-parts']?.[0]?.[0] || null,
        volume: w.volume || null,
        issue: w.issue || null,
        pages: w.page || null,
        type: w.type || '',
        citedByCount: w['is-referenced-by-count'] || 0,
        referencesCount: w['references-count'] || 0,
        openAccess: w.license?.length > 0,
        url: w.URL || `https://doi.org/${w.DOI}`,
        source: 'CrossRef'
      };
      cache.set(cacheKey, result);
      return res.json(result);
    }

    // ── Search mode ───────────────────────────────────────────────────────
    const q     = (req.query.q || '').slice(0, 200);
    const limit = Math.min(parseInt(req.query.limit) || 10, 20);
    if (!q) return res.status(400).json({ error: 'q or doi parameter required' });

    const cacheKey = `crossref:search:${q}:${limit}:${req.query.type}:${req.query.year}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const params = { query: q, rows: limit, mailto: MAILTO, select: 'DOI,title,author,published,type,container-title,publisher,is-referenced-by-count' };
    if (req.query.type) params['filter'] = `type:${req.query.type}`;
    if (req.query.year) params['filter'] = (params['filter'] ? params['filter'] + ',' : '') + `from-pub-date:${req.query.year}`;

    const { data } = await axios.get(BASE, { params, timeout: 12000 });

    const papers = (data?.message?.items || []).map(w => ({
      doi: w.DOI,
      title: (w.title || [])[0] || '',
      authors: (w.author || []).slice(0, 3).map(a => [a.given, a.family].filter(Boolean).join(' ')),
      journal: (w['container-title'] || [])[0] || '',
      publisher: w.publisher || '',
      year: w.published?.['date-parts']?.[0]?.[0] || null,
      type: w.type || '',
      citedByCount: w['is-referenced-by-count'] || 0,
      url: `https://doi.org/${w.DOI}`
    }));

    const result = {
      success: true,
      query: q,
      count: papers.length,
      totalResults: data?.message?.['total-results'] || papers.length,
      papers,
      tip: 'Use ?doi=10.xxxx/yyyy for full metadata on a single paper',
      source: 'CrossRef (150M+ DOIs)'
    };
    cache.set(cacheKey, result);
    return res.json(result);

  } catch (err) {
    if (err.response?.status === 404) return res.status(404).json({ success: false, error: 'DOI not found' });
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
