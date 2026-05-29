const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 3600 });

function mapPublication(hit) {
  const info = hit.info || {};
  const authors = info.authors?.author;
  let authorList = [];
  if (authors) {
    const arr = Array.isArray(authors) ? authors : [authors];
    authorList = arr.slice(0, 3).map(a => (typeof a === 'string' ? a : a.text || a['#text'] || ''));
  }
  const venue = info.venue || info.journal || info.booktitle || '';
  const type = info.type ? (info.type.toLowerCase().includes('conference') ? 'conference' : 'journal') : 'publication';
  return {
    title: info.title || '',
    year: info.year || '',
    venue,
    authors: authorList,
    url: info.url || hit.url || '',
    type
  };
}

function mapAuthor(hit) {
  const info = hit.info || {};
  return {
    name: info.author || '',
    url: info.url || hit.url || '',
    affiliations: info.notes?.note ? [].concat(info.notes.note).map(n => n.text || n) : []
  };
}

router.get('/', async (req, res) => {
  try {
    const q = req.query.q || 'transformer attention';
    const author = req.query.author || '';
    const limit = Math.min(parseInt(req.query.limit) || 10, 25);

    if (author) {
      const cacheKey = `dblp:author:${author}:${limit}`;
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);

      const { data } = await axios.get('https://dblp.org/search/author/api', {
        params: { q: author, h: limit, format: 'json' },
        timeout: 15000
      });

      const hits = data?.result?.hits?.hit || [];
      const results = (Array.isArray(hits) ? hits : [hits]).map(mapAuthor);
      const result = {
        success: true,
        query: author,
        type: 'authors',
        count: results.length,
        results,
        source: 'DBLP Computer Science Bibliography'
      };
      cache.set(cacheKey, result);
      return res.json(result);
    } else {
      const cacheKey = `dblp:publ:${q}:${limit}`;
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);

      const { data } = await axios.get('https://dblp.org/search/publ/api', {
        params: { q, h: limit, format: 'json' },
        timeout: 15000
      });

      const hits = data?.result?.hits?.hit || [];
      const results = (Array.isArray(hits) ? hits : [hits]).map(mapPublication);
      const result = {
        success: true,
        query: q,
        type: 'publications',
        count: results.length,
        results,
        source: 'DBLP Computer Science Bibliography'
      };
      cache.set(cacheKey, result);
      return res.json(result);
    }
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
