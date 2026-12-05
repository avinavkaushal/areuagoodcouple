import { prepareKeywordMessages, searchKeywordMessages } from './keywordStats.js';

let messagesData = [];

self.onmessage = (e) => {
  const { type, payload } = e.data;

  if (type === 'INIT') {
    messagesData = prepareKeywordMessages(payload);
    self.postMessage({ type: 'INIT_DONE' });
  } else if (type === 'SEARCH') {
    const { searchId, keyword, wholeWord } = payload;
    const result = searchKeywordMessages(messagesData, keyword, { wholeWord });
    self.postMessage({ type: 'SEARCH_RESULT', searchId, result });
  }
};
