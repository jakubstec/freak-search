const fs = require('fs');
const path = require('path');

const TEXT_FIELDS = ['deviceModel', 'osVersion', 'platform', 'buildConfiguration', 'jsEngine'];

function timed(value) {
  return (
    Number.isFinite(value?.p50Ms) && value.p50Ms >= 0 &&
    Number.isFinite(value.p95Ms) && value.p95Ms >= value.p50Ms &&
    Array.isArray(value.samplesMs) && value.samplesMs.length > 0 &&
    value.count === value.samplesMs.length &&
    value.samplesMs.every((sample) => Number.isFinite(sample) && sample >= 0)
  );
}

function writeBenchReportFile(directory, json) {
  const report = JSON.parse(json);
  const metadata = report.metadata ?? {};
  for (const key of TEXT_FIELDS) {
    if (typeof metadata[key] !== 'string' || metadata[key].length === 0) {
      throw new Error(`benchmark report is missing metadata.${key}`);
    }
  }
  if (typeof metadata.dev !== 'boolean') throw new Error('benchmark report is missing metadata.dev');
  if (metadata.hermesVersion !== null && typeof metadata.hermesVersion !== 'string') {
    throw new Error('benchmark report is missing metadata.hermesVersion');
  }
  const rows = Array.isArray(report.threads) ? report.threads : [];
  const complete =
    report.kind === 'freak-search-bench' &&
    rows.length > 0 &&
    rows.every((row) => timed(row.indexBuild) && timed(row.search)) &&
    timed(report.worklet?.dispatch) &&
    timed(report.worklet?.timeToResult) &&
    timed(report.fuse?.search);
  if (!complete) throw new Error('benchmark report is missing a timed series');
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'latest.json');
  fs.writeFileSync(file, json.endsWith('\n') ? json : `${json}\n`);
  return file;
}

module.exports = { writeBenchReportFile };
