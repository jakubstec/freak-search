import React, { useEffect, useState } from 'react';
import { AppRegistry, Platform, Text } from 'react-native';
import { createNativeIndex, readJsEngine, summarize } from 'react-native-freak-search';

import { createIndexWith } from '../../src/createIndex';
import { createWebIndex } from '../../src/webIndex';
import { createSearchRuntime } from '../../src/workletRuntime';
import { name } from '../app.json';
import { CONTACTS, INDEX_OPTIONS } from '../src/contacts';

const limit = 20;
const queries = ['john', 'jhon'];
const iterations = 21;

function findSubstrings(rows, query) {
  const needle = query.toLowerCase();
  const ids = [];
  for (const row of rows) {
    if (row.name.includes(needle) || row.email.includes(needle)) {
      ids.push(row.id);
      if (ids.length === limit) break;
    }
  }
  return ids;
}

async function compare() {
  const rows = CONTACTS.map(({ id, name, email }) => ({
    id, name: name.toLowerCase(), email: email.toLowerCase(),
  }));
  const fuse = createWebIndex(CONTACTS, INDEX_OPTIONS);
  const native = createNativeIndex();
  try {
    createIndexWith(native, CONTACTS, INDEX_OPTIONS);
    const runtime = createSearchRuntime();
    try {
      console.log('SEARCH_COMPARE ' + JSON.stringify({
        platform: Platform.OS, osVersion: Platform.Version, configuration: native.buildConfiguration(),
        ...readJsEngine(globalThis), threads: native.threadCount(), corpusSize: rows.length, limit, iterations,
      }));
      for (const query of queries) {
        const samples = { loop: [], worklet: [], fuse: [] };
        for (let i = -1; i < iterations; i += 1) {
          const order = ['loop', 'worklet', 'fuse'];
          for (let j = 0; j < order.length; j += 1) {
            const engine = order[(i + 1 + j) % order.length];
            const start = performance.now();
            const hits = engine === 'loop' ? findSubstrings(rows, query)
              : engine === 'worklet' ? await runtime.search(native, query, { limit })
              : fuse.search(query, { limit });
            const elapsed = performance.now() - start;
            if (i >= 0) samples[engine].push(elapsed);
            if (i === iterations - 1) console.log('SEARCH_COMPARE ' + JSON.stringify({
              query, engine, hits: hits.length, ...summarize(samples[engine]),
            }));
          }
        }
      }
    } finally { runtime.release(); }
  } finally { native.dispose(); }
}

function Comparison() {
  const [status, setStatus] = useState('Comparing searches…');
  useEffect(() => {
    compare().then(() => setStatus('Finished'), (error) => setStatus(String(error)));
  }, []);
  return <Text>{status}</Text>;
}

AppRegistry.registerComponent(name, () => Comparison);
