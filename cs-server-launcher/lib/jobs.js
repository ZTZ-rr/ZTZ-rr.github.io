'use strict';

const { randomId } = require('./util');

class JobManager {
  constructor(limit = 20) {
    this.jobs = new Map();
    this.limit = limit;
  }

  create(label) {
    const job = {
      id: randomId('job_'),
      label,
      status: 'running',
      lines: [],
      error: null,
      createdAt: Date.now(),
      endedAt: null,
      controller: new AbortController(),
    };
    this.jobs.set(job.id, job);
    this._trim();
    return job;
  }

  log(job, line) {
    if (!job) return;
    for (const l of String(line).split(/\r?\n/)) {
      if (l.trim()) job.lines.push(l);
    }
    if (job.lines.length > 5000) job.lines.splice(0, job.lines.length - 5000);
  }

  finish(job, status = 'done', error = null) {
    if (!job) return;
    job.status = status;
    job.error = error ? String(error.message || error) : null;
    job.endedAt = Date.now();
  }

  cancel(id) {
    const job = this.jobs.get(id);
    if (!job || job.status !== 'running') return false;
    job.controller.abort();
    return true;
  }

  get(id, after = 0) {
    const job = this.jobs.get(id);
    if (!job) return null;
    const start = Math.max(0, Math.min(Number(after) || 0, job.lines.length));
    return {
      id: job.id,
      label: job.label,
      status: job.status,
      error: job.error,
      lines: job.lines.slice(start),
      next: job.lines.length,
      createdAt: job.createdAt,
      endedAt: job.endedAt,
    };
  }

  _trim() {
    const finished = [...this.jobs.values()].filter((j) => j.status !== 'running');
    while (this.jobs.size > this.limit && finished.length) {
      const oldest = finished.shift();
      this.jobs.delete(oldest.id);
    }
  }
}

module.exports = { JobManager };
