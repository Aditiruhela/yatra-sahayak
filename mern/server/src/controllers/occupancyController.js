/**
 * occupancyController.js — Public privacy-safe real-time occupancy API + SSE stream
 * and Admin/Staff detailed occupancy ledger & reconciliation views.
 */

const GateMovement = require('../models/GateMovement');
const {
  occupancyBus,
  computeLiveOccupancySnapshot,
  invalidateOccupancyCache
} = require('../services/occupancyService');

/**
 * GET /api/occupancy/live
 * Public privacy-safe endpoint: ZERO visitor names, phone numbers, or locker IDs.
 */
async function getPublicLiveOccupancy(req, res) {
  try {
    const force = req.query.refresh === '1';
    const snapshot = await computeLiveOccupancySnapshot({ forceRefresh: force });
    return res.json({ success: true, ...snapshot });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/occupancy/stream
 * Lightweight Render-friendly Server-Sent Events stream for real-time dashboard updates.
 * Sends heartbeat every 25s and cleans up listeners cleanly on disconnect.
 */
async function streamLiveOccupancy(req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  let closed = false;
  const writeEvent = (eventName, payload) => {
    if (closed || res.writableEnded) return;
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      closed = true;
    }
  };

  try {
    const initial = await computeLiveOccupancySnapshot();
    writeEvent('occupancy', initial);
  } catch (err) {
    writeEvent('error', { message: err.message });
  }

  const onUpdate = (snap) => {
    writeEvent('occupancy', snap);
  };

  occupancyBus.on('update', onUpdate);

  const heartbeat = setInterval(async () => {
    if (closed) return;
    try {
      const snap = await computeLiveOccupancySnapshot();
      writeEvent('occupancy', snap);
    } catch {
      writeEvent('ping', { ts: Date.now() });
    }
  }, 25000);
  if (heartbeat.unref) heartbeat.unref();

  req.on('close', () => {
    closed = true;
    clearInterval(heartbeat);
    occupancyBus.removeListener('update', onUpdate);
  });
}

/**
 * GET /api/occupancy/movements
 * Staff/Admin paginated gate movement history & reconciliation audit view.
 */
async function getGateMovements(req, res) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const filter = {};
    if (req.query.visitDate) filter.visitDate = String(req.query.visitDate).trim();
    if (req.query.familyCode) filter.familyCode = String(req.query.familyCode).toUpperCase().trim();
    if (req.query.action) filter.action = String(req.query.action).trim();

    const [movements, total] = await Promise.all([
      GateMovement.find(filter).sort({ timestamp: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      GateMovement.countDocuments(filter)
    ]);

    invalidateOccupancyCache();
    const snapshot = await computeLiveOccupancySnapshot({ forceRefresh: true });

    return res.json({
      success: true,
      snapshot,
      page,
      limit,
      total,
      movements
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getPublicLiveOccupancy,
  streamLiveOccupancy,
  getGateMovements
};
