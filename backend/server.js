'use strict';

/**
 * ============================================================================
 *  server.js
 * ----------------------------------------------------------------------------
 *  Express backend that simulates the Hyperledger Fabric SDK Gateway.
 *
 *  Course   : BCI3353 Blockchain Technology
 *  Project  : Blockchain-Based Donation Tracking System
 *  Student  : ALKAF MOAHAMMED ABDULQADER ABDULLAH (CB22162)
 *
 *  Responsibilities:
 *    - Serve the static frontend (../frontend).
 *    - Expose one REST endpoint per smart-contract function.
 *    - For each request: instantiate DonationContract, invoke the function,
 *      and return a uniform JSON envelope: { success, data, error }.
 * ============================================================================
 */

const express = require('express');
const path = require('path');
const { DonationContract } = require('../chaincode/DonationContract');

const app = express();
const PORT = process.env.PORT || 3000;

// ---------------------------------------------------------------------------
//  Middleware
// ---------------------------------------------------------------------------
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/**
 * CORS — allow the frontend (and demo tools like curl/Postman) to call the API
 * from any origin. Handles pre-flight OPTIONS requests as well.
 */
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

/**
 * Request logger — prints "[timestamp] METHOD /path" for every request.
 * Produces a clean, professional server log during the demo.
 */
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
  next();
});

// Serve the frontend as static files.
app.use(express.static(path.join(__dirname, '..', 'frontend')));

/**
 * Maps a contract error message to the most appropriate HTTP status code.
 *   403 — access denied (permission failure)
 *   404 — donation not found
 *   400 — other client errors (validation, invalid state transition, duplicate)
 * @param {string} message - The Error message thrown by the contract.
 * @returns {number} HTTP status code.
 */
function statusFor(message) {
  const m = String(message || '').toLowerCase();
  if (m.includes('access denied') || m.includes('not authorized')) return 403;
  if (m.includes('not found')) return 404;
  return 400;
}

/**
 * Helper to wrap a contract invocation in a uniform response envelope.
 * Returns { success, data, error } and an appropriate HTTP status: 200 on
 * success, 403/404/400 for client errors, and 500 for unexpected failures.
 * @param {express.Response} res - Express response object.
 * @param {Function} fn          - Function returning the contract result.
 */
function invoke(res, fn) {
  try {
    const data = fn();
    return res.json({ success: true, data, error: null });
  } catch (err) {
    // Contract errors carry a clear message → map to a client status code.
    // Anything unexpected (no message) is treated as a 500 server error.
    const status = err && err.message ? statusFor(err.message) : 500;
    return res.status(status).json({
      success: false,
      data: null,
      error: (err && err.message) || 'Internal server error.'
    });
  }
}

// ===========================================================================
//  WRITE ENDPOINTS (state-changing)
// ===========================================================================

/**
 * POST /api/donation/create
 * Body: { donationID, donorID, campaignID, amount, donationDate, callerOrg }
 */
app.post('/api/donation/create', (req, res) => {
  const { donationID, donorID, campaignID, amount, donationDate, callerOrg } = req.body;
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.createDonation(donationID, donorID, campaignID, amount, donationDate, callerOrg);
  });
});

/**
 * POST /api/donation/confirm
 * Body: { donationID, callerOrg }
 */
app.post('/api/donation/confirm', (req, res) => {
  const { donationID, callerOrg } = req.body;
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.confirmDonation(donationID, callerOrg);
  });
});

/**
 * POST /api/donation/allocate
 * Body: { donationID, beneficiaryID, callerOrg }
 */
app.post('/api/donation/allocate', (req, res) => {
  const { donationID, beneficiaryID, callerOrg } = req.body;
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.allocateDonation(donationID, beneficiaryID, callerOrg);
  });
});

/**
 * POST /api/donation/distribute
 * Body: { donationID, distributionProof, callerOrg }
 */
app.post('/api/donation/distribute', (req, res) => {
  const { donationID, distributionProof, callerOrg } = req.body;
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.distributeDonation(donationID, distributionProof, callerOrg);
  });
});

/**
 * POST /api/donation/refund
 * Body: { donationID, refundReason, callerOrg }
 */
app.post('/api/donation/refund', (req, res) => {
  const { donationID, refundReason, callerOrg } = req.body;
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.refundDonation(donationID, refundReason, callerOrg);
  });
});

// ===========================================================================
//  READ ENDPOINTS (no state change)
// ===========================================================================

/**
 * POST /api/donation/query
 * Body: { donationID, callerOrg }
 */
app.post('/api/donation/query', (req, res) => {
  const { donationID, callerOrg } = req.body;
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.queryDonation(donationID, callerOrg);
  });
});

/**
 * POST /api/donation/verify
 * Body: { donationID, callerOrg }
 */
app.post('/api/donation/verify', (req, res) => {
  const { donationID, callerOrg } = req.body;
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.verifyDonation(donationID, callerOrg);
  });
});

/**
 * GET /api/donations/all?callerOrg=Org1
 */
app.get('/api/donations/all', (req, res) => {
  const callerOrg = req.query.callerOrg;
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.getAllDonations(callerOrg);
  });
});

/**
 * GET /api/transactions/history?callerOrg=Org1
 */
app.get('/api/transactions/history', (req, res) => {
  const callerOrg = req.query.callerOrg;
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.getTransactionHistory(callerOrg);
  });
});

/**
 * GET /api/ledger/raw
 * Returns the full raw ledger (world state + transactions).
 */
app.get('/api/ledger/raw', (req, res) => {
  invoke(res, () => {
    const contract = new DonationContract();
    return contract.getRawLedger();
  });
});

/**
 * GET /api/health
 * Lightweight sanity-check endpoint for monitoring and demos.
 * Returns { status, timestamp, uptime } (uptime in seconds).
 */
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.round(process.uptime())
  });
});

// ---------------------------------------------------------------------------
//  Fallback: serve index.html for the root.
// ---------------------------------------------------------------------------
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});

// ---------------------------------------------------------------------------
//  Start the server.
// ---------------------------------------------------------------------------
app.listen(PORT, () => {
  console.log('============================================================');
  console.log('  Blockchain-Based Donation Tracking System');
  console.log('  Simulated Hyperledger Fabric Gateway');
  console.log('------------------------------------------------------------');
  console.log(`  Server running at: http://localhost:${PORT}`);
  console.log('  Network          : donation-channel');
  console.log('  Chaincode        : DonationContract');
  console.log('============================================================');
});
