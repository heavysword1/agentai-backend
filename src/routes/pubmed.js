const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 3600 }); // 1h cache — PubMed data is stable

const ESEARCH = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi';
const EFETCH  = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi';
const TOOL    = 'MemoryAPI-x402';
const EMAIL   = 'admin@memoryapi.org';

/**
 * GET /x402/ai/pubmed
 * Biomedical research search via NCBI PubMed (34M+ citations)
 * Query params:
 *   q       — search query (default: 'cancer immunotherapy')
 *   limit   — results (max 15, default 5)
 *   year    — publication year filter e.g. '2024' or '2023:2025'
 *   type    — 'search' (default) | 'abstract' (requires pmid)
 *   pmid    — PubMed ID for fetching single abstract
 */
router.get('/', async (req, res) => {
  try {
    const mode  = req.query.type || 'search';
    const limit = Math.min(parseInt(req.query.limit) || 5, 15);

    // ── Single abstract fetch by PMID ─────────────────────────────────────
    if (mode === 'abstract') {
      const pmid = req.query.pmid;
      if (!pmid || !/^\d+$/.test(pmid)) return res.status(400).json({ error: 'Valid pmid required' });

      const cacheKey = `pubmed:abstract:${pmid}`;
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);

      const { data } = await axios.get(EFETCH, {
        params: { db: 'pubmed', id: pmid, retmode: 'json', rettype: 'abstract', tool: TOOL, email: EMAIL },
        timeout: 12000
      });

      const article = data?.PubmedArticleSet?.PubmedArticle?.[0]?.MedlineCitation?.Article;
      if (!article) return res.status(404).json({ error: 'PMID not found' });

      const abstractText = article.Abstract?.AbstractText;
      const abstract = Array.isArray(abstractText)
        ? abstractText.map(t => (typeof t === 'string' ? t : t['#text'] || '')).join(' ')
        : (abstractText || 'No abstract available');

      const authors = (article.AuthorList?.Author || []).slice(0, 5).map(a =>
        [a.ForeName, a.LastName].filter(Boolean).join(' ')
      );

      const result = {
        success: true,
        pmid,
        title: article.ArticleTitle || '',
        abstract: abstract.length > 1000 ? abstract.slice(0, 997) + '...' : abstract,
        authors,
        journal: article.Journal?.Title || '',
        year: article.Journal?.JournalIssue?.PubDate?.Year || null,
        url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
        source: 'PubMed/NCBI'
      };
      cache.set(cacheKey, result);
      return res.json(result);
    }

    // ── Search mode ───────────────────────────────────────────────────────
    const q    = (req.query.q || 'cancer immunotherapy').slice(0, 200);
    const year = req.query.year || null;
    const cacheKey = `pubmed:search:${q}:${limit}:${year}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    // Step 1: get PMIDs
    const searchParams = {
      db: 'pubmed', term: q, retmax: limit, retmode: 'json',
      sort: 'relevance', tool: TOOL, email: EMAIL
    };
    if (year) searchParams.datetype = 'pdat', searchParams.mindate = year.split(':')[0], searchParams.maxdate = year.split(':')[1] || year.split(':')[0];

    const searchRes = await axios.get(ESEARCH, { params: searchParams, timeout: 12000 });
    const pmids = searchRes.data?.esearchresult?.idlist || [];
    if (!pmids.length) return res.json({ success: true, query: q, count: 0, papers: [], source: 'PubMed/NCBI' });

    // Step 2: fetch summaries
    const { data: sumData } = await axios.get('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi', {
      params: { db: 'pubmed', id: pmids.join(','), retmode: 'json', tool: TOOL, email: EMAIL },
      timeout: 12000
    });

    const papers = pmids.map(id => {
      const doc = sumData?.result?.[id];
      if (!doc) return null;
      const authors = (doc.authors || []).slice(0, 3).map(a => a.name);
      return {
        pmid: id,
        title: doc.title || '',
        authors,
        journal: doc.fulljournalname || doc.source || '',
        year: doc.pubdate?.split(' ')?.[0] || null,
        epubdate: doc.epubdate || null,
        url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`
      };
    }).filter(Boolean);

    const result = {
      success: true,
      query: q,
      count: papers.length,
      totalResults: parseInt(searchRes.data?.esearchresult?.count) || papers.length,
      papers,
      tip: 'Use ?type=abstract&pmid=<id> to fetch full abstract',
      source: 'PubMed/NCBI (34M+ citations)'
    };
    cache.set(cacheKey, result);
    return res.json(result);

  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
