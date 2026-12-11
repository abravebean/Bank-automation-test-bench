// /api/bug-hunt: data for the dashboard's Bug Hunt tab (leaderboard, quality vs cost,
// bug-caught matrix, run replay). Never mounted on a server running seeded bugs or in
// agent mode (see server.js), because these responses name the bugs.
const express = require('express');
const fs = require('fs');
const path = require('path');
const { listRuns, getRun, bugCatalog } = require('./results');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createBugHuntRouter() {
  const router = express.Router();

  router.get('/runs', async (req, res) => {
    try {
      res.json({ ...(await listRuns()), bugs: bugCatalog() });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Could not read Bug Hunt runs' });
    }
  });

  router.get('/runs/:id', async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(400).json({ error: 'id must be a UUID' });
    try {
      const run = await getRun(req.params.id);
      if (!run) return res.status(404).json({ error: 'Run not found' });
      const { runDir, ...rest } = run;
      res.json({ ...rest, hasScreenshots: Boolean(runDir && fs.existsSync(path.join(runDir, 'shots'))) });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Could not read the run' });
    }
  });

  // Screenshots saved during a run (evidence for findings, frames for the replay).
  router.get('/runs/:id/shots/:file', async (req, res) => {
    if (!UUID.test(req.params.id) || !/^[\w-]+\.png$/.test(req.params.file)) return res.status(400).json({ error: 'Bad screenshot request' });
    const run = await getRun(req.params.id).catch(() => null);
    const file = run?.runDir && path.join(run.runDir, 'shots', req.params.file);
    if (!file || !fs.existsSync(file)) return res.status(404).json({ error: 'Screenshot not found' });
    res.sendFile(file);
  });

  return router;
}

module.exports = { createBugHuntRouter };
