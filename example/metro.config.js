const path = require('path');
const { getDefaultConfig } = require('@react-native/metro-config');
const { withMetroConfig } = require('react-native-monorepo-config');

const { writeBenchReportFile } = require('./benchReportFile');

const root = path.resolve(__dirname, '..');

const config = withMetroConfig(getDefaultConfig(__dirname), {
  root,
  dirname: __dirname,
  conditions: ['react-native-freak-search-source'],
});

config.server = config.server ?? {};
const previousEnhance = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, server) => {
  const next = previousEnhance ? previousEnhance(middleware, server) : middleware;
  return (req, res, nextFn) => {
    const url = req.url ?? '';
    if (req.method !== 'POST' || (url !== '/freak-bench' && !url.startsWith('/freak-bench?'))) {
      return next(req, res, nextFn);
    }
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const file = writeBenchReportFile(path.join(root, 'benchmarks', 'results'), Buffer.concat(chunks).toString('utf8'));
        res.statusCode = 200;
        res.end(file);
      } catch (error) {
        res.statusCode = 400;
        res.end(error instanceof Error ? error.message : 'invalid benchmark report');
      }
    });
  };
};

module.exports = config;
