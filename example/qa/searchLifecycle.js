import React, { useCallback, useEffect, useState } from 'react';
import { AppRegistry, Text } from 'react-native';
import { createIndex, useSearch } from 'react-native-freak-search';

import { createWebIndex } from '../../src/webIndex';
import { name } from '../app.json';
import { CONTACTS, INDEX_OPTIONS } from '../src/contacts';

const limit = 20;
const finalQuery = 'smith';
const expected = createWebIndex(CONTACTS, INDEX_OPTIONS)
  .search(finalQuery, { limit })
  .map((hit) => hit.id).join(' ');
const queries = ['j', 'jh', 'jho', 'jhon', '', 'snow'];

function checkParity() {
  const documents = [
    { id: 'b', name: 'John Smith' },
    { id: 'a', name: 'John Smith' },
    { id: 'c', name: 'Jon Snow' },
  ];
  const options = { keys: ['name'], getId: (doc) => doc.id, includeMatches: true };
  const native = createIndex(documents, options).search('john');
  const web = createWebIndex(documents, options).search('john');
  if (JSON.stringify(native) !== JSON.stringify(web)) throw new Error('Search result parity failed');
  console.log('SEARCH_QA parity', JSON.stringify(native));
}

function Cycle({ number, finish }) {
  const { search, results } = useSearch(CONTACTS, INDEX_OPTIONS);
  const [submitted, setSubmitted] = useState(false);
  const order = results.map((hit) => hit.id).join(' ');

  useEffect(() => {
    let count = 0;
    const timer = setInterval(() => {
      count += 1;
      const last = count === (number === 50 ? 100 : 2);
      search(last ? finalQuery : queries[count % queries.length], { limit });
      if (last) {
        clearInterval(timer);
        setSubmitted(true);
      }
    }, 5);
    return () => clearInterval(timer);
  }, [number, search]);

  useEffect(() => {
    if (!submitted || order !== expected) return;
    const timer = setTimeout(finish, 150);
    return () => clearTimeout(timer);
  }, [submitted, order, finish]);

  return <Text>{order}</Text>;
}

function App() {
  const [step, setStep] = useState(0);
  const advance = useCallback(() => setStep((previous) => previous + 1), []);
  useEffect(checkParity, []);
  useEffect(() => {
    console.log('SEARCH_QA step', step);
    if (step === 100) {
      console.log('SEARCH_QA PASS 50 unmounts and final 100 query changes');
    } else if (step % 2 === 0) {
      const timer = setTimeout(advance, 150);
      return () => clearTimeout(timer);
    }
  }, [step, advance]);

  return step % 2 ? <Cycle number={(step + 1) / 2} finish={advance} /> : <Text>{step}</Text>;
}

AppRegistry.registerComponent(name, () => App);
